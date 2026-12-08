-- 0047 (supabase/migrations/0047_removed_photographs_held_privately.sql):
-- removed photographs are held privately.
--
-- What the database asks of the push function is read from net.http_post,
-- replaced for this transaction by one that writes it down. Ana's two
-- photographs are files of hers; Ben's is a seed address. The admins
-- remove them as the app does (admin_remove_post). Then a second removal,
-- a removal after a restore or an unhold that stopped part way, a removal
-- undone, who reads what,
-- supabase/production/18_hold_already_removed.sql for a photograph removed
-- before the file, and the two jobs (the daily release, the retry of a
-- hold not done), each run as pg_cron runs it. The file is applied once
-- at the start, again over itself, and a third time after its rollback.
-- Last, a member whose photograph's id is their own id deletes their
-- account, and its held files stay. Runs in one transaction and rolls
-- back.

begin;

create temp table h47_start as select coalesce(max(seq), 0) as seq from tests.results;

create temp table h47_calls (seq serial, body jsonb);
create or replace function net.http_post(
  url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds integer default 5000)
returns bigint
language plpgsql
as $fn$
begin
  insert into pg_temp.h47_calls (body) values (body);
  return 1;
end
$fn$;
insert into public.app_settings (key, value) values
  ('push_hook', '{"url": "https://example.test/functions/v1/push"}')
on conflict (key) do update set value = excluded.value;

\o /dev/null
\ir ../migrations/0047_removed_photographs_held_privately.sql
\o

-- A statement as a member (null: a signed-out visitor), or as the admin.
create or replace function tests.h47_as(p_uid uuid, p_sql text)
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
      v := case when sqlerrm like 'permission denied%' then 'NO PRIVILEGE' else 'DENIED:' || sqlerrm end;
    when others then v := 'ERROR:' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

-- The hold asked for a photograph, and its record: kind:id calls|author|type|media|thumb|held|kept days.
create or replace function pg_temp.h47_held(p_post uuid)
returns text
language plpgsql
as $fn$
declare
  v text;
begin
  select (select count(*) from pg_temp.h47_calls c where c.body->>'kind' = 'hold' and c.body->>'id' = p_post::text)::text
         || '|' || coalesce((select h.author_id::text || '|' || h.media_type || '|' || coalesce(h.media_path, 'none') || '|' || coalesce(h.thumb_path, 'none')
                                    || '|' || coalesce(h.held_at::text, 'not yet') || '|' || extract(day from h.keep_until - h.created_at)::text
                                    || '|' || h.preserve::text || '|' || coalesce(h.released_at::text, 'not released')
                               from public.held_files h where h.post_id = p_post), 'no record')
    into v;
  return v;
end
$fn$;

\set ana   '0a470000-0000-4000-8000-0000000000a1'
\set ben   '0a470000-0000-4000-8000-0000000000a2'
\set admin '11111111-1111-1111-1111-111111111111'
\set p1    '0a471000-0000-4000-8000-000000000001'
\set p2    '0a471000-0000-4000-8000-000000000002'
\set p3    '0a471000-0000-4000-8000-000000000003'
\set p4    '0a471000-0000-4000-8000-000000000004'
\set p5    '0a471000-0000-4000-8000-000000000005'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'ana', 'ana@held47.test', '{"username":"h47.ana"}'),
  (:'ben', 'ben@held47.test', '{"username":"h47.ben"}');
update public.profiles set status = 'approved', approved_at = now() where id in (:'ana', :'ben');
insert into public.posts (id, author_id, media_type, media_path, thumb_path, filter_id, caption) values
  (:'p1', :'ana', 'photo', :'ana' || '/1.jpg', :'ana' || '/1_thumb.jpg', 'kodachrome', 'ana one'),
  (:'p2', :'ana', 'video', :'ana' || '/2.mp4', null, 'kodachrome', 'ana two'),
  (:'p3', :'ben', 'photo', 'https://upload.wikimedia.org/x.jpg', 'HTTPS://upload.wikimedia.org/x_thumb.jpg', 'kodachrome', 'ben seed'),
  (:'p4', :'ana', 'photo', :'ana' || '/4.jpg', 'file:///placeholder.jpg', 'kodachrome', 'ana four'),
  (:'p5', :'ana', 'photo', :'ana' || '/5.jpg', :'ana' || '/5_thumb.jpg', 'kodachrome', 'ana five');

