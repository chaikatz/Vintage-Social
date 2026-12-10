-- VINTAGE · 0052 · one notice of new photographs an hour
--
-- What. Three things:
--   1. private.post_notices: for each member, when they were last told of
--      new photographs, up to when that notice told them, and since when
--      one has been owed.
--   2. post_notice_claim(p_post, p_followers): of the followers push
--      version 6 is about to tell of a new photograph, the ones to tell
--      now: those told nothing in the last hour and owed nothing. The
--      rest are owed a notice. post_notice_digest(p_limit): takes the
--      members owed a notice whose last was an hour ago or more, and gives
--      for each what the members they follow posted since then: up to two
--      usernames (the latest to post first), how many posted, how many
--      photographs and how many short films.
--   3. The job vintage-post-digest, every ten minutes, which asks the
--      push function for the combined notices only when someone is due.
--   So a member hears of the first new photograph at once, as before, and
--   of the rest at most once an hour, in one notice: "mara posted 4
--   photographs."
--
-- Why. Every new photograph was pushed to every follower at once (push
-- version 5, handlePost), so a busy night was a phone buzzing all evening.
--
-- Not changed. Activity: a new photograph files no Activity row, and
-- still files none. What the notice of the first photograph says ("mara
-- posted a photograph from Lisbon."), and that it opens the photograph.
-- The "New photographs" switch in Settings → Notifications: a member who
-- turned it off is told nothing, at once or later. The house accounts:
-- nobody is told of their photographs. posts.notified_at: a photograph is
-- still announced once.
--
-- A combined notice counts only photographs still there (not removed), by
-- members the follower still follows (an accepted follow), who are
-- members (approved) and not house accounts, with no block between the
-- two either way, posted since the last notice and announced
-- (notified_at). One owed only photographs removed since is owed nothing:
-- no notice, and the next photograph is told at once. A photograph dated
-- more than an hour back (an owner's script can date one, as
-- 19_reviewer_posts.sql does; the app cannot) counts as told from an hour
-- back, so a combined notice never reaches into the days before it.
--
-- What is kept. For each member told of a photograph: three times (when
-- last told, up to when, since when one is owed), and nothing about what
-- they open or read. The row goes with the account (on delete cascade).
-- A member with no device to tell has no row: the push function asks
-- only about followers it has a device for.
--
-- Security. private.post_notices is in the schema the API does not
-- publish, row-level security on, no policies, nothing for members or
-- signed-out visitors. post_notice_claim and post_notice_digest run as
-- their owner with an empty search_path, and only the service role may
-- call them (the push function, with the project's secret key). The job
-- runs as the database's owner and calls push_event, as every job does.
--
-- Order. Push version 6 first. Version 6 without 0052 tells every
-- follower of every photograph at once, as version 5 did (post_notice_claim
-- is missing, and it falls back). 0052 without version 6 only schedules a
-- job, which asks nothing until someone is owed a notice, and nobody is
-- owed one until version 6 asks; version 5 would answer it "Unknown kind",
-- which changes nothing.
--
-- lock_timeout, as in 0023. No begin or commit of its own. Idempotent: the
-- table and its index if missing, both functions replaced, the job
-- replaced by name.
--
-- Rollback (one run, safe to run again: a job already gone is skipped):
--   select cron.unschedule(jobid) from cron.job where jobname = 'vintage-post-digest';
--   drop function if exists public.post_notice_digest(integer);
--   drop function if exists public.post_notice_claim(uuid, uuid[]);
--   drop table if exists private.post_notices;
-- Version 6 then tells every follower of every photograph at once again
-- (its fallback), as version 5 did. The notices owed are dropped. Run it
-- before version 5 is ever deployed again (APP_STORE_LAUNCH.md step 4,
-- "Release 1.3", the way back for push version 6), and after 0054's way
-- back (supabase/tests/0054_rollback.sql), which puts this file's two
-- functions back as they are here.

set local lock_timeout = '5s';

-- 0023 made the schema and its grants; made here too only so that this
-- file never stops on its absence.
create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 1. when each member was last told, and whether one is owed
-- ---------------------------------------------------------------------------
create table if not exists private.post_notices (
  follower_id  uuid primary key references public.profiles (id) on delete cascade,
  told_at      timestamptz not null,
  told_through timestamptz not null,
  owed_since   timestamptz
);
create index if not exists post_notices_due_idx on private.post_notices (told_at) where owed_since is not null;
alter table private.post_notices enable row level security;
revoke all on private.post_notices from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. who is told of a photograph now, and who is owed a notice
-- ---------------------------------------------------------------------------
-- The followers the push function is about to tell (those who want to
-- hear of new photographs and have a device): the ones told nothing in the
-- last hour and owed nothing are told now, and their row says so; the rest
-- are owed one, from now if they were not already. Answers the ones to
-- tell now. A follower whose last notice was over an hour ago but who is
-- still owed one is not told now: the next combined notice, within ten
-- minutes, carries this photograph too. Told now, they are told up to the
-- photograph's own time, or an hour back for one dated earlier.
create or replace function public.post_notice_claim(p_post uuid, p_followers uuid[])
returns uuid[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_at  timestamptz;
  v_now uuid[];
begin
  select greatest(p.created_at, now() - interval '1 hour') into v_at from public.posts p where p.id = p_post;
  if v_at is null or coalesce(cardinality(p_followers), 0) = 0 then
    return '{}'::uuid[];
  end if;

  -- In the followers' order, so two photographs' claims for the same
  -- members take their rows in the same order and never wait on each
  -- other in a circle.
  with told as (
    insert into private.post_notices as n (follower_id, told_at, told_through, owed_since)
    select distinct f.id, now(), v_at, null::timestamptz
      from unnest(p_followers) as f(id)
     where exists (select 1 from public.profiles pr where pr.id = f.id)
     order by f.id
    on conflict (follower_id) do update
      set told_at = now(), told_through = greatest(n.told_through, excluded.told_through)
      where n.told_at <= now() - interval '1 hour' and n.owed_since is null
    returning n.follower_id
  )
  select coalesce(array_agg(t.follower_id), '{}'::uuid[]) into v_now from told t;

  update private.post_notices n
     set owed_since = coalesce(n.owed_since, now())
   where n.follower_id = any (p_followers)
     and not (n.follower_id = any (v_now));

  return v_now;
end
$$;
revoke execute on function public.post_notice_claim(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.post_notice_claim(uuid, uuid[]) to service_role;

-- ---------------------------------------------------------------------------
-- 3. the combined notices that are due
-- ---------------------------------------------------------------------------
-- Takes up to p_limit members (at most a thousand) owed a notice whose last
-- was an hour ago or more, the longest owed first, skipping any another
-- call has taken. For each with something to tell: their row says they
-- were told now, up to the newest photograph counted, and owe nothing;
-- answered as (follower_id, names: at most two usernames, the latest to
-- post first, authors, photographs, films). For each with nothing left to
-- tell (all removed, say): owed nothing, and its last notice left as it
-- was, so the next photograph is told at once; not answered.
create or replace function public.post_notice_digest(p_limit integer)
returns table (follower_id uuid, names text[], authors integer, photographs integer, films integer)
language sql
volatile
security definer
set search_path = ''
as $$
  with due as (
    select n.follower_id, n.told_through
      from private.post_notices n
     where n.owed_since is not null
       and n.told_at <= now() - interval '1 hour'
     order by n.owed_since, n.follower_id
     limit least(greatest(coalesce(p_limit, 1), 1), 1000)
       for update skip locked
  ), seen as (
    select d.follower_id, p.author_id, a.username, p.media_type, p.created_at
      from due d
      join public.follows f on f.follower_id = d.follower_id and f.status = 'accepted'
      join public.posts p on p.author_id = f.followee_id
      join public.profiles a on a.id = p.author_id
     where p.created_at > d.told_through
       and p.created_at <= now()
       and p.notified_at is not null
       and p.removed_at is null
       and a.status = 'approved'
       and not a.is_house
       and not exists (select 1 from public.blocks b
                        where (b.blocker_id = d.follower_id and b.blocked_id = p.author_id)
                           or (b.blocker_id = p.author_id and b.blocked_id = d.follower_id))
  ), summary as (
    select s.follower_id,
           count(distinct s.author_id)::integer as authors,
           (count(*) filter (where s.media_type <> 'video'))::integer as photographs,
           (count(*) filter (where s.media_type = 'video'))::integer as films,
           max(s.created_at) as through
      from seen s
     group by s.follower_id
  ), latest as (
    select s.follower_id, s.username, max(s.created_at) as at
      from seen s
     group by s.follower_id, s.username
  ), named as (
    select l.follower_id, (array_agg(l.username order by l.at desc, l.username))[1:2] as names
      from latest l
     group by l.follower_id
  ), told as (
    update private.post_notices n
       set told_at = now(), told_through = greatest(n.told_through, s.through), owed_since = null
      from summary s
     where n.follower_id = s.follower_id
    returning n.follower_id
  ), cleared as (
    update private.post_notices n
       set owed_since = null
      from due d
     where n.follower_id = d.follower_id
       and not exists (select 1 from summary s where s.follower_id = d.follower_id)
    returning n.follower_id
  )
  select s.follower_id, nm.names, s.authors, s.photographs, s.films
    from summary s
    join named nm on nm.follower_id = s.follower_id
    join told t on t.follower_id = s.follower_id
   order by s.follower_id
$$;
revoke execute on function public.post_notice_digest(integer) from public, anon, authenticated;
grant execute on function public.post_notice_digest(integer) to service_role;

-- ---------------------------------------------------------------------------
-- 4. every ten minutes, the push function asked only when someone is due
-- ---------------------------------------------------------------------------
select cron.schedule('vintage-post-digest', '*/10 * * * *', $$select public.push_event('post_digest', null) where exists (select 1 from private.post_notices n where n.owed_since is not null and n.told_at <= now() - interval '1 hour')$$);
