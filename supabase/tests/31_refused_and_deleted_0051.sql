-- 0051 (supabase/migrations/0051_a_no_holds_and_admins_delete.sql): a no
-- holds, and admins delete an account.
--
-- A rejected applicant is refused by all three ways in (the link the app
-- uses, the link's older way, a code), and nothing is written; a
-- waitlisted one still joins, and a suspended one is refused as before.
-- Then admin_delete_account, asked by a member, a visitor, an admin about
-- themself, another admin, a house account, with no reason, about nobody,
-- and about an applicant with a photograph and files: suspended at once,
-- one record, the push function asked to purge (read from net.http_post,
-- replaced for this transaction by one that writes it down), and asked
-- again. Then finish_account_deletion, the service role's alone: nothing
-- for an account never asked about, the account and its files' rows gone
-- for the one asked, nothing more after, and a refusal once the account
-- has become an admin's. Then the retry job, run as pg_cron runs it, who
-- may call what, and the way back (supabase/tests/0051_rollback.sql): while
-- 0053 is there it stops and changes nothing; after 0054's and 0053's ways
-- back, run as written, twice: a rejected account joins again. The file is applied
-- once at the start, again over itself, and once more after its way back.
-- Runs in one transaction and rolls back.

begin;

create temp table d51_start as select coalesce(max(seq), 0) as seq from tests.results;
create temp table d51_seq as select last_value, is_called from public.member_no_seq;

create temp table d51_calls (seq serial, body jsonb);
create or replace function net.http_post(
  url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds integer default 5000)
returns bigint
language plpgsql
as $fn$
begin
  insert into pg_temp.d51_calls (body) values (body);
  return 1;
end
$fn$;
insert into public.app_settings (key, value) values
  ('push_hook', '{"url": "https://example.test/functions/v1/push"}')
on conflict (key) do update set value = excluded.value;

\o /dev/null
\ir ../migrations/0051_a_no_holds_and_admins_delete.sql
\o

-- A statement as a member (null: a signed-out visitor; 'service': the
-- service role, as the push function calls): OK and the first column of
-- the first row ('-' for none), NO PRIVILEGE, or the error's words.
create or replace function tests.d51_val(p_uid text, p_sql text)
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

-- What is stored, as the owner: every value, in order, joined by commas.
create or replace function tests.d51_now(p_sql text)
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

-- An account's deletion record: reason|was|member no.|asked by|done or not.
create or replace function pg_temp.d51_record(p_uid uuid)
returns text
language sql
as $fn$
  select coalesce((select d.reason || '|' || d.was || '|' || coalesce(d.member_no::text, 'none') || '|'
                          || coalesce(d.admin_id::text, 'nobody') || '|' || case when d.done_at is null then 'pending' else 'done' end
                     from public.account_deletions d where d.profile_id = p_uid), 'no record')
$fn$;

\set admin  '11111111-1111-1111-1111-111111111111'
\set member '22222222-2222-2222-2222-222222222222'
\set sam    '55555555-5555-5555-5555-555555555555'
\set ivy  '0a510000-0000-4000-8000-0000000000a1'
\set adm2 '0a510000-0000-4000-8000-0000000000a2'
\set hou  '0a510000-0000-4000-8000-0000000000a3'
\set rex  '0a510000-0000-4000-8000-0000000000b1'
\set wil  '0a510000-0000-4000-8000-0000000000b2'
\set ann  '0a510000-0000-4000-8000-0000000000b3'
\set mo   '0a510000-0000-4000-8000-0000000000b4'
\set ned  '0a510000-0000-4000-8000-0000000000b5'
\set rae  '0a510000-0000-4000-8000-0000000000b6'
\set nobody '0a510000-0000-4000-8000-0000000000ff'
\set post '0a511000-0000-4000-8000-000000000001'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'ivy',  'ivy@no51.test',  '{"username":"d51.ivy"}'),
  (:'adm2', 'adm2@no51.test', '{"username":"d51.adm2"}'),
  (:'hou',  'hou@no51.test',  '{"username":"d51.hou"}'),
  (:'rex',  'rex@no51.test',  '{"username":"d51.rex"}'),
  (:'wil',  'wil@no51.test',  '{"username":"d51.wil"}'),
  (:'ann',  'ann@no51.test',  '{"username":"d51.ann"}'),
  (:'mo',   'mo@no51.test',   '{"username":"d51.mo"}'),
  (:'ned',  'ned@no51.test',  '{"username":"d51.ned"}'),
  (:'rae',  'rae@no51.test',  '{"username":"d51.rae"}');