-- ---------------------------------------------------------------------------
-- 1. a removal holds the files
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('the admins remove four photographs, as the app does', 'OK:1,OK:1,OK:1,OK:1',
   tests.h47_as(:'admin', format('select public.admin_remove_post(%L, ''objectionable'')', :'p1')) || ',' ||
   tests.h47_as(:'admin', format('select public.admin_remove_post(%L, ''objectionable'')', :'p2')) || ',' ||
   tests.h47_as(:'admin', format('select public.admin_remove_post(%L, ''objectionable'')', :'p3')) || ',' ||
   tests.h47_as(:'admin', format('select public.admin_remove_post(%L, ''objectionable'')', :'p4')));
insert into tests.results (name, expected, actual) values
  ('one record, its files as they were, ninety days, not preserved, and one hold asked for',
   '1|' || :'ana' || '|photo|' || :'ana' || '/1.jpg|' || :'ana' || '/1_thumb.jpg|not yet|90|false|not released',
   pg_temp.h47_held(:'p1')),
  ('a short film without a thumbnail: its film held', '1|' || :'ana' || '|video|' || :'ana' || '/2.mp4|none|not yet|90|false|not released',
   pg_temp.h47_held(:'p2')),
  ('an address is not ours to move, in any case: recorded as none, and no hold asked for', '0|' || :'ben' || '|photo|none|none|not yet|90|false|not released',
   pg_temp.h47_held(:'p3')),
  ('a file: placeholder neither; its photograph still held', '1|' || :'ana' || '|photo|' || :'ana' || '/4.jpg|none|not yet|90|false|not released',
   pg_temp.h47_held(:'p4')),
  ('every hold asked for is the hold door, with the photograph''s id', 'hold,hold,hold',
   (select string_agg(body->>'kind', ',') from h47_calls where body->>'kind' = 'hold' and (body->>'id')::uuid in (:'p1', :'p2', :'p4')));

-- ---------------------------------------------------------------------------
-- 2. a second removal, a removal after a restore, and a removal undone
-- ---------------------------------------------------------------------------
create temp table h47_before as select count(*) as calls from h47_calls;
insert into tests.results (name, expected, actual) values
  ('removed again: nothing', 'OK:1',
   tests.h47_as(:'admin', format('select public.admin_remove_post(%L, ''objectionable'')', :'p1')));
-- Any other change to a removed photograph: nothing.
update public.posts set caption = 'changed', removed_at = removed_at where id = :'p1';
insert into tests.results (name, expected, actual) values
  ('removed again while removed, or any other change, asks for nothing and writes no second record', '0,1',
   ((select count(*) from h47_calls) - (select calls from h47_before))::text || ',' ||
   (select count(*)::text from public.held_files where post_id = :'p1'));
-- Restored by the owner before its hold was done, then removed again: the
-- record is written again and the hold asked for once more.
update public.posts set removed_at = null, removed_by = null where id = :'p1';
update public.posts set removed_at = now(), removed_by = :'admin' where id = :'p1';
insert into tests.results (name, expected, actual) values
  ('restored, then removed again: one hold asked for, still one record, as it was', '1,1,' || :'ana' || '|photo|' || :'ana' || '/1.jpg|' || :'ana' || '/1_thumb.jpg|not yet|90|false|not released',
   ((select count(*) from h47_calls) - (select calls from h47_before))::text || ',' ||
   (select count(*)::text from public.held_files where post_id = :'p1') || ',' ||
   substr(pg_temp.h47_held(:'p1'), position('|' in pg_temp.h47_held(:'p1')) + 1));

