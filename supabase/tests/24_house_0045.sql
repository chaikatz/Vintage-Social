-- 0045 (supabase/migrations/0045_house_accounts_for_their_followers.sql):
-- house accounts, for their followers.
--
-- Run after the house seed (supabase/production/08_house_accounts.sql),
-- over the seeded accounts and two made here: Hal (public) and Hes
-- (private), with a photograph, a comment, a follow between them, era
-- names and a tag. Mo follows no house account; Fay follows Hal; the App
-- Review account (app_review) is in private.house_viewers; Ria asked to
-- follow Hes before this file; Bea has blocked Hal; the founder is the
-- admin. First the file's seven policies are taken away, to show the gap
-- it closes; then the file is applied, and each caller reads every house
-- account's profiles, photographs, comments, follows, era names and tags;
-- then the writes, Explore, the plans, the functions; then the file again
-- over itself, its rollback, and the file once more. Runs in one
-- transaction and rolls back.

begin;

create temp table h45_start as select coalesce(max(seq), 0) as seq from tests.results;

-- A statement as a member: OK and how many rows, NO PRIVILEGE, REFUSED BY
-- POLICY, or the error's own words.
create or replace function tests.h45_as(p_uid uuid, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v text;
  n bigint;
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  begin
    execute p_sql;
    get diagnostics n = row_count;
    v := 'OK:' || n;
  exception
    when insufficient_privilege then
      v := case
        when sqlerrm like 'permission denied%' then 'NO PRIVILEGE'
        when sqlerrm like 'new row violates row-level security policy%' then 'REFUSED BY POLICY'
        else 'DENIED:' || sqlerrm
      end;
    when others then v := 'ERROR:' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

-- What a member reads: the values a query returns, in its order, joined
-- by commas; '-' for none, DENIED if refused.
create or replace function tests.h45_read(p_uid uuid, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v text;
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  begin
    execute 'select coalesce(string_agg(x::text, '',''), ''-'') from (' || p_sql || ') q(x)' into v;
  exception when insufficient_privilege then
    v := 'DENIED';
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

\set mo    '0a450000-0000-4000-8000-0000000000a1'
\set fay   '0a450000-0000-4000-8000-0000000000a2'
\set rev   '0a450000-0000-4000-8000-0000000000a3'
\set ria   '0a450000-0000-4000-8000-0000000000a4'
\set bea   '0a450000-0000-4000-8000-0000000000a5'
\set eli   '0a450000-0000-4000-8000-0000000000a6'
\set hal   '0a450000-0000-4000-8000-0000000000b1'
\set hes   '0a450000-0000-4000-8000-0000000000b2'
\set admin '11111111-1111-1111-1111-111111111111'
\set p_hal '0a451000-0000-4000-8000-000000000001'
\set p_hes '0a451000-0000-4000-8000-000000000002'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'mo',  'mo@house45.test',  '{"username":"h45.mo"}'),
  (:'fay', 'fay@house45.test', '{"username":"h45.fay"}'),
  (:'rev', 'rev@house45.test', '{"username":"app_review"}'),
  (:'ria', 'ria@house45.test', '{"username":"h45.ria"}'),
  (:'bea', 'bea@house45.test', '{"username":"h45.bea"}'),
  (:'eli', 'eli@house45.test', '{"username":"h45.eli"}'),
  (:'hal', 'hal@house45.test', '{"username":"h45.hal"}'),
  (:'hes', 'hes@house45.test', '{"username":"h45.hes"}');
update public.profiles set status = 'approved', approved_at = now()
 where id::text like '0a450000-0000-4000-8000-0000000000__';
update public.profiles set is_house = true where id in (:'hal', :'hes');
update public.profiles set is_private = true where id = :'hes';

insert into public.posts (id, author_id, media_type, media_path, filter_id, caption) values
  (:'p_hal', :'hal', 'photo', 'https://example.test/hal.jpg', 'kodachrome', 'hal'),
  (:'p_hes', :'hes', 'photo', 'https://example.test/hes.jpg', 'kodachrome', 'hes');
insert into public.comments (post_id, author_id, body) values (:'p_hal', :'hal', 'from hal');
insert into public.follows (follower_id, followee_id, status) values
  (:'fay', :'hal', 'accepted'),
  (:'hal', :'hes', 'accepted'),
  (:'ria', :'hes', 'pending'),
  (:'mo', :'fay', 'accepted');
insert into public.era_edits (author_id, titles) values (:'hal', '{"2021": "Hal''s year"}');
insert into public.post_tags (post_id, user_id, tagged_by, status) values (:'p_hal', :'hes', :'hal', 'accepted');
insert into public.blocks (blocker_id, blocked_id) values (:'bea', :'hal');

-- Seventy of Eli's photographs, older than every house photograph, so
-- Explore must pass every house photograph to fill its page.
insert into public.posts (author_id, media_type, media_path, filter_id, caption, created_at)
select :'eli', 'photo', :'eli' || '/' || g || '.jpg', 'kodachrome', 'eli ' || g, timestamptz '2001-01-01' + g * interval '1 minute'
  from generate_series(1, 70) g;
analyze public.posts;
analyze public.follows;
analyze public.profiles;

-- Every house account there is, as the owner knows them.
create temp table h45_house as select id, is_private from public.profiles where is_house;
grant select on h45_house to authenticated;

-- Everything of the house accounts a member reads:
-- profiles:photographs:comments:follows:era names:tags.
create or replace function tests.h45_reach(p_uid uuid)
returns text
language sql
as $fn$
  select tests.h45_read(p_uid,
    'select concat_ws('':'',
       (select count(*) from public.profiles where id in (select id from h45_house)),
       (select count(*) from public.posts where author_id in (select id from h45_house)),
       (select count(*) from public.comments where author_id in (select id from h45_house)),
       (select count(*) from public.follows where follower_id in (select id from h45_house) or followee_id in (select id from h45_house)),
       (select count(*) from public.era_edits where author_id in (select id from h45_house)),
       (select count(*) from public.post_tags where user_id in (select id from h45_house) or tagged_by in (select id from h45_house)))')
$fn$;

create temp table h45_viewers (label text primary key, uid uuid, o int);
insert into h45_viewers values
  ('Mo, who follows none', :'mo', 1), ('Fay, who follows Hal', :'fay', 2), ('app_review', :'rev', 3),
  ('Ria, who asked to follow Hes', :'ria', 4), ('Bea, who blocked Hal', :'bea', 5), ('the admin', :'admin', 6);
create temp table h45_reads (run text, viewer text, reach text, primary key (run, viewer));

-- ---------------------------------------------------------------------------
-- 1. the gap: without the policies, and with the file
-- ---------------------------------------------------------------------------
drop policy "posts: house accounts to their followers" on public.posts;
drop policy "comments: house accounts to their followers" on public.comments;
drop policy "follows: house accounts to their followers" on public.follows;
drop policy "follows: no house account you cannot see" on public.follows;
drop policy "era_edits: house accounts to their followers" on public.era_edits;
drop policy "post_tags: house accounts to their followers" on public.post_tags;
drop policy "profiles: house accounts to their followers" on public.profiles;
insert into h45_reads select 'before', label, tests.h45_reach(uid) from h45_viewers;

\o /dev/null
\ir ../migrations/0045_house_accounts_for_their_followers.sql
\o
insert into h45_reads select 'after', label, tests.h45_reach(uid) from h45_viewers;

insert into tests.results (name, expected, actual) values
  ('without it, a member who follows none read every kind of house row', 'true',
   (select bool_and(n::int > 0)::text from h45_reads, unnest(string_to_array(reach, ':')) n
     where run = 'before' and viewer = 'Mo, who follows none')),
  ('with it, a member who follows none reads no house profile, photograph, comment, follow, era name or tag', '0:0:0:0:0:0',
   (select reach from h45_reads where run = 'after' and viewer = 'Mo, who follows none')),
  ('a follower reads that account: its profile, photograph, comment, her own follow and its era names; not its tag of a private one', '1:1:1:1:1:0',
   (select reach from h45_reads where run = 'after' and viewer = 'Fay, who follows Hal')),
  ('app_review reads every house row it read before', 'true',
   ((select reach from h45_reads where run = 'after' and viewer = 'app_review')
     = (select reach from h45_reads where run = 'before' and viewer = 'app_review'))::text),
  ('and what any member read before', 'true',
   ((select reach from h45_reads where run = 'after' and viewer = 'app_review')
     = (select reach from h45_reads where run = 'before' and viewer = 'Mo, who follows none'))::text),
  ('the admin reads every house row, as before', 'true',
   ((select reach from h45_reads where run = 'after' and viewer = 'the admin')
     = (select reach from h45_reads where run = 'before' and viewer = 'the admin'))::text),
  ('and every house profile there is', 'true',
   (split_part((select reach from h45_reads where run = 'after' and viewer = 'the admin'), ':', 1)
     = (select count(*)::text from h45_house))::text),
  ('a request to a private house account stays its requester''s to read, and nothing else of it', '0:0:0:1:0:0',
   (select reach from h45_reads where run = 'after' and viewer = 'Ria, who asked to follow Hes')),
  ('and it reads as a request', 'pending',
   tests.h45_read(:'ria', format('select status from public.follows where follower_id = %L and followee_id = %L', :'ria', :'hes'))),
  ('a blocked house account''s profile stays readable to the blocker, to unblock; nothing else of it', '1:0:0:0:0:0',
   (select reach from h45_reads where run = 'after' and viewer = 'Bea, who blocked Hal')),
  ('which is Hal''s, as Blocked members reads it', 'h45.hal',
   tests.h45_read(:'bea', format('select p.username from public.blocks b join public.profiles p on p.id = b.blocked_id where b.blocker_id = %L', :'bea'))),
  ('nobody reads a house row they could not read before', '<none>',
   coalesce((select string_agg(a.viewer, ', ') from h45_reads a join h45_reads b on b.viewer = a.viewer and b.run = 'before'
              where a.run = 'after' and exists (
                select 1 from unnest(string_to_array(a.reach, ':')) with ordinality x(n, i)
                  join unnest(string_to_array(b.reach, ':')) with ordinality y(n, i) on y.i = x.i
                 where x.n::int > y.n::int)), '<none>'));

-- The private house accounts' photographs stay hidden from everyone but
-- the admins and their followers (Hal follows Hes; nobody signs in as Hal).
insert into tests.results (name, expected, actual) values
  ('private house photographs: none for app_review, a follower of another, or Mo', '0,0,0',
   tests.h45_read(:'rev', 'select count(*) from public.posts where author_id in (select id from h45_house where is_private)') || ',' ||
   tests.h45_read(:'fay', 'select count(*) from public.posts where author_id in (select id from h45_house where is_private)') || ',' ||
   tests.h45_read(:'mo',  'select count(*) from public.posts where author_id in (select id from h45_house where is_private)')),
  ('the admin reads them all', 'true',
   (tests.h45_read(:'admin', 'select count(*) from public.posts where author_id in (select id from h45_house where is_private)')
     = (select count(*)::text from public.posts where author_id in (select id from h45_house where is_private)))::text),
  ('app_review is in house_viewers', '1',
   (select count(*)::text from private.house_viewers where user_id = :'rev'));

-- ---------------------------------------------------------------------------
-- 2. following
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('following a house account one cannot see is refused', 'REFUSED BY POLICY,REFUSED BY POLICY',
   tests.h45_as(:'mo', format('insert into public.follows (follower_id, followee_id) values (%L, %L)', :'mo', :'hal')) || ',' ||
   tests.h45_as(:'fay', format('insert into public.follows (follower_id, followee_id) values (%L, %L)', :'fay', :'hes'))),
  ('following a member is as before', 'OK:1',
   tests.h45_as(:'mo', format('insert into public.follows (follower_id, followee_id) values (%L, %L)', :'mo', :'eli'))),
  ('app_review may follow any house account, and asks a private one', 'OK:1,pending',
   tests.h45_as(:'rev', format('insert into public.follows (follower_id, followee_id) values (%L, %L)', :'rev', :'hes')) || ',' ||
   tests.h45_read(:'rev', format('select status from public.follows where follower_id = %L and followee_id = %L', :'rev', :'hes')));

-- ---------------------------------------------------------------------------
-- 3. Explore still fills its page
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('Explore, for a member who follows none, still returns its 60, none of them a house account''s', '60,0',
   tests.h45_read(:'mo', format(
     'select count(*) || '','' || count(*) filter (where author_id in (select id from h45_house))
        from (select p.* from public.posts p where p.removed_at is null and p.author_id <> %L
               order by p.created_at desc limit 60) e', :'mo')));

-- ---------------------------------------------------------------------------
-- 4. the plans: the hidden accounts read once a statement, no whole follows
-- ---------------------------------------------------------------------------
create or replace function tests.h45_plan(p_uid uuid, p_sql text)
returns json
language plpgsql
as $fn$
declare
  v_plan json;
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'explain (analyze, verbose, timing off, format json) ' || p_sql into v_plan;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v_plan;
end
$fn$;

create or replace function tests.h45_seq_scans(p_plan json)
returns text
language sql
as $fn$
  with recursive n(j) as (
    select p_plan -> 0 -> 'Plan'
    union all
    select c from n, json_array_elements(coalesce(n.j -> 'Plans', '[]'::json)) c
  )
  select coalesce(string_agg(distinct j ->> 'Relation Name', ',' order by j ->> 'Relation Name'), '<none>')
    from n where j ->> 'Node Type' = 'Seq Scan' and j ->> 'Relation Name' = 'follows'
$fn$;

-- Where the plan calls private.house_hidden_from_me(): 'InitPlan' when
-- some InitPlan calls it (verbose prints its Output), and how many other
-- nodes name it. A call written without its (select ...) is printed by
-- name in a scan's Filter and runs once a row; 0023's own policies give
-- every one of these plans InitPlans of their own, so the word InitPlan
-- alone proves nothing about this file.
create or replace function tests.h45_house_reads(p_plan json)
returns text
language sql
as $fn$
  with recursive n(j) as (
    select p_plan -> 0 -> 'Plan'
    union all
    select c from n, json_array_elements(coalesce(n.j -> 'Plans', '[]'::json)) c
  ), named as (
    select j ->> 'Parent Relationship' as rel from n
     where (j::jsonb - 'Plans')::text ~ 'house_hidden_from_me'
  )
  select case when exists (select 1 from named where rel = 'InitPlan') then 'InitPlan' else '<none>' end
         || ',' || (select count(*) from named where rel is distinct from 'InitPlan')::text || ' per row'
$fn$;

create temp table h45_plans (label text primary key, plan json);
insert into h45_plans values
  ('Explore', tests.h45_plan(:'mo', format(
     'select p.* from public.posts p where p.removed_at is null and p.author_id <> %L order by p.created_at desc limit 60', :'mo'))),
  ('a member''s followers', tests.h45_plan(:'mo', format(
     'select f.created_at, p.* from public.follows f join public.profiles p on p.id = f.follower_id
       where f.followee_id = %L and f.status = ''accepted'' order by f.created_at desc limit 1000', :'fay'))),
  ('who I follow', tests.h45_plan(:'fay', format(
     'select followee_id from public.follows where follower_id = %L and status = ''accepted''', :'fay'))),
  ('a photograph''s comments', tests.h45_plan(:'fay', format(
     'select * from public.comments where post_id = %L and removed_at is null order by created_at', :'p_hal')));

insert into tests.results (name, expected, actual)
select 'plan: ' || label || ' reads the hidden house accounts once (an InitPlan), never row by row', 'InitPlan,0 per row',
       tests.h45_house_reads(plan)
  from h45_plans order by label;
insert into tests.results (name, expected, actual)
select 'plan: ' || label || ' reads no whole table of follows', '<none>', tests.h45_seq_scans(plan)
  from h45_plans order by label;

-- ---------------------------------------------------------------------------
-- 5. the functions and the table
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('both helpers live in private, run as their owner with an empty search_path, members only', '2',
   (select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private' and p.proname in ('house_hidden_from_me', 'house_hidden')
       and p.prosecdef and p.proconfig = array['search_path=""']
       and has_function_privilege('authenticated', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute')
       and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0))),
  ('house_viewers: nobody but its owner may read it', 'false,false,true',
   has_table_privilege('authenticated', 'private.house_viewers', 'select')::text || ',' ||
   has_table_privilege('anon', 'private.house_viewers', 'select')::text || ',' ||
   (select relrowsecurity::text from pg_class where oid = 'private.house_viewers'::regclass)),
  ('the seven policies, restrictive, each with its command', 'comments:SELECT,era_edits:SELECT,follows:INSERT,follows:SELECT,post_tags:SELECT,posts:SELECT,profiles:SELECT',
   (select string_agg(tablename || ':' || cmd, ',' order by tablename, cmd) from pg_policies
     where schemaname = 'public' and permissive = 'RESTRICTIVE' and roles = '{public}'
       and policyname in ('posts: house accounts to their followers', 'comments: house accounts to their followers',
         'follows: house accounts to their followers', 'follows: no house account you cannot see',
         'era_edits: house accounts to their followers', 'post_tags: house accounts to their followers',
         'profiles: house accounts to their followers')));

-- ---------------------------------------------------------------------------
-- 6. again over itself, its rollback, and once more
-- ---------------------------------------------------------------------------
\o /dev/null
\ir ../migrations/0045_house_accounts_for_their_followers.sql
\o
insert into h45_reads select 'again', label, tests.h45_reach(uid) from h45_viewers;
insert into tests.results (name, expected, actual) values
  ('applied again over itself: every caller reads the same, and app_review is listed once', '<none>,1',
   coalesce((select string_agg(a.viewer, ',') from h45_reads a join h45_reads g on g.viewer = a.viewer and g.run = 'again'
              where a.run = 'after' and a.reach is distinct from g.reach
                and a.viewer not in ('Mo, who follows none', 'app_review')), '<none>') || ',' ||
   (select count(*)::text from private.house_viewers where user_id = :'rev'));

-- The header's rollback.
drop policy if exists "posts: house accounts to their followers" on public.posts;
drop policy if exists "comments: house accounts to their followers" on public.comments;
drop policy if exists "follows: house accounts to their followers" on public.follows;
drop policy if exists "follows: no house account you cannot see" on public.follows;
drop policy if exists "era_edits: house accounts to their followers" on public.era_edits;
drop policy if exists "post_tags: house accounts to their followers" on public.post_tags;
drop policy if exists "profiles: house accounts to their followers" on public.profiles;
drop function if exists private.house_hidden_from_me();
drop function if exists private.house_hidden(uuid);
drop table if exists private.house_viewers;
insert into tests.results (name, expected, actual) values
  ('its rollback opens the gap again: Mo reads Hal''s photograph', 'hal',
   tests.h45_read(:'mo', format('select caption from public.posts where id = %L', :'p_hal')));

\o /dev/null
\ir ../migrations/0045_house_accounts_for_their_followers.sql
\o
insert into h45_reads select 'once more', label, tests.h45_reach(uid) from h45_viewers;
insert into tests.results (name, expected, actual) values
  ('and the file closes it again, app_review back in house_viewers', '-,0:0:0:0:0:0,1',
   tests.h45_read(:'mo', format('select caption from public.posts where id = %L', :'p_hal')) || ',' ||
   (select reach from h45_reads where run = 'once more' and viewer = 'Mo, who follows none') || ',' ||
   (select count(*)::text from private.house_viewers where user_id = :'rev'));

-- Last: a follower who lets go sees none of it, and cannot follow it again.
insert into tests.results (name, expected, actual) values
  ('Fay unfollows Hal; then she reads none of the house accounts, and may not follow Hal again', 'OK:1,0:0:0:0:0:0,REFUSED BY POLICY',
   tests.h45_as(:'fay', format('delete from public.follows where follower_id = %L and followee_id = %L', :'fay', :'hal')) || ',' ||
   tests.h45_reach(:'fay') || ',' ||
   tests.h45_as(:'fay', format('insert into public.follows (follower_id, followee_id) values (%L, %L)', :'fay', :'hal')));

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, h45_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, h45_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0045 house account checks FAILED', v_failed;
  end if;
  raise notice '0045 house account checks passed';
end
$verdict$;

rollback;