update public.profiles set status = 'approved', approved_at = now() - interval '30 days', invite_quota = 5 where id in (:'ivy', :'adm2', :'hou', :'mo');
update public.profiles set role = 'admin' where id = :'adm2';
update public.profiles set is_house = true where id = :'hou';
insert into public.invite_links (owner_id, slug) values (:'ivy', 'd51-ivy');
insert into public.invites (code, created_by) values ('D51A-0001', :'ivy');
insert into public.applications (user_id, full_name, desired_username, reason, status) values
  (:'rex', 'Rex', 'd51.rex', 'Photographs', 'pending'),
  (:'wil', 'Wil', 'd51.wil', 'Photographs', 'pending'),
  (:'ann', 'Ann', 'd51.ann', 'Photographs', 'pending'),
  (:'rae', 'Rae', 'd51.rae', 'Photographs', 'pending');

-- ---------------------------------------------------------------------------
-- 1. a rejected account takes up no invitation, by any way in
-- ---------------------------------------------------------------------------
-- Each write in a statement of its own, and what it left read in the
-- next: a statement reads the tables as they were when it began.
insert into tests.results (name, expected, actual) values
  ('the admins reject Rex, as the app does', 'OK:-',
   tests.d51_val(:'admin', format('select public.decide_application(%L, ''rejected'')', (select id from public.applications where user_id = :'rex'))));
insert into tests.results (name, expected, actual) values
  ('and waitlist Wil', 'OK:-',
   tests.d51_val(:'admin', format('select public.decide_application(%L, ''waitlisted'')', (select id from public.applications where user_id = :'wil'))));
insert into tests.results (name, expected, actual) values
  ('which their profiles say', 'rejected,waitlisted',
   (select status from public.profiles where id = :'rex') || ',' ||
   (select status from public.profiles where id = :'wil'));
insert into tests.results (name, expected, actual) values
  ('Rex is refused by the link the app uses (redeem_invite_link)', 'ERROR:This account can’t take up an invitation.',
   tests.d51_val(:'rex', 'select public.redeem_invite_link(''d51-ivy'')')),
  ('and by the link''s older way in (join_with_invite)', 'ERROR:This account can’t take up an invitation.',
   tests.d51_val(:'rex', 'select public.join_with_invite(''d51-ivy'')::text')),
  ('and by a code (redeem_invite)', 'ERROR:This account can’t take up an invitation.',
   tests.d51_val(:'rex', 'select public.redeem_invite(''D51A-0001'')::text')),
  ('and so is the rejected fixture', 'ERROR:This account can’t take up an invitation.',
   tests.d51_val('44444444-4444-4444-4444-444444444444', 'select public.redeem_invite_link(''d51-ivy'')'));
insert into tests.results (name, expected, actual) values
  ('nothing written: Rex is still rejected, with no number and no welcome; Ivy has spent nothing and heard nothing; the code is unused',
   'rejected|none|0|0|0|unused',
   (select p.status || '|' || coalesce(p.member_no::text, 'none') from public.profiles p where p.id = :'rex') || '|' ||
   (select count(*)::text from public.activity where recipient_id = :'rex') || '|' ||
   (select count(*)::text from public.profiles where invited_by = :'ivy') || '|' ||
   (select count(*)::text from public.activity where recipient_id = :'ivy') || '|' ||
   (select case when used_by is null and used_at is null then 'unused' else 'used' end from public.invites where code = 'D51A-0001'));
insert into tests.results (name, expected, actual) values
  ('a waitlisted applicant still joins', 'OK:joined',
   tests.d51_val(:'wil', 'select public.redeem_invite_link(''d51-ivy'')'));
insert into tests.results (name, expected, actual) values
  ('and is a member', 'approved', (select status from public.profiles where id = :'wil')),
  ('a suspended account is refused, as before', 'ERROR:This account is suspended',
   tests.d51_val(:'sam', 'select public.redeem_invite_link(''d51-ivy'')'));