-- An unhold that stopped part way: R1 was held, restored, and one file
-- went back to its public bucket before the unhold stopped, so its record
-- stayed, held. Removed again, the hold is asked for (the file that went
-- back is moved again; the one still held is passed over), and if that
-- call is lost, the retry asks again. R2 was held and preserved for a
-- report, then restored and removed again: still preserved, and kept as
-- long as before. A released record is never written again.
\set r1 '0a473000-0000-4000-8000-000000000001'
\set r2 '0a473000-0000-4000-8000-000000000002'
\set r3 '0a473000-0000-4000-8000-000000000003'
insert into public.posts (id, author_id, media_type, media_path, thumb_path, filter_id, caption) values
  (:'r1', :'ana', 'photo', :'ana' || '/r1.jpg', :'ana' || '/r1_thumb.jpg', 'kodachrome', 'r one'),
  (:'r2', :'ana', 'photo', :'ana' || '/r2.jpg', :'ana' || '/r2_thumb.jpg', 'kodachrome', 'r two'),
  (:'r3', :'ana', 'photo', :'ana' || '/r3.jpg', null, 'kodachrome', 'r three');
update public.posts set removed_at = now(), removed_by = :'admin' where id in (:'r1', :'r2', :'r3');
update public.held_files set held_at = now() - interval '1 day' where post_id in (:'r1', :'r2', :'r3');
update public.held_files set preserve = true, keep_until = now() + interval '400 days' where post_id = :'r2';
update public.held_files set released_at = now(), author_id = null, media_path = null, thumb_path = null where post_id = :'r3';
update public.posts set removed_at = null, removed_by = null where id in (:'r1', :'r2', :'r3');
delete from h47_calls;
update public.posts set removed_at = now(), removed_by = :'admin' where id in (:'r1', :'r2', :'r3');
insert into tests.results (name, expected, actual) values
  ('removed again after an unhold that stopped part way: a hold asked for, not held yet', '1|' || :'ana' || '|photo|' || :'ana' || '/r1.jpg|' || :'ana' || '/r1_thumb.jpg|not yet|90|false|not released',
   pg_temp.h47_held(:'r1')),
  ('preserved, restored and removed again: still preserved, kept as long as before', '1|' || :'ana' || '|photo|' || :'ana' || '/r2.jpg|' || :'ana' || '/r2_thumb.jpg|not yet|400|true|not released',
   pg_temp.h47_held(:'r2')),
  ('released, restored and removed again: left as it is, and nothing asked', '0|none|photo|none|none|true|true',
   split_part(pg_temp.h47_held(:'r3'), '|', 1) || '|' ||
   (select coalesce(author_id::text, 'none') || '|' || media_type || '|' || coalesce(media_path, 'none') || '|' || coalesce(thumb_path, 'none')
           || '|' || (held_at is not null)::text || '|' || (released_at is not null)::text
      from public.held_files where post_id = :'r3'));
-- The trigger's call lost: five minutes on, the retry asks for it.
delete from h47_calls;
update public.held_files set created_at = created_at - interval '10 minutes' where post_id in (:'r1', :'r2', :'r3');
do $retry$ begin execute (select command from cron.job where jobname = 'vintage-hold-retry'); end $retry$;
insert into tests.results (name, expected, actual) values
  ('and the retry asks again for both, never for the released one', :'r1' || ',' || :'r2',
   coalesce((select string_agg(body->>'id', ',' order by body->>'id') from h47_calls where body->>'kind' = 'hold' and body->>'id' like '0a473000-%'), '-'));
delete from public.held_files where post_id::text like '0a473000-%';
delete from public.posts where id::text like '0a473000-%';
delete from h47_calls;

-- A removal undone in its own transaction asks for nothing that is sent:
-- the push runs after commit (pg_net), and the record goes with it.
savepoint undone;
update public.posts set removed_at = now() where id = :'p5';
rollback to savepoint undone;
insert into tests.results (name, expected, actual) values
  ('a removal undone leaves no record', 'no record',
   split_part(pg_temp.h47_held(:'p5'), '|', 2));

