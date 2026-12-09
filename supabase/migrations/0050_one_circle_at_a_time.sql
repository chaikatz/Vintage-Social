-- VINTAGE · 0050 · one circle at a time
--
-- What. Three things, for the admins' Launch screen (app 1.3,
-- app/admin/launch.tsx):
--   1. Founding is a setting. public.founding_member_limit() reads
--      app_settings('founding_member_limit'), written here as 10000 only
--      if it is missing, so the current value is not changed. It keeps its
--      signature, so the four that give a member a number and welcome
--      them (decide_application, redeem_invite_link, and 0039's
--      join_with_invite and redeem_invite), which tell a new member
--      "founding member no." at or under it and "member no." above it,
--      read the setting with no change of theirs. The owner closes
--      founding with supabase/production/22_close_founding.sql on the day
--      circle two opens.
--   2. Circles, members only, admins only. public.circles holds an
--      admin's name for a circle of friends and how many people it is
--      meant to hold; public.circle_members holds which circle a member
--      belongs to (one each). Written only through admin_set_circle,
--      admin_mark_circle and admin_unmark_circle.
--   3. public.admin_launch(): one JSON object for the Launch screen (the
--      shape of Launch in src/api/launch.ts): founding, each circle and
--      how far it is, the members who have taken up every invitation they
--      were given (the latest first, and how many in all; not one whose
--      invitations an admin took down), how long pending applications
--      have waited, and each member who joined in the last 30 days with
--      three numbers from their first seven days.
--
-- Why. The owner opens VINTAGE one circle of friends at a time and needs,
-- on one screen, how far circle one is, who has run out of invitations,
-- which applications have waited, and how each new member's first week
-- went. Founding means "in the first room", so it must close when circle
-- two opens.
--
-- Not measured. "Photographs seen" is recorded nowhere and is not added.
-- A newcomer's three numbers, over their first seven days: members they
-- follow who follow them back (both follows made in those days, as
-- admin_growth's activation counts them, 0049), photographs posted by the
-- members they follow by the end of those days (what their Home held),
-- and photographs they posted. Nothing here reads the opening days
-- (member_days) or likes, and nothing records what anyone opens or looks
-- at.
--
-- Nothing about people outside the club. No table holds a name, an email
-- or a note about anyone who is not a member: circles holds an admin's
-- name for a group and a size, circle_members a member's id.
-- admin_mark_circle marks approved members who are not house accounts,
-- and hands back the names it did not find without storing any of them.
--
-- Who is counted in admin_launch, as admin_growth counts them (0049):
-- approved members who are not house accounts, are not listed in
-- app_settings('growth_excluded'), and were not invited by an account
-- listed there. A circle's progress is its marked members who are
-- approved: a suspended member's mark stays but is not counted, and a
-- deleted account's mark goes with it.
--
-- Security. The two tables: row-level security on, no policies, no
-- privileges for members or signed-out visitors, as member_days (0049).
-- admin_launch, admin_set_circle, admin_mark_circle and
-- admin_unmark_circle run as their owner with an empty search_path;
-- members (authenticated) may call them, signed-out visitors not; each
-- answers anyone but an admin 'Admins only' (42501).
-- founding_member_limit() runs as its caller (every caller, those four
-- and admin_launch, runs as its owner, who reads app_settings past
-- row-level security) and is nobody's to call, so whether founding is
-- open is not for members to read.
--
-- Order. After 0049 (admin_launch reads growth_excluded if it is there,
-- an empty list if not). Before the 1.3 app reaches admins; until then
-- 1.3's Launch says it needs 0050, and everything else works. The
-- founding value is unchanged.
--
-- lock_timeout, as in 0023. No begin or commit of its own. Idempotent:
-- the settings only if missing, the tables and indexes if not there, the
-- functions replaced.
--
-- Rollback (one run, safe to run again):
--   drop function if exists public.admin_launch();
--   drop function if exists public.admin_set_circle(integer, text, integer);
--   drop function if exists public.admin_mark_circle(integer, text[]);
--   drop function if exists public.admin_unmark_circle(uuid);
--   drop table if exists public.circle_members;
--   drop table if exists public.circles;
--   create or replace function public.founding_member_limit() returns integer language sql immutable set search_path = public as $$ select 10000 $$;
--   delete from public.app_settings where key = 'founding_member_limit';
-- The marks go with the tables. If founding was closed (22), the rollback
-- opens it again. 1.3's Launch then says it needs migration 0050.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. founding, a setting
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value) values ('founding_member_limit', to_jsonb(10000))
on conflict (key) do nothing;

