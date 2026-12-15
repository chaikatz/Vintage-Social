-- 0056 (supabase/migrations/0056_a_new_username_the_old_one_kept.sql): a
-- new username, the old one kept.
--
-- Ana changes her username: her profile has the new one, and the old one
-- is held for her until 14 days from now. She cannot change it again
-- before then, and is told the day. Ben cannot take her old name, in any
-- case or with spaces round it; a newcomer who signs up with it is given
-- a suffixed name, files an application asking for it, is approved, and
-- keeps the suffixed one; another joins with an invitation and keeps
-- theirs too; the Apply and Join forms' check says it is taken, except
-- to Ana. Ana goes back to it inside the 14 days: the hold ends, the name
-- she leaves is held for nobody (Ben takes it at once), and her next
-- change still waits for the first day she was given. A member whose
-- sign-up name ends in a dot (dotty.) changes it and goes back to it.
-- The rule (format), the reserved names (with a dot or an underscore
-- first, last, doubled or anywhere: admin_, _vintage_, vintage__social,
-- a.pp_review), a house account's or an admin's name with a dot moved
-- (an admin's own is theirs), the names that only contain a reserved word
-- (allowed: the owner's choice), and who may change at all (not a house
-- account, not the App Review account, not an applicant, not a suspended
-- account, not a signed-out visitor). An old name followed to its member
-- while held: for a member, not for an applicant, not across a block, not
-- for an account suspended; for an admin, at any time, and to the member
-- who left it even when another has it now. Fifteen days later, the old
-- name is anyone's and
-- the member may change again. An account deleted takes its history with
-- it and frees the name held for it. Two members asking for one name at
-- one moment, from two sessions: the unique index decides and the one who
-- loses is told it is taken; one member asking twice at one moment: the
-- second waits, then finds the 14 days begun. Who may call what, what a
-- member may write and read; and the way back
-- (supabase/tests/0056_rollback.sql, run as written, twice), which puts
-- username_available and handle_new_user back as 0002 and 0001 made them
-- (read against the runner's copy from before 0023), then 0056 again. The
-- file is applied once at the start, over itself (every migration ran
-- before this file). Runs in one transaction and rolls back.

begin;

create temp table d56_start as select coalesce(max(seq), 0) as seq from tests.results;
create temp table d56_seq as select last_value, is_called from public.member_no_seq;

-- ---------------------------------------------------------------------------
-- 0. two at one moment, from two sessions
-- ---------------------------------------------------------------------------
-- First, before this transaction holds any lock another session would
-- wait for (0056 applied over itself takes the history table). What a
-- session can see is only what is committed, so the two accounts are
-- made, and taken away again, by a session that commits (as
-- 18_writes_0039.sql does).
--   * Two members, one name: the first session (the owner, by hand)
--     gives Xia the name d56.race and does not commit yet; Yan asks for
--     it, finds nobody with it (Xia's change is not committed), and waits
--     on the unique index; once the first commits, Yan is told "That
--     username is taken.", not the database's words.
--   * One member, twice: Yan changes to d56.r1 in an open transaction;
--     Yan asks again, for d56.r2, from a second session, and waits on
--     his own row; once the first is committed, the second finds the
--     change made and the 14 days begun.
create extension if not exists dblink;
select format('host=%s port=%s dbname=%s user=%s', split_part(current_setting('unix_socket_directories'), ',', 1),
              current_setting('port'), current_database(), current_user) as d56_cs \gset
\set rx '0a560000-0000-4000-8000-0000000000c1'
\set ry '0a560000-0000-4000-8000-0000000000c2'
select dblink_connect('d56w0', :'d56_cs');
-- (Anything left from a run that stopped half way is taken away first.)
select dblink_exec('d56w0', format('delete from auth.users where id in (%L, %L)', :'rx', :'ry'));
select dblink_exec('d56w0', format($s$insert into auth.users (id, email, raw_user_meta_data) values
  (%L, 'rx@race56.test', '{"username":"d56.rx"}'), (%L, 'ry@race56.test', '{"username":"d56.ry"}')$s$, :'rx', :'ry'));
select dblink_exec('d56w0', format($s$update public.profiles set status = 'approved', approved_at = now() where id in (%L, %L)$s$, :'rx', :'ry'));
select dblink_connect('d56w1', :'d56_cs');
select dblink_connect('d56w2', :'d56_cs');
select dblink_connect('d56w3', :'d56_cs');
select dblink_exec(c, 'set role authenticated'),
       dblink_exec(c, format('set request.jwt.claims = %L', json_build_object('sub', :'ry', 'role', 'authenticated')::text)),
       dblink_exec(c, $s$set lock_timeout = '10s'$s$)
from (values ('d56w2'), ('d56w3')) v(c);

-- What a query sent without waiting answered: OK and its one value, or the error's words.
create or replace function pg_temp.d56_answer(p_conn text)
returns text
language plpgsql
as $fn$
declare
  v text;
begin
  select x into v from dblink_get_result(p_conn) as t(x text);
  return 'OK:' || coalesce(v, '-');
exception when others then
  return 'ERROR:' || sqlerrm;
end
$fn$;

-- Until a query naming p_like is waiting on a lock (five seconds at most).
create or replace function pg_temp.d56_waiting(p_like text)
returns text
language plpgsql
as $fn$
begin
  for i in 1..50 loop
    perform pg_stat_clear_snapshot();
    exit when exists (select 1 from pg_stat_activity a
                       where a.pid <> pg_backend_pid() and a.wait_event_type = 'Lock' and a.query like p_like);
    perform pg_sleep(0.1);
  end loop;
  return (exists (select 1 from pg_stat_activity a
                   where a.pid <> pg_backend_pid() and a.wait_event_type = 'Lock' and a.query like p_like))::text;
end
$fn$;

-- Two members, one name.
select dblink_exec('d56w1', 'begin');
select dblink_exec('d56w1', format($s$update public.profiles set username = 'd56.race' where id = %L$s$, :'rx'));
select dblink_send_query('d56w2', $s$select public.change_username('d56.race')->>'username'$s$);
select pg_temp.d56_waiting('%change_username(''d56.race'')%') as d56_race_waited \gset
select dblink_exec('d56w1', 'commit');
select pg_temp.d56_answer('d56w2') as d56_race \gset
select count(*) from dblink_get_result('d56w2') as t(x text);

-- One member, twice.
select dblink_exec('d56w3', 'begin');
select x as d56_twice_first from dblink('d56w3', $s$select public.change_username('d56.r1')->>'username'$s$) as t(x text) \gset
select dblink_send_query('d56w2', $s$select public.change_username('d56.r2')->>'username'$s$);
select pg_temp.d56_waiting('%change_username(''d56.r2'')%') as d56_twice_waited \gset
select dblink_exec('d56w3', 'commit');
select pg_temp.d56_answer('d56w2') as d56_twice \gset
select count(*) from dblink_get_result('d56w2') as t(x text);

select x as d56_race_after from dblink('d56w0', format($s$select
     (select string_agg(username, ',' order by username) from public.profiles where id in (%L, %L))
  || '|' || (select string_agg(c.old_username || '>' || c.new_username, ',') from private.username_changes c where c.member_id in (%L, %L))$s$,
  :'rx', :'ry', :'rx', :'ry')) as t(x text) \gset
insert into tests.results (name, expected, actual) values
  ('two members, one name: the second to ask waits on the unique index', 'true', :'d56_race_waited'),
  ('and once the first is committed, is told it is taken, in the app''s words', 'ERROR:That username is taken.', :'d56_race'),
  ('one member, twice at one moment: the first changes', 'd56.r1', :'d56_twice_first'),
  ('the second waits on the member''s own row', 'true', :'d56_twice_waited'),
  ('and then finds the change made and the 14 days begun', 'ERROR:You can change your username again on '
     || to_char((now() + interval '14 days') at time zone 'UTC', 'FMDD FMMonth') || '.', :'d56_twice'),
  ('one name each, one change written', 'd56.r1,d56.race|d56.ry>d56.r1', :'d56_race_after');
select dblink_exec('d56w0', format('delete from auth.users where id in (%L, %L)', :'rx', :'ry'));
select dblink_disconnect(c) from (values ('d56w0'), ('d56w1'), ('d56w2'), ('d56w3')) v(c);

-- ---------------------------------------------------------------------------
-- the file over itself, and the harness
-- ---------------------------------------------------------------------------
-- What 0056 made, to read again after it runs over itself and after its
-- way back and 0056 once more.
create temp table d56_fn as
  select p.oid::regprocedure::text as sig, md5(p.prosrc) as src, p.proacl::text as acl
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where (n.nspname = 'public' and p.proname in ('change_username', 'my_username', 'username_now',
                                               'username_available', 'handle_new_user'))
      or (n.nspname = 'private' and p.proname in ('username_wait', 'username_held', 'username_refusal'));

\o /dev/null
\ir ../migrations/0056_a_new_username_the_old_one_kept.sql
\o

insert into tests.results (name, expected, actual) values
  ('0056 over itself: every function as it was, with its grants', '8',
   (select count(*)::text from d56_fn f join pg_proc p on p.oid = to_regprocedure(f.sig)
     where md5(p.prosrc) = f.src and p.proacl::text is not distinct from f.acl));

-- A statement as a member (null: a signed-out visitor): OK and the first
-- column of the first row ('-' for none), NO PRIVILEGE, or the error's
-- words.
create or replace function tests.d56_val(p_uid text, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v text;
begin
  if p_uid is null then
    execute 'set local role anon';
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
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

-- A member asks for a username: the username they have after, or the refusal.
create or replace function pg_temp.d56_change(p_uid text, p_name text)
returns text
language sql
as $fn$
  select tests.d56_val(p_uid, format('select public.change_username(%L)->>''username''', p_name))
$fn$;

-- The Apply and Join forms' check, as a member (null: before sign-up).
create or replace function pg_temp.d56_available(p_uid text, p_name text)
returns text
language sql
as $fn$
  select tests.d56_val(p_uid, format('select public.username_available(%L)::text', p_name))
$fn$;

-- An old name followed, as a member.
create or replace function pg_temp.d56_now(p_uid text, p_name text)
returns text
language sql
as $fn$
  select tests.d56_val(p_uid, format('select public.username_now(%L)', p_name))
$fn$;

-- Settings' row, as a member: its keys and what each holds ('-' for null).
create or replace function pg_temp.d56_mine(p_uid text)
returns text
language sql
as $fn$
  select tests.d56_val(p_uid,
    'select string_agg(k || ''='' || coalesce(v #>> ''{}'', ''-''), '','' order by k) from jsonb_each(public.my_username()) e(k, v)')
$fn$;

-- The day a wait ends, as the server says it.
create or replace function pg_temp.d56_wait_words(p_at timestamptz)
returns text
language sql
as $fn$
  select 'ERROR:You can change your username again on ' || to_char(p_at at time zone 'UTC', 'FMDD FMMonth') || '.'
$fn$;

\set admin '11111111-1111-1111-1111-111111111111'
\set ana   '0a560000-0000-4000-8000-0000000000a1'
\set ben   '0a560000-0000-4000-8000-0000000000a2'
\set cal   '0a560000-0000-4000-8000-0000000000a3'
\set dee   '0a560000-0000-4000-8000-0000000000a4'
\set house '0a560000-0000-4000-8000-0000000000a5'
\set rev   '0a560000-0000-4000-8000-0000000000a6'
\set appl  '0a560000-0000-4000-8000-0000000000a7'
\set susp  '0a560000-0000-4000-8000-0000000000a8'
\set dot   '0a560000-0000-4000-8000-0000000000a9'
\set jane  '0a560000-0000-4000-8000-0000000000aa'
\set new1  '0a560000-0000-4000-8000-0000000000b1'
\set new2  '0b560000-0000-4000-8000-0000000000b2'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'ana',   'ana@names56.test',   '{"username":"d56.ana","full_name":"Ana"}'),
  (:'ben',   'ben@names56.test',   '{"username":"d56.ben","full_name":"Ben"}'),
  (:'cal',   'cal@names56.test',   '{"username":"d56.cal"}'),
  (:'dee',   'dee@names56.test',   '{"username":"d56.dee"}'),
  (:'house', 'house@names56.test', '{"username":"d56.house"}'),
  (:'rev',   'rev@names56.test',   '{"username":"app_review","full_name":"App Review"}'),
  (:'appl',  'appl@names56.test',  '{"username":"d56.applicant"}'),
  (:'susp',  'susp@names56.test',  '{"username":"d56.suspended"}'),
  (:'dot',   'd56dotty.@names56.test', '{}'),
  (:'jane',  'jane@names56.test',  '{"username":"d56.jane.doe"}');
update public.profiles set status = 'approved', approved_at = now() - interval '30 days'
 where id in (:'ana', :'ben', :'cal', :'dee', :'house', :'rev', :'dot', :'jane');
update public.profiles set is_house = true where id = :'house';
update public.profiles set role = 'admin' where id = :'jane';
update public.profiles set invite_quota = 5 where id = :'ben';
update public.profiles set status = 'suspended' where id = :'susp';

-- ---------------------------------------------------------------------------
-- 1. a change, and the 14 days
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('Settings, before: her name, she may change it, nothing held, no wait',
   'OK:can_change=true,held=-,held_until=-,kept=false,next_change_at=-,username=d56.ana', pg_temp.d56_mine(:'ana')),
  ('Ana changes to d56.anna', 'OK:d56.anna', pg_temp.d56_change(:'ana', 'd56.anna'));
insert into tests.results (name, expected, actual) values
  ('her profile has it; one change written, her old name held for her until 14 days from now',
   'd56.anna|d56.ana>d56.anna|false|true',
   (select username from public.profiles where id = :'ana') || '|' ||
   (select string_agg(old_username || '>' || new_username, ',') from private.username_changes where member_id = :'ana') || '|' ||
   (select bool_or(returned)::text from private.username_changes where member_id = :'ana') || '|' ||
   (select (held_until = now() + interval '14 days')::text from private.username_changes where member_id = :'ana')),
  ('Settings, after: the new name, the old one held, the next change in 14 days',
   'OK:can_change=true,held=d56.ana,held_until=' || (to_jsonb(now() + interval '14 days') #>> '{}')
     || ',kept=false,next_change_at=' || (to_jsonb(now() + interval '14 days') #>> '{}') || ',username=d56.anna',
   pg_temp.d56_mine(:'ana')),
  ('a second change at once is refused, with the day it can be made',
   pg_temp.d56_wait_words(now() + interval '14 days'), pg_temp.d56_change(:'ana', 'd56.anna2'));

-- The same refusal carries the moment itself, for anything that reads it.
do $detail$
declare
  v_detail text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '0a560000-0000-4000-8000-0000000000a1', 'role', 'authenticated')::text, true);
  begin
    perform public.change_username('d56.anna2');
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
  end;
  perform set_config('request.jwt.claims', '', true);
  insert into tests.results (name, expected, actual) values
    ('and its detail is the moment, in UTC', to_char((now() + interval '14 days') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
     coalesce(v_detail, '-'));
end
$detail$;

-- ---------------------------------------------------------------------------
-- 2. the hold: nobody else takes the old name, by any way in
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('Ben asks for her old name: taken', 'ERROR:That username is taken.', pg_temp.d56_change(:'ben', 'd56.ana')),
  ('in capitals, with spaces round it: taken', 'ERROR:That username is taken.', pg_temp.d56_change(:'ben', '  D56.ANA ')),
  ('her new one: taken', 'ERROR:That username is taken.', pg_temp.d56_change(:'ben', 'd56.anna')),
  ('his own, in capitals: already his', 'ERROR:That’s already your username.', pg_temp.d56_change(:'ben', ' D56.BEN ')),
  ('the forms'' check: taken before sign-up, taken to Ben, hers to Ana', 'OK:false|OK:false|OK:true',
   pg_temp.d56_available(null, 'd56.ana') || '|' || pg_temp.d56_available(:'ben', 'D56.Ana') || '|' || pg_temp.d56_available(:'ana', 'd56.ana')),
  ('and her new name is taken to everyone; a free one is free before sign-up', 'OK:false|OK:false|OK:true',
   pg_temp.d56_available(null, 'd56.anna') || '|' || pg_temp.d56_available(:'ana', 'd56.anna') || '|' || pg_temp.d56_available(null, 'd56.free'));

-- Sign-up: a newcomer asks for the held name, and is given it suffixed,
-- as for a name in use. Then their application asks for it, and an
-- admin approves it: the username stays as sign-up made it.
insert into auth.users (id, email, raw_user_meta_data) values
  (:'new1', 'new1@names56.test', '{"username":"d56.ana","full_name":"Newcomer"}');
insert into public.applications (user_id, full_name, desired_username, reason)
values (:'new1', 'Newcomer', 'd56.ana', 'Photographs of the coast.');
insert into tests.results (name, expected, actual) values
  ('a sign-up asking for the held name is given it suffixed', 'true',
   (select (username = 'd56.ana_' || substr(replace(id::text, '-', ''), 1, 6))::text from public.profiles where id = :'new1')),
  ('an admin approves the application that asks for it', 'OK:-',
   tests.d56_val(:'admin', format('select public.decide_application(%L, ''approved'')::text',
                                  (select id from public.applications where user_id = :'new1'))));
insert into tests.results (name, expected, actual) values
  ('approved, the newcomer keeps the suffixed name, and Ana''s hold is as it was', 'approved|true|1',
   (select status from public.profiles where id = :'new1') || '|' ||
   (select (username = 'd56.ana_' || substr(replace(id::text, '-', ''), 1, 6))::text from public.profiles where id = :'new1') || '|' ||
   (select count(*)::text from private.username_changes where member_id = :'ana' and old_username = 'd56.ana' and held_until > now())),
  ('and, a member now, cannot take it either', 'ERROR:That username is taken.', pg_temp.d56_change(:'new1', 'd56.ana'));

-- An invitation taken up: another newcomer, the held name asked for at
-- sign-up, joins with Ben's invitation, and keeps the suffixed name.
insert into auth.users (id, email, raw_user_meta_data) values
  (:'new2', 'new2@names56.test', '{"username":"D56.Ana","full_name":"Second newcomer"}');
insert into public.invitations (code, created_by, expires_at) values ('d56a-name-aaaa', :'ben', now() + interval '30 days');
insert into tests.results (name, expected, actual) values
  ('a second sign-up, asking for it in capitals, joins with an invitation', 'OK:joined',
   tests.d56_val(:'new2', 'select public.redeem_invitation(''d56a-name-aaaa'')'));
insert into tests.results (name, expected, actual) values
  ('a member now, and still under its suffixed name', 'approved|true',
   (select status from public.profiles where id = :'new2') || '|' ||
   (select (username = 'd56.ana_' || substr(replace(id::text, '-', ''), 1, 6))::text from public.profiles where id = :'new2'));

-- ---------------------------------------------------------------------------
-- 3. an old name followed, while it is held
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('to a member, her old name answers her new one, however it is typed', 'OK:d56.anna|OK:d56.anna',
   pg_temp.d56_now(:'ben', 'd56.ana') || '|' || pg_temp.d56_now(:'ben', ' D56.Ana')),
  ('to an admin too', 'OK:d56.anna', pg_temp.d56_now(:'admin', 'd56.ana')),
  ('to an applicant, nothing; to a signed-out visitor, no call', 'OK:-|NO PRIVILEGE',
   pg_temp.d56_now(:'appl', 'd56.ana') || '|' || pg_temp.d56_now(null, 'd56.ana')),
  ('a name someone has now, or one nobody ever left: nothing', 'OK:-|OK:-',
   pg_temp.d56_now(:'cal', 'd56.ben') || '|' || pg_temp.d56_now(:'cal', 'd56.nobody'));
insert into public.blocks (blocker_id, blocked_id) values (:'ana', :'ben');
insert into tests.results (name, expected, actual) values
  ('once Ana has blocked Ben: nothing to Ben, her new name still to Cal', 'OK:-|OK:d56.anna',
   pg_temp.d56_now(:'ben', 'd56.ana') || '|' || pg_temp.d56_now(:'cal', 'd56.ana'));
delete from public.blocks where blocker_id = :'ana' and blocked_id = :'ben';
update public.profiles set status = 'suspended' where id = :'ana';
insert into tests.results (name, expected, actual) values
  ('while Ana is suspended: nothing to a member, her name to an admin', 'OK:-|OK:d56.anna',
   pg_temp.d56_now(:'ben', 'd56.ana') || '|' || pg_temp.d56_now(:'admin', 'd56.ana')),
  ('and she may not change it', 'ERROR:This account is suspended', pg_temp.d56_change(:'ana', 'd56.ana'));
update public.profiles set status = 'approved' where id = :'ana';

-- ---------------------------------------------------------------------------
-- 4. going back
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('inside the 14 days, Ana goes back to her old name', 'OK:d56.ana', pg_temp.d56_change(:'ana', 'd56.ana'));
insert into tests.results (name, expected, actual) values
  ('the hold ends; the going back is written and holds nothing', '0|d56.anna>d56.ana:true:-',
   (select count(*)::text from private.username_changes where member_id = :'ana' and held_until > now()) || '|' ||
   (select old_username || '>' || new_username || ':' || returned || ':' || coalesce(held_until::text, '-')
      from private.username_changes where member_id = :'ana' and returned)),
  ('so the name she left is Ben''s at once', 'OK:d56.anna', pg_temp.d56_change(:'ben', 'd56.anna')),
  ('a name another has now: nothing to a member; to an admin, the member who left it last, under her name now',
   'OK:-|OK:d56.ana', pg_temp.d56_now(:'cal', 'd56.anna') || '|' || pg_temp.d56_now(:'admin', 'd56.anna')),
  ('and her next change still waits for the first day she was given',
   pg_temp.d56_wait_words(now() + interval '14 days'), pg_temp.d56_change(:'ana', 'd56.ana2')),
  ('Settings: her name, nothing held, the same wait',
   'OK:can_change=true,held=-,held_until=-,kept=false,next_change_at=' || (to_jsonb(now() + interval '14 days') #>> '{}') || ',username=d56.ana',
   pg_temp.d56_mine(:'ana')),
  ('the name Ben left is held for him, and Ana cannot take it', 'ERROR:That username is taken.', pg_temp.d56_change(:'ana', 'd56.ben'));

-- A name with a dot last, as sign-up keeps it from an email: hers to
-- leave, and hers to go back to while it is held, though the rule for a
-- new name would refuse it; to anyone else, the rule.
insert into tests.results (name, expected, actual) values
  ('sign-up kept her email''s name, dot and all', 'd56dotty.', (select username from public.profiles where id = :'dot')),
  ('she changes it', 'OK:d56dotty2', pg_temp.d56_change(:'dot', 'd56dotty2'));
insert into tests.results (name, expected, actual) values
  ('Settings offers her the way back to it', 'OK:can_change=true,held=d56dotty.,held_until=' || (to_jsonb(now() + interval '14 days') #>> '{}')
     || ',kept=false,next_change_at=' || (to_jsonb(now() + interval '14 days') #>> '{}') || ',username=d56dotty2',
   pg_temp.d56_mine(:'dot')),
  ('to anyone else it is the rule''s', 'ERROR:A username is 3 to 24 lowercase letters, numbers, dots or underscores, and cannot begin or end with a dot.',
   pg_temp.d56_change(:'cal', 'd56dotty.')),
  ('and she goes back to it', 'OK:d56dotty.', pg_temp.d56_change(:'dot', 'd56dotty.'));
insert into tests.results (name, expected, actual) values
  ('her name again, nothing held', 'd56dotty.|0',
   (select username from public.profiles where id = :'dot') || '|' ||
   (select count(*)::text from private.username_changes where member_id = :'dot' and held_until > now()));

-- ---------------------------------------------------------------------------
-- 5. the rule, the reserved names, the house accounts and the admins
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('too short, too long, a dot first or last, a space, a mark, nothing: the rule, in words',
   'true',
   (select bool_and(pg_temp.d56_change(:'cal', n) =
                    'ERROR:A username is 3 to 24 lowercase letters, numbers, dots or underscores, and cannot begin or end with a dot.')::text
      from unnest(array['ab', 'abcdefghijklmnopqrstuvwxy', '.cal', 'cal.', 'cal smith', 'Cal!', 'cal-smith', '', '   ']) n)),
  ('no name at all: the rule', 'ERROR:A username is 3 to 24 lowercase letters, numbers, dots or underscores, and cannot begin or end with a dot.',
   tests.d56_val(:'cal', 'select public.change_username(null)->>''username''')),
  ('the invitation links'' reserved words and the review account''s, with every dot and underscore taken out, wherever they stand: reserved',
   '-',
   coalesce((select string_agg(n || '=' || pg_temp.d56_change(:'cal', n), ', ')
      from unnest(array['admin', 'vintage_social', 'vintage.social', 'app.store', 'sign_up', 'sign_in', 'Support', 'app.review', 'appreview',
                        'admin_', '_admin', 'vintage_', '_vintage_', 'support_', 'staff_', 'vintage__social', 'v.i.n.t.a.g.e',
                        'app_review_', '_app_review', 'app__review', 'a.pp_review']) n
     where pg_temp.d56_change(:'cal', n) <> 'ERROR:That username is reserved.'), '-')),
  ('names that only contain a reserved word are not reserved (the owner''s choice, APP_STORE_LAUNCH.md)', '-',
   coalesce((select string_agg(n || '=' || coalesce(private.username_refusal(n, :'cal'), 'free'), ', ')
      from unnest(array['vintage.admins', 'vintage_admin', 'vintage.official', 'official.vintage', 'administrator', 'moderator', 'admins']) n
     where private.username_refusal(n, :'cal') is not null), '-')),
  ('the review account''s own name: taken (it has it)', 'ERROR:That username is taken.', pg_temp.d56_change(:'cal', 'app_review')),
  ('a house account''s name, or it with a dot moved or taken out: taken', 'true',
   (select bool_and(pg_temp.d56_change(:'cal', n) = 'ERROR:That username is taken.')::text
      from unnest(array['d56.house', 'd56_house', 'd56house', 'd.56house']) n)),
  ('an admin''s name, or it with a dot moved, added or taken out: taken', '-',
   coalesce((select string_agg(n || '=' || pg_temp.d56_change(:'cal', n), ', ')
      from unnest(array['d56.jane.doe', 'd56janedoe', 'd56_jane_doe', 'd56.janedoe_', '_d56jane.doe']) n
     where pg_temp.d56_change(:'cal', n) <> 'ERROR:That username is taken.'), '-')),
  ('none of those changed anything', 'd56.cal|0',
   (select username from public.profiles where id = :'cal') || '|' ||
   (select count(*)::text from private.username_changes where member_id = :'cal')),
  ('24 characters, dots and underscores inside, typed in capitals: allowed, lowercase', 'OK:c.a_l.0123456789_abcdefg',
   pg_temp.d56_change(:'cal', 'C.A_L.0123456789_ABCDEFG')),
  ('an admin''s own name, with its dots moved: hers to take', 'OK:d56_jane_doe', pg_temp.d56_change(:'jane', 'd56_jane_doe'));

-- ---------------------------------------------------------------------------
-- 6. who may change at all
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('a house account', 'ERROR:A house account keeps its username.', pg_temp.d56_change(:'house', 'd56.home')),
  ('the App Review account', 'ERROR:This account’s username is kept.', pg_temp.d56_change(:'rev', 'd56.reviewer')),
  ('an applicant', 'ERROR:Only approved members can change their username.', pg_temp.d56_change(:'appl', 'd56.appl2')),
  ('a rejected account', 'ERROR:Only approved members can change their username.',
   pg_temp.d56_change('44444444-4444-4444-4444-444444444444', 'd56.rejected2')),
  ('a suspended account', 'ERROR:This account is suspended', pg_temp.d56_change(:'susp', 'd56.susp2')),
  ('a signed-out visitor: no call, to any of the three', 'NO PRIVILEGE|NO PRIVILEGE|NO PRIVILEGE',
   pg_temp.d56_change(null, 'd56.anon') || '|' || tests.d56_val(null, 'select public.my_username()::text') || '|' || pg_temp.d56_now(null, 'd56.ana')),
  ('Settings for each: the house account, the review account (kept), the applicant',
   'OK:can_change=false,held=-,held_until=-,kept=false,next_change_at=-,username=d56.house'
   || '|OK:can_change=false,held=-,held_until=-,kept=true,next_change_at=-,username=app_review'
   || '|OK:can_change=false,held=-,held_until=-,kept=false,next_change_at=-,username=d56.applicant',
   pg_temp.d56_mine(:'house') || '|' || pg_temp.d56_mine(:'rev') || '|' || pg_temp.d56_mine(:'appl')),
  ('an account with no profile: nothing', 'OK:-', tests.d56_val('0a560000-0000-4000-8000-0000000000ff', 'select public.my_username()::text')),
  ('none of them changed', 'd56.house,app_review,d56.applicant,d56.suspended',
   (select string_agg(username, ',' order by array_position(array[:'house', :'rev', :'appl', :'susp']::uuid[], id))
      from public.profiles where id in (:'house', :'rev', :'appl', :'susp')));

-- ---------------------------------------------------------------------------
-- 7. fifteen days later
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('Dee changes to d56.dee2', 'OK:d56.dee2', pg_temp.d56_change(:'dee', 'd56.dee2'));
update private.username_changes
   set changed_at = changed_at - interval '15 days', held_until = held_until - interval '15 days'
 where member_id = :'dee';
insert into tests.results (name, expected, actual) values
  ('fifteen days later her old name opens nobody for a member; an admin still finds her', 'OK:-|OK:d56.dee2',
   pg_temp.d56_now(:'ben', 'd56.dee') || '|' || pg_temp.d56_now(:'admin', 'd56.dee')),
  ('the forms'' check says it is free', 'OK:true', pg_temp.d56_available(null, 'd56.dee')),
  ('Settings: nothing held, no wait', 'OK:can_change=true,held=-,held_until=-,kept=false,next_change_at=-,username=d56.dee2',
   pg_temp.d56_mine(:'dee'));
insert into tests.results (name, expected, actual) values
  ('Ana, still waiting, is told her day, not that it is taken', pg_temp.d56_wait_words(now() + interval '14 days'),
   pg_temp.d56_change(:'ana', 'd56.dee')),
  ('a member with no wait takes it', 'OK:d56.dee', pg_temp.d56_change(:'new1', 'd56.dee')),
  ('and Dee may change again', 'OK:d56.dee3', pg_temp.d56_change(:'dee', 'd56.dee3'));

-- ---------------------------------------------------------------------------
-- 8. what a member may write and read
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('a member writes no username but through change_username', 'NO PRIVILEGE',
   tests.d56_val(:'ben', format('update public.profiles set username = ''d56.direct'' where id = %L returning username', :'ben'))),
  ('nor reads the history, nor a signed-out visitor', 'NO PRIVILEGE|NO PRIVILEGE',
   tests.d56_val(:'ben', 'select count(*)::text from private.username_changes') || '|' ||
   tests.d56_val(null, 'select count(*)::text from private.username_changes')),
  ('nor calls the helpers', 'NO PRIVILEGE|NO PRIVILEGE|NO PRIVILEGE',
   tests.d56_val(:'ben', 'select private.username_held(''d56.dee2'', null)::text') || '|' ||
   tests.d56_val(:'ben', 'select private.username_refusal(''d56.x'', null)') || '|' ||
   tests.d56_val(:'ben', 'select private.username_wait()::text')),
  ('profiles'' column grants as script 12''s row 50 reads them, username not among them',
   'profiles: whole table false, file none, change avatar_url bio city full_name is_private, visitors none',
   'profiles: whole table ' || (select coalesce(bool_or(split_part(split_part(x::text, '=', 2), '/', 1) ~ '[aw]'), false)
        from pg_class c, unnest(c.relacl) x
       where c.oid = 'public.profiles'::regclass and split_part(x::text, '=', 1) in ('anon', 'authenticated'))::text
     || ', file ' || coalesce((select string_agg(a.attname, ' ' order by a.attname collate "C") from pg_attribute a, unnest(a.attacl) x
        where a.attrelid = 'public.profiles'::regclass and a.attnum > 0 and split_part(x::text, '=', 1) = 'authenticated'
          and split_part(split_part(x::text, '=', 2), '/', 1) ~ 'a'), 'none')
     || ', change ' || coalesce((select string_agg(a.attname, ' ' order by a.attname collate "C") from pg_attribute a, unnest(a.attacl) x
        where a.attrelid = 'public.profiles'::regclass and a.attnum > 0 and split_part(x::text, '=', 1) = 'authenticated'
          and a.attname <> 'show_member_no'
          and split_part(split_part(x::text, '=', 2), '/', 1) ~ 'w'), 'none')
     || ', visitors ' || coalesce((select string_agg(a.attname, ' ' order by a.attname collate "C") from pg_attribute a, unnest(a.attacl) x
        where a.attrelid = 'public.profiles'::regclass and a.attnum > 0 and split_part(x::text, '=', 1) = 'anon'
          and split_part(split_part(x::text, '=', 2), '/', 1) ~ '[aw]'), 'none')),
  ('the history: row-level security on, no policies, nothing for members or visitors', 'true|0|false',
   (select relrowsecurity::text from pg_class where oid = 'private.username_changes'::regclass) || '|' ||
   (select count(*)::text from pg_policies where schemaname = 'private' and tablename = 'username_changes') || '|' ||
   (select bool_or(has_table_privilege(r, 'private.username_changes', p))::text
      from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) p));

-- ---------------------------------------------------------------------------
-- 9. who may call what
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('change_username, my_username, username_now: run as their owner with an empty search path, members only', '3',
   (select count(*)::text from pg_proc p
     where p.oid in ('public.change_username(text)'::regprocedure, 'public.my_username()'::regprocedure,
                     'public.username_now(text)'::regprocedure)
       and p.prosecdef and p.proconfig @> array['search_path=""']
       and has_function_privilege('authenticated', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute')
       and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0))),
  ('the three helpers: in private, run as their caller with an empty search path, nobody''s to call', '3',
   (select count(*)::text from pg_proc p
     where p.oid in ('private.username_wait()'::regprocedure, 'private.username_held(text,uuid)'::regprocedure,
                     'private.username_refusal(text,uuid)'::regprocedure)
       and not p.prosecdef and p.proconfig @> array['search_path=""']
       and not has_function_privilege('authenticated', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute')
       and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0))),
  ('username_available: still the signed-out visitor''s, as its owner, search path public', 'true|true|true|{search_path=public}',
   has_function_privilege('anon', 'public.username_available(text)', 'execute')::text || '|' ||
   has_function_privilege('authenticated', 'public.username_available(text)', 'execute')::text || '|' ||
   (select prosecdef::text from pg_proc where oid = 'public.username_available(text)'::regprocedure) || '|' ||
   (select proconfig::text from pg_proc where oid = 'public.username_available(text)'::regprocedure)),
  ('handle_new_user: nobody''s to call, still the sign-up trigger''s', 'false|false|false|on_auth_user_created',
   has_function_privilege('anon', 'public.handle_new_user()', 'execute')::text || '|' ||
   has_function_privilege('authenticated', 'public.handle_new_user()', 'execute')::text || '|' ||
   (select bool_or(a.grantee = 0)::text from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.handle_new_user()'::regprocedure) || '|' ||
   (select string_agg(t.tgname, ',') from pg_trigger t where t.tgfoid = 'public.handle_new_user()'::regprocedure));

-- ---------------------------------------------------------------------------
-- 10. an account deleted
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('before: Dee''s two changes, d56.dee2 held for her', '2|OK:false',
   (select count(*)::text from private.username_changes where member_id = :'dee') || '|' || pg_temp.d56_available(null, 'd56.dee2'));
delete from auth.users where id = :'dee';
insert into tests.results (name, expected, actual) values
  ('deleted: her history goes with her, and the name held for her is free at once', '0|OK:true|OK:-',
   (select count(*)::text from private.username_changes where member_id = :'dee') || '|' ||
   pg_temp.d56_available(null, 'd56.dee2') || '|' || pg_temp.d56_now(:'admin', 'd56.dee2'));

-- ---------------------------------------------------------------------------
-- 11. its way back (run as written, twice), and 0056 again
-- ---------------------------------------------------------------------------
\o /dev/null
\ir 0056_rollback.sql
\ir 0056_rollback.sql
\o
insert into tests.results (name, expected, actual) values
  ('after its way back: none of its functions, no history', '-|-|-|-|-|-|-',
   coalesce(to_regprocedure('public.change_username(text)')::text, '-') || '|' ||
   coalesce(to_regprocedure('public.my_username()')::text, '-') || '|' ||
   coalesce(to_regprocedure('public.username_now(text)')::text, '-') || '|' ||
   coalesce(to_regprocedure('private.username_wait()')::text, '-') || '|' ||
   coalesce(to_regprocedure('private.username_held(text,uuid)')::text, '-') || '|' ||
   coalesce(to_regprocedure('private.username_refusal(text,uuid)')::text, '-') || '|' ||
   coalesce(to_regclass('private.username_changes')::text, '-')),
  ('username_available and handle_new_user as 0002 and 0001 made them (the runner''s copy from before 0023), with the same grants', '2|2',
   (select count(*)::text from before_0023.functions b
     where b.signature in ('username_available(text)', 'handle_new_user()')
       and b.definition = pg_get_functiondef(to_regprocedure('public.' || b.signature))) || '|' ||
   (select count(*)::text from d56_fn f join pg_proc p on p.oid = to_regprocedure(f.sig)
     where f.sig in ('username_available(text)', 'handle_new_user()') and p.proacl::text is not distinct from f.acl)),
  ('usernames already changed stay as they are', 'd56.ana|d56.anna|d56.dee',
   (select username from public.profiles where id = :'ana') || '|' ||
   (select username from public.profiles where id = :'ben') || '|' ||
   (select username from public.profiles where id = :'new1'));

\o /dev/null
\ir ../migrations/0056_a_new_username_the_old_one_kept.sql
\o
insert into tests.results (name, expected, actual) values
  ('0056 applied once more: every function as it was, with its grants; the history again, empty', '8|private.username_changes|0',
   (select count(*)::text from d56_fn f join pg_proc p on p.oid = to_regprocedure(f.sig)
     where md5(p.prosrc) = f.src and p.proacl::text is not distinct from f.acl) || '|' ||
   coalesce(to_regclass('private.username_changes')::text, '-') || '|' ||
   (select count(*)::text from private.username_changes)),
  ('and a member may change again, from nothing', 'OK:d56.ana.again', pg_temp.d56_change(:'ana', 'd56.ana.again'));

-- The numbers the approvals drew, given back (a rollback does not).
\o /dev/null
select setval('public.member_no_seq', last_value, is_called) from d56_seq;
\o

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, d56_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, d56_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0056 username checks FAILED', v_failed;
  end if;
  raise notice '0056 username checks passed';
end
$verdict$;

rollback;
