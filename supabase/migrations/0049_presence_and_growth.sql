-- VINTAGE · 0049 · presence and growth
--
-- What. Two things, for the admins' Growth screen (app 1.2):
--   * public.note_presence(): the app says, once a day it is opened, that
--     the member opened it. One row a member a UTC day in
--     public.member_days, and nothing else: no time, no device, no place.
--     Applicants and suspended accounts are not noted. Rows go after 366
--     days (a daily job).
--   * public.admin_growth(): the club's growth as one JSON object, for
--     admins only (the shape of Growth in src/api/growth.ts): members and
--     how they joined, applications, invitations and how far they reach,
--     how many new members settle in (activation), who is active, and who
--     posts.
--
-- Why. The owner asked to see whether the club grows and whether new
-- members stay; nothing measured either.
--
-- Withheld below five. Every count drawn from the opening days
-- (member_days) is given only when it is five or more, and is null
-- otherwise, zero included: actives (a day, a week, a month, each of the
-- last eight weeks), the activated and the three-days counts, and every
-- posting count. A rate or share is null when either of its parts is.
-- Counts from follows, photographs, profiles, applications and
-- invitations are given whole: admins already see those records one by
-- one.
--
-- Who is counted: approved members who are not house accounts, are not
-- listed in app_settings('growth_excluded') (the App Review account,
-- written here if it exists), and were not invited by an account listed
-- there (the accounts App Review makes with its invitation).
--
-- Activation is null until the owner sets app_settings('presence_since')
-- (written here as JSON null) on release day, so no member who joined
-- before 1.2 could note an opening is counted as never opening. The line,
-- as in APP_STORE_LAUNCH.md step 4, "Release 1.2", item 9 (the UTC day):
--   update public.app_settings set value = to_jsonb(((now() at time zone 'utc')::date)::text), updated_at = now() where key = 'presence_since';
-- A member joining from then on is activated when, within seven days of
-- joining, they follow and are followed back by five other members
-- (both follows made in those days), post three photographs (not
-- removed), and open the app on three different days.
--
-- Security. Both functions run as their owner with an empty search_path;
-- members (authenticated) may call them, signed-out visitors not.
-- admin_growth answers anyone but an admin 'Admins only' (42501).
-- member_days: row-level security on, no policies, no privileges for
-- members or visitors; a row goes with its account.
--
-- lock_timeout, as in 0023. No begin or commit of its own. Idempotent:
-- the table and settings if missing, the functions replaced, the job
-- replaced by name.
--
-- Rollback (one run, safe to run again: a job already gone is skipped):
--   select cron.unschedule(jobid) from cron.job where jobname = 'vintage-member-days-purge';
--   drop function if exists public.note_presence();
--   drop function if exists public.admin_growth();
--   drop table if exists public.member_days;
--   delete from public.app_settings where key in ('presence_since', 'growth_excluded');

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. the days
-- ---------------------------------------------------------------------------
create table if not exists public.member_days (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day     date not null,
  primary key (user_id, day)
);
create index if not exists member_days_day_idx on public.member_days (day);

alter table public.member_days enable row level security;
revoke all on public.member_days from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. the settings
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value) values ('presence_since', 'null'::jsonb) on conflict (key) do nothing;
insert into public.app_settings (key, value)
values ('growth_excluded', coalesce((select jsonb_agg(id) from public.profiles where username = 'app_review'), '[]'::jsonb))
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 3. a member opened the app today
-- ---------------------------------------------------------------------------
create or replace function public.note_presence()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if not public.is_active_member(v_me) then return; end if;
  insert into public.member_days (user_id, day) values (v_me, (now() at time zone 'utc')::date)
  on conflict do nothing;