-- ---------------------------------------------------------------------------
-- 2. admin_delete_account
-- ---------------------------------------------------------------------------
insert into public.posts (id, author_id, media_type, media_path, thumb_path, filter_id, caption) values
  (:'post', :'ann', 'photo', :'ann' || '/1.jpg', :'ann' || '/1_thumb.jpg', 'kodachrome', 'ann one');
insert into storage.objects (bucket_id, name, owner_id) values
  ('avatars', :'ann' || '/portrait.jpg', :'ann'),
  ('media', :'ann' || '/1.jpg', :'ann'),
  ('thumbnails', :'ann' || '/1_thumb.jpg', :'ann');
create temp table d51_ann_activity as select count(*) as n from public.activity where recipient_id = :'ann';

insert into tests.results (name, expected, actual) values
  ('a member is not an admin', 'ERROR:Admins only',
   tests.d51_val(:'member', format('select public.admin_delete_account(%L, ''under_18'')', :'ann'))),
  ('a signed-out visitor may not call it', 'NO PRIVILEGE',
   tests.d51_val(null, format('select public.admin_delete_account(%L, ''under_18'')', :'ann'))),
  ('an admin does not delete themself here', 'ERROR:Your own account is deleted from Settings → Delete account.',
   tests.d51_val(:'admin', format('select public.admin_delete_account(%L, ''other'')', :'admin'))),
  ('nor another admin', 'ERROR:An admin’s account isn’t deleted from here.',
   tests.d51_val(:'admin', format('select public.admin_delete_account(%L, ''other'')', :'adm2'))),
  ('nor a house account', 'ERROR:A house account isn’t deleted from here.',
   tests.d51_val(:'admin', format('select public.admin_delete_account(%L, ''other'')', :'hou'))),
  ('nor without one of the three reasons', 'ERROR:Say why the account is deleted.,ERROR:Say why the account is deleted.',
   tests.d51_val(:'admin', format('select public.admin_delete_account(%L, ''because'')', :'ann')) || ',' ||
   tests.d51_val(:'admin', format('select public.admin_delete_account(%L, null)', :'ann'))),
  ('nor an account that is not there', 'ERROR:No such account.',
   tests.d51_val(:'admin', format('select public.admin_delete_account(%L, ''other'')', :'nobody'))),
  ('every refusal changed nothing and asked for nothing', 'applied|approved|approved|0|0',
   (select status from public.profiles where id = :'ann') || '|' ||
   (select status from public.profiles where id = :'adm2') || '|' ||
   (select status from public.profiles where id = :'hou') || '|' ||
   (select count(*)::text from public.account_deletions) || '|' ||
   (select count(*)::text from d51_calls where body->>'kind' = 'purge'));

insert into tests.results (name, expected, actual) values
  ('an admin deletes Ann, an applicant, as under 18', 'OK:-',
   tests.d51_val(:'admin', format('select public.admin_delete_account(%L, ''under_18'')', :'ann')));
insert into tests.results (name, expected, actual) values
  ('she is suspended at once', 'suspended', (select status from public.profiles where id = :'ann')),
  ('one record: why, the status she had, no number, which admin, not done yet',
   'under_18|applied|none|' || :'admin' || '|pending', pg_temp.d51_record(:'ann')),
  ('the push function is asked to purge her files, once, by her id', '1|{"id": "' || :'ann' || '", "kind": "purge"}',
   (select count(*)::text from d51_calls where body->>'kind' = 'purge') || '|' ||
   (select body::text from d51_calls where body->>'kind' = 'purge' order by seq limit 1)),
  ('no note to her, and nothing in moderation_actions', 'true|0',
   ((select count(*) from public.activity where recipient_id = :'ann') = (select n from d51_ann_activity))::text || '|' ||
   (select count(*)::text from public.moderation_actions where target_profile_id = :'ann')),
  ('her photograph and her files are still there until the push function has removed them', '1|3',
   (select count(*)::text from public.posts where author_id = :'ann') || '|' ||
   (select count(*)::text from storage.objects where (storage.foldername(name))[1] = :'ann'));
insert into tests.results (name, expected, actual) values
  ('asked again, for another reason', 'OK:-',
   tests.d51_val(:'admin', format('select public.admin_delete_account(%L, ''other'')', :'ann')));