-- ---------------------------------------------------------------------------
-- 3. who reads and writes it
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('the bucket is private', 'false', (select public::text from storage.buckets where id = 'held')),
  ('and has no storage policy', '0',
   (select count(*)::text from pg_policies where schemaname = 'storage' and (coalesce(qual, '') || coalesce(with_check, '')) like '%held%')),
  ('a member reads nothing of held_files, writes nothing', 'NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE',
   tests.h47_as(:'ana', 'select * from public.held_files') || ',' ||
   tests.h47_as(:'ana', format('update public.held_files set preserve = true where post_id = %L', :'p1')) || ',' ||
   tests.h47_as(:'ana', format('delete from public.held_files where post_id = %L', :'p1'))),
  ('nor does an admin through the API', 'NO PRIVILEGE',
   tests.h47_as(:'admin', 'select * from public.held_files')),
  ('nor a signed-out visitor', 'NO PRIVILEGE,NO PRIVILEGE',
   tests.h47_as(null, 'select * from public.held_files') || ',' ||
   tests.h47_as(null, 'insert into public.held_files (post_id, author_id, media_type) values (gen_random_uuid(), gen_random_uuid(), ''photo'')')),
  ('row-level security on, no policies', 'true,0',
   (select relrowsecurity::text from pg_class where oid = 'public.held_files'::regclass) || ',' ||
   (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'held_files')),
  ('the trigger function runs as its owner with an empty search_path, and nobody may call it', 'true,true,false,false',
   (select prosecdef::text || ',' || (proconfig = array['search_path=""'])::text from pg_proc where oid = 'private.hold_removed_post()'::regprocedure) || ',' ||
   has_function_privilege('anon', 'private.hold_removed_post()', 'execute')::text || ',' ||
   has_function_privilege('authenticated', 'private.hold_removed_post()', 'execute')::text),
  ('one trigger, after an update of removed_at', 'posts_removed_files_held',
   (select string_agg(tgname, ',') from pg_trigger where tgrelid = 'public.posts'::regclass and tgfoid = 'private.hold_removed_post()'::regprocedure));

-- ---------------------------------------------------------------------------
-- 4. photographs removed before the file (18_hold_already_removed.sql)
-- ---------------------------------------------------------------------------
drop trigger posts_removed_files_held on public.posts;
update public.posts set removed_at = now(), removed_by = :'admin' where id = :'p5';
\o /dev/null
\ir ../migrations/0047_removed_photographs_held_privately.sql
\o
insert into tests.results (name, expected, actual) values
  ('removed while the file was not there: no record', 'no record', split_part(pg_temp.h47_held(:'p5'), '|', 2));
delete from h47_calls;
\o /dev/null
\ir ../production/18_hold_already_removed.sql
\o
insert into tests.results (name, expected, actual) values
  ('18 records it, as the trigger would, and asks for its hold', '1|' || :'ana' || '|photo|' || :'ana' || '/5.jpg|' || :'ana' || '/5_thumb.jpg|not yet|90|false|not released',
   pg_temp.h47_held(:'p5')),
  ('and asks again for every hold not yet done, and for no address', '0,1,1,1',
   (select count(*)::text from h47_calls where body->>'id' = :'p3') || ',' ||
   (select count(*)::text from h47_calls where body->>'id' = :'p1') || ',' ||
   (select count(*)::text from h47_calls where body->>'id' = :'p2') || ',' ||
   (select count(*)::text from h47_calls where body->>'id' = :'p4'));
update public.held_files set held_at = now() where post_id in (:'p1', :'p2', :'p4');
delete from h47_calls;
\o /dev/null
\ir ../production/18_hold_already_removed.sql
\o
insert into tests.results (name, expected, actual) values
  ('run again: one record each, and only the hold not yet done is asked again', '1,' || :'p5',
   (select count(*)::text from public.held_files where post_id = :'p5') || ',' ||
   (select string_agg(body->>'id', ',') from h47_calls where body->>'id' like '0a471000-%'));

-- ---------------------------------------------------------------------------
-- 5. the two jobs: the daily release, and the retry of a hold not done
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('the release, every day at 05:37 UTC, asks the push function for it', 'vintage-held-release|37 5 * * *|select public.push_event(''release'', null)',
   (select jobname || '|' || schedule || '|' || command from cron.job where jobname = 'vintage-held-release')),
  ('the retry, every ten minutes', 'vintage-hold-retry|*/10 * * * *',
   (select jobname || '|' || schedule from cron.job where jobname = 'vintage-hold-retry'));

-- Each job's own command, as pg_cron runs it.
create or replace function pg_temp.h47_run(p_job text)
returns text
language plpgsql
as $fn$
begin
  delete from pg_temp.h47_calls;
  execute (select command from cron.job where jobname = p_job);
  return coalesce((select string_agg(c.body->>'kind' || ':' || coalesce(c.body->>'id', 'none'), ',' order by c.seq)
                     from pg_temp.h47_calls c where c.body->>'id' is null or c.body->>'id' like '0a471000-%'), '-');
