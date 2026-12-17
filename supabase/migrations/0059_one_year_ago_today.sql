-- VINTAGE · 0059 · one year ago today
--
-- What. public.feed_memories(p_tz text): the posts of the caller's own home
-- feed that went up on today's date in an earlier year, for the top of Home
-- ("One year ago today", build 79). Exactly the feed's posts: the caller's
-- own and those of the members they follow (accepted follows), live ones
-- only (removed_at is null), read as feed_page (0025) reads them, under
-- every policy on posts and follows; of those, the ones whose posting time
-- (created_at) falls on today's month and day in an earlier year, in the
-- caller's time zone. Newest first (newest year first; within a day, by
-- time, then by id, as the feed's order), six at most. It returns the
-- feed's own rows (setof public.posts), so the app joins each one's author
-- as it joins a page's, and leaves out one whose author it may not see, as
-- the feed does. How many years ago each went up is read on the phone from
-- its created_at, in the same zone (src/utils/feedMemories.ts): the row
-- stays the feed's row.
--   * p_tz is the zone's name as PostgreSQL knows zones ("Europe/Lisbon"):
--     one listed in pg_timezone_names, and otherwise (unknown, empty, null,
--     longer than 64 characters) UTC. Today is now() in that zone.
--   * A post of 29 February is remembered on 28 February in a year that
--     has no 29th; in a year that has one, on the 29th. Every other date,
--     on that date.
--   * The days are asked for as times, each local midnight to the next in
--     the caller's zone, one span a year, from last year back to the year
--     of the oldest live post the caller may see (a hundred years at most),
--     so both of the feed's indexes can be used: posts_author_idx for the
--     authors' posts within each span, posts_feed_idx for the club's within
--     each span, whichever reads less (EXECUTE plans each call with the
--     values in hand, as feed_page does).
--   * private.memory_days(p_today date, p_since integer): the spans of
--     dates, one a year, newest first, with the rule for 29 February. It
--     reads no table: dates in, dates out, the same for everyone.
--
-- Why. The owner, after build 78 (17 December 2026): "posts that are from a
-- year ago today should show up on the feed in a unique way ... and on the
-- editorial view say 'One year ago today' or 'Two years ago today' just
-- above the top right corner of the photo or video." Home reads this once a
-- day and sets the posts above the newest (src/hooks/useFeedMemories.ts).
--
-- Older builds (1.1 to 1.4, builds 75 to 78). They never call it: nothing
-- they call changes. Build 79 asks for it; until this file is applied, the
-- answer is "no such function", which build 79 reads as no memories
-- (src/api/memories.ts): Home is exactly as before, with no error and no
-- asking again for ten minutes.
--
-- Security. feed_memories is SECURITY INVOKER, as feed_page is: it runs as
-- the member calling it, so every policy on posts and follows applies
-- exactly as it does to the feed (private accounts, blocks, suspended
-- members, what the member reported, house accounts); it adds nothing
-- anyone may see that the feed does not show them. A caller with no
-- auth.uid() is given nothing. Members only, in the manner of 0008: execute
-- revoked from public, anon and authenticated, then granted to
-- authenticated; a signed-out visitor cannot call it. private.memory_days
-- is pure date arithmetic, granted to authenticated alone (the feed's
-- caller runs it), never to anon. Both have an empty search_path, every
-- name qualified. No table, column, row, policy or other grant is touched;
-- no row-level security is changed. The member numbers and their sequence
-- are not read.
--
-- lock_timeout, as in 0023. No begin or commit of its own. Idempotent: both
-- functions replaced, their grants restated.
--
-- Rollback. supabase/tests/0059_rollback.sql, pasted whole into the SQL
-- editor (one run, one transaction, safe to run again). It runs
--   drop function if exists public.feed_memories(text);
--   drop function if exists private.memory_days(date, integer);
-- and nothing else. Build 79 then shows no memories, as before this file.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. the days a year ago, two years ago, and on back
-- ---------------------------------------------------------------------------
-- For today (p_today), one span of dates a year: from the day itself to
-- the day after, from last year back to p_since (a hundred years at most),
-- newest first. 29 February: only the years that had one. 28 February in a
-- year with no 29th: the 28th and, in a year that had one, the 29th.
create or replace function private.memory_days(p_today date, p_since integer)
returns table (from_day date, to_day date)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_year  integer;
  v_month integer;
  v_day   integer;
  v_leap  boolean;