create or replace function public.founding_member_limit()
returns integer
language sql
stable
set search_path = public
as $$
  select coalesce(
    (select (a.value #>> '{}')::integer from public.app_settings a
      where a.key = 'founding_member_limit'
        and jsonb_typeof(a.value) = 'number' and (a.value #>> '{}') ~ '^[0-9]{1,9}$'),
    10000)
$$;
revoke execute on function public.founding_member_limit() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. circles: members only, admins only
-- ---------------------------------------------------------------------------
create table if not exists public.circles (
  id         integer generated always as identity primary key,
  name       text not null check (char_length(name) between 1 and 40),
  target     integer not null check (target between 1 and 1000),
  created_at timestamptz not null default now()
);
create unique index if not exists circles_name_idx on public.circles (lower(name));
alter table public.circles enable row level security;
revoke all on public.circles from public, anon, authenticated;
revoke all on sequence public.circles_id_seq from public, anon, authenticated;

create table if not exists public.circle_members (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  circle_id  integer not null references public.circles (id) on delete cascade,
  marked_at  timestamptz not null default now()
);
create index if not exists circle_members_circle_idx on public.circle_members (circle_id);
alter table public.circle_members enable row level security;
revoke all on public.circle_members from public, anon, authenticated;

-- A circle added (p_circle null), or renamed and resized. Its id.
create or replace function public.admin_set_circle(p_circle integer, p_name text, p_target integer)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id   integer;
begin
  if not public.is_admin((select auth.uid())) then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 40 then
    raise exception 'A circle’s name is 1 to 40 characters.';
  end if;
  if p_target is null or p_target not between 1 and 1000 then
    raise exception 'A circle holds between 1 and 1000 people.';
  end if;
  begin
    if p_circle is null then
      insert into public.circles (name, target) values (v_name, p_target) returning id into v_id;
    else
      update public.circles set name = v_name, target = p_target where id = p_circle returning id into v_id;
    end if;
  exception when unique_violation then
    raise exception 'There is a circle by that name.';
  end;
  if v_id is null then
    raise exception 'No such circle.';
  end if;
  return v_id;
end
$$;
revoke execute on function public.admin_set_circle(integer, text, integer) from public, anon, authenticated;
grant execute on function public.admin_set_circle(integer, text, integer) to authenticated;

-- Members marked as belonging to a circle, by username: approved members
-- who are not house accounts, moved from any other circle. The names it
-- did not find are handed back and kept nowhere.
create or replace function public.admin_mark_circle(p_circle integer, p_usernames text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_names  text[];
  v_marked text[];
begin
  if not public.is_admin((select auth.uid())) then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if not exists (select 1 from public.circles c where c.id = p_circle) then
    raise exception 'No such circle.';
  end if;
  if coalesce(cardinality(p_usernames), 0) > 200 then
    raise exception 'At most 200 names at a time.';
  end if;

  select coalesce(array_agg(distinct s.n), '{}'::text[]) into v_names
    from (select lower(regexp_replace(btrim(x), '^@', '')) as n from unnest(coalesce(p_usernames, '{}'::text[])) x) s
   where s.n <> '';

  select coalesce(array_agg(p.username order by p.username), '{}'::text[]) into v_marked
    from public.profiles p
   where p.username = any (v_names) and p.status = 'approved' and not p.is_house;

  insert into public.circle_members (profile_id, circle_id)
  select p.id, p_circle from public.profiles p where p.username = any (v_marked)
  on conflict (profile_id) do update set circle_id = excluded.circle_id, marked_at = now()
   where public.circle_members.circle_id <> excluded.circle_id;

  return jsonb_build_object(
    'marked', to_jsonb(v_marked),
    'not_found', to_jsonb(array(select n from unnest(v_names) n where not (n = any (v_marked)) order by n)));
end
$$;
revoke execute on function public.admin_mark_circle(integer, text[]) from public, anon, authenticated;
grant execute on function public.admin_mark_circle(integer, text[]) to authenticated;

-- A member's mark taken off.
create or replace function public.admin_unmark_circle(p_profile_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.is_admin((select auth.uid())) then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  delete from public.circle_members m where m.profile_id = p_profile_id;
end
$$;
revoke execute on function public.admin_unmark_circle(uuid) from public, anon, authenticated;
grant execute on function public.admin_unmark_circle(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. the Launch screen, for admins
-- ---------------------------------------------------------------------------
create or replace function public.admin_launch()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now      timestamptz := now();
  v_excluded uuid[];
  v_out      jsonb;
begin
  if not public.is_admin((select auth.uid())) then
    raise exception 'Admins only' using errcode = '42501';
  end if;

  select coalesce(array_agg(x::uuid), '{}'::uuid[]) into v_excluded
    from public.app_settings a,
         jsonb_array_elements_text(case when jsonb_typeof(a.value) = 'array' then a.value else '[]'::jsonb end) x
   where a.key = 'growth_excluded'
     and x ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  with real as (
    select p.id, p.username, p.full_name, p.avatar_url, p.invite_quota, p.post_count,
           coalesce(p.approved_at, p.created_at) as joined_at
      from public.profiles p
     where p.status = 'approved' and not p.is_house and not (p.id = any (v_excluded))
       and not coalesce(p.invited_by = any (v_excluded), false)
  ),
  taken as (
    select x.invited_by as id, count(*) as used, max(coalesce(x.approved_at, x.created_at)) as last_at
      from public.profiles x where x.invited_by is not null
     group by x.invited_by
  ),
  -- Who has taken up every invitation they were given, the latest to
  -- have done so first: nothing about the member orders the list, not
  -- their followers, follows or posts. Left out: a member whose
  -- allowance an admin last changed by taking it down (an admin may
  -- withdraw the invitations of a link posted where anyone can find it,
  -- house rule II; admin_set_invite_quota notes 'Invitations set to N
  -- (was M).', 0016), so that Give more never quietly hands them back.
  out_of as (
    select r.id, r.username, r.full_name, r.avatar_url, r.invite_quota, t.used, t.last_at
      from real r join taken t on t.id = r.id
     where t.used >= 1 and t.used >= r.invite_quota
       and not coalesce((
         select (m.v[1])::integer < (m.v[2])::integer
           from (select regexp_match(ma.note, '^Invitations set to ([0-9]+) \(was ([0-9]+)\)\.$') as v
                   from public.moderation_actions ma
                  where ma.target_profile_id = r.id and ma.note like 'Invitations set to %'
                  order by ma.created_at desc
                  limit 1) m), false)
  ),
  newcomers as (
    select r.id, r.username, r.full_name, r.avatar_url, r.joined_at,
           (select count(*) from public.follows f
              join public.follows b on b.follower_id = f.followee_id and b.followee_id = r.id and b.status = 'accepted'
                                   and b.created_at between r.joined_at and r.joined_at + interval '7 days'
              join real o on o.id = f.followee_id
             where f.follower_id = r.id and f.status = 'accepted' and f.followee_id <> r.id
               and f.created_at between r.joined_at and r.joined_at + interval '7 days') as mutual,
           (select count(*) from public.posts p
              join public.follows f on f.followee_id = p.author_id and f.follower_id = r.id and f.status = 'accepted'
                                   and f.created_at <= r.joined_at + interval '7 days'
              join real o on o.id = p.author_id
             where p.author_id <> r.id and p.removed_at is null
               and p.created_at <= r.joined_at + interval '7 days') as friends_posts,
           (select count(*) from public.posts p
             where p.author_id = r.id and p.removed_at is null
               and p.created_at between r.joined_at and r.joined_at + interval '7 days') as posts
      from real r
     where r.joined_at > v_now - interval '30 days'
  ),
  waiting as (
    select floor(extract(epoch from (v_now - a.created_at)) / 86400)::integer as days
      from public.applications a where a.status = 'pending'
  )
  select jsonb_build_object(
    'as_of', v_now,
    'founding', jsonb_build_object(
      'limit', public.founding_member_limit(),
      'last_number', (select max(p.member_no) from public.profiles p)),
    'circles', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id,
               'name', c.name,
               'target', c.target,
               'marked', (select count(*) from public.circle_members m join public.profiles p on p.id = m.profile_id
                           where m.circle_id = c.id and p.status = 'approved'),
               'members', coalesce((
                 select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username) order by p.username)
                   from public.circle_members m join public.profiles p on p.id = m.profile_id
                  where m.circle_id = c.id and p.status = 'approved'), '[]'::jsonb))
             order by c.id)
        from public.circles c), '[]'::jsonb),
    'invitations', jsonb_build_object(
      'step', public.default_invite_quota(),
      'out_total', (select count(*) from out_of),
      'out', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', o.id, 'username', o.username, 'full_name', o.full_name, 'avatar_url', o.avatar_url,
                 'invite_quota', o.invite_quota, 'used', o.used)
               order by o.last_at desc, o.username)
          from (select * from out_of order by last_at desc, username limit 200) o), '[]'::jsonb)),
    'applications', (
      select jsonb_build_object(
               'pending', count(*),
               'due', count(*) filter (where w.days between 5 and 6),
               'late', count(*) filter (where w.days >= 7),
               'oldest_days', max(w.days))
        from waiting w),
    'newcomers', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', n.id, 'username', n.username, 'full_name', n.full_name, 'avatar_url', n.avatar_url,
               'joined_at', n.joined_at, 'mutual', n.mutual, 'friends_posts', n.friends_posts, 'posts', n.posts)
             order by n.joined_at desc, n.username)
        from (select * from newcomers order by joined_at desc, username limit 100) n), '[]'::jsonb))
  into v_out;
  return v_out;
end
$$;
revoke execute on function public.admin_launch() from public, anon, authenticated;
grant execute on function public.admin_launch() to authenticated;