end
$fn$;

insert into tests.results (name, expected, actual) values
  ('the release job asks for the release', 'release:none', pg_temp.h47_run('vintage-held-release')),
  ('the retry asks for no hold under five minutes old', '-', pg_temp.h47_run('vintage-hold-retry'));

-- Five minutes on: P5 is removed and not held yet, P1 held, P3 an
-- address, P2 live again (restored before its hold was done), P4 released
-- and cleared down as version 5 clears it.
update public.held_files set created_at = now() - interval '10 minutes' where post_id in (:'p1', :'p2', :'p3', :'p4', :'p5');
update public.held_files set held_at = null where post_id = :'p2';
update public.posts set removed_at = null, removed_by = null where id = :'p2';
update public.held_files set released_at = now(), author_id = null, media_path = null, thumb_path = null where post_id = :'p4';
insert into tests.results (name, expected, actual) values
  ('then the retry asks again for the hold not done, never for one done, an address, or a photograph live again', 'hold:' || :'p5',
   pg_temp.h47_run('vintage-hold-retry')),
  ('a released record keeps only its id, its kind and the dates', 'none|photo|none|none|true|true',
   (select coalesce(author_id::text, 'none') || '|' || media_type || '|' || coalesce(media_path, 'none') || '|' || coalesce(thumb_path, 'none')
           || '|' || (held_at is not null)::text || '|' || (released_at is not null)::text
      from public.held_files where post_id = :'p4'));
delete from h47_calls;
\o /dev/null
\ir ../production/18_hold_already_removed.sql
\o
insert into tests.results (name, expected, actual) values
  ('and 18 run again makes no second record of it, and asks nothing for it', '1,0',
   (select count(*)::text from public.held_files where post_id = :'p4') || ',' ||
   (select count(*)::text from h47_calls where body->>'id' = :'p4'));
update public.posts set removed_at = now(), removed_by = :'admin' where id = :'p2';

-- ---------------------------------------------------------------------------
-- 6. again over itself, its rollback, and once more
-- ---------------------------------------------------------------------------
\o /dev/null
\ir ../migrations/0047_removed_photographs_held_privately.sql
\o
insert into tests.results (name, expected, actual) values
  ('applied again over itself: one bucket, one trigger, each job once, every record kept', '1,1,1,1,5',
   (select count(*)::text from storage.buckets where id = 'held') || ',' ||
   (select count(*)::text from pg_trigger where tgrelid = 'public.posts'::regclass and tgname = 'posts_removed_files_held') || ',' ||
   (select count(*)::text from cron.job where jobname = 'vintage-held-release') || ',' ||
   (select count(*)::text from cron.job where jobname = 'vintage-hold-retry') || ',' ||
   (select count(*)::text from public.held_files where post_id::text like '0a471000-%'));

-- The header's rollback, as written there, and once more: a job already
-- gone is skipped.
\o /dev/null
select cron.unschedule(jobid) from cron.job where jobname = 'vintage-held-release';
select cron.unschedule(jobid) from cron.job where jobname = 'vintage-hold-retry';
drop trigger if exists posts_removed_files_held on public.posts;
drop function if exists private.hold_removed_post();
select cron.unschedule(jobid) from cron.job where jobname = 'vintage-held-release';
select cron.unschedule(jobid) from cron.job where jobname = 'vintage-hold-retry';
drop trigger if exists posts_removed_files_held on public.posts;
drop function if exists private.hold_removed_post();
\o
update public.posts set removed_at = null where id = :'p1';
delete from public.held_files where post_id = :'p1';
delete from h47_calls;
update public.posts set removed_at = now() where id = :'p1';
insert into tests.results (name, expected, actual) values
  ('after its rollback a removal holds nothing, no job is left, and the bucket and records stay', '0|no record,0,1,4',
   pg_temp.h47_held(:'p1') || ',' ||
   (select count(*)::text from cron.job where jobname in ('vintage-held-release', 'vintage-hold-retry')) || ',' ||
   (select count(*)::text from storage.buckets where id = 'held') || ',' ||
   (select count(*)::text from public.held_files where post_id::text like '0a471000-%')),
  ('and delete_my_account stays as the file made it: never the held bucket, an empty search_path, members only', 'true,true,true,true,false',
   (select (prosrc like '%delete from storage.objects where bucket_id in (''avatars'', ''media'', ''thumbnails'') and (storage.foldername(name))[1] = v_user::text;%')::text
           || ',' || prosecdef::text || ',' || (proconfig = array['search_path=""'])::text
      from pg_proc where oid = 'public.delete_my_account()'::regprocedure) || ',' ||
   has_function_privilege('authenticated', 'public.delete_my_account()', 'execute')::text || ',' ||
   has_function_privilege('anon', 'public.delete_my_account()', 'execute')::text);