begin
  if p_today is null then
    return;
  end if;
  v_year  := extract(year from p_today)::integer;
  v_month := extract(month from p_today)::integer;
  v_day   := extract(day from p_today)::integer;

  for v_y in reverse (v_year - 1) .. greatest(coalesce(p_since, v_year), v_year - 100) loop
    v_leap := v_y % 4 = 0 and (v_y % 100 <> 0 or v_y % 400 = 0);
    if v_month = 2 and v_day = 29 then
      continue when not v_leap;
      from_day := make_date(v_y, 2, 29);
      to_day := from_day + 1;
    elsif v_month = 2 and v_day = 28
          and not (v_year % 4 = 0 and (v_year % 100 <> 0 or v_year % 400 = 0)) then
      from_day := make_date(v_y, 2, 28);
      to_day := make_date(v_y, 3, 1);
    else
      from_day := make_date(v_y, v_month, v_day);
      to_day := from_day + 1;
    end if;
    return next;
  end loop;
end
$$;

revoke execute on function private.memory_days(date, integer) from public, anon, authenticated;
grant execute on function private.memory_days(date, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. the feed's posts from this day in earlier years
-- ---------------------------------------------------------------------------
create or replace function public.feed_memories(p_tz text)
returns setof public.posts
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_me      uuid := auth.uid();
  v_tz      text := 'UTC';
  v_today   date;
  v_oldest  timestamptz;
  v_authors uuid[];
  v_from    timestamptz[];
  v_to      timestamptz[];
begin
  if v_me is null then
    return;
  end if;

  -- The caller's zone, when PostgreSQL knows it by that name; UTC otherwise.
  if p_tz is not null and char_length(p_tz) between 1 and 64
     and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_tz) then
    v_tz := p_tz;
  end if;
  v_today := (now() at time zone v_tz)::date;

  -- The oldest live post the caller may see: no year before it has any.
  select p.created_at
    into v_oldest
  from public.posts p
  where p.removed_at is null
  order by p.created_at
  limit 1;
  if v_oldest is null then
    return;
  end if;

  -- Each year's day, local midnight to the next, as times.
  select coalesce(array_agg(d.from_day::timestamp at time zone v_tz order by d.from_day desc), '{}'),
         coalesce(array_agg(d.to_day::timestamp at time zone v_tz order by d.from_day desc), '{}')
    into v_from, v_to
  from private.memory_days(v_today, extract(year from (v_oldest at time zone v_tz))::integer) d;
  if cardinality(v_from) = 0 then
    return;
  end if;

  -- Who the caller follows, through follows' own policies, as feed_page reads it.
  select coalesce(array_agg(f.followee_id), '{}'::uuid[]) || v_me
    into v_authors
  from public.follows f
  where f.follower_id = v_me
    and f.status = 'accepted';

  -- Planned with the lists themselves (EXECUTE plans each call afresh, with
  -- the values in hand): the spans read through either of the feed's
  -- indexes, whichever reads less.
  return query execute
    'select p.*
       from public.posts p
       join unnest($2, $3) as d(from_at, to_at)
         on p.created_at >= d.from_at
        and p.created_at < d.to_at
      where p.removed_at is null
        and p.author_id = any ($1)
      order by p.created_at desc, p.id desc
      limit 6'
  using v_authors, v_from, v_to;
end
$$;

-- Members only, in the manner of 0008: nothing is reachable unless listed.
revoke execute on function public.feed_memories(text) from public, anon, authenticated;
grant execute on function public.feed_memories(text) to authenticated;
