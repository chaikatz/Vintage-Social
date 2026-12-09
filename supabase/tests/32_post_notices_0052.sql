-- 0052 (supabase/migrations/0052_one_notice_of_new_photographs_an_hour.sql):
-- one notice of new photographs an hour.
--
-- Called as push version 6 calls them, as the service role. Three members
-- follow Ana and Ben: Ana's first photograph is told to all three at
-- once; Ben's, seconds later, to nobody, and all three are owed a
-- notice. The job asks the push function nothing until the hour is up,
-- then once; the digest gives each "ben", one member, one photograph.
-- An hour on, Ana's next photograph is told at once again, and her three
-- after it and Cy's film are owed: the digest gives "cy" and "ana", two
-- members, three photographs and a film, and counts none of a house
-- account's, a removed one, one across a block either way, one by a
-- member they do not follow, or one not announced yet. A member owed only
-- a photograph removed since is given nothing, owes nothing, and is told
-- of the next at once. Photographs dated days back (as
-- 19_reviewer_posts.sql dates them) are told as from an hour back, and a
-- combined notice counts none of them. Then who may call what, and the
-- file again over
-- itself, its rollback as its header writes it (twice), and once more.
-- What the database asks of the push function is read from net.http_post,
-- replaced for this transaction by one that writes it down. Everything
-- runs in one transaction, so now() is one instant throughout: an hour
-- passing is a told_at put back. Rolls back.

begin;

create temp table d52_start as select coalesce(max(seq), 0) as seq from tests.results;

create temp table d52_calls (seq serial, body jsonb);
create or replace function net.http_post(
  url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds integer default 5000)
returns bigint
language plpgsql
as $fn$
begin
  insert into pg_temp.d52_calls (body) values (body);
  return 1;
end
$fn$;
insert into public.app_settings (key, value) values
  ('push_hook', '{"url": "https://example.test/functions/v1/push"}')
on conflict (key) do update set value = excluded.value;

\o /dev/null
\ir ../migrations/0052_one_notice_of_new_photographs_an_hour.sql
\o