-- While 0047 (or push version 5) is rolled back, held files are released
-- by hand (APP_STORE_LAUNCH.md, step 4, "The text live since item 5"):
-- its list, as written there, is what version 5's release lets go, and its
-- clear leaves a record as version 5 leaves it. Q1 is due; Q2 preserved;
-- Q3 live again; Q4 not due yet; Q5's photograph is gone (its account
-- deleted); Q6 never held.
\set q1 '0a472000-0000-4000-8000-000000000001'
\set q2 '0a472000-0000-4000-8000-000000000002'
\set q3 '0a472000-0000-4000-8000-000000000003'
\set q4 '0a472000-0000-4000-8000-000000000004'
\set q5 '0a472000-0000-4000-8000-000000000005'
\set q6 '0a472000-0000-4000-8000-000000000006'
insert into public.posts (id, author_id, media_type, media_path, thumb_path, filter_id, caption, removed_at) values
  (:'q1', :'ana', 'photo', :'ana' || '/q1.jpg', null, 'kodachrome', 'q one', now() - interval '91 days'),
  (:'q2', :'ana', 'photo', :'ana' || '/q2.jpg', null, 'kodachrome', 'q two', now() - interval '91 days'),
  (:'q3', :'ana', 'photo', :'ana' || '/q3.jpg', null, 'kodachrome', 'q three', null),
  (:'q4', :'ana', 'photo', :'ana' || '/q4.jpg', null, 'kodachrome', 'q four', now() - interval '1 day'),
  (:'q6', :'ana', 'photo', :'ana' || '/q6.jpg', null, 'kodachrome', 'q six', now() - interval '91 days');
insert into public.held_files (post_id, author_id, media_type, media_path, thumb_path, held_at, keep_until, preserve) values
  (:'q1', :'ana', 'photo', :'ana' || '/q1.jpg', null, now() - interval '91 days', now() - interval '1 day', false),
  (:'q2', :'ana', 'photo', :'ana' || '/q2.jpg', null, now() - interval '91 days', now() - interval '1 day', true),
  (:'q3', :'ana', 'photo', :'ana' || '/q3.jpg', null, now() - interval '91 days', now() - interval '1 day', false),
  (:'q4', :'ana', 'photo', :'ana' || '/q4.jpg', null, now() - interval '1 day', now() + interval '89 days', false),
  (:'q5', :'ana', 'photo', :'ana' || '/q5.jpg', null, now() - interval '91 days', now() - interval '1 day', false),
  (:'q6', :'ana', 'photo', :'ana' || '/q6.jpg', null, null, now() - interval '1 day', false);
create temp table h47_by_hand as
select h.post_id from public.held_files h where h.held_at is not null and h.released_at is null and not h.preserve and h.keep_until < now() and not exists (select 1 from public.posts p where p.id = h.post_id and p.removed_at is null);
insert into tests.results (name, expected, actual) values
  ('by hand: the list is what release lets go, never preserved, live again, not due or not held', :'q1' || ',' || :'q5',
   (select string_agg(post_id::text, ',' order by post_id) from h47_by_hand where post_id::text like '0a472000-%'));
