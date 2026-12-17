-- 0057 (supabase/migrations/0057_the_first_hundred_keys.sql): the first
-- hundred keys.
--
-- The file over itself first (every migration ran before this file), with
-- 0058 after it, as the migrations run (0058 replaces two of the eighteen,
-- and widens a key's Nº to any whole number from 1): its eighteen
-- functions as they were, with their grants; then the keys 0058 gave the
-- members let in before this file, set aside. Who may do what: the
-- four tables are nobody's but their owner's (not a signed-out visitor's,
-- not a member's, not an admin's: everything goes through the functions);
-- a signed-out visitor calls none of the fourteen; a member is told
-- "Admins only" by the seven for admins, and may call neither the five
-- for the service role nor the four helpers. Then the story. An admin
-- issues Nº 14 to Ana: she sees it, Ben sees nothing, and no answer
-- carries its door code; the refusals (Nº 0, -1 and none, Nº 14 again, a
-- second key for Ana, a suspended member, an applicant, a house account,
-- nobody, a member who is not an admin). Three evenings, and the
-- refusals of a name or a day; the list, the latest first, and at most a
-- hundred. Reception at the first evening: Ana's card admits her, then
-- says she is already in, since the first time (moved an hour back), in
-- any case and with spaces round it; an unknown code, an empty one and
-- none; Ben by hand, with no key, then already in; a suspended member, a
-- house account and an applicant are not members; nobody, and no such
-- evening. Ana reports her key lost: her card now says so, her profile
-- shows no key, and nothing is recorded; issued again, Nº 14 is a new row
-- with a new code, and the old card stays refused. A key made with a chip
-- and not yet handed over is handed to Ben as the same row; revoked, then
-- issued again as a new one; the refusals of a status. The tables' own
-- guards, as the owner. The service role: a member's card (not a
-- suspended member's), any card by its serial (void when not live), a
-- device registered (created, exists, unknown), the cards changed since a
-- tag, and unregistered. Ana's account deleted: her keys stay, without
-- her, her admissions and registrations go, and her Nº is free again once
-- revoked. The member numbers' sequence is as it was. And the way back
-- (0058's first, supabase/tests/0058_rollback.sql, as 0058 says; then
-- supabase/tests/0057_rollback.sql, run as written, twice), then 0057 and
-- 0058 again. Runs in one transaction and rolls back.
--
-- A write and the check of what it wrote are never one statement: a
-- statement reads the tables as they were when it began, whatever the
-- functions it calls write.

begin;

create temp table k57_start as select coalesce(max(seq), 0) as seq from tests.results;
create temp table k57_seq as select last_value, is_called from public.member_no_seq;

-- ---------------------------------------------------------------------------
-- 0. the file over itself
-- ---------------------------------------------------------------------------
create temp table k57_fn as
  select p.oid::regprocedure::text as sig, md5(p.prosrc) as src, p.proacl::text as acl
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where (n.nspname = 'public' and p.proname in ('my_key', 'report_my_key_lost', 'admin_list_keys', 'admin_issue_key',
                                               'admin_set_key_status', 'admin_create_event', 'admin_list_events',
                                               'reception_admit', 'reception_admit_member', 'wallet_key_for_member',
                                               'wallet_key_by_serial', 'wallet_register', 'wallet_unregister',
                                               'wallet_updated_serials'))
      or (n.nspname = 'private' and p.proname in ('new_door_code', 'key_record', 'admission', 'admit'));

\o /dev/null
\ir ../migrations/0057_the_first_hundred_keys.sql
\ir ../migrations/0058_every_member_a_key.sql
\o

insert into tests.results (name, expected, actual) values
  ('0057 over itself, then 0058: its eighteen functions as they were, with their grants', '18|18',
   (select count(*)::text from k57_fn) || '|' ||
   (select count(*)::text from k57_fn f join pg_proc p on p.oid = to_regprocedure(f.sig)
     where md5(p.prosrc) = f.src and p.proacl::text is not distinct from f.acl));

-- 0058 gives every member let in their key, so the members the files
-- before this one let in hold theirs (04_invite_links.sql's two, and the
-- fixtures' founder, the admin here). This file asks its questions of keys
-- from none: theirs are set aside, until its rollback.
delete from public.member_keys;

-- A statement as a member (null: a signed-out visitor; 'service': the
-- service role, as the wallet functions call): OK and the first column of
-- the first row ('-' for none), NO PRIVILEGE, or the error's words.
create or replace function tests.k57_val(p_uid text, p_sql text)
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

-- The same, for a function that answers JSON: the answer (null for none),
-- or {"error": the error's words}.
create or replace function tests.k57_json(p_uid text, p_sql text)
returns jsonb
language plpgsql
as $fn$
declare
  v jsonb;
begin
  if p_uid = 'service' then
    execute 'set local role service_role';
    perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  else
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  end if;
  begin
    execute p_sql into v;
  exception when others then
    v := jsonb_build_object('error', sqlerrm);
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

-- A statement as the owner: OK, or the SQLSTATE that stopped it (undone).
create or replace function pg_temp.k57_try(p_sql text)
returns text
language plpgsql
as $fn$
begin
  execute p_sql;
  return 'OK';
exception when others then
  return sqlstate;
end
$fn$;

-- A key as Admin → Keys has it: Nº|status|holder|has_chip, 'none', or the error.
create or replace function pg_temp.k57_rec(j jsonb)
returns text
language sql
as $fn$
  select case when j is null or jsonb_typeof(j) = 'null' then 'none'
              when j ? 'error' then 'ERROR:' || (j ->> 'error')
              else (j ->> 'key_no') || '|' || (j ->> 'status') || '|'
                   || coalesce(j #>> '{holder,username}', 'no holder') || '|' || (j ->> 'has_chip') end
$fn$;

-- An admission as Reception has it: outcome|member|Nº|key status|whether
-- the key's status has a time|in or not|the evening's count; or the error.
create or replace function pg_temp.k57_adm(j jsonb)
returns text
language sql
as $fn$
  select case when j is null then 'none'
              when j ? 'error' then 'ERROR:' || (j ->> 'error')
              else (j ->> 'outcome') || '|' || coalesce(j #>> '{member,username}', 'nobody') || '|'
                   || coalesce(j ->> 'key_no', 'no key') || '|' || coalesce(j ->> 'key_status', 'no status') || '|'
                   || case when j ->> 'key_status_at' is null then 'untimed' else 'timed' end || '|'
                   || case when j ->> 'entered_at' is null then 'not in' else 'in' end || '|'
                   || (j ->> 'admitted') end
$fn$;

-- A card's key as the service role has it: Nº|live|username|full name.
create or replace function pg_temp.k57_pass(j jsonb)
returns text
language sql
as $fn$
  select case when j is null or jsonb_typeof(j) = 'null' then 'none'
              when j ? 'error' then 'ERROR:' || (j ->> 'error')
              else (j ->> 'key_no') || '|' || (j ->> 'live') || '|[' || (j ->> 'username') || ']|'
                   || coalesce(j ->> 'full_name', 'no name') end
$fn$;

-- Every answer worth keeping, in order: JSON, and text.
create temp table k57_said (n serial, what text, said jsonb);
create temp table k57_says (n serial, what text, said text);

\set admin  '11111111-1111-1111-1111-111111111111'
\set ana    '0a570000-0000-4000-8000-0000000000a1'
\set ben    '0a570000-0000-4000-8000-0000000000a2'
\set cal    '0a570000-0000-4000-8000-0000000000a3'
\set dee    '0a570000-0000-4000-8000-0000000000a4'
\set hou    '0a570000-0000-4000-8000-0000000000a5'
\set appl   '0a570000-0000-4000-8000-0000000000a6'
\set nobody '0a570000-0000-4000-8000-0000000000ff'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'ana',  'ana@keys57.test',  '{"username":"k57.ana","full_name":"Ana Duarte"}'),
  (:'ben',  'ben@keys57.test',  '{"username":"k57.ben"}'),
  (:'cal',  'cal@keys57.test',  '{"username":"k57.cal","full_name":"Cal Moreno"}'),
  (:'dee',  'dee@keys57.test',  '{"username":"k57.dee"}'),
  (:'hou',  'hou@keys57.test',  '{"username":"k57.house"}'),
  (:'appl', 'appl@keys57.test', '{"username":"k57.applicant"}');
update public.profiles set status = 'approved', approved_at = now() - interval '30 days' where id in (:'ana', :'ben', :'cal');
update public.profiles set status = 'suspended' where id = :'dee';
update public.profiles set status = 'approved', approved_at = now() - interval '30 days', is_house = true where id = :'hou';

-- ---------------------------------------------------------------------------
-- 1. who may do what
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('the four tables: row-level security on, no policies', 'true,true,true,true|0',
   (select string_agg(c.relrowsecurity::text, ',' order by c.relname) from pg_class c
     where c.oid in ('public.member_keys'::regclass, 'public.club_events'::regclass,
                     'public.event_entries'::regclass, 'public.wallet_registrations'::regclass)) || '|' ||
   (select count(*)::text from pg_policies
     where schemaname = 'public' and tablename in ('member_keys', 'club_events', 'event_entries', 'wallet_registrations'))),
  ('no privilege on them for members or signed-out visitors, of any kind', 'false',
   (select bool_or(has_table_privilege(r, t, p))::text
      from unnest(array['anon', 'authenticated']) r,
           unnest(array['public.member_keys', 'public.club_events', 'public.event_entries', 'public.wallet_registrations']) t,
           unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p));

-- Each table asked everything, by a signed-out visitor, a member and an admin.
insert into tests.results (name, expected, actual)
select 'the four tables: ' || w.who || ' may not ' || s.verb || ' any of them',
       'NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE',
       string_agg(tests.k57_val(w.uid, format(s.stmt, t.tbl, t.col)), ',' order by t.n)
  from (values (1, 'a signed-out visitor', null), (2, 'a member', :'ben'), (3, 'an admin', :'admin')) w(o, who, uid)
 cross join (values (1, 'select', 'select count(*)::text from public.%s'),
                    (2, 'insert', 'insert into public.%s default values'),
                    (3, 'update', 'update public.%1$s set %2$s = now()'),
                    (4, 'delete', 'delete from public.%s')) s(o, verb, stmt)
 -- With a time column each has (an admission keeps entered_at), so the update is refused for its privilege alone.
 cross join (values (1, 'member_keys', 'created_at'), (2, 'club_events', 'created_at'), (3, 'event_entries', 'entered_at'),
                    (4, 'wallet_registrations', 'created_at')) t(n, tbl, col)
 group by w.o, w.who, s.o, s.verb
 order by w.o, s.o;

insert into tests.results (name, expected, actual) values
  ('the nine for members and admins: as their owner, an empty search path, members only', '9',
   (select count(*)::text from pg_proc p
     where p.oid in ('public.my_key()'::regprocedure, 'public.report_my_key_lost()'::regprocedure,
                     'public.admin_list_keys()'::regprocedure, 'public.admin_issue_key(integer,uuid)'::regprocedure,
                     'public.admin_set_key_status(integer,text)'::regprocedure, 'public.admin_create_event(text,date)'::regprocedure,
                     'public.admin_list_events()'::regprocedure, 'public.reception_admit(uuid,text)'::regprocedure,
                     'public.reception_admit_member(uuid,uuid)'::regprocedure)
       and p.prosecdef and p.proconfig @> array['search_path=""']
       and has_function_privilege('authenticated', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute')
       and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0))),
  ('the five for the service role: as their owner, an empty search path, the service role''s alone', '5',
   (select count(*)::text from pg_proc p
     where p.oid in ('public.wallet_key_for_member(uuid)'::regprocedure, 'public.wallet_key_by_serial(uuid)'::regprocedure,
                     'public.wallet_register(text,text,uuid)'::regprocedure, 'public.wallet_unregister(text,uuid)'::regprocedure,
                     'public.wallet_updated_serials(text,timestamptz)'::regprocedure)
       and p.prosecdef and p.proconfig @> array['search_path=""']
       and has_function_privilege('service_role', p.oid, 'execute')
       and not has_function_privilege('authenticated', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute')
       and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0))),
  ('the four helpers: in private, as their caller, an empty search path, nobody''s to call', '4',
   (select count(*)::text from pg_proc p
     where p.oid in ('private.new_door_code()'::regprocedure, 'private.key_record(uuid)'::regprocedure,
                     'private.admission(uuid,text,uuid,uuid,timestamptz)'::regprocedure,
                     'private.admit(uuid,uuid,uuid,text)'::regprocedure)
       and not p.prosecdef and p.proconfig @> array['search_path=""']
       and not has_function_privilege('authenticated', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute')
       and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)));

-- Every function, called: kind 'member' (a member's own), 'admin', 'wallet' and 'helper'.
create temp table k57_calls (n serial, kind text, stmt text);
insert into k57_calls (kind, stmt) values
  ('member', 'select public.my_key()::text'),
  ('member', 'select public.report_my_key_lost()::text'),
  ('admin',  'select public.admin_list_keys()::text'),
  ('admin',  format('select public.admin_issue_key(1, %L)::text', :'ben')),
  ('admin',  'select public.admin_set_key_status(1, ''lost'')::text'),
  ('admin',  'select public.admin_create_event(''An evening'', current_date)::text'),
  ('admin',  'select public.admin_list_events()::text'),
  ('admin',  format('select public.reception_admit(%L, ''VK1'')::text', :'nobody')),
  ('admin',  format('select public.reception_admit_member(%L, %L)::text', :'nobody', :'ben')),
  ('wallet', format('select public.wallet_key_for_member(%L)::text', :'ben')),
  ('wallet', format('select public.wallet_key_by_serial(%L)::text', :'nobody')),
  ('wallet', format('select public.wallet_register(''dev'', ''tok'', %L)', :'nobody')),
  ('wallet', format('select public.wallet_unregister(''dev'', %L)::text', :'nobody')),
  ('wallet', 'select public.wallet_updated_serials(''dev'', null)::text'),
  ('helper', 'select private.new_door_code()'),
  ('helper', format('select private.key_record(%L)::text', :'nobody')),
  ('helper', format('select private.admission(%L, ''admitted'', null, null, null)::text', :'nobody')),
  ('helper', format('select private.admit(%L, %L, null, ''card'')::text', :'nobody', :'ben'));

insert into tests.results (name, expected, actual) values
  ('a signed-out visitor may call none of the fourteen, nor the helpers',
   (select string_agg('NO PRIVILEGE', ',') from generate_series(1, 18)),
   (select string_agg(tests.k57_val(null, c.stmt), ',' order by c.n) from k57_calls c)),
  ('a member is told "Admins only" by the seven for admins',
   (select string_agg('ERROR:Admins only', ',') from generate_series(1, 7)),
   (select string_agg(tests.k57_val(:'ben', c.stmt), ',' order by c.n) from k57_calls c where c.kind = 'admin')),
  ('and may call neither the five for the service role nor the four helpers',
   (select string_agg('NO PRIVILEGE', ',') from generate_series(1, 9)),
   (select string_agg(tests.k57_val(:'ben', c.stmt), ',' order by c.n) from k57_calls c where c.kind in ('wallet', 'helper'))),
  ('nor may an admin: they are the service role''s, and the helpers nobody''s',
   (select string_agg('NO PRIVILEGE', ',') from generate_series(1, 9)),
   (select string_agg(tests.k57_val(:'admin', c.stmt), ',' order by c.n) from k57_calls c where c.kind in ('wallet', 'helper')));

insert into tests.results (name, expected, actual) values
  ('nothing was written by any of it', '0|0|0|0',
   (select count(*)::text from public.member_keys) || '|' || (select count(*)::text from public.club_events) || '|' ||
   (select count(*)::text from public.event_entries) || '|' || (select count(*)::text from public.wallet_registrations));

-- ---------------------------------------------------------------------------
-- 2. a key issued
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('before any key: Ana''s my_key is null, and the admins'' list an empty array', 'OK:-|OK:[]',
   tests.k57_val(:'ana', 'select public.my_key()::text') || '|' || tests.k57_val(:'admin', 'select public.admin_list_keys()::text'));

insert into k57_said (what, said) values
  ('issue 14 to ana', tests.k57_json(:'admin', format('select public.admin_issue_key(14, %L)', :'ana')));
select door_code as ana_code, id as ana_key from public.member_keys where holder_id = :'ana' and status = 'issued' \gset

insert into tests.results (name, expected, actual) values
  ('an admin issues Nº 14 to Ana: the key as Admin → Keys shows it', '14|issued|k57.ana|false',
   (select pg_temp.k57_rec(said) from k57_said where what = 'issue 14 to ana')),
  ('her name, her status, the admin who issued it by username, when, and its id', 'Ana Duarte|approved|true|true|true',
   (select (said #>> '{holder,full_name}') || '|' || (said #>> '{holder,status}') || '|'
           || ((said ->> 'issued_by') = (select username from public.profiles where id = :'admin'))::text || '|'
           || ((said ->> 'issued_at')::timestamptz = now())::text || '|'
           || ((said ->> 'id') = :'ana_key')::text
      from k57_said where what = 'issue 14 to ana')),
  ('its fields, exactly, and the holder''s: no door code among them',
   'created_at,has_chip,holder,id,issued_at,issued_by,key_no,status,status_changed_at|avatar_url,full_name,id,member_no,status,username',
   (select string_agg(k, ',' order by k) from k57_said s, jsonb_object_keys(s.said) y(k) where s.what = 'issue 14 to ana') || '|' ||
   (select string_agg(k, ',' order by k) from k57_said s, jsonb_object_keys(s.said -> 'holder') y(k) where s.what = 'issue 14 to ana')),
  ('stored: the holder, the issuing admin, and a door code of VK1 and 64 upper-case hexadecimal characters', 'true|true|true|67|true',
   (select (k.holder_id = :'ana')::text || '|' || (k.issued_by = :'admin')::text || '|' || (k.status_changed_by = :'admin')::text || '|'
           || char_length(k.door_code)::text || '|' || (k.door_code ~ '^VK1[0-9A-F]{64}$')::text
      from public.member_keys k where k.id = :'ana_key')),
  ('two door codes are never one', 'true', (private.new_door_code() <> private.new_door_code())::text),
  ('Ana''s key, as her profile reads it: Nº 14, its id and day, nothing else', 'OK:14|OK:id,issued_at,key_no|true',
   tests.k57_val(:'ana', 'select public.my_key() ->> ''key_no''') || '|' ||
   tests.k57_val(:'ana', 'select string_agg(k, '','' order by k) from jsonb_object_keys(public.my_key()) y(k)') || '|' ||
   (tests.k57_val(:'ana', 'select public.my_key() ->> ''id''') = ('OK:' || :'ana_key'))::text),
  ('Ben holds none', 'OK:-', tests.k57_val(:'ben', 'select public.my_key()::text')),
  ('neither my_key nor the admins'' list answers the door code', 'OK:false|OK:0',
   tests.k57_val(:'ana', format('select (public.my_key()::text like %L)::text', '%' || :'ana_code' || '%')) || '|' ||
   tests.k57_val(:'admin', format('select count(*)::text from jsonb_array_elements(public.admin_list_keys()) x(e) where e::text like %L',
                                  '%' || :'ana_code' || '%'))),
  ('the refusals of a number (0058: a whole number from 1): 0, -1 and none',
   'ERROR:A key’s number is a whole number from 1.|ERROR:A key’s number is a whole number from 1.|ERROR:A key’s number is a whole number from 1.',
   tests.k57_val(:'admin', format('select public.admin_issue_key(0, %L)::text', :'ben')) || '|' ||
   tests.k57_val(:'admin', format('select public.admin_issue_key(-1, %L)::text', :'ben')) || '|' ||
   tests.k57_val(:'admin', format('select public.admin_issue_key(null, %L)::text', :'ben'))),
  ('Nº 14 again, to Ben: already issued', 'ERROR:Nº 014 is already issued.',
   tests.k57_val(:'admin', format('select public.admin_issue_key(14, %L)::text', :'ben'))),
  ('a second key for Ana: she already holds Nº 014', 'ERROR:They already hold Nº 014.',
   tests.k57_val(:'admin', format('select public.admin_issue_key(7, %L)::text', :'ana'))),
  ('only an approved member: not a suspended one, an applicant, a house account, nobody, or none',
   (select string_agg('ERROR:Only an approved member can hold a key.', '|') from generate_series(1, 5)),
   tests.k57_val(:'admin', format('select public.admin_issue_key(7, %L)::text', :'dee')) || '|' ||
   tests.k57_val(:'admin', format('select public.admin_issue_key(7, %L)::text', :'appl')) || '|' ||
   tests.k57_val(:'admin', format('select public.admin_issue_key(7, %L)::text', :'hou')) || '|' ||
   tests.k57_val(:'admin', format('select public.admin_issue_key(7, %L)::text', :'nobody')) || '|' ||
   tests.k57_val(:'admin', 'select public.admin_issue_key(7, null)::text')),
  ('a member who is not an admin issues nothing', 'ERROR:Admins only',
   tests.k57_val(:'ben', format('select public.admin_issue_key(7, %L)::text', :'ben')));

insert into tests.results (name, expected, actual) values
  ('the refusals wrote nothing: one key, and nobody has a member number from it', '1|0',
   (select count(*)::text from public.member_keys) || '|' ||
   (select count(*)::text from public.profiles where id in (:'ana', :'ben', :'cal', :'dee', :'hou', :'appl') and member_no is not null));

-- ---------------------------------------------------------------------------
-- 3. the evenings
-- ---------------------------------------------------------------------------
insert into k57_said (what, said) values
  ('ev1', tests.k57_json(:'admin', 'select public.admin_create_event(''  First evening  '', current_date)')),
  ('ev2', tests.k57_json(:'admin', 'select public.admin_create_event(''Second evening'', current_date + 7)')),
  ('ev0', tests.k57_json(:'admin', format('select public.admin_create_event(%L, current_date - 30)', repeat('a', 60))));
select said ->> 'id' as ev1 from k57_said where what = 'ev1' \gset
select said ->> 'id' as ev2 from k57_said where what = 'ev2' \gset

insert into tests.results (name, expected, actual) values
  ('an evening made: its name trimmed, its day, no one in yet; and exactly these fields',
   'First evening|' || to_char(current_date, 'YYYY-MM-DD') || '|0|admitted,created_at,held_on,id,name',
   (select (said ->> 'name') || '|' || (said ->> 'held_on') || '|' || (said ->> 'admitted') || '|'
           || (select string_agg(k, ',' order by k) from jsonb_object_keys(said) y(k))
      from k57_said where what = 'ev1')),
  ('sixty characters is a name; the admin who made it is kept', '60|true',
   (select char_length(said ->> 'name')::text from k57_said where what = 'ev0') || '|' ||
   (select (created_by = :'admin')::text from public.club_events where id = :'ev1')),
  ('the refusals of a name: empty, spaces, sixty-one characters, none',
   (select string_agg('ERROR:An evening’s name is 1 to 60 characters.', '|') from generate_series(1, 4)),
   tests.k57_val(:'admin', 'select public.admin_create_event('''', current_date)::text') || '|' ||
   tests.k57_val(:'admin', 'select public.admin_create_event(''   '', current_date)::text') || '|' ||
   tests.k57_val(:'admin', format('select public.admin_create_event(%L, current_date)::text', repeat('a', 61))) || '|' ||
   tests.k57_val(:'admin', 'select public.admin_create_event(null, current_date)::text')),
  ('and of a day', 'ERROR:Choose the evening’s date.',
   tests.k57_val(:'admin', 'select public.admin_create_event(''An evening'', null)::text')),
  ('three evenings, the latest first, each with its count',
   'OK:Second evening:0,First evening:0,' || repeat('a', 60) || ':0',
   tests.k57_val(:'admin', 'select string_agg((e ->> ''name'') || '':'' || (e ->> ''admitted''), '','' order by o)
                              from jsonb_array_elements(public.admin_list_events()) with ordinality x(e, o)'));

insert into tests.results (name, expected, actual) values
  ('the refusals wrote nothing: three evenings', '3', (select count(*)::text from public.club_events));

-- The list holds the latest hundred: a hundred more, from the year 2000, and the three oldest are left out.
insert into public.club_events (name, held_on, created_by)
select 'Old ' || g, date '2000-01-01' + g, :'admin' from generate_series(0, 99) g;
insert into tests.results (name, expected, actual) values
  ('the list: at most a hundred evenings, the oldest left out', 'OK:100|2000-01-04|Second evening',
   tests.k57_val(:'admin', 'select jsonb_array_length(public.admin_list_events())::text') || '|' ||
   substr(tests.k57_val(:'admin', 'select min(e ->> ''held_on'') from jsonb_array_elements(public.admin_list_events()) x(e)'), 4) || '|' ||
   substr(tests.k57_val(:'admin', 'select public.admin_list_events() -> 0 ->> ''name'''), 4));
delete from public.club_events where name like 'Old %' and held_on < date '2001-01-01';

-- ---------------------------------------------------------------------------
-- 4. Reception
-- ---------------------------------------------------------------------------
insert into k57_said (what, said) values
  ('ana card 1', tests.k57_json(:'admin', format('select public.reception_admit(%L, %L)', :'ev1', :'ana_code')));
-- The first admission, an hour ago: the next scans must say so.
update public.event_entries set entered_at = now() - interval '1 hour' where event_id = :'ev1' and profile_id = :'ana';
insert into k57_said (what, said) values
  ('ana card 2', tests.k57_json(:'admin', format('select public.reception_admit(%L, %L)', :'ev1', :'ana_code'))),
  ('ana card 3', tests.k57_json(:'admin', format('select public.reception_admit(%L, %L)', :'ev1', '  ' || lower(:'ana_code') || ' '))),
  ('unknown', tests.k57_json(:'admin', format('select public.reception_admit(%L, %L)', :'ev1', 'VK1' || repeat('0', 64)))),
  ('empty', tests.k57_json(:'admin', format('select public.reception_admit(%L, '''')', :'ev1'))),
  ('none', tests.k57_json(:'admin', format('select public.reception_admit(%L, null)', :'ev1'))),
  ('ben hand 1', tests.k57_json(:'admin', format('select public.reception_admit_member(%L, %L)', :'ev1', :'ben'))),
  ('ben hand 2', tests.k57_json(:'admin', format('select public.reception_admit_member(%L, %L)', :'ev1', :'ben'))),
  ('dee hand', tests.k57_json(:'admin', format('select public.reception_admit_member(%L, %L)', :'ev1', :'dee'))),
  ('house hand', tests.k57_json(:'admin', format('select public.reception_admit_member(%L, %L)', :'ev1', :'hou'))),
  ('applicant hand', tests.k57_json(:'admin', format('select public.reception_admit_member(%L, %L)', :'ev1', :'appl'))),
  ('nobody hand', tests.k57_json(:'admin', format('select public.reception_admit_member(%L, %L)', :'ev1', :'nobody'))),
  ('no evening card', tests.k57_json(:'admin', format('select public.reception_admit(%L, %L)', :'nobody', :'ana_code'))),
  ('no evening hand', tests.k57_json(:'admin', format('select public.reception_admit_member(%L, %L)', :'nobody', :'ben'))),
  ('ben at reception', tests.k57_json(:'ben', format('select public.reception_admit_member(%L, %L)', :'ev1', :'ben')));

insert into tests.results (name, expected, actual)
select 'Reception: ' || e.what, e.expected, coalesce((select pg_temp.k57_adm(s.said) from k57_said s where s.what = e.what), 'missing')
  from (values
    (1,  'ana card 1',       'admitted|k57.ana|14|issued|timed|in|1'),
    (2,  'ana card 2',       'already_in|k57.ana|14|issued|timed|in|1'),
    (3,  'ana card 3',       'already_in|k57.ana|14|issued|timed|in|1'),
    (4,  'unknown',          'unknown_code|nobody|no key|no status|untimed|not in|1'),
    (5,  'empty',            'unknown_code|nobody|no key|no status|untimed|not in|1'),
    (6,  'none',             'unknown_code|nobody|no key|no status|untimed|not in|1'),
    (7,  'ben hand 1',       'admitted|k57.ben|no key|no status|untimed|in|2'),
    (8,  'ben hand 2',       'already_in|k57.ben|no key|no status|untimed|in|2'),
    (9,  'dee hand',         'not_a_member|k57.dee|no key|no status|untimed|not in|2'),
    (10, 'house hand',       'not_a_member|k57.house|no key|no status|untimed|not in|2'),
    (11, 'applicant hand',   'not_a_member|k57.applicant|no key|no status|untimed|not in|2'),
    (12, 'nobody hand',      'ERROR:No such member.'),
    (13, 'no evening card',  'ERROR:No such evening.'),
    (14, 'no evening hand',  'ERROR:No such evening.'),
    (15, 'ben at reception', 'ERROR:Admins only')) e(n, what, expected)
 order by e.n;

insert into tests.results (name, expected, actual) values
  ('already in: since the first admission, not the scan', 'true|true',
   (select ((said ->> 'entered_at')::timestamptz = now() - interval '1 hour')::text from k57_said where what = 'ana card 2') || '|' ||
   (select ((said ->> 'entered_at')::timestamptz = now() - interval '1 hour')::text from k57_said where what = 'ana card 3')),
  ('an admission''s fields, exactly, and the member''s',
   'admitted,entered_at,key_no,key_status,key_status_at,member,outcome|avatar_url,full_name,id,username',
   (select string_agg(k, ',' order by k) from k57_said s, jsonb_object_keys(s.said) y(k) where s.what = 'ana card 1') || '|' ||
   (select string_agg(k, ',' order by k) from k57_said s, jsonb_object_keys(s.said -> 'member') y(k) where s.what = 'ana card 1')),
  ('what is recorded: one admission each, how, with which key, by which admin',
   'k57.ana:card:true:true,k57.ben:by_hand:no key:true',
   (select string_agg(p.username || ':' || e.method || ':' || coalesce((e.key_id = :'ana_key')::text, 'no key') || ':'
                      || (e.admitted_by = :'admin')::text, ',' order by p.username)
      from public.event_entries e join public.profiles p on p.id = e.profile_id where e.event_id = :'ev1')),
  ('no answer carries the door code', '0',
   (select count(*)::text from k57_said where said::text like '%' || :'ana_code' || '%')),
  ('the list counts them', 'Second evening:0,First evening:2',
   substr(tests.k57_val(:'admin', 'select string_agg((e ->> ''name'') || '':'' || (e ->> ''admitted''), '','' order by o)
                                     from jsonb_array_elements(public.admin_list_events()) with ordinality x(e, o) where o <= 2'), 4));

-- ---------------------------------------------------------------------------
-- 5. a key reported lost, and issued again
-- ---------------------------------------------------------------------------
-- Its card last changed two days ago: the report must move that to now.
update public.member_keys set pass_updated_at = now() - interval '2 days' where id = :'ana_key';
insert into k57_says (what, said) values
  ('ana reports', tests.k57_val(:'ana', 'select public.report_my_key_lost()::text'));

insert into tests.results (name, expected, actual) values
  ('Ana reports her key lost: its Nº', 'OK:14', (select said from k57_says where what = 'ana reports')),
  ('stored: lost, by her, its card changed now, and still hers, as the record of whose it was', 'lost|true|true|true',
   (select k.status || '|' || (k.status_changed_by = :'ana')::text || '|' || (k.pass_updated_at = now())::text || '|'
           || (k.holder_id = :'ana')::text
      from public.member_keys k where k.id = :'ana_key')),
  ('her profile shows no key; a second report, and Ben''s, are told so',
   'OK:-|ERROR:You don’t hold a key.|ERROR:You don’t hold a key.',
   tests.k57_val(:'ana', 'select public.my_key()::text') || '|' ||
   tests.k57_val(:'ana', 'select public.report_my_key_lost()::text') || '|' ||
   tests.k57_val(:'ben', 'select public.report_my_key_lost()::text')),
  ('a signed-out visitor reports nothing', 'NO PRIVILEGE', tests.k57_val(null, 'select public.report_my_key_lost()::text'));

insert into k57_said (what, said) values
  ('ana lost card', tests.k57_json(:'admin', format('select public.reception_admit(%L, %L)', :'ev2', :'ana_code')));
insert into k57_said (what, said) values
  ('reissue 14 to ana', tests.k57_json(:'admin', format('select public.admin_issue_key(14, %L)', :'ana')));
select door_code as ana_code2, id as ana_key2 from public.member_keys where holder_id = :'ana' and status = 'issued' \gset
-- The lost key's row a day older, so the admins' list has one order.
update public.member_keys set created_at = now() - interval '1 day' where id = :'ana_key';
insert into k57_said (what, said) values
  ('ana old card', tests.k57_json(:'admin', format('select public.reception_admit(%L, %L)', :'ev2', :'ana_code'))),
  ('ana new card', tests.k57_json(:'admin', format('select public.reception_admit(%L, %L)', :'ev2', :'ana_code2')));

insert into tests.results (name, expected, actual) values
  ('her lost card at the next evening: reported lost, and when; not let in', 'key_not_live|k57.ana|14|lost|timed|not in|0|true',
   (select pg_temp.k57_adm(said) || '|' || ((said ->> 'key_status_at')::timestamptz = now())::text
      from k57_said where what = 'ana lost card')),
  ('Nº 14 issued to her again: a new row, with a new code', '14|issued|k57.ana|false|2|true|true',
   (select pg_temp.k57_rec(said) from k57_said where what = 'reissue 14 to ana') || '|' ||
   (select count(*)::text from public.member_keys where key_no = 14) || '|' ||
   (:'ana_key2' <> :'ana_key')::text || '|' || (:'ana_code2' <> :'ana_code')::text),
  ('her profile shows the new one', 'true',
   (tests.k57_val(:'ana', 'select public.my_key() ->> ''id''') = ('OK:' || :'ana_key2'))::text),
  ('the old card stays refused; the new one lets her in',
   'key_not_live|k57.ana|14|lost|timed|not in|0,admitted|k57.ana|14|issued|timed|in|1',
   (select pg_temp.k57_adm(said) from k57_said where what = 'ana old card') || ',' ||
   (select pg_temp.k57_adm(said) from k57_said where what = 'ana new card')),
  ('the admins'' list: by Nº, the newest first', 'OK:14 issued,14 lost',
   tests.k57_val(:'admin', 'select string_agg((e ->> ''key_no'') || '' '' || (e ->> ''status''), '','' order by o)
                              from jsonb_array_elements(public.admin_list_keys()) with ordinality x(e, o)'));

-- ---------------------------------------------------------------------------
-- 6. a key made with a chip, handed over; revoked; the refusals of a status
-- ---------------------------------------------------------------------------
insert into public.member_keys (key_no, status, door_code, chip_uid, chip_key_version, last_counter)
values (30, 'made', private.new_door_code(), '04DE5F1EACC040', 1, 61)
returning id as made_key, door_code as made_code \gset
insert into k57_said (what, said) values
  ('made card', tests.k57_json(:'admin', format('select public.reception_admit(%L, %L)', :'ev2', :'made_code'))),
  ('issue 30 to ben', tests.k57_json(:'admin', format('select public.admin_issue_key(30, %L)', :'ben')));
insert into k57_says (what, said) values
  ('ben second key', tests.k57_val(:'admin', format('select public.admin_issue_key(7, %L)::text', :'ben')));
insert into k57_said (what, said) values
  ('revoke 30', tests.k57_json(:'admin', 'select public.admin_set_key_status(30, ''revoked'')'));
insert into k57_said (what, said) values
  ('ben revoked card', tests.k57_json(:'admin', format('select public.reception_admit(%L, %L)', :'ev2', :'made_code')));

insert into tests.results (name, expected, actual) values
  ('a key made and not handed over: not live at Reception, and nobody''s', 'key_not_live|nobody|30|made|timed|not in|1',
   (select pg_temp.k57_adm(said) from k57_said where what = 'made card')),
  ('handed to Ben: the same row, its chip and its code kept', '30|issued|k57.ben|true|true|true|true',
   (select pg_temp.k57_rec(said) || '|' || ((said ->> 'id') = :'made_key')::text from k57_said where what = 'issue 30 to ben') || '|' ||
   (select (k.door_code = :'made_code')::text || '|' || (k.chip_uid = '04DE5F1EACC040' and k.last_counter = 61)::text
      from public.member_keys k where k.id = :'made_key')),
  ('a second key for Ben is refused while he holds it', 'ERROR:They already hold Nº 030.',
   (select said from k57_says where what = 'ben second key')),
  ('revoked: still his, as the record; his profile shows none; his card is refused',
   '30|revoked|k57.ben|true|OK:-|key_not_live|k57.ben|30|revoked|timed|not in|1',
   (select pg_temp.k57_rec(said) from k57_said where what = 'revoke 30') || '|' ||
   tests.k57_val(:'ben', 'select public.my_key()::text') || '|' ||
   (select pg_temp.k57_adm(said) from k57_said where what = 'ben revoked card')),
  ('the refusals of a status: Nº 30 again, Nº 8, a status that is not lost or revoked, none, a number out of range, a member',
   'ERROR:Nº 030 isn’t issued.|ERROR:Nº 008 isn’t issued.|ERROR:A key is marked lost or revoked.|ERROR:A key is marked lost or revoked.|'
   || 'ERROR:A key is marked lost or revoked.|ERROR:A key’s number is a whole number from 1.|ERROR:Admins only',
   tests.k57_val(:'admin', 'select public.admin_set_key_status(30, ''revoked'')::text') || '|' ||
   tests.k57_val(:'admin', 'select public.admin_set_key_status(8, ''lost'')::text') || '|' ||
   tests.k57_val(:'admin', 'select public.admin_set_key_status(14, ''issued'')::text') || '|' ||
   tests.k57_val(:'admin', 'select public.admin_set_key_status(14, ''made'')::text') || '|' ||
   tests.k57_val(:'admin', 'select public.admin_set_key_status(14, null)::text') || '|' ||
   tests.k57_val(:'admin', 'select public.admin_set_key_status(0, ''lost'')::text') || '|' ||
   tests.k57_val(:'ben', 'select public.admin_set_key_status(14, ''lost'')::text'));

insert into tests.results (name, expected, actual) values
  ('the refusals changed nothing', '14 issued,14 lost,30 revoked',
   (select string_agg(k.key_no || ' ' || k.status, ',' order by k.key_no, k.status) from public.member_keys k));

-- A key made and not handed over may be marked lost; Nº 30, revoked, is
-- issued again as a new row, and the chip stays with the old one.
insert into public.member_keys (key_no, status, door_code) values (31, 'made', private.new_door_code());
insert into k57_said (what, said) values
  ('lose 31', tests.k57_json(:'admin', 'select public.admin_set_key_status(31, ''lost'')'));
insert into k57_said (what, said) values
  ('reissue 30 to ben', tests.k57_json(:'admin', format('select public.admin_issue_key(30, %L)', :'ben')));
select id as ben_key from public.member_keys where holder_id = :'ben' and status = 'issued' \gset

insert into tests.results (name, expected, actual) values
  ('a key made and not handed over may be marked lost', '31|lost|no holder|false',
   (select pg_temp.k57_rec(said) from k57_said where what = 'lose 31')),
  ('Nº 30, revoked, is issued again as a new row, without the old one''s chip', '30|issued|k57.ben|false|true',
   (select pg_temp.k57_rec(said) from k57_said where what = 'reissue 30 to ben') || '|' || (:'ben_key' <> :'made_key')::text);

-- ---------------------------------------------------------------------------
-- 7. the tables' own guards, as the owner
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual)
select 'the tables'' own guards: ' || g.what, g.expected, pg_temp.k57_try(g.stmt)
  from (values
    (1,  'a second live key for one Nº', '23505',
         format('insert into public.member_keys (key_no, holder_id, status, door_code) values (14, %L, ''issued'', private.new_door_code())', :'cal')),
    (2,  'a second issued key for one member', '23505',
         format('insert into public.member_keys (key_no, holder_id, status, door_code) values (15, %L, ''issued'', private.new_door_code())', :'ana')),
    (3,  'Nº 0', '23514', 'insert into public.member_keys (key_no, status, door_code) values (0, ''made'', private.new_door_code())'),
    (4,  'Nº -1', '23514', 'insert into public.member_keys (key_no, status, door_code) values (-1, ''made'', private.new_door_code())'),
    (5,  'a status of its own', '23514', 'insert into public.member_keys (key_no, status, door_code) values (40, ''stolen'', private.new_door_code())'),
    (6,  'no door code', '23502', 'insert into public.member_keys (key_no, status) values (40, ''made'')'),
    (7,  'a door code in lower case', '23514',
         format('insert into public.member_keys (key_no, status, door_code) values (40, ''made'', %L)', lower(:'ana_code2'))),
    (8,  'a door code too short', '23514', 'insert into public.member_keys (key_no, status, door_code) values (40, ''made'', ''VK1ABC'')'),
    (9,  'one door code twice', '23505',
         format('insert into public.member_keys (key_no, status, door_code) values (40, ''made'', %L)', :'ana_code2')),
    (10, 'a chip UID in lower case', '23514',
         'insert into public.member_keys (key_no, status, door_code, chip_uid) values (40, ''made'', private.new_door_code(), ''04de5f1eacc040'')'),
    (11, 'one chip twice', '23505',
         'insert into public.member_keys (key_no, status, door_code, chip_uid) values (40, ''made'', private.new_door_code(), ''04DE5F1EACC040'')'),
    (12, 'a key version of 0', '23514',
         'insert into public.member_keys (key_no, status, door_code, chip_key_version) values (40, ''made'', private.new_door_code(), 0)'),
    (13, 'a counter past 24 bits', '23514',
         'insert into public.member_keys (key_no, status, door_code, last_counter) values (40, ''made'', private.new_door_code(), 16777216)'),
    (14, 'a counter below 0', '23514',
         'insert into public.member_keys (key_no, status, door_code, last_counter) values (40, ''made'', private.new_door_code(), -1)'),
    (15, 'one member twice at one evening', '23505',
         format('insert into public.event_entries (event_id, profile_id, method) values (%L, %L, ''by_hand'')', :'ev1', :'ben')),
    (16, 'an admission by a way of its own', '23514',
         format('insert into public.event_entries (event_id, profile_id, method) values (%L, %L, ''door'')', :'ev1', :'cal')),
    (17, 'an evening with no name', '23514', 'insert into public.club_events (name, held_on) values ('''', current_date)'),
    (18, 'an evening with a name of 61', '23514',
         format('insert into public.club_events (name, held_on) values (%L, current_date)', repeat('a', 61))),
    (19, 'a device with no id', '23514',
         format('insert into public.wallet_registrations (device_library_id, key_id, profile_id, push_token) values ('''', %L, %L, ''tok'')', :'ana_key2', :'ana')),
    (20, 'a push token of 257', '23514',
         format('insert into public.wallet_registrations (device_library_id, key_id, profile_id, push_token) values (''dev'', %L, %L, %L)',
                :'ana_key2', :'ana', repeat('t', 257)))
  ) g(n, what, expected, stmt)
 order by g.n;

insert into tests.results (name, expected, actual) values
  ('and they left nothing behind', '5|2|0',
   (select count(*)::text from public.member_keys) || '|' || (select count(*)::text from public.event_entries where event_id = :'ev1') || '|' ||
   (select count(*)::text from public.wallet_registrations));

-- ---------------------------------------------------------------------------
-- 8. the service role: the card, and Apple Wallet's web service
-- ---------------------------------------------------------------------------
-- Cal: approved, Nº 33 (no member's number: 0058 refuses one), admitted by
-- hand at the second evening, then suspended.
insert into k57_said (what, said) values
  ('issue 33 to cal', tests.k57_json(:'admin', format('select public.admin_issue_key(33, %L)', :'cal')));
insert into k57_said (what, said) values
  ('cal hand', tests.k57_json(:'admin', format('select public.reception_admit_member(%L, %L)', :'ev2', :'cal')));
select id as cal_key, door_code as cal_code from public.member_keys where holder_id = :'cal' and status = 'issued' \gset
update public.profiles set status = 'suspended' where id = :'cal';
insert into k57_said (what, said) values
  ('cal card suspended', tests.k57_json(:'admin', format('select public.reception_admit(%L, %L)', :'ev2', :'cal_code'))),
  ('cal hand suspended', tests.k57_json(:'admin', format('select public.reception_admit_member(%L, %L)', :'ev2', :'cal'))),
  ('pass ana', tests.k57_json('service', format('select public.wallet_key_for_member(%L)', :'ana'))),
  ('pass ben', tests.k57_json('service', format('select public.wallet_key_for_member(%L)', :'ben'))),
  ('serial ana', tests.k57_json('service', format('select public.wallet_key_by_serial(%L)', :'ana_key2'))),
  ('serial ana lost', tests.k57_json('service', format('select public.wallet_key_by_serial(%L)', :'ana_key'))),
  ('serial ben revoked', tests.k57_json('service', format('select public.wallet_key_by_serial(%L)', :'made_key'))),
  ('serial cal', tests.k57_json('service', format('select public.wallet_key_by_serial(%L)', :'cal_key')));

insert into tests.results (name, expected, actual) values
  ('Cal by hand, holding Nº 33', 'admitted|k57.cal|33|issued|timed|in|2',
   (select pg_temp.k57_adm(said) from k57_said where what = 'cal hand')),
  ('suspended: his card and his name say his membership is on hold, and nothing is recorded',
   'not_a_member|k57.cal|33|issued|timed|not in|2,not_a_member|k57.cal|33|issued|timed|not in|2',
   (select pg_temp.k57_adm(said) from k57_said where what = 'cal card suspended') || ',' ||
   (select pg_temp.k57_adm(said) from k57_said where what = 'cal hand suspended')),
  ('Ana''s card: her issued key, her code, her names, live', '14|true|[k57.ana]|Ana Duarte|true|true',
   (select pg_temp.k57_pass(said) || '|' || ((said ->> 'door_code') = :'ana_code2')::text || '|' || ((said ->> 'id') = :'ana_key2')::text
      from k57_said where what = 'pass ana')),
  ('a card''s fields, exactly', 'door_code,full_name,id,issued_at,key_no,live,pass_updated_at,username',
   (select string_agg(k, ',' order by k) from k57_said s, jsonb_object_keys(s.said) y(k) where s.what = 'pass ana')),
  ('Ben''s, with no full name', '30|true|[k57.ben]|no name|true',
   (select pg_temp.k57_pass(said) || '|' || ((said ->> 'id') = :'ben_key')::text from k57_said where what = 'pass ben')),
  ('no card for a suspended holder, a member with no key, a house account, an applicant, nobody, or none',
   'OK:-|OK:-|OK:-|OK:-|OK:-|OK:-',
   tests.k57_val('service', format('select public.wallet_key_for_member(%L)::text', :'cal')) || '|' ||
   tests.k57_val('service', format('select public.wallet_key_for_member(%L)::text', :'dee')) || '|' ||
   tests.k57_val('service', format('select public.wallet_key_for_member(%L)::text', :'hou')) || '|' ||
   tests.k57_val('service', format('select public.wallet_key_for_member(%L)::text', :'appl')) || '|' ||
   tests.k57_val('service', format('select public.wallet_key_for_member(%L)::text', :'nobody')) || '|' ||
   tests.k57_val('service', 'select public.wallet_key_for_member(null)::text')),
  ('by serial: live while issued to a member; void when lost, revoked, or its holder suspended; each with its own code',
   '14|true|[k57.ana]|Ana Duarte|true,14|false|[k57.ana]|Ana Duarte|true,30|false|[k57.ben]|no name|true,33|false|[k57.cal]|Cal Moreno|true',
   (select pg_temp.k57_pass(said) || '|' || ((said ->> 'door_code') = :'ana_code2')::text from k57_said where what = 'serial ana') || ',' ||
   (select pg_temp.k57_pass(said) || '|' || ((said ->> 'door_code') = :'ana_code')::text from k57_said where what = 'serial ana lost') || ',' ||
   (select pg_temp.k57_pass(said) || '|' || ((said ->> 'door_code') = :'made_code')::text from k57_said where what = 'serial ben revoked') || ',' ||
   (select pg_temp.k57_pass(said) || '|' || ((said ->> 'door_code') = :'cal_code')::text from k57_said where what = 'serial cal')),
  ('no such serial', 'OK:-|OK:-',
   tests.k57_val('service', format('select public.wallet_key_by_serial(%L)::text', :'nobody')) || '|' ||
   tests.k57_val('service', 'select public.wallet_key_by_serial(null)::text'));

-- Devices register, one at a time.
insert into k57_says (what, said) values ('reg 1', tests.k57_val('service', format('select public.wallet_register(''dev-1'', ''tok-1'', %L)', :'ana_key2')));
insert into k57_says (what, said) values ('reg 2', tests.k57_val('service', format('select public.wallet_register(''dev-1'', ''tok-1'', %L)', :'ana_key2')));
insert into k57_says (what, said) values ('reg 3', tests.k57_val('service', format('select public.wallet_register(''dev-1'', ''tok-2'', %L)', :'ana_key2')));
insert into k57_says (what, said) values ('reg 4', tests.k57_val('service', format('select public.wallet_register(''dev-1'', ''tok-1'', %L)', :'ben_key')));
insert into k57_says (what, said) values ('reg 5', tests.k57_val('service', format('select public.wallet_register(''dev-2'', ''tok-3'', %L)', :'ana_key2')));
insert into k57_says (what, said)
select 'reg unknown', tests.k57_val('service', s)
  from unnest(array[
    format('select public.wallet_register(''dev-1'', ''tok-1'', %L)', :'nobody'),
    format('select public.wallet_register('''', ''tok-1'', %L)', :'ana_key2'),
    format('select public.wallet_register(%L, ''tok-1'', %L)', repeat('d', 129), :'ana_key2'),
    format('select public.wallet_register(''dev-1'', '''', %L)', :'ana_key2'),
    format('select public.wallet_register(''dev-1'', %L, %L)', repeat('t', 257), :'ana_key2'),
    'select public.wallet_register(''dev-1'', ''tok-1'', null)',
    format('select public.wallet_register(null, ''tok-1'', %L)', :'ana_key2'),
    format('select public.wallet_register(''dev-1'', null, %L)', :'ana_key2')]) with ordinality u(s, o)
 order by o;

insert into tests.results (name, expected, actual) values
  ('a device registers for Ana''s card: created, then exists, then exists with a new token; for Ben''s; a second device',
   'OK:created,OK:exists,OK:exists,OK:created,OK:created',
   (select string_agg(said, ',' order by n) from k57_says where what like 'reg _')),
  ('unknown: no such card, an empty, long or missing device or token, no serial',
   (select string_agg('OK:unknown', ',') from generate_series(1, 8)),
   (select string_agg(said, ',' order by n) from k57_says where what = 'reg unknown')),
  ('stored: three registrations; the new token kept, with the holder', '3|tok-2|true',
   (select count(*)::text from public.wallet_registrations) || '|' ||
   (select r.push_token || '|' || (r.profile_id = :'ana')::text
      from public.wallet_registrations r where r.device_library_id = 'dev-1' and r.key_id = :'ana_key2'));

-- Ana's card changed two days ago, Ben's an hour ago.
update public.member_keys set pass_updated_at = now() - interval '2 days' where id = :'ana_key2';
update public.member_keys set pass_updated_at = now() - interval '1 hour' where id = :'ben_key';
insert into k57_said (what, said) values
  ('serials all', tests.k57_json('service', 'select public.wallet_updated_serials(''dev-1'', null)')),
  ('serials day', tests.k57_json('service', format('select public.wallet_updated_serials(''dev-1'', %L)', (now() - interval '1 day')::text))),
  ('serials now', tests.k57_json('service', format('select public.wallet_updated_serials(''dev-1'', %L)', now()::text))),
  ('serials none', tests.k57_json('service', 'select public.wallet_updated_serials(''dev-none'', null)'));

insert into tests.results (name, expected, actual)
select 'the cards changed on a device: ' || e.what, e.expected,
       coalesce((select coalesce((select string_agg(x, ',' order by o) from jsonb_array_elements_text(s.said -> 'serials') with ordinality a(x, o)), 'none')
                        || '|' || coalesce(((s.said ->> 'last_updated')::timestamptz = now() - interval '1 hour')::text, 'no tag')
                   from k57_said s where s.what = e.what), 'missing')
  from (values
    (1, 'serials all',  (select string_agg(i, ',' order by i) from unnest(array[:'ana_key2', :'ben_key']) i) || '|true'),
    (2, 'serials day',  :'ben_key' || '|true'),
    (3, 'serials now',  'none|true'),
    (4, 'serials none', 'none|no tag')) e(n, what, expected)
 order by e.n;
insert into tests.results (name, expected, actual) values
  ('a device with nothing registered: exactly no serials and no tag', '{"serials": [], "last_updated": null}',
   (select said::text from k57_said where what = 'serials none'));

insert into k57_says (what, said) values ('unreg 1', tests.k57_val('service', format('select public.wallet_unregister(''dev-1'', %L)::text', :'ben_key')));
insert into k57_says (what, said) values ('unreg 2', tests.k57_val('service', format('select public.wallet_unregister(''dev-1'', %L)::text', :'ben_key')));
insert into k57_says (what, said) values ('unreg 3', tests.k57_val('service', format('select public.wallet_unregister(''dev-x'', %L)::text', :'nobody')));
insert into tests.results (name, expected, actual) values
  ('unregistered: once, then not again; nothing for a device unknown', 'OK:true,OK:false,OK:false|2',
   (select string_agg(said, ',' order by n) from k57_says where what like 'unreg _') || '|' ||
   (select count(*)::text from public.wallet_registrations));

-- ---------------------------------------------------------------------------
-- 9. an account deleted
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('before: Ana''s two keys, two admissions, two registrations', '2|2|2',
   (select count(*)::text from public.member_keys where holder_id = :'ana') || '|' ||
   (select count(*)::text from public.event_entries where profile_id = :'ana') || '|' ||
   (select count(*)::text from public.wallet_registrations where profile_id = :'ana'));
delete from auth.users where id = :'ana';
insert into tests.results (name, expected, actual) values
  ('deleted: her keys stay, without her, as they were; her admissions and registrations go with her; she is nobody''s changer',
   '2|issued,lost|0|0|0|0',
   (select count(*)::text from public.member_keys where key_no = 14 and holder_id is null and id in (:'ana_key', :'ana_key2')) || '|' ||
   (select string_agg(status, ',' order by status) from public.member_keys where id in (:'ana_key', :'ana_key2')) || '|' ||
   (select count(*)::text from public.member_keys where holder_id = :'ana' or status_changed_by = :'ana') || '|' ||
   (select count(*)::text from public.event_entries where profile_id = :'ana') || '|' ||
   (select count(*)::text from public.wallet_registrations where profile_id = :'ana' or key_id = :'ana_key2') || '|' ||
   (select count(*)::text from public.profiles where id = :'ana'));

insert into k57_said (what, said) values
  ('serial ana deleted', tests.k57_json('service', format('select public.wallet_key_by_serial(%L)', :'ana_key2'))),
  ('list 14 deleted', tests.k57_json(:'admin', 'select e from jsonb_array_elements(public.admin_list_keys()) x(e)
                                                where e ->> ''key_no'' = ''14'' and e ->> ''status'' = ''issued''')),
  ('ana card deleted', tests.k57_json(:'admin', format('select public.reception_admit(%L, %L)', :'ev1', :'ana_code2')));
insert into k57_says (what, said) values
  ('issue orphan 14', tests.k57_val(:'admin', format('select public.admin_issue_key(14, %L)::text', :'admin')));
insert into k57_said (what, said) values
  ('revoke orphan 14', tests.k57_json(:'admin', 'select public.admin_set_key_status(14, ''revoked'')'));
insert into k57_said (what, said) values
  ('issue 14 to admin', tests.k57_json(:'admin', format('select public.admin_issue_key(14, %L)', :'admin')));

insert into tests.results (name, expected, actual) values
  ('her card by its serial: no name, void', '14|false|[]|no name',
   (select pg_temp.k57_pass(said) from k57_said where what = 'serial ana deleted')),
  ('Admin → Keys: Nº 14 issued, with no holder; her card is not live at Reception',
   '14|issued|no holder|false,key_not_live|nobody|14|issued|timed|not in|1',
   (select pg_temp.k57_rec(said) from k57_said where what = 'list 14 deleted') || ',' ||
   (select pg_temp.k57_adm(said) from k57_said where what = 'ana card deleted')),
  ('its Nº is free once an admin revokes it, and not before',
   'ERROR:Nº 014 is already issued.|14|revoked|no holder|false|14|issued|'
   || (select username from public.profiles where id = :'admin') || '|false',
   (select said from k57_says where what = 'issue orphan 14') || '|' ||
   (select pg_temp.k57_rec(said) from k57_said where what = 'revoke orphan 14') || '|' ||
   (select pg_temp.k57_rec(said) from k57_said where what = 'issue 14 to admin'));

-- ---------------------------------------------------------------------------
-- 10. the member numbers, untouched
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('member_no_seq is as it was before this file', (select last_value::text || ',' || is_called::text from k57_seq),
   (select last_value::text || ',' || is_called::text from public.member_no_seq));

-- ---------------------------------------------------------------------------
-- 11. its way back (0058's first; then 0057's, run as written, twice), and
-- 0057 and 0058 again
-- ---------------------------------------------------------------------------
\o /dev/null
\ir 0058_rollback.sql
\ir 0057_rollback.sql
\ir 0057_rollback.sql
\o
insert into tests.results (name, expected, actual) values
  ('after its way back: none of its eighteen functions, none of its four tables', '0|false,false,false,false',
   (select count(*)::text from k57_fn f where to_regprocedure(f.sig) is not null) || '|' ||
   (to_regclass('public.member_keys') is not null)::text || ',' || (to_regclass('public.club_events') is not null)::text || ',' ||
   (to_regclass('public.event_entries') is not null)::text || ',' || (to_regclass('public.wallet_registrations') is not null)::text),
  ('and nothing else: the members, and 0056''s helpers in private, are where they were', '5|true',
   (select count(*)::text from public.profiles where id in (:'ben', :'cal', :'dee', :'hou', :'appl')) || '|' ||
   (to_regprocedure('private.username_wait()') is not null)::text),
  ('a member asks for their key, and is answered "no such function"', 'true',
   (tests.k57_val(:'ben', 'select public.my_key()::text') like 'ERROR:%my_key%')::text);

\o /dev/null
\ir ../migrations/0057_the_first_hundred_keys.sql
\ir ../migrations/0058_every_member_a_key.sql
\o
insert into tests.results (name, expected, actual) values
  ('0057 applied once more, then 0058: its eighteen functions as they were, with their grants; its tables again, empty '
   || 'but for the key 0058 gives each member already let in',
   '18|' || (select count(*)::text from public.profiles where status = 'approved' and not is_house and member_no is not null) || '|0|0|0',
   (select count(*)::text from k57_fn f join pg_proc p on p.oid = to_regprocedure(f.sig)
     where md5(p.prosrc) = f.src and p.proacl::text is not distinct from f.acl) || '|' ||
   (select count(*)::text from public.member_keys) || '|' || (select count(*)::text from public.club_events) || '|' ||
   (select count(*)::text from public.event_entries) || '|' || (select count(*)::text from public.wallet_registrations)),
  ('and a member holds no key, from nothing; each key there is its holder''s own number, given by the club', 'OK:-|true',
   tests.k57_val(:'ben', 'select public.my_key()::text') || '|' ||
   (select coalesce(bool_and(k.status = 'issued' and k.issued_by is null and k.key_no = p.member_no), true)::text
      from public.member_keys k left join public.profiles p on p.id = k.holder_id));

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, k57_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, k57_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0057 keys checks FAILED', v_failed;
  end if;
  raise notice '0057 keys checks passed';
end
$verdict$;

rollback;
