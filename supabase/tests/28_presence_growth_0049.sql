-- 0049 (supabase/migrations/0049_presence_and_growth.sql): presence and
-- growth.
--
-- A member's opening days (note_presence), then the admins' counts
-- (admin_growth) over a club made here, with every member who was here
-- before listed in growth_excluded so the counts are this file's alone:
-- Jay joined 29 days ago and invited Ana, Ben and Cal (20 days ago) and
-- Zed (2 days ago); Dee, Eve and Fay came through applications; Gil and
-- Jay came some other way, and Cy 80 days ago. Ana to Gil follow each
-- other and posted three photographs in their first week; Ana to Fay
-- opened the app on three days of it, Gil on two. A house account and an
-- excluded member open the app too, and are never counted, nor is Qui,
-- whom the excluded member invited. The file is
-- applied once at the start, again over itself, and a third time after
-- its rollback. Runs in one transaction and rolls back.

begin;

create temp table g49_start as select coalesce(max(seq), 0) as seq from tests.results;

\o /dev/null
\ir ../migrations/0049_presence_and_growth.sql
\o

-- A statement as a member (null: a signed-out visitor; the empty uuid: a
-- request with the member's role but no member): OK and how many rows,
-- NO PRIVILEGE, or the error's code and words.
create or replace function tests.g49_as(p_uid uuid, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v text;
  n bigint;
begin
  if p_uid is null then
    execute 'set local role anon';
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  elsif p_uid = '00000000-0000-0000-0000-000000000000' then
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
  else
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  end if;
  begin
    execute p_sql;
    get diagnostics n = row_count;
    v := 'OK:' || n;
  exception
    when insufficient_privilege then
      v := case when sqlerrm like 'permission denied%' then 'NO PRIVILEGE' else 'ERROR:' || sqlstate || ':' || sqlerrm end;
    when others then v := 'ERROR:' || sqlstate || ':' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

-- The admins' counts, as an admin asks for them.
create or replace function tests.g49_growth(p_uid uuid)
returns jsonb
language plpgsql
as $fn$
declare
  v jsonb;
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  v := public.admin_growth();
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

-- What is stored, as the owner, when it is asked.
create or replace function tests.g49_now(p_sql text)
returns text
language plpgsql
as $fn$
declare
  v text;
begin
  execute 'select coalesce(string_agg(x::text, '',''), ''-'') from (' || p_sql || ') q(x)' into v;
  return v;
end
$fn$;

\set admin '11111111-1111-1111-1111-111111111111'
\set jay '0a490000-0000-4000-8000-0000000000a0'
\set ana '0a490000-0000-4000-8000-0000000000a1'
\set ben '0a490000-0000-4000-8000-0000000000a2'
\set cal '0a490000-0000-4000-8000-0000000000a3'
\set dee '0a490000-0000-4000-8000-0000000000a4'
\set eve '0a490000-0000-4000-8000-0000000000a5'
\set fay '0a490000-0000-4000-8000-0000000000a6'
\set gil '0a490000-0000-4000-8000-0000000000a7'
\set cy  '0a490000-0000-4000-8000-0000000000a8'
\set zed '0a490000-0000-4000-8000-0000000000a9'
\set hou '0a490000-0000-4000-8000-0000000000b1'
\set xen '0a490000-0000-4000-8000-0000000000b2'
\set pip '0a490000-0000-4000-8000-0000000000b3'
\set wes '0a490000-0000-4000-8000-0000000000b4'
\set rod '0a490000-0000-4000-8000-0000000000b5'
\set qui '0a490000-0000-4000-8000-0000000000b6'

-- Everyone already here is left out, so the counts are this file's.
delete from public.applications;
delete from public.member_days;
update public.app_settings set value = coalesce((select jsonb_agg(id) from public.profiles where status = 'approved' and not is_house), '[]'::jsonb)
 where key = 'growth_excluded';

insert into auth.users (id, email, raw_user_meta_data)
select ('0a490000-0000-4000-8000-0000000000' || s)::uuid, 'g49.' || n || '@growth49.test', jsonb_build_object('username', 'g49.' || n)
  from (values ('a0', 'jay'), ('a1', 'ana'), ('a2', 'ben'), ('a3', 'cal'), ('a4', 'dee'), ('a5', 'eve'), ('a6', 'fay'),
               ('a7', 'gil'), ('a8', 'cy'), ('a9', 'zed'), ('b1', 'house'), ('b2', 'xen'), ('b3', 'pip'), ('b4', 'wes'), ('b5', 'rod'),
               ('b6', 'qui')) v(s, n);
update public.profiles set status = 'approved', invite_quota = 5, approved_at = now() - interval '20 days'
 where id in (:'ana', :'ben', :'cal', :'dee', :'eve', :'fay', :'gil', :'hou', :'xen');
update public.profiles set status = 'approved', invite_quota = 5, approved_at = now() - interval '29 days' where id = :'jay';
update public.profiles set status = 'approved', invite_quota = 5, approved_at = now() - interval '80 days' where id = :'cy';
update public.profiles set status = 'approved', invite_quota = 5, approved_at = now() - interval '2 days' where id = :'zed';
update public.profiles set invited_by = :'jay' where id in (:'ana', :'ben', :'cal', :'zed');
update public.profiles set is_house = true where id = :'hou';
update public.profiles set status = 'waitlisted' where id = :'wes';
update public.profiles set status = 'rejected' where id = :'rod';
update public.app_settings set value = value || jsonb_build_array(:'xen') where key = 'growth_excluded';
-- Qui joined on Xen's invitation, as App Review's test account joins on
-- the review account's: left out with the one who invited them.
update public.profiles set status = 'approved', invite_quota = 5, approved_at = now() - interval '20 days', invited_by = :'xen' where id = :'qui';

insert into public.applications (user_id, full_name, desired_username, reason, status, created_at, decided_at) values
  (:'dee', 'Dee', 'g49.dee', 'Photographs', 'approved', now() - interval '24 days', now() - interval '20 days'),
  (:'eve', 'Eve', 'g49.eve', 'Photographs', 'approved', now() - interval '24 days', now() - interval '20 days'),
  (:'fay', 'Fay', 'g49.fay', 'Photographs', 'approved', now() - interval '24 days', now() - interval '20 days'),
  (:'pip', 'Pip', 'g49.pip', 'Photographs', 'pending', now() - interval '1 day', null),
  (:'wes', 'Wes', 'g49.wes', 'Photographs', 'waitlisted', now() - interval '7 days', now() - interval '5 days'),
  (:'rod', 'Rod', 'g49.rod', 'Photographs', 'rejected', now() - interval '14 days', now() - interval '10 days'),
  -- A decision older than 90 days is not in the median.
  (:'cy', 'Cy', 'g49.cy', 'Photographs', 'rejected', now() - interval '130 days', now() - interval '100 days');
insert into public.invite_links (owner_id, slug) values (:'jay', 'g49-jay'), (:'ana', 'g49-ana');

-- Ana to Gil follow each other, in their first week.
insert into public.follows (follower_id, followee_id, status, created_at)
select a, b, 'accepted', now() - interval '19 days'
  from unnest(array[:'ana', :'ben', :'cal', :'dee', :'eve', :'fay', :'gil']::uuid[]) a,
       unnest(array[:'ana', :'ben', :'cal', :'dee', :'eve', :'fay', :'gil']::uuid[]) b
 where a <> b;
-- Three photographs each in that week; Ana to Eve post again today.
insert into public.posts (author_id, media_type, media_path, filter_id, caption, created_at)
select a, 'photo', a::text || '/' || g || '.jpg', 'kodachrome', 'first week', now() - interval '19 days'
  from unnest(array[:'ana', :'ben', :'cal', :'dee', :'eve', :'fay', :'gil']::uuid[]) a, generate_series(1, 3) g;
insert into public.posts (author_id, media_type, media_path, filter_id, caption)
select a, 'photo', a::text || '/today.jpg', 'kodachrome', 'today'
  from unnest(array[:'ana', :'ben', :'cal', :'dee', :'eve']::uuid[]) a;

create temp table g49_real (id uuid primary key);
insert into g49_real values (:'jay'), (:'ana'), (:'ben'), (:'cal'), (:'dee'), (:'eve'), (:'fay'), (:'gil'), (:'cy'), (:'zed');

-- ---------------------------------------------------------------------------
-- 1. presence
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('a member is noted', 'OK:1', tests.g49_as(:'xen', 'select public.note_presence()'));
insert into tests.results (name, expected, actual) values
  ('and again the same day: still one row, today''s (UTC)', 'OK:1,1,true',
   tests.g49_as(:'xen', 'select public.note_presence()') || ',' ||
   tests.g49_now(format('select count(*) from public.member_days where user_id = %L', :'xen')) || ',' ||
   tests.g49_now(format('select day = (now() at time zone ''utc'')::date from public.member_days where user_id = %L', :'xen'))),
  ('an applicant is not noted, and is not told so', 'OK:1,0',
   tests.g49_as(:'pip', 'select public.note_presence()') || ',' ||
   tests.g49_now(format('select count(*) from public.member_days where user_id = %L', :'pip'))),
  ('a signed-out visitor may not call it; a request with no member is refused as signed out', 'NO PRIVILEGE,ERROR:42501:Not signed in',
   tests.g49_as(null, 'select public.note_presence()') || ',' ||
   tests.g49_as('00000000-0000-0000-0000-000000000000', 'select public.note_presence()')),
  ('members cannot read member_days, nor write it but through the function', 'NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE',
   tests.g49_as(:'xen', 'select * from public.member_days') || ',' ||
   tests.g49_as(:'admin', 'select * from public.member_days') || ',' ||
   tests.g49_as(:'xen', format('insert into public.member_days (user_id, day) values (%L, current_date - 1)', :'xen')) || ',' ||
   tests.g49_as(null, 'select * from public.member_days'));

-- ---------------------------------------------------------------------------
-- 2. admin_growth: admins only
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('a member is told: admins only', 'ERROR:42501:Admins only', tests.g49_as(:'ana', 'select public.admin_growth()')),
  ('a signed-out visitor may not call it', 'NO PRIVILEGE', tests.g49_as(null, 'select public.admin_growth()'));

-- ---------------------------------------------------------------------------
-- 3. before any opening day is counted, and before presence_since
-- ---------------------------------------------------------------------------
create temp table g49_runs (label text primary key, g jsonb);
insert into g49_runs values ('before', tests.g49_growth(:'admin'));
insert into tests.results (name, expected, actual) values
  ('every key of Growth, and no other', 'activation,actives,applications,as_of,invitations,joins_by_route,members,posting,presence_since',
   (select string_agg(k, ',' order by k collate "C") from g49_runs, jsonb_object_keys(g) k where label = 'before')),
  ('activation is null while presence_since is', 'null,null',
   (select jsonb_typeof(g->'activation') || ',' || jsonb_typeof(g->'presence_since') from g49_runs where label = 'before')),
  ('no opening days counted (only Xen''s, who is left out): every count drawn from them withheld, zero included',
   '{"day": null, "week": null, "month": null}|{"week_share": null, "month_share": null, "week_posted": null, "month_posted": null, "week_actives": null, "month_actives": null}|8|true',
   (select ((g->'actives') - 'weekly')::text || '|' || (g->'posting')::text || '|' || jsonb_array_length(g->'actives'->'weekly')::text || '|'
           || (select bool_and(w->'actives' = 'null'::jsonb)::text from jsonb_array_elements(g->'actives'->'weekly') w)
      from g49_runs where label = 'before'));

-- ---------------------------------------------------------------------------
-- 4. the opening days, presence_since, and every count exact
-- ---------------------------------------------------------------------------
insert into public.member_days (user_id, day)
select a, (now() at time zone 'utc')::date - d
  from unnest(array[:'ana', :'ben', :'cal', :'dee', :'eve', :'fay']::uuid[]) a, unnest(array[19, 18, 17]) d
union all
select :'gil'::uuid, (now() at time zone 'utc')::date - d from unnest(array[19, 18]) d
union all
select a, (now() at time zone 'utc')::date from unnest(array[:'ana', :'ben', :'cal', :'dee', :'hou']::uuid[]) a
union all
select a, (now() at time zone 'utc')::date - 3 from unnest(array[:'eve', :'fay', :'zed']::uuid[]) a;
update public.app_settings set value = to_jsonb(now() - interval '60 days') where key = 'presence_since';
insert into g49_runs values ('after', tests.g49_growth(:'admin'));

insert into tests.results (name, expected, actual) values
  ('the counts, exact: house and excluded left out, below five withheld', 'true',
   (select case when x = e then 'true' else x::text end
      from (select (g - 'as_of' - 'presence_since') #- '{actives,weekly}' as x from g49_runs where label = 'after') a,
           (select '{
      "members": {"total": 10, "joined_7d": 1, "joined_30d": 9},
      "joins_by_route": {"invitation": {"d7": 1, "d30": 4, "all": 4},
                         "application": {"d7": 0, "d30": 3, "all": 3},
                         "other": {"d7": 0, "d30": 2, "all": 3}},
      "applications": {"pending": 1, "waitlisted": 1, "rejected": 2, "median_days_to_decision": 4.0},
      "invitations": {"members_with_link": 2, "members_who_invited": 1, "allowance_left": 46,
                      "within_14d": {"cohort": 9, "redeemed": 3, "per_new_member": 0.33},
                      "top_inviters_30d": [{"username": "g49.jay", "joined": 4}]},
      "activation": {"cohort": 8, "activated": 6, "rate": 0.75, "mutual_5": 7, "posts_3": 7, "days_3": 6},
      "actives": {"day": null, "week": 7, "month": 8},
      "posting": {"week_actives": 7, "week_posted": 5, "week_share": 0.71,
                  "month_actives": 8, "month_posted": 7, "month_share": 0.88}
    }'::jsonb as e) b)),
  ('presence_since is the setting, as_of is now', 'true,true',
   (select ((g->>'presence_since')::timestamptz = now() - interval '60 days')::text || ',' || ((g->>'as_of')::timestamptz = now())::text
      from g49_runs where label = 'after')),
  ('eight Monday weeks, oldest first, the last this week', '8,true,true',
   (select jsonb_array_length(g->'actives'->'weekly')::text || ',' ||
           ((g->'actives'->'weekly'->7->>'week_start')::date = date_trunc('week', (now() at time zone 'utc')::date::timestamp)::date)::text || ',' ||
           (select bool_and(extract(isodow from (w->>'week_start')::date) = 1) from jsonb_array_elements(g->'actives'->'weekly') w)::text
      from g49_runs where label = 'after')),
  ('each week''s actives, counted again here, withheld below five', 'true',
   ((select g->'actives'->'weekly' from g49_runs where label = 'after') = (
      select jsonb_agg(jsonb_build_object('week_start', w.ws, 'actives', case when c.n >= 5 then c.n end) order by w.ws)
        from (select date_trunc('week', (now() at time zone 'utc')::date::timestamp)::date - 7 * k as ws from generate_series(7, 0, -1) k) w
        cross join lateral (select count(distinct d.user_id) as n from public.member_days d
                             where d.user_id in (select id from g49_real) and d.day >= w.ws and d.day < w.ws + 7) c))::text);

-- Below five: a fifth member today makes the day's count; Xen, left out, did not.
insert into public.member_days (user_id, day) values (:'eve', (now() at time zone 'utc')::date);
insert into tests.results (name, expected, actual) values
  ('four real members today were withheld; five are counted', 'null,5',
   (select coalesce(g->'actives'->>'day', 'null') from g49_runs where label = 'after') || ',' ||
   (tests.g49_growth(:'admin')->'actives'->>'day'));

-- ---------------------------------------------------------------------------
-- 5. the functions and the table
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('both functions run as their owner with an empty search_path; members may call them, visitors not', '2',
   (select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('note_presence', 'admin_growth')
       and p.prosecdef and p.proconfig = array['search_path=""']
       and has_function_privilege('authenticated', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute'))),
  ('member_days: row-level security on, no policies, a row goes with its account', 'true,0,c',
   (select relrowsecurity::text from pg_class where oid = 'public.member_days'::regclass) || ',' ||
   (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'member_days') || ',' ||
   (select confdeltype::text from pg_constraint where conrelid = 'public.member_days'::regclass and contype = 'f'));

-- ---------------------------------------------------------------------------
-- 6. again over itself, its rollback, and once more
-- ---------------------------------------------------------------------------
\o /dev/null
\ir ../migrations/0049_presence_and_growth.sql
\o
insert into tests.results (name, expected, actual) values
  ('applied again over itself: the settings and the days are kept', 'true,true',
   ((select value from public.app_settings where key = 'presence_since') = to_jsonb(now() - interval '60 days'))::text || ',' ||
   ((select count(*) from public.member_days) > 0)::text);

\o /dev/null
select cron.unschedule(jobid) from cron.job where jobname = 'vintage-member-days-purge';
select cron.unschedule(jobid) from cron.job where jobname = 'vintage-member-days-purge';
\o
drop function if exists public.note_presence();
drop function if exists public.admin_growth();
drop table if exists public.member_days;
delete from public.app_settings where key in ('presence_since', 'growth_excluded');
insert into tests.results (name, expected, actual) values
  ('after its rollback, its job unscheduled twice as the header writes it, the app finds no function and no table, and no job is left', 'ERROR:42883,ERROR:42883,false,0',
   split_part(tests.g49_as(:'ana', 'select public.note_presence()'), ':', 1) || ':' || split_part(tests.g49_as(:'ana', 'select public.note_presence()'), ':', 2) || ',' ||
   split_part(tests.g49_as(:'admin', 'select public.admin_growth()'), ':', 1) || ':' || split_part(tests.g49_as(:'admin', 'select public.admin_growth()'), ':', 2) || ',' ||
   (to_regclass('public.member_days') is not null)::text || ',' ||
   (select count(*)::text from cron.job where jobname = 'vintage-member-days-purge'));

\o /dev/null
\ir ../migrations/0049_presence_and_growth.sql
\o
insert into tests.results (name, expected, actual) values
  ('and the file puts it back, presence_since null again', 'OK:1,null',
   tests.g49_as(:'ana', 'select public.note_presence()') || ',' ||
   jsonb_typeof((select value from public.app_settings where key = 'presence_since')));

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, g49_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, g49_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0049 presence and growth checks FAILED', v_failed;
  end if;
  raise notice '0049 presence and growth checks passed';
end
$verdict$;

rollback;