insert into tests.results (name, expected, actual) values
  ('the first record stands, and the purge is asked again', 'under_18|applied|none|' || :'admin' || '|pending|1|2',
   pg_temp.d51_record(:'ann') || '|' ||
   (select count(*)::text from public.account_deletions where profile_id = :'ann') || '|' ||
   (select count(*)::text from d51_calls where body->>'kind' = 'purge'));

-- ---------------------------------------------------------------------------
-- 3. finish_account_deletion, the service role's alone
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('an admin may not call it, nor a member, nor a visitor', 'NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE',
   tests.d51_val(:'admin', format('select public.finish_account_deletion(%L)', :'ann')) || ',' ||
   tests.d51_val(:'member', format('select public.finish_account_deletion(%L)', :'ann')) || ',' ||
   tests.d51_val(null, format('select public.finish_account_deletion(%L)', :'ann'))),
  ('for an account no admin asked to delete: nothing', 'OK:not asked,approved',
   tests.d51_val('service', format('select public.finish_account_deletion(%L)', :'member')) || ',' ||
   (select status from public.profiles where id = :'member'));
insert into tests.results (name, expected, actual) values
  ('for Ann: deleted', 'OK:deleted',
   tests.d51_val('service', format('select public.finish_account_deletion(%L)', :'ann')));
insert into tests.results (name, expected, actual) values
  ('her account, profile, application and photograph are gone, and her files'' rows', '0|0|0|0|0',
   (select count(*)::text from auth.users where id = :'ann') || '|' ||
   (select count(*)::text from public.profiles where id = :'ann') || '|' ||
   (select count(*)::text from public.applications where user_id = :'ann') || '|' ||
   (select count(*)::text from public.posts where id = :'post') || '|' ||
   (select count(*)::text from storage.objects where bucket_id in ('avatars', 'media', 'thumbnails') and (storage.foldername(name))[1] = :'ann')),
  ('the record stays, done, with nothing of hers but the id it is kept under', 'under_18|applied|none|' || :'admin' || '|done',
   pg_temp.d51_record(:'ann')),
  ('asked again: done already', 'OK:done already',
   tests.d51_val('service', format('select public.finish_account_deletion(%L)', :'ann')));
-- Mo, an approved member, asked about (the app asks a member to be
-- suspended first; the database does not), then made an admin before
-- the push function finishes: refused, and still waiting.
insert into tests.results (name, expected, actual) values
  ('an approved member asked about', 'OK:-',
   tests.d51_val(:'admin', format('select public.admin_delete_account(%L, ''other'')', :'mo')));
insert into tests.results (name, expected, actual) values
  ('is suspended too', 'suspended,other|approved',
   (select status from public.profiles where id = :'mo') || ',' ||
   (select reason || '|' || was from public.account_deletions where profile_id = :'mo'));
update public.profiles set role = 'admin', status = 'approved' where id = :'mo';
insert into tests.results (name, expected, actual) values
  ('made an admin since: refused, and still waiting', 'ERROR:An admin’s account isn’t deleted from here.|1|pending',
   tests.d51_val('service', format('select public.finish_account_deletion(%L)', :'mo')) || '|' ||
   (select count(*)::text from auth.users where id = :'mo') || '|' ||
   (select case when done_at is null then 'pending' else 'done' end from public.account_deletions where profile_id = :'mo'));
update public.profiles set role = 'member', status = 'suspended' where id = :'mo';

-- ---------------------------------------------------------------------------
-- 4. the retry job, as pg_cron runs it
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('a deletion not done is asked for again every ten minutes', 'vintage-deletion-retry|*/10 * * * *',
   (select jobname || '|' || schedule from cron.job where jobname = 'vintage-deletion-retry'));
-- Mo's asked six minutes ago, Ned's just now, Ann's done (and asked long ago).
insert into tests.results (name, expected, actual) values
  ('Ned, an applicant, is asked about just now', 'OK:-', tests.d51_val(:'admin', format('select public.admin_delete_account(%L, ''impersonation_or_spam'')', :'ned')));
update public.account_deletions set asked_at = now() - interval '6 minutes' where profile_id = :'mo';
update public.account_deletions set asked_at = now() - interval '2 hours' where profile_id = :'ann';
delete from d51_calls;
do $retry$ begin execute (select command from cron.job where jobname = 'vintage-deletion-retry'); end $retry$;
insert into tests.results (name, expected, actual) values
  ('the job asks again for the one waiting over five minutes, and not for one just asked or one done', 'purge:' || :'mo',
   tests.d51_now('select body->>''kind'' || '':'' || (body->>''id'') from d51_calls order by seq'));