-- A statement as a member (null: a signed-out visitor; 'service': the
-- service role, as the push function calls): OK and the first column of
-- the first row ('-' for none), NO PRIVILEGE, or the error's words.
create or replace function tests.d52_val(p_uid text, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v text;
begin
  if p_uid is null then
    execute 'set local role anon';
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  elsif p_uid = 'service' then
    execute 'set local role service_role';
    perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  else
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  end if;
  begin
    execute p_sql into v;
    v := 'OK:' || coalesce(nullif(v, ''), '-');
  exception
    when insufficient_privilege then
      v := case when sqlerrm like 'permission denied%' then 'NO PRIVILEGE' else 'ERROR:' || sqlerrm end;
    when others then v := 'ERROR:' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

-- The push function's claim for a photograph: the usernames to tell now.
create or replace function pg_temp.d52_claim(p_post uuid, p_followers uuid[])
returns text
language sql
as $fn$
  select tests.d52_val('service', format(
    'select string_agg(p.username, '','' order by p.username) from unnest(public.post_notice_claim(%L, %L::uuid[])) u(id) join public.profiles p on p.id = u.id',
    p_post, p_followers))
$fn$;

-- The push function's digest: username:names:authors:photographs:films, each due member.
create or replace function pg_temp.d52_digest()
returns text
language sql
as $fn$
  select tests.d52_val('service',
    'select string_agg(p.username || '':'' || d.names::text || '':'' || d.authors || '':'' || d.photographs || '':'' || d.films, '';'' order by p.username)
       from public.post_notice_digest(500) d join public.profiles p on p.id = d.follower_id')
$fn$;

-- A member's row: told so many minutes ago, through so many seconds ago, owed or not.
create or replace function pg_temp.d52_row(p_uid uuid)
returns text
language sql
as $fn$
  select coalesce((select 'told ' || round(extract(epoch from now() - n.told_at) / 60)::text || 'm'
                          || '|through ' || round(extract(epoch from now() - n.told_through))::text || 's'
                          || '|' || case when n.owed_since is null then 'owes nothing' else 'owed' end
                     from private.post_notices n where n.follower_id = p_uid), 'no row')
$fn$;

-- The job, as pg_cron runs it: what it asked the push function for.
create or replace function pg_temp.d52_job()
returns text
language plpgsql
as $fn$
declare
  v text;
begin
  delete from pg_temp.d52_calls;
  execute (select command from cron.job where jobname = 'vintage-post-digest');
  select coalesce(string_agg(body::text, ';' order by seq), '-') into v from pg_temp.d52_calls;
  return v;
end
$fn$;

-- An hour passes, for these members: their last notice put back 61 minutes.
create or replace function pg_temp.d52_hour(p_uids uuid[])
returns void
language sql
as $fn$
  update private.post_notices set told_at = told_at - interval '61 minutes' where follower_id = any (p_uids)
$fn$;

\set admin  '11111111-1111-1111-1111-111111111111'
\set member '22222222-2222-2222-2222-222222222222'
\set ana '0a520000-0000-4000-8000-0000000000a1'
\set ben '0a520000-0000-4000-8000-0000000000a2'
\set cy  '0a520000-0000-4000-8000-0000000000a3'
\set dee '0a520000-0000-4000-8000-0000000000a4'
\set eve '0a520000-0000-4000-8000-0000000000a5'
\set lou '0a520000-0000-4000-8000-0000000000a6'
\set hou '0a520000-0000-4000-8000-0000000000a7'
\set ola '0a520000-0000-4000-8000-0000000000a8'
\set fia '0a520000-0000-4000-8000-0000000000b1'
\set gus '0a520000-0000-4000-8000-0000000000b2'
\set hal '0a520000-0000-4000-8000-0000000000b3'
\set kit '0a520000-0000-4000-8000-0000000000b4'
\set nia '0a520000-0000-4000-8000-0000000000b5'
\set nobody '0a520000-0000-4000-8000-0000000000ff'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'ana', 'ana@no52.test', '{"username":"d52.ana"}'),
  (:'ben', 'ben@no52.test', '{"username":"d52.ben"}'),
  (:'cy',  'cy@no52.test',  '{"username":"d52.cy"}'),
  (:'dee', 'dee@no52.test', '{"username":"d52.dee"}'),
  (:'eve', 'eve@no52.test', '{"username":"d52.eve"}'),
  (:'lou', 'lou@no52.test', '{"username":"d52.lou"}'),
  (:'hou', 'hou@no52.test', '{"username":"d52.hou"}'),
  (:'ola', 'ola@no52.test', '{"username":"d52.ola"}'),
  (:'fia', 'fia@no52.test', '{"username":"d52.fia"}'),
  (:'gus', 'gus@no52.test', '{"username":"d52.gus"}'),
  (:'hal', 'hal@no52.test', '{"username":"d52.hal"}'),
  (:'kit', 'kit@no52.test', '{"username":"d52.kit"}'),
  (:'nia', 'nia@no52.test', '{"username":"d52.nia"}');
update public.profiles set status = 'approved', approved_at = now() - interval '30 days'
 where id in (:'ana', :'ben', :'cy', :'dee', :'eve', :'lou', :'hou', :'ola', :'fia', :'gus', :'hal', :'kit', :'nia');
update public.profiles set is_house = true where id = :'hou';

-- Fia, Gus and Hal follow Ana, Ben and Cy; Fia and Hal the house account;
-- Fia and Gus follow Dee, whom Fia has blocked and who has blocked Gus.
-- Nobody here follows Eve. Kit follows Lou; Nia follows Ola.
insert into public.follows (follower_id, followee_id, status) values
  (:'fia', :'ana', 'accepted'), (:'gus', :'ana', 'accepted'), (:'hal', :'ana', 'accepted'),
  (:'fia', :'ben', 'accepted'), (:'gus', :'ben', 'accepted'), (:'hal', :'ben', 'accepted'),
  (:'fia', :'cy',  'accepted'), (:'gus', :'cy',  'accepted'), (:'hal', :'cy',  'accepted'),
  (:'fia', :'hou', 'accepted'), (:'hal', :'hou', 'accepted'),
  (:'fia', :'dee', 'accepted'), (:'gus', :'dee', 'accepted'),
  (:'kit', :'lou', 'accepted'),
  (:'nia', :'ola', 'accepted');
insert into public.blocks (blocker_id, blocked_id) values (:'fia', :'dee'), (:'dee', :'gus');

-- A photograph by an author, made p_seconds before now, announced (notified_at) or not.
create or replace function pg_temp.d52_post(p_id uuid, p_author uuid, p_seconds integer, p_type text default 'photo', p_announced boolean default true)
returns uuid
language sql
as $fn$
  insert into public.posts (id, author_id, media_type, media_path, filter_id, caption, created_at, notified_at)
  values (p_id, p_author, p_type, p_author::text || '/' || p_id::text || case when p_type = 'video' then '.mov' else '.jpg' end, 'kodachrome', '',
          now() - make_interval(secs => p_seconds),
          case when p_announced then now() - make_interval(secs => p_seconds) end)
  returning id
$fn$;

-- ---------------------------------------------------------------------------
-- 1. the first photograph at once; the next, an hour later, combined
-- ---------------------------------------------------------------------------
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000a1', :'ana', 300) \gset a1_
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000b1', :'ben', 290) \gset b1_
insert into tests.results (name, expected, actual) values
  ('Ana''s first photograph: all three told now, and nobody who is not a member', 'OK:d52.fia,d52.gus,d52.hal',
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000a1', array[:'fia', :'gus', :'hal', :'fia', :'nobody']::uuid[]));
insert into tests.results (name, expected, actual) values
  ('each told now, up to Ana''s photograph, owing nothing; no row for the one who is not a member',
   'told 0m|through 300s|owes nothing;told 0m|through 300s|owes nothing;told 0m|through 300s|owes nothing;no row',
   pg_temp.d52_row(:'fia') || ';' || pg_temp.d52_row(:'gus') || ';' || pg_temp.d52_row(:'hal') || ';' || pg_temp.d52_row(:'nobody'));
insert into tests.results (name, expected, actual) values
  ('Ben''s, ten seconds later: nobody told now', 'OK:-',
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000b1', array[:'fia', :'gus', :'hal']::uuid[]));
insert into tests.results (name, expected, actual) values
  ('all three owed a notice, their last still Ana''s',
   'told 0m|through 300s|owed;told 0m|through 300s|owed;told 0m|through 300s|owed',
   pg_temp.d52_row(:'fia') || ';' || pg_temp.d52_row(:'gus') || ';' || pg_temp.d52_row(:'hal'));
insert into tests.results (name, expected, actual) values
  ('a photograph that is not there, or nobody to ask about: nobody, and nothing written', 'OK:-|OK:-|3',
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000ff', array[:'kit']::uuid[]) || '|' ||
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000a1', array[]::uuid[]) || '|' ||
   (select count(*)::text from private.post_notices));
insert into tests.results (name, expected, actual) values
  ('the job is every ten minutes', 'vintage-post-digest|*/10 * * * *',
   (select jobname || '|' || schedule from cron.job where jobname = 'vintage-post-digest')),
  ('and asks nothing while nobody''s hour is up', '-', pg_temp.d52_job()),
  ('nor does the digest give anything yet', 'OK:-', pg_temp.d52_digest());

select pg_temp.d52_hour(array[:'fia', :'gus', :'hal']::uuid[]);
insert into tests.results (name, expected, actual) values
  ('the hour up: the job asks the push function once, for the combined notices', '{"id": null, "kind": "post_digest"}', pg_temp.d52_job());
insert into tests.results (name, expected, actual) values
  ('the digest: for each, Ben, one member, one photograph, no film',
   'OK:d52.fia:{d52.ben}:1:1:0;d52.gus:{d52.ben}:1:1:0;d52.hal:{d52.ben}:1:1:0', pg_temp.d52_digest());
insert into tests.results (name, expected, actual) values
  ('each told now, up to Ben''s photograph, owing nothing',
   'told 0m|through 290s|owes nothing;told 0m|through 290s|owes nothing;told 0m|through 290s|owes nothing',
   pg_temp.d52_row(:'fia') || ';' || pg_temp.d52_row(:'gus') || ';' || pg_temp.d52_row(:'hal')),
  ('asked again, nothing: each is told once', 'OK:-', pg_temp.d52_digest()),
  ('and the job asks nothing', '-', pg_temp.d52_job());

-- ---------------------------------------------------------------------------
-- 2. an hour on: the first at once again, the rest combined, and what is never counted
-- ---------------------------------------------------------------------------
select pg_temp.d52_hour(array[:'fia', :'gus', :'hal']::uuid[]);
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000a2', :'ana', 200) \gset a2_
insert into tests.results (name, expected, actual) values
  ('an hour after the last notice, Ana''s next photograph: all three told now', 'OK:d52.fia,d52.gus,d52.hal',
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000a2', array[:'fia', :'gus', :'hal']::uuid[]));
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000a3', :'ana', 190) \gset a3_
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000a4', :'ana', 180) \gset a4_
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000a5', :'ana', 170) \gset a5_
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000c1', :'cy', 160, 'video') \gset c1_
insert into tests.results (name, expected, actual) values
  ('her next three, and Cy''s film: nobody told now', 'OK:-,OK:-,OK:-,OK:-',
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000a3', array[:'fia', :'gus', :'hal']::uuid[]) || ',' ||
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000a4', array[:'fia', :'gus', :'hal']::uuid[]) || ',' ||
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000a5', array[:'fia', :'gus', :'hal']::uuid[]) || ',' ||
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000c1', array[:'fia', :'gus', :'hal']::uuid[]));
-- And, within the same hour, what no notice counts: the house account's,
-- one of Ana's the admins removed, Dee's (across a block, either way),
-- Eve's (followed by none of them), and one of Ana's not announced yet.
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000d1', :'hou', 155) \gset h1_
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000a6', :'ana', 150) \gset a6_
update public.posts set removed_at = now() - interval '140 seconds', removed_by = :'admin' where id = '0a521000-0000-4000-8000-0000000000a6';
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000e1', :'dee', 145) \gset e1_
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000e2', :'eve', 140) \gset e2_
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000a7', :'ana', 135, 'photo', false) \gset a7_
-- Nor one made after the digest began (a moment from now, here).
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000a8', :'ana', -300) \gset a8_
select pg_temp.d52_hour(array[:'fia', :'gus', :'hal']::uuid[]);
insert into tests.results (name, expected, actual) values
  ('the hour up: Cy first, the latest to post, then Ana; two members, three photographs and a short film, for each',
   'OK:d52.fia:{d52.cy,d52.ana}:2:3:1;d52.gus:{d52.cy,d52.ana}:2:3:1;d52.hal:{d52.cy,d52.ana}:2:3:1', pg_temp.d52_digest());
insert into tests.results (name, expected, actual) values
  ('each told now, up to Cy''s film, owing nothing',
   'told 0m|through 160s|owes nothing;told 0m|through 160s|owes nothing;told 0m|through 160s|owes nothing',
   pg_temp.d52_row(:'fia') || ';' || pg_temp.d52_row(:'gus') || ';' || pg_temp.d52_row(:'hal'));

-- Three members since: the two latest named (the words say "and others").
select pg_temp.d52_hour(array[:'fia']::uuid[]);
update private.post_notices set owed_since = now() where follower_id = :'fia';
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000a9', :'ana', 120) \gset a9_
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000c2', :'cy', 110) \gset c2_
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000b2', :'ben', 100) \gset b2_
insert into tests.results (name, expected, actual) values
  ('Ana, Cy and Ben since, for Fia: three members, Ben and Cy named, the latest first', 'OK:d52.fia:{d52.ben,d52.cy}:3:3:0', pg_temp.d52_digest());

-- ---------------------------------------------------------------------------
-- 3. owed only a photograph removed since: nothing, and the next told at once
-- ---------------------------------------------------------------------------
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000f1', :'lou', 90) \gset f1_
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000f2', :'lou', 80) \gset f2_
insert into tests.results (name, expected, actual) values
  ('Lou''s first, told to Kit now; her second, owed', 'OK:d52.kit|OK:-|told 0m|through 90s|owed',
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000f1', array[:'kit']::uuid[]) || '|' ||
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000f2', array[:'kit']::uuid[]) || '|' ||
   pg_temp.d52_row(:'kit'));
update public.posts set removed_at = now(), removed_by = :'admin' where id = '0a521000-0000-4000-8000-0000000000f2';
select pg_temp.d52_hour(array[:'kit']::uuid[]);
insert into tests.results (name, expected, actual) values
  ('the second removed, then the hour up: the job asks', '{"id": null, "kind": "post_digest"}', pg_temp.d52_job());
insert into tests.results (name, expected, actual) values
  ('but Kit is given nothing', 'OK:-', pg_temp.d52_digest());
insert into tests.results (name, expected, actual) values
  ('owes nothing now, and her last notice is left as it was', 'told 61m|through 90s|owes nothing', pg_temp.d52_row(:'kit')),
  ('so the job asks nothing', '-', pg_temp.d52_job());
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000f3', :'lou', 10) \gset f3_
insert into tests.results (name, expected, actual) values
  ('and Lou''s next is told to Kit at once', 'OK:d52.kit|told 0m|through 10s|owes nothing',
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000f3', array[:'kit']::uuid[]) || '|' ||
   pg_temp.d52_row(:'kit'));

-- ---------------------------------------------------------------------------
-- 3b. photographs dated days back (as 19_reviewer_posts.sql dates them)
-- ---------------------------------------------------------------------------
-- Ola's three, dated three, five and eight days back: Nia is told of the
-- first at once, as from an hour back, and the other two are owed; the
-- hour up, a combined notice counts neither, nor anything older.
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000e3', :'ola', 3 * 86400) \gset o1_
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000e4', :'ola', 5 * 86400) \gset o2_
select pg_temp.d52_post('0a521000-0000-4000-8000-0000000000e5', :'ola', 8 * 86400) \gset o3_
insert into tests.results (name, expected, actual) values
  ('a photograph dated three days back: Nia told now, as from an hour back; the two older, owed', 'OK:d52.nia|OK:-|OK:-|told 0m|through 3600s|owed',
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000e3', array[:'nia']::uuid[]) || '|' ||
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000e4', array[:'nia']::uuid[]) || '|' ||
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000e5', array[:'nia']::uuid[]) || '|' ||
   pg_temp.d52_row(:'nia'));
select pg_temp.d52_hour(array[:'nia']::uuid[]);
insert into tests.results (name, expected, actual) values
  ('the hour up: nothing from days back is counted, and Nia owes nothing', 'OK:-|told 61m|through 3600s|owes nothing',
   pg_temp.d52_digest() || '|' || pg_temp.d52_row(:'nia'));

-- ---------------------------------------------------------------------------
-- 4. who may call what, and the record nobody reads but its owner
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('a member may call neither, nor a signed-out visitor', 'NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE',
   tests.d52_val(:'member', format('select public.post_notice_claim(%L, array[%L]::uuid[])::text', '0a521000-0000-4000-8000-0000000000f3', :'member')) || ',' ||
   tests.d52_val(null, format('select public.post_notice_claim(%L, array[%L]::uuid[])::text', '0a521000-0000-4000-8000-0000000000f3', :'member')) || ',' ||
   tests.d52_val(:'member', 'select count(*)::text from public.post_notice_digest(500)') || ',' ||
   tests.d52_val(null, 'select count(*)::text from public.post_notice_digest(500)')),
  ('nor read the record, nor an admin', 'NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE',
   tests.d52_val(:'member', 'select count(*)::text from private.post_notices') || ',' ||
   tests.d52_val(:'admin', 'select count(*)::text from private.post_notices') || ',' ||
   tests.d52_val(null, 'select count(*)::text from private.post_notices')),
  ('post_notice_claim: its owner''s, an empty search path, the service role''s alone', 'true|{"search_path=\"\""}|false|false|true',
   (select prosecdef::text || '|' || proconfig::text from pg_proc where oid = 'public.post_notice_claim(uuid,uuid[])'::regprocedure) || '|' ||
   has_function_privilege('authenticated', 'public.post_notice_claim(uuid,uuid[])', 'execute')::text || '|' ||
   has_function_privilege('anon', 'public.post_notice_claim(uuid,uuid[])', 'execute')::text || '|' ||
   has_function_privilege('service_role', 'public.post_notice_claim(uuid,uuid[])', 'execute')::text),
  ('post_notice_digest: the same', 'true|{"search_path=\"\""}|false|false|true',
   (select prosecdef::text || '|' || proconfig::text from pg_proc where oid = 'public.post_notice_digest(integer)'::regprocedure) || '|' ||
   has_function_privilege('authenticated', 'public.post_notice_digest(integer)', 'execute')::text || '|' ||
   has_function_privilege('anon', 'public.post_notice_digest(integer)', 'execute')::text || '|' ||
   has_function_privilege('service_role', 'public.post_notice_digest(integer)', 'execute')::text),
  ('post_notices: in private, row-level security on, no policies, nothing for members or visitors, gone with the account',
   'private|true|0|false|false|c',
   (select n.nspname || '|' || c.relrowsecurity::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = 'private.post_notices'::regclass) || '|' ||
   (select count(*)::text from pg_policies where schemaname = 'private' and tablename = 'post_notices') || '|' ||
   has_table_privilege('anon', 'private.post_notices', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')::text || '|' ||
   has_table_privilege('authenticated', 'private.post_notices', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')::text || '|' ||
   (select k.confdeltype::text from pg_constraint k where k.conrelid = 'private.post_notices'::regclass and k.contype = 'f'));

-- ---------------------------------------------------------------------------
-- 5. again over itself, its rollback as its header writes it (twice), and once more
-- ---------------------------------------------------------------------------
create temp table d52_fn as
  select p.oid::regprocedure::text as sig, md5(p.prosrc) as src, p.proacl::text as acl
    from pg_proc p where p.oid in ('public.post_notice_claim(uuid,uuid[])'::regprocedure, 'public.post_notice_digest(integer)'::regprocedure);
\o /dev/null
\ir ../migrations/0052_one_notice_of_new_photographs_an_hour.sql
\o
insert into tests.results (name, expected, actual) values
  ('applied again over itself: both functions as they were, with their grants, one job, every row kept', '2|1|5',
   (select count(*)::text from d52_fn f join pg_proc p on p.oid = f.sig::regprocedure where md5(p.prosrc) = f.src and p.proacl::text = f.acl) || '|' ||
   (select count(*)::text from cron.job where jobname = 'vintage-post-digest') || '|' ||
   (select count(*)::text from private.post_notices));

-- The header's rollback, as written there, and once more: a job already
-- gone is skipped.
\o /dev/null
select cron.unschedule(jobid) from cron.job where jobname = 'vintage-post-digest';
drop function if exists public.post_notice_digest(integer);
drop function if exists public.post_notice_claim(uuid, uuid[]);
drop table if exists private.post_notices;
select cron.unschedule(jobid) from cron.job where jobname = 'vintage-post-digest';
drop function if exists public.post_notice_digest(integer);
drop function if exists public.post_notice_claim(uuid, uuid[]);
drop table if exists private.post_notices;
\o
insert into tests.results (name, expected, actual) values
  ('after its rollback: no job, no table, neither function', '0|-|-|-',
   (select count(*)::text from cron.job where jobname = 'vintage-post-digest') || '|' ||
   coalesce(to_regclass('private.post_notices')::text, '-') || '|' ||
   coalesce(to_regprocedure('public.post_notice_claim(uuid,uuid[])')::text, '-') || '|' ||
   coalesce(to_regprocedure('public.post_notice_digest(integer)')::text, '-')),
  ('so the push function''s claim finds no such function (42883), and version 6 tells every follower at once', 'ERROR:42883',
   (select case when v like 'ERROR:function public.post_notice_claim%does not exist%' then 'ERROR:42883' else v end
      from (select tests.d52_val('service', format('select public.post_notice_claim(%L, array[%L]::uuid[])::text', '0a521000-0000-4000-8000-0000000000f3', :'kit')) as v) q));

\o /dev/null
\ir ../migrations/0052_one_notice_of_new_photographs_an_hour.sql
\o
insert into tests.results (name, expected, actual) values
  ('0052 applied once more: both functions as they were, with their grants, the job, and nobody owed', '2|1|0',
   (select count(*)::text from d52_fn f join pg_proc p on p.oid = f.sig::regprocedure where md5(p.prosrc) = f.src and p.proacl::text = f.acl) || '|' ||
   (select count(*)::text from cron.job where jobname = 'vintage-post-digest') || '|' ||
   (select count(*)::text from private.post_notices)),
  ('and Lou''s photograph is told to Kit at once', 'OK:d52.kit',
   pg_temp.d52_claim('0a521000-0000-4000-8000-0000000000f3', array[:'kit']::uuid[]));

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, d52_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, d52_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0052 post notice checks FAILED', v_failed;
  end if;
  raise notice '0052 post notice checks passed';
end
$verdict$;

rollback;