end
$$;
revoke execute on function public.note_presence() from public, anon, authenticated;
grant execute on function public.note_presence() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. the club's growth, for admins
-- ---------------------------------------------------------------------------
create or replace function public.admin_growth()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now      timestamptz := now();
  v_today    date := (now() at time zone 'utc')::date;
  v_excluded uuid[];
  v_since    timestamptz;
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
  select case when jsonb_typeof(a.value) = 'string' then (a.value #>> '{}')::timestamptz end into v_since
    from public.app_settings a where a.key = 'presence_since';

  with real as (
    select p.id, p.username, p.invited_by, p.invite_quota, coalesce(p.approved_at, p.created_at) as joined_at
      from public.profiles p
     where p.status = 'approved' and not p.is_house and not (p.id = any (v_excluded))
       and not coalesce(p.invited_by = any (v_excluded), false)
  ),
  routed as (
    select r.*,
           case when r.invited_by is not null then 'invitation'
                when exists (select 1 from public.applications a where a.user_id = r.id and a.status = 'approved') then 'application'
                else 'other' end as route
      from real r
  ),
  days as (
    select d.user_id, d.day from public.member_days d join real r on r.id = d.user_id
  ),
  cohort14 as (
    select r.id, r.joined_at from real r
     where r.joined_at between v_now - interval '104 days' and v_now - interval '14 days'
  ),
  cohort7 as (
    select r.id, r.joined_at from real r
     where v_since is not null
       and r.joined_at between greatest(v_since, v_now - interval '97 days') and v_now - interval '7 days'
  ),
  settled as (
    select c.id,
           (select count(*) from public.follows f
              join public.follows b on b.follower_id = f.followee_id and b.followee_id = c.id and b.status = 'accepted'
                                   and b.created_at between c.joined_at and c.joined_at + interval '7 days'
              join real o on o.id = f.followee_id
             where f.follower_id = c.id and f.status = 'accepted' and f.followee_id <> c.id
               and f.created_at between c.joined_at and c.joined_at + interval '7 days') >= 5 as mutual,
           (select count(*) from public.posts p
             where p.author_id = c.id and p.removed_at is null
               and p.created_at between c.joined_at and c.joined_at + interval '7 days') >= 3 as posted,
           (select count(distinct d.day) from public.member_days d
             where d.user_id = c.id
               and d.day between (c.joined_at at time zone 'utc')::date
                             and ((c.joined_at + interval '7 days') at time zone 'utc')::date) >= 3 as opened
      from cohort7 c
  ),
  weeks as (
    select (date_trunc('week', v_today::timestamp)::date - 7 * k) as week_start
      from generate_series(7, 0, -1) k
  ),
  active as (
    select
      (select count(distinct d.user_id) from days d where d.day = v_today) as day_n,
      (select count(distinct d.user_id) from days d where d.day > v_today - 7) as week_n,
      (select count(distinct d.user_id) from days d where d.day > v_today - 30) as month_n,
      (select count(distinct d.user_id) from days d
        where d.day > v_today - 7
          and exists (select 1 from public.posts p where p.author_id = d.user_id
                       and p.created_at >= ((v_today - 6)::timestamp at time zone 'utc'))) as week_posted_n,
      (select count(distinct d.user_id) from days d
        where d.day > v_today - 30
          and exists (select 1 from public.posts p where p.author_id = d.user_id
                       and p.created_at >= ((v_today - 29)::timestamp at time zone 'utc'))) as month_posted_n
  ),
  withheld as (
    select case when a.day_n >= 5 then a.day_n end as day_w,
           case when a.week_n >= 5 then a.week_n end as week_w,
           case when a.month_n >= 5 then a.month_n end as month_w,
           case when a.week_posted_n >= 5 then a.week_posted_n end as week_posted_w,
           case when a.month_posted_n >= 5 then a.month_posted_n end as month_posted_w
      from active a
  ),
  activation as (
    select count(*) as cohort_n,
           count(*) filter (where s.mutual and s.posted and s.opened) as activated_n,
           count(*) filter (where s.mutual) as mutual_n,
           count(*) filter (where s.posted) as posts_n,
           count(*) filter (where s.opened) as days_n
      from settled s
  ),
  invitees as (
    select x.id, x.invited_by, x.joined_at from real x where x.invited_by is not null
  )
  select jsonb_build_object(
    'as_of', v_now,
    'presence_since', v_since,
    'members', jsonb_build_object(
      'total', (select count(*) from real),
      'joined_7d', (select count(*) from real where joined_at > v_now - interval '7 days'),
      'joined_30d', (select count(*) from real where joined_at > v_now - interval '30 days')),
    'joins_by_route', (
      select jsonb_object_agg(rt.route, jsonb_build_object(
               'd7', (select count(*) from routed r where r.route = rt.route and r.joined_at > v_now - interval '7 days'),
               'd30', (select count(*) from routed r where r.route = rt.route and r.joined_at > v_now - interval '30 days'),
               'all', (select count(*) from routed r where r.route = rt.route)))
        from (values ('invitation'), ('application'), ('other')) rt(route)),
    'applications', jsonb_build_object(
      'pending', (select count(*) from public.applications a where a.status = 'pending'),
      'waitlisted', (select count(*) from public.applications a where a.status = 'waitlisted'),
      'rejected', (select count(*) from public.applications a where a.status = 'rejected'),
      'median_days_to_decision', (
        select round((percentile_cont(0.5) within group (order by extract(epoch from a.decided_at - a.created_at) / 86400))::numeric, 1)
          from public.applications a
         where a.decided_at is not null and a.decided_at > v_now - interval '90 days'
           and a.status in ('approved', 'waitlisted', 'rejected'))),
    'invitations', jsonb_build_object(
      'members_with_link', (select count(*) from real r where exists (select 1 from public.invite_links l where l.owner_id = r.id)),
      'members_who_invited', (select count(*) from real r where exists (select 1 from public.profiles x where x.invited_by = r.id)),
      'allowance_left', (select coalesce(sum(r.invite_quota), 0) from real r)
                        - (select count(*) from public.profiles x where x.invited_by in (select r.id from real r)),
      'within_14d', (
        select jsonb_build_object(
                 'cohort', c.n,
                 'redeemed', c.redeemed,
                 'per_new_member', case when c.n = 0 then null else round(c.redeemed::numeric / c.n, 2) end)
          from (select (select count(*) from cohort14) as n,
                       (select count(*) from invitees i join cohort14 k on k.id = i.invited_by
                         where i.joined_at <= k.joined_at + interval '14 days') as redeemed) c),
      'top_inviters_30d', coalesce((
        select jsonb_agg(jsonb_build_object('username', t.username, 'joined', t.joined) order by t.joined desc, t.username)
          from (select r.username, count(*) as joined
                  from invitees i join real r on r.id = i.invited_by
                 where i.joined_at > v_now - interval '30 days'
                 group by r.username
                 order by count(*) desc, r.username
                 limit 5) t), '[]'::jsonb)),
    'activation', case when v_since is null then null else (
      select jsonb_build_object(
               'cohort', a.cohort_n,
               'activated', case when a.activated_n >= 5 then a.activated_n end,
               'rate', case when a.activated_n >= 5 and a.cohort_n > 0 then round(a.activated_n::numeric / a.cohort_n, 2) end,
               'mutual_5', a.mutual_n,
               'posts_3', a.posts_n,
               'days_3', case when a.days_n >= 5 then a.days_n end)
        from activation a) end,
    'actives', (
      select jsonb_build_object(
               'day', w.day_w,
               'week', w.week_w,
               'month', w.month_w,
               'weekly', (
                 select jsonb_agg(jsonb_build_object(
                          'week_start', k.week_start,
                          'actives', (select case when count(distinct d.user_id) >= 5 then count(distinct d.user_id) end
                                        from days d where d.day >= k.week_start and d.day < k.week_start + 7))
                        order by k.week_start)
                   from weeks k))
        from withheld w),
    'posting', (
      select jsonb_build_object(
               'week_actives', w.week_w,
               'week_posted', w.week_posted_w,
               'week_share', case when w.week_w is not null and w.week_posted_w is not null then round(w.week_posted_w::numeric / w.week_w, 2) end,
               'month_actives', w.month_w,
               'month_posted', w.month_posted_w,
               'month_share', case when w.month_w is not null and w.month_posted_w is not null then round(w.month_posted_w::numeric / w.month_w, 2) end)
        from withheld w))
  into v_out;
  return v_out;
end
$$;
revoke execute on function public.admin_growth() from public, anon, authenticated;
grant execute on function public.admin_growth() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. a year of days, no more
-- ---------------------------------------------------------------------------
select cron.schedule('vintage-member-days-purge', '41 3 * * *', $$delete from public.member_days where day < (now() at time zone 'utc')::date - 366$$);