delete from public.account_deletions where profile_id in (:'mo', :'ned');
delete from d51_calls;
do $retry$ begin execute (select command from cron.job where jobname = 'vintage-deletion-retry'); end $retry$;
insert into tests.results (name, expected, actual) values
  ('with nothing waiting, it asks for nothing', '0', (select count(*)::text from d51_calls));

-- ---------------------------------------------------------------------------
-- 5. who may call what, and the record nobody reads but its owner
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('account_deletions: row-level security on, no policies, nothing for members or visitors', 'true|0|false|false',
   (select relrowsecurity::text from pg_class where oid = 'public.account_deletions'::regclass) || '|' ||
   (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'account_deletions') || '|' ||
   has_table_privilege('anon', 'public.account_deletions', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')::text || '|' ||
   has_table_privilege('authenticated', 'public.account_deletions', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')::text),
  ('and a member reading it is refused', 'NO PRIVILEGE',
   tests.d51_val(:'admin', 'select count(*)::text from public.account_deletions')),
  ('admin_delete_account: its owner''s, an empty search path, members only', 'true|{"search_path=\"\""}|true|false',
   (select prosecdef::text || '|' || proconfig::text from pg_proc where oid = 'public.admin_delete_account(uuid,text)'::regprocedure) || '|' ||
   has_function_privilege('authenticated', 'public.admin_delete_account(uuid,text)', 'execute')::text || '|' ||
   has_function_privilege('anon', 'public.admin_delete_account(uuid,text)', 'execute')::text),
  ('finish_account_deletion: its owner''s, an empty search path, the service role''s alone', 'true|{"search_path=\"\""}|false|false|true',
   (select prosecdef::text || '|' || proconfig::text from pg_proc where oid = 'public.finish_account_deletion(uuid)'::regprocedure) || '|' ||
   has_function_privilege('authenticated', 'public.finish_account_deletion(uuid)', 'execute')::text || '|' ||
   has_function_privilege('anon', 'public.finish_account_deletion(uuid)', 'execute')::text || '|' ||
   has_function_privilege('service_role', 'public.finish_account_deletion(uuid)', 'execute')::text),
  ('the three ways in: their owner''s, as their files set the search path, members only', '3',
   (select count(*)::text from pg_proc p
     where p.oid in ('public.redeem_invite_link(text)'::regprocedure, 'public.join_with_invite(text)'::regprocedure, 'public.redeem_invite(text)'::regprocedure)
       and p.prosecdef and p.proconfig = '{search_path=public}'
       and has_function_privilege('authenticated', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute')));

-- ---------------------------------------------------------------------------
-- 6. again over itself, its way back (run as written, twice), and once more
-- ---------------------------------------------------------------------------
create temp table d51_fn as
  select p.oid::regprocedure::text as sig, md5(p.prosrc) as src, p.proacl::text as acl
    from pg_proc p where p.oid in ('public.redeem_invite_link(text)'::regprocedure, 'public.join_with_invite(text)'::regprocedure,
                                   'public.redeem_invite(text)'::regprocedure, 'public.admin_delete_account(uuid,text)'::regprocedure,
                                   'public.finish_account_deletion(uuid)'::regprocedure);
insert into public.account_deletions (profile_id, admin_id, reason, was) values (:'ned', :'admin', 'other', 'applied');
\o /dev/null
\ir ../migrations/0051_a_no_holds_and_admins_delete.sql
\o
insert into tests.results (name, expected, actual) values
  ('applied again over itself: every function as it was, with its grants, one job, the record kept', '5|1|1',
   (select count(*)::text from d51_fn f join pg_proc p on p.oid = f.sig::regprocedure where md5(p.prosrc) = f.src and p.proacl::text = f.acl) || '|' ||
   (select count(*)::text from cron.job where jobname = 'vintage-deletion-retry') || '|' ||
   (select count(*)::text from public.account_deletions where profile_id = :'ned'));
delete from public.account_deletions where profile_id = :'ned';

-- While 0053 is there, its way back stops at its first statement and
-- changes nothing: in the SQL editor the whole paste is one transaction,
-- which the first error undoes; here, a savepoint, every statement after
-- the first refused, and the savepoint undone.
savepoint d51_order;
\set ON_ERROR_STOP 0
\o /dev/null
\ir 0051_rollback.sql
\o
\set ON_ERROR_STOP 1
rollback to savepoint d51_order;
insert into tests.results (name, expected, actual) values
  ('while 0053 is there, its way back stops at once and changes nothing: the job, the table, both functions, the ways in as they were', '1|account_deletions|2|5',
   (select count(*)::text from cron.job where jobname = 'vintage-deletion-retry') || '|' ||
   coalesce(to_regclass('public.account_deletions')::text, '-') || '|' ||
   (select count(*)::text from pg_proc p where p.oid in (to_regprocedure('public.admin_delete_account(uuid,text)'), to_regprocedure('public.finish_account_deletion(uuid)'))) || '|' ||
   (select count(*)::text from d51_fn f join pg_proc p on p.oid = f.sig::regprocedure where md5(p.prosrc) = f.src and p.proacl::text = f.acl));

-- So 0054's and 0053's ways back first, as the guide says (reverse order).
\o /dev/null
\ir 0054_rollback.sql
\ir 0053_rollback.sql
\ir 0051_rollback.sql
\ir 0051_rollback.sql
\o
insert into tests.results (name, expected, actual) values
  ('after its way back: no job, no table, neither function', '0|-|-|-',
   (select count(*)::text from cron.job where jobname = 'vintage-deletion-retry') || '|' ||
   coalesce(to_regclass('public.account_deletions')::text, '-') || '|' ||
   coalesce(to_regprocedure('public.admin_delete_account(uuid,text)')::text, '-') || '|' ||
   coalesce(to_regprocedure('public.finish_account_deletion(uuid)')::text, '-')),
  ('and the three ways in as 0044 and 0039 made them, with the grants they had', 'false,false,false|3',
   tests.d51_now('select (p.prosrc like ''%rejected%'')::text from pg_proc p where p.proname in (''redeem_invite_link'', ''join_with_invite'', ''redeem_invite'') and p.pronamespace = ''public''::regnamespace order by p.proname') || '|' ||
   (select count(*)::text from d51_fn f join pg_proc p on p.oid = f.sig::regprocedure
     where f.sig in ('redeem_invite_link(text)', 'join_with_invite(text)', 'redeem_invite(text)') and p.proacl::text = f.acl
       and p.prosrc like '%This account is suspended%'));
insert into tests.results (name, expected, actual) values
  ('the admins reject Rae', 'OK:-',
   tests.d51_val(:'admin', format('select public.decide_application(%L, ''rejected'')', (select id from public.applications where user_id = :'rae'))));
insert into tests.results (name, expected, actual) values
  ('so a rejected account takes up an invitation again', 'rejected,OK:joined',
   (select status from public.profiles where id = :'rae') || ',' ||
   tests.d51_val(:'rae', 'select public.redeem_invite_link(''d51-ivy'')'));
insert into tests.results (name, expected, actual) values
  ('and is a member', 'approved', (select status from public.profiles where id = :'rae'));

\o /dev/null
\ir ../migrations/0051_a_no_holds_and_admins_delete.sql
\o
insert into tests.results (name, expected, actual) values
  ('0051 applied once more: every function as it was, with its grants, the job and an empty record', '5|1|0',
   (select count(*)::text from d51_fn f join pg_proc p on p.oid = f.sig::regprocedure where md5(p.prosrc) = f.src and p.proacl::text = f.acl) || '|' ||
   (select count(*)::text from cron.job where jobname = 'vintage-deletion-retry') || '|' ||
   (select count(*)::text from public.account_deletions)),
  ('and Rex is refused again', 'ERROR:This account can’t take up an invitation.',
   tests.d51_val(:'rex', 'select public.redeem_invite_link(''d51-ivy'')'));

-- The numbers the joins drew, given back (a rollback does not).
\o /dev/null
select setval('public.member_no_seq', last_value, is_called) from d51_seq;
\o

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, d51_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, d51_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0051 refusal and deletion checks FAILED', v_failed;
  end if;
  raise notice '0051 refusal and deletion checks passed';
end
$verdict$;

rollback;