update public.held_files set released_at = now(), author_id = null, media_path = null, thumb_path = null where post_id = :'q1';
insert into tests.results (name, expected, actual) values
  ('by hand: a record cleared as version 5 clears it, and off the list', 'none|photo|none|none|true|' || :'q5',
   (select coalesce(author_id::text, 'none') || '|' || media_type || '|' || coalesce(media_path, 'none') || '|' || coalesce(thumb_path, 'none')
           || '|' || (released_at is not null)::text
      from public.held_files where post_id = :'q1') || '|' ||
   (select string_agg(h.post_id::text, ',' order by h.post_id) from public.held_files h where h.held_at is not null and h.released_at is null and not h.preserve and h.keep_until < now() and not exists (select 1 from public.posts p where p.id = h.post_id and p.removed_at is null) and h.post_id::text like '0a472000-%'));
delete from public.held_files where post_id::text like '0a472000-%';
delete from public.posts where id::text like '0a472000-%';

\o /dev/null
\ir ../migrations/0047_removed_photographs_held_privately.sql
\o
update public.posts set removed_at = null where id = :'p1';
update public.posts set removed_at = now() where id = :'p1';
insert into tests.results (name, expected, actual) values
  ('and the file holds again, with both jobs', '1,2',
   split_part(pg_temp.h47_held(:'p1'), '|', 1) || ',' ||
   (select count(*)::text from cron.job where jobname in ('vintage-held-release', 'vintage-hold-retry')));

-- ---------------------------------------------------------------------------
-- 7. an account deleted never reaches held
-- ---------------------------------------------------------------------------
-- A member chooses a photograph's id when posting, and held keeps its
-- files under that id: Cy gives a photograph Cy's own id. The admins
-- remove it, version 5 holds its two files (<id>/media/..., <id>/thumbnails/...),
-- and an admin preserves them for a report. Cy, who also has a portrait
-- and another photograph's file, then deletes the account.
\set cy '0a470000-0000-4000-8000-0000000000a3'
insert into auth.users (id, email, raw_user_meta_data) values (:'cy', 'cy@held47.test', '{"username":"h47.cy"}');
update public.profiles set status = 'approved', approved_at = now() where id = :'cy';
insert into tests.results (name, expected, actual) values
  ('a member may give a photograph their own id, and the admins remove it', 'OK:1,OK:1',
   tests.h47_as(:'cy', format('insert into public.posts (id, author_id, media_type, media_path, thumb_path, filter_id, caption) values (%L, %L, ''photo'', %L, %L, ''kodachrome'', ''cy'')',
                              :'cy', :'cy', :'cy' || '/c.jpg', :'cy' || '/c_thumb.jpg')) || ',' ||
   tests.h47_as(:'admin', format('select public.admin_remove_post(%L, ''objectionable'')', :'cy')));
insert into storage.objects (bucket_id, name, owner_id) values
  ('held', :'cy' || '/media/c.jpg', :'cy'),
  ('held', :'cy' || '/thumbnails/c_thumb.jpg', :'cy'),
  ('avatars', :'cy' || '/portrait.jpg', :'cy'),
  ('media', :'cy' || '/other.jpg', :'cy');
update public.held_files set held_at = now(), preserve = true, keep_until = now() + interval '400 days' where post_id = :'cy';
insert into tests.results (name, expected, actual) values
  ('its two files held under the photograph''s id, which is Cy''s', '2',
   (select count(*)::text from storage.objects where bucket_id = 'held' and (storage.foldername(name))[1] = :'cy')),
  ('Cy deletes the account', 'OK:1',
   tests.h47_as(:'cy', 'select public.delete_my_account()'));
insert into tests.results (name, expected, actual) values
  ('the account is gone, and with it Cy''s own files in avatars and media', '0,0',
   (select count(*)::text from public.profiles where id = :'cy') || ',' ||
   (select count(*)::text from storage.objects where bucket_id in ('avatars', 'media', 'thumbnails') and (storage.foldername(name))[1] = :'cy')),
  ('the held files stay, and so does their record, preserved', '2,1|true|400',
   (select count(*)::text from storage.objects where bucket_id = 'held' and (storage.foldername(name))[1] = :'cy') || ',' ||
   (select count(*)::text || '|' || bool_and(preserve)::text || '|' || max(extract(day from keep_until - now()))::text
      from public.held_files where post_id = :'cy'));

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, h47_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, h47_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0047 held file checks FAILED', v_failed;
  end if;
  raise notice '0047 held file checks passed';
end
$verdict$;

rollback;
