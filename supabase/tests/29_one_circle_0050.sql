-- 0050 (supabase/migrations/0050_one_circle_at_a_time.sql): one circle at
-- a time.
--
-- Founding as a setting: written only if missing, read by the welcome
-- each of the four ways in says, and nobody's to call. Then two of production's
-- scripts, 20 (fifty invitations for every member, with its undo) and 22
-- (founding closed on the day circle two opens). Then circles: nobody but an admin
-- reads or writes them; an admin adds, renames, resizes and marks, and
-- only members are marked. Then the admins' Launch screen (admin_launch)
-- over a club made here, with every member who was here before listed in
-- growth_excluded so the numbers are this file's alone: Old joined 40
-- days ago and invited Ana and Ben (2 days ago), taking up both his
-- invitations; Cal took up his one (Ivy, waitlisted); Cal, Dee, Eve and
-- Kit (private) came 10 days ago, Zed yesterday, Fay 40 days ago with
-- none to give. Ana follows and is followed back by Old, Ben, Cal, Dee
-- and Eve in her first week, and by a house account; she asked to follow
-- Kit, who has not let her; she posted three photographs, and a fourth
-- that was removed. A house account and an excluded member, and the
-- member the excluded one invited, never appear. The file is applied once at the start (over
-- itself: the harness applied every migration), again after its setting
-- is deleted, again over a setting of 150, and a last time after its
-- rollback. Runs in one transaction and rolls back.

begin;

create temp table g50_start as select coalesce(max(seq), 0) as seq from tests.results;

\o /dev/null
\ir ../migrations/0050_one_circle_at_a_time.sql
\o

-- A statement as a member (null: a signed-out visitor): OK and the first
-- column of the first row ('-' for none), NO PRIVILEGE, or the error's
-- code and words.
create or replace function tests.g50_val(p_uid uuid, p_sql text)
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
      v := case when sqlerrm like 'permission denied%' then 'NO PRIVILEGE' else 'ERROR:' || sqlstate || ':' || sqlerrm end;
    when others then v := 'ERROR:' || sqlstate || ':' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

-- The Launch screen's object, as an admin asks for it.
create or replace function tests.g50_launch(p_uid uuid)
returns jsonb
language plpgsql
as $fn$
declare
  v jsonb;
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  v := public.admin_launch();
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

-- What is stored, as the owner, when it is asked: every value, in order, joined by commas.
create or replace function tests.g50_now(p_sql text)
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

-- A new member's welcome, as founding or not, and their number less the founding limit now.
create or replace function pg_temp.g50_welcome(p_uid uuid)
returns text
language plpgsql
as $fn$
declare
  v text;
begin
  select case when a.message like 'Welcome to VINTAGE. You are founding member no. %' then 'founding'
              when a.message like 'Welcome to VINTAGE. You are member no. %' then 'member'
              else 'other' end
         || ':' || (p.member_no - public.founding_member_limit())::text
    into v
    from public.activity a join public.profiles p on p.id = a.recipient_id
   where a.recipient_id = p_uid and a.message like 'Welcome to VINTAGE.%';
  return coalesce(v, 'none');
end
$fn$;

\set admin  '11111111-1111-1111-1111-111111111111'
\set member '22222222-2222-2222-2222-222222222222'
\set fo1 '0a500000-0000-4000-8000-0000000000f1'
\set fo2 '0a500000-0000-4000-8000-0000000000f2'
\set fo3 '0a500000-0000-4000-8000-0000000000f3'
\set fo4 '0a500000-0000-4000-8000-0000000000f4'
\set fo5 '0a500000-0000-4000-8000-0000000000f5'
\set fo6 '0a500000-0000-4000-8000-0000000000e1'
\set fo7 '0a500000-0000-4000-8000-0000000000e2'
\set fo8 '0a500000-0000-4000-8000-0000000000e3'
\set fo9 '0a500000-0000-4000-8000-0000000000e4'
\set inv '0a500000-0000-4000-8000-0000000000f6'
\set old '0a500000-0000-4000-8000-0000000000a0'
\set ana '0a500000-0000-4000-8000-0000000000a1'
\set ben '0a500000-0000-4000-8000-0000000000a2'
\set cal '0a500000-0000-4000-8000-0000000000a3'
\set dee '0a500000-0000-4000-8000-0000000000a4'
\set eve '0a500000-0000-4000-8000-0000000000a5'
\set fay '0a500000-0000-4000-8000-0000000000a6'
\set zed '0a500000-0000-4000-8000-0000000000a7'
\set kit '0a500000-0000-4000-8000-0000000000a8'
\set ivy '0a500000-0000-4000-8000-0000000000a9'
\set hou '0a500000-0000-4000-8000-0000000000b1'
\set hgu '0a500000-0000-4000-8000-0000000000b2'
\set xen '0a500000-0000-4000-8000-0000000000b3'
\set qui '0a500000-0000-4000-8000-0000000000b4'
\set pip '0a500000-0000-4000-8000-0000000000c2'
\set pia '0a500000-0000-4000-8000-0000000000c5'
\set pat '0a500000-0000-4000-8000-0000000000c8'
\set wes '0a500000-0000-4000-8000-0000000000c9'
\set gon '0a500000-0000-4000-8000-0000000000d1'

-- ---------------------------------------------------------------------------
-- 1. founding, a setting
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('founding: the setting is there, applied with every migration and again here over itself', '10000,10000',
   (select value::text from public.app_settings where key = 'founding_member_limit') || ',' || public.founding_member_limit()::text);

delete from public.app_settings where key = 'founding_member_limit';
\o /dev/null
\ir ../migrations/0050_one_circle_at_a_time.sql
\o
insert into tests.results (name, expected, actual) values
  ('founding: written as 10000 when missing', '10000,10000',
   (select value::text from public.app_settings where key = 'founding_member_limit') || ',' || public.founding_member_limit()::text);

update public.app_settings set value = to_jsonb(150) where key = 'founding_member_limit';
\o /dev/null
\ir ../migrations/0050_one_circle_at_a_time.sql
\o
insert into tests.results (name, expected, actual) values
  ('founding: kept when present (150, applied again, still 150), and the function gives it', '150,150',
   (select value::text from public.app_settings where key = 'founding_member_limit') || ',' || public.founding_member_limit()::text);

create temp table g50_limits (n serial, what text, value integer);
delete from public.app_settings where key = 'founding_member_limit';
insert into g50_limits (what, value) select 'missing', public.founding_member_limit();
insert into public.app_settings (key, value) values ('founding_member_limit', '"150"'::jsonb);
insert into g50_limits (what, value) select 'string', public.founding_member_limit();
update public.app_settings set value = '150.5'::jsonb where key = 'founding_member_limit';
insert into g50_limits (what, value) select 'fraction', public.founding_member_limit();
update public.app_settings set value = '-3'::jsonb where key = 'founding_member_limit';
insert into g50_limits (what, value) select 'negative', public.founding_member_limit();
update public.app_settings set value = to_jsonb(10000) where key = 'founding_member_limit';
insert into tests.results (name, expected, actual) values
  ('founding: a missing, string, fractional or negative value gives 10000', 'missing 10000,string 10000,fraction 10000,negative 10000',
   (select string_agg(what || ' ' || value, ',' order by n) from g50_limits)),
  ('founding: the function runs as its caller, stable, the one it replaced', 'false,s,1',
   (select p.prosecdef::text || ',' || p.provolatile::text from pg_proc p where p.oid = 'public.founding_member_limit()'::regprocedure) || ',' ||
   (select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'founding_member_limit')),
  ('founding: a member and a signed-out visitor may not call it', 'NO PRIVILEGE,NO PRIVILEGE',
   tests.g50_val(:'member', 'select public.founding_member_limit()') || ',' ||
   tests.g50_val(null, 'select public.founding_member_limit()'));

-- The welcome, at the limit and above it, each of the four ways a member
-- is given a number: two approvals, two by the link (redeem_invite_link),
-- then 0039's two, two by a code (redeem_invite) and two by the link's
-- older way in (join_with_invite).
insert into auth.users (id, email, raw_user_meta_data)
select ('0a500000-0000-4000-8000-0000000000' || s)::uuid, 'g50.' || n || '@circle50.test', jsonb_build_object('username', 'g50.' || n)
  from (values ('f1', 'fo1'), ('f2', 'fo2'), ('f3', 'fo3'), ('f4', 'fo4'), ('f5', 'fo5'), ('f6', 'inv'),
               ('e1', 'fo6'), ('e2', 'fo7'), ('e3', 'fo8'), ('e4', 'fo9')) v(s, n);
update public.profiles set status = 'approved', invite_quota = 10, approved_at = now() - interval '60 days' where id = :'inv';
insert into public.invite_links (owner_id, slug) values (:'inv', 'g50-inv');
insert into public.invites (code, created_by) values ('G50A-0001', :'inv'), ('G50A-0002', :'inv');
insert into public.applications (user_id, full_name, desired_username, reason, status) values
  (:'fo1', 'Fo One', 'g50.fo1', 'Photographs', 'pending'),
  (:'fo2', 'Fo Two', 'g50.fo2', 'Photographs', 'pending'),
  (:'fo5', 'Fo Five', 'g50.fo5', 'Photographs', 'pending');

-- The next number the sequence gives is the limit.
update public.app_settings
   set value = to_jsonb((select (case when is_called then last_value + 1 else last_value end)::integer from public.member_no_seq))
 where key = 'founding_member_limit';
create temp table g50_said (n serial, said text);
insert into g50_said (said) select tests.g50_val(:'admin', format('select public.decide_application(%L, ''approved'')', (select id from public.applications where user_id = :'fo1')));
insert into g50_said (said) select tests.g50_val(:'admin', format('select public.decide_application(%L, ''approved'')', (select id from public.applications where user_id = :'fo2')));
insert into g50_said (said) select pg_temp.g50_welcome(:'fo1');
insert into g50_said (said) select pg_temp.g50_welcome(:'fo2');
update public.app_settings
   set value = to_jsonb((select (case when is_called then last_value + 1 else last_value end)::integer from public.member_no_seq))
 where key = 'founding_member_limit';
insert into g50_said (said) select tests.g50_val(:'fo3', 'select public.redeem_invite_link(''g50-inv'')');
insert into g50_said (said) select tests.g50_val(:'fo4', 'select public.redeem_invite_link(''g50-inv'')');
insert into g50_said (said) select pg_temp.g50_welcome(:'fo3');
insert into g50_said (said) select pg_temp.g50_welcome(:'fo4');
update public.app_settings
   set value = to_jsonb((select (case when is_called then last_value + 1 else last_value end)::integer from public.member_no_seq))
 where key = 'founding_member_limit';
insert into g50_said (said) select tests.g50_val(:'fo6', 'select public.redeem_invite(''G50A-0001'')');
insert into g50_said (said) select tests.g50_val(:'fo7', 'select public.redeem_invite(''g50a-0002'')');
insert into g50_said (said) select pg_temp.g50_welcome(:'fo6');
insert into g50_said (said) select pg_temp.g50_welcome(:'fo7');
update public.app_settings
   set value = to_jsonb((select (case when is_called then last_value + 1 else last_value end)::integer from public.member_no_seq))
 where key = 'founding_member_limit';
insert into g50_said (said) select tests.g50_val(:'fo8', 'select public.join_with_invite(''g50-inv'')');
insert into g50_said (said) select tests.g50_val(:'fo9', 'select public.join_with_invite(''g50-inv'')');
insert into g50_said (said) select pg_temp.g50_welcome(:'fo8');
insert into g50_said (said) select pg_temp.g50_welcome(:'fo9');
insert into tests.results (name, expected, actual) values
  ('founding: decide_application welcomes "founding member no." at the limit, "member no." above it',
   'OK:-,OK:-,founding:0,member:1', (select string_agg(said, ',' order by n) from g50_said where n between 1 and 4)),
  ('founding: redeem_invite_link the same', 'OK:joined,OK:joined,founding:0,member:1',
   (select string_agg(said, ',' order by n) from g50_said where n between 5 and 8)),
  ('founding: redeem_invite, a code (0039), the same', 'OK:true,OK:true,founding:0,member:1',
   (select string_agg(said, ',' order by n) from g50_said where n between 9 and 12)),
  ('founding: join_with_invite, the link''s older way in (0039), the same', 'OK:true,OK:true,founding:0,member:1',
   (select string_agg(said, ',' order by n) from g50_said where n between 13 and 16));

-- ---------------------------------------------------------------------------
-- 2. 20_invitation_allowance.sql
-- ---------------------------------------------------------------------------
-- Production's 10 before it. Besides every member already here: Wdr, whose
-- invitations an admin took down from 2 to 0 (house rule II); Bak, taken
-- down from 3 to 1 and later given 4 (his latest change is a raise); Big,
-- given 60; Sus, suspended with 5; Hs, a house account with 1; and the
-- App Review account with its 5, which 20 leaves as they are (its link is
-- kept open for good, 0054). (Here in one transaction both of Bak's notes
-- would carry the same time: the first is put a minute back, as two
-- separate changes would be.)
\set wdr '0a500000-0000-4000-8000-000000000020'
\set bak '0a500000-0000-4000-8000-000000000021'
\set big '0a500000-0000-4000-8000-000000000022'
\set sus '0a500000-0000-4000-8000-000000000023'
\set hs  '0a500000-0000-4000-8000-000000000024'
\set rvw '0a500000-0000-4000-8000-000000000025'
update public.app_settings set value = to_jsonb(10) where key = 'default_invite_quota';
insert into auth.users (id, email, raw_user_meta_data)
select ('0a500000-0000-4000-8000-0000000000' || s)::uuid, 'g50.' || n || '@circle50.test', jsonb_build_object('username', 'g50.' || n)
  from (values ('20', 'wdr'), ('21', 'bak'), ('22', 'big'), ('23', 'sus'), ('24', 'hs')) v(s, n);
insert into auth.users (id, email, raw_user_meta_data) values
  (:'rvw', 'g50.rvw@circle50.test', '{"username": "app_review", "full_name": "App Review"}');
update public.profiles set status = 'approved', invite_quota = 5, approved_at = now() - interval '60 days' where id = :'rvw';
update public.profiles set status = 'approved', invite_quota = 2, approved_at = now() - interval '60 days' where id = :'wdr';
update public.profiles set status = 'approved', invite_quota = 3, approved_at = now() - interval '60 days' where id = :'bak';
update public.profiles set status = 'approved', invite_quota = 60, approved_at = now() - interval '60 days' where id = :'big';
update public.profiles set status = 'suspended', invite_quota = 5, approved_at = now() - interval '60 days' where id = :'sus';
update public.profiles set status = 'approved', invite_quota = 1, approved_at = now() - interval '60 days', is_house = true where id = :'hs';
create temp table g50_set (n serial, said text);
insert into g50_set (said) select tests.g50_val(:'admin', format('select public.admin_set_invite_quota(%L, 0)', :'wdr'));
insert into g50_set (said) select tests.g50_val(:'admin', format('select public.admin_set_invite_quota(%L, 1)', :'bak'));
update public.moderation_actions set created_at = now() - interval '1 minute'
 where target_profile_id = :'bak' and note = 'Invitations set to 1 (was 3).';
insert into g50_set (said) select tests.g50_val(:'admin', format('select public.admin_set_invite_quota(%L, 4)', :'bak'));
insert into tests.results (name, expected, actual) values
  ('20''s members: an admin takes Wdr down to 0, Bak down to 1 and then up to 4', 'OK:0,OK:1,OK:4',
   (select string_agg(said, ',' order by n) from g50_set));

-- Everyone as they were, and whether an admin's latest change to their
-- allowance took it down, read here from the note's two numbers.
create temp table g50_quotas as
select p.id, p.invite_quota, p.status, p.is_house, p.username,
       coalesce((select substring(ma.note from '^Invitations set to ([0-9]+) ')::integer
                        < substring(ma.note from '\(was ([0-9]+)\)\.$')::integer
                   from public.moderation_actions ma
                  where ma.target_profile_id = p.id and ma.note like 'Invitations set to %'
                  order by ma.created_at desc limit 1), false) as withdrawn
  from public.profiles p;
create temp table g50_notes as select count(*) as n from public.activity;
\o /dev/null
\ir ../production/20_invitation_allowance.sql
\ir ../production/20_invitation_allowance.sql
\o
insert into tests.results (name, expected, actual) values
  ('20_invitation_allowance.sql, run twice: 50 for each new member, every approved member raised to 50 but one whose invitations an admin took down and the App Review account; nobody lowered; the old allowances kept for the undo',
   '50,50,' || (select count(*)::text from g50_quotas q
                 where q.status = 'approved' and not q.is_house and q.username <> 'app_review' and q.invite_quota < 50 and not q.withdrawn) || ',0,0,0,true',
   (select value::text from public.app_settings where key = 'default_invite_quota') || ',' || public.default_invite_quota()::text || ',' ||
   (select count(*)::text from public.profiles p join g50_quotas q on q.id = p.id where q.invite_quota < 50 and p.invite_quota = 50) || ',' ||
   (select count(*)::text from public.profiles p join g50_quotas q on q.id = p.id where p.invite_quota < q.invite_quota) || ',' ||
   (select count(*)::text from public.profiles p join g50_quotas q on q.id = p.id
     where (q.withdrawn or q.status <> 'approved' or q.is_house or q.username = 'app_review') and p.invite_quota <> q.invite_quota) || ',' ||
   (select count(*)::text from public.profiles p join g50_quotas q on q.id = p.id
     where p.status = 'approved' and not p.is_house and p.username <> 'app_review' and p.invite_quota < 50 and not q.withdrawn) || ',' ||
   ((select value from public.app_settings where key = 'invite_quota_before_50') =
    (select jsonb_object_agg(q.id::text, q.invite_quota) from g50_quotas q join public.profiles p on p.id = q.id
      where p.invite_quota <> q.invite_quota))::text),
  ('and each of 20''s members: Wdr left at 0, Bak raised, Big kept at 60, Sus, the house account and the App Review account as they were, nobody told',
   '0,50,60,5,1,5,0',
   (select string_agg(p.invite_quota::text, ',' order by array_position(array[:'wdr', :'bak', :'big', :'sus', :'hs', :'rvw']::uuid[], p.id))
      from public.profiles p where p.id in (:'wdr', :'bak', :'big', :'sus', :'hs', :'rvw')) || ',' ||
   ((select count(*) from public.activity) - (select n from g50_notes))::text);

-- Sus is reinstated, and 20 run a third time raises her too: the record
-- gains her 5 and keeps everyone else's as the first run wrote them.
create temp table g50_kept as select value from public.app_settings where key = 'invite_quota_before_50';
update public.profiles set status = 'approved' where id = :'sus';
\o /dev/null
\ir ../production/20_invitation_allowance.sql
\o
insert into tests.results (name, expected, actual) values
  ('20 run again after a member is reinstated: she is raised, and the record adds her and keeps the rest', '50,true',
   (select invite_quota::text from public.profiles where id = :'sus') || ',' ||
   ((select value from public.app_settings where key = 'invite_quota_before_50') =
    (select value || jsonb_build_object(:'sus'::text, 5) from g50_kept))::text);

-- Its undo, run as its header writes it: everyone raised goes back to what
-- they had, the unused invitations beyond it cancelled (Bak, back to 4,
-- made six while he had 50: his newest two), the default to 10, and the
-- record goes. Then 20 again, so the rest of this file reads 50 as
-- production will.
insert into public.invitations (code, created_by, created_at, expires_at)
select 'g50b-bbbb-bbb' || n, :'bak', now() - make_interval(mins => 10 - n), now() + interval '29 days'
  from generate_series(1, 6) n;
update public.profiles p set invite_quota = (b.value ->> p.id::text)::integer
  from public.app_settings b where b.key = 'invite_quota_before_50' and b.value ? p.id::text;
update public.invitations set cancelled_at = now() where id in (select x.id from (select i.id, row_number() over (partition by i.created_by order by i.created_at desc, i.id desc) as n, private.invitations_held(i.created_by) - p.invite_quota as over from public.invitations i join public.profiles p on p.id = i.created_by where i.used_at is null and i.cancelled_at is null and i.expires_at > now()) x where x.n <= x.over);
insert into public.app_settings (key, value, updated_at) values ('default_invite_quota', to_jsonb(10), now())
on conflict (key) do update set value = excluded.value, updated_at = now();
delete from public.app_settings where key = 'invite_quota_before_50';
insert into tests.results (name, expected, actual) values
  ('20''s undo, as its header writes it: every allowance as it was, Bak''s newest two invitations cancelled, the default 10, no record left', '0,g50b-bbbb-bbb5:g50b-bbbb-bbb6,4,10,10,false',
   (select count(*)::text from public.profiles p join g50_quotas q on q.id = p.id where p.invite_quota <> q.invite_quota) || ',' ||
   (select string_agg(code, ':' order by code) from public.invitations where created_by = :'bak' and cancelled_at is not null) || ',' ||
   (select private.invitations_held(:'bak'))::text || ',' ||
   (select value::text from public.app_settings where key = 'default_invite_quota') || ',' || public.default_invite_quota()::text || ',' ||
   (exists (select 1 from public.app_settings where key = 'invite_quota_before_50'))::text);
\o /dev/null
\ir ../production/20_invitation_allowance.sql
\o
insert into tests.results (name, expected, actual) values
  ('and 20 once more: 50', '50,0',
   public.default_invite_quota()::text || ',' ||
   (select count(*)::text from public.profiles p join g50_quotas q on q.id = p.id
     where p.status = 'approved' and not p.is_house and p.username <> 'app_review' and p.invite_quota < 50 and not q.withdrawn));

-- ---------------------------------------------------------------------------
-- 3. 22_close_founding.sql
-- ---------------------------------------------------------------------------
-- Before 0050 (no setting), it stops in its words and changes nothing (each
-- statement of the file in its own savepoint here, so the one after the
-- refusal still runs, and the refusal is psql's last error).
delete from public.app_settings where key = 'founding_member_limit';
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
\o /dev/null
\ir ../production/22_close_founding.sql
\o
\set ON_ERROR_ROLLBACK off
\set ON_ERROR_STOP 1
insert into tests.results (name, expected, actual) values
  ('22_close_founding.sql before 0050: stops in its words, nothing written', 'Apply 0050_one_circle_at_a_time.sql first.|false',
   :'LAST_ERROR_MESSAGE' || '|' || (exists (select 1 from public.app_settings where key = 'founding_member_limit'))::text);
insert into public.app_settings (key, value) values ('founding_member_limit', to_jsonb(10000));
\o /dev/null
\ir ../production/22_close_founding.sql
\o
create temp table g50_closed as select (value #>> '{}')::integer as at from public.app_settings where key = 'founding_member_limit';
insert into tests.results (name, expected, actual) values
  ('22_close_founding.sql closes founding at the last number given', 'true,true',
   ((select at from g50_closed) = (select max(member_no) from public.profiles))::text || ',' ||
   ((select at from g50_closed) = public.founding_member_limit())::text);
insert into g50_said (said) select tests.g50_val(:'admin', format('select public.decide_application(%L, ''approved'')', (select id from public.applications where user_id = :'fo5')));
\o /dev/null
\ir ../production/22_close_founding.sql
\o
insert into tests.results (name, expected, actual) values
  ('the next approval is welcomed as a member; run again, the value stays where it was closed', 'OK:-,member,true',
   (select said from g50_said order by n desc limit 1) || ',' || split_part(pg_temp.g50_welcome(:'fo5'), ':', 1) || ',' ||
   ((select (value #>> '{}')::integer from public.app_settings where key = 'founding_member_limit') = (select at from g50_closed))::text);
update public.app_settings set value = to_jsonb(10000) where key = 'founding_member_limit';

-- ---------------------------------------------------------------------------
-- The club, for circles and for Launch
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
select ('0a500000-0000-4000-8000-0000000000' || s)::uuid, 'g50.' || n || '@circle50.test', jsonb_build_object('username', 'g50.' || n)
  from (values ('a0', 'old'), ('a1', 'ana'), ('a2', 'ben'), ('a3', 'cal'), ('a4', 'dee'), ('a5', 'eve'), ('a6', 'fay'),
               ('a7', 'zed'), ('a8', 'kit'), ('a9', 'ivy'), ('b1', 'house'), ('b2', 'hgu'), ('b3', 'xen'), ('b4', 'qui'),
               ('c2', 'pip'), ('c5', 'pia'), ('c8', 'pat'), ('c9', 'wes'), ('d1', 'gone')) v(s, n);
update public.profiles set status = 'approved', invite_quota = 2, approved_at = now() - interval '40 days' where id = :'old';
update public.profiles set status = 'approved', invite_quota = 0, approved_at = now() - interval '40 days' where id = :'fay';
update public.profiles set status = 'approved', invite_quota = 5, approved_at = now() - interval '2 days', invited_by = :'old' where id in (:'ana', :'ben');
update public.profiles set status = 'approved', invite_quota = 1, approved_at = now() - interval '10 days' where id = :'cal';
update public.profiles set status = 'approved', invite_quota = 5, approved_at = now() - interval '10 days' where id in (:'dee', :'eve', :'kit', :'gon');
update public.profiles set is_private = true where id = :'kit';
update public.profiles set status = 'approved', invite_quota = 5, approved_at = now() - interval '1 day' where id = :'zed';
update public.profiles set status = 'waitlisted', invited_by = :'cal' where id = :'ivy';
update public.profiles set status = 'approved', invite_quota = 1, approved_at = now() - interval '1 day', is_house = true where id = :'hou';
update public.profiles set status = 'waitlisted', invited_by = :'hou' where id = :'hgu';
update public.profiles set status = 'approved', invite_quota = 1, approved_at = now() - interval '1 day' where id = :'xen';
update public.profiles set status = 'approved', invite_quota = 5, approved_at = now() - interval '1 day', invited_by = :'xen' where id = :'qui';

-- Everyone already here is left out of Launch's counts, and Xen with them.
update public.app_settings
   set value = coalesce((select jsonb_agg(id) from public.profiles
                          where status = 'approved' and not is_house
                            and id not in (:'old', :'ana', :'ben', :'cal', :'dee', :'eve', :'fay', :'zed', :'kit', :'gon', :'qui')), '[]'::jsonb)
 where key = 'growth_excluded';

-- ---------------------------------------------------------------------------
-- 4. circles: nobody but an admin
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('circles: members, admins and visitors read neither table directly, nor write it',
   'NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE',
   tests.g50_val(:'member', 'select count(*) from public.circles') || ',' ||
   tests.g50_val(:'member', 'select count(*) from public.circle_members') || ',' ||
   tests.g50_val(:'admin', 'select count(*) from public.circles') || ',' ||
   tests.g50_val(:'admin', 'select count(*) from public.circle_members') || ',' ||
   tests.g50_val(null, 'select count(*) from public.circles') || ',' ||
   tests.g50_val(null, 'select count(*) from public.circle_members') || ',' ||
   tests.g50_val(:'member', 'insert into public.circles (name, target) values (''Mine'', 5)') || ',' ||
   tests.g50_val(:'member', format('insert into public.circle_members (profile_id, circle_id) values (%L, 1)', :'member'))),
  ('circles: a member is told Admins only by each of the four functions',
   'ERROR:42501:Admins only,ERROR:42501:Admins only,ERROR:42501:Admins only,ERROR:42501:Admins only',
   tests.g50_val(:'member', 'select public.admin_set_circle(null, ''Mine'', 5)') || ',' ||
   tests.g50_val(:'member', 'select public.admin_mark_circle(1, array[''second''])') || ',' ||
   tests.g50_val(:'member', format('select public.admin_unmark_circle(%L)', :'member')) || ',' ||
   tests.g50_val(:'member', 'select public.admin_launch()')),
  ('circles: a signed-out visitor may call none of them', 'NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE',
   tests.g50_val(null, 'select public.admin_set_circle(null, ''Mine'', 5)') || ',' ||
   tests.g50_val(null, 'select public.admin_mark_circle(1, array[''second''])') || ',' ||
   tests.g50_val(null, format('select public.admin_unmark_circle(%L)', :'member')) || ',' ||
   tests.g50_val(null, 'select public.admin_launch()'));

create temp table g50_circle (what text primary key, id integer);
insert into g50_circle select 'one', substr(tests.g50_val(:'admin', 'select public.admin_set_circle(null, ''  Circle one  '', 3)'), 4)::integer;
insert into tests.results (name, expected, actual) values
  ('circles: an admin adds one, its name trimmed', 'Circle one|3',
   tests.g50_now(format('select name || ''|'' || target from public.circles where id = %s', (select id from g50_circle where what = 'one'))));
insert into tests.results (name, expected, actual) values
  ('circles: renames and resizes it, the same circle', 'true,Circle 1|120',
   (tests.g50_val(:'admin', format('select public.admin_set_circle(%s, ''Circle 1'', 120)', (select id from g50_circle where what = 'one')))
     = 'OK:' || (select id from g50_circle where what = 'one'))::text || ',' ||
   tests.g50_now(format('select name || ''|'' || target from public.circles where id = %s', (select id from g50_circle where what = 'one'))));
insert into g50_circle select 'two', substr(tests.g50_val(:'admin', 'select public.admin_set_circle(null, ''Circle two'', 2)'), 4)::integer;
insert into tests.results (name, expected, actual) values
  ('circles: each refusal in its words',
   'ERROR:P0001:A circle’s name is 1 to 40 characters.,ERROR:P0001:A circle’s name is 1 to 40 characters.,ERROR:P0001:A circle’s name is 1 to 40 characters.,ERROR:P0001:A circle’s name is 1 to 40 characters.,'
   'ERROR:P0001:A circle holds between 1 and 1000 people.,ERROR:P0001:A circle holds between 1 and 1000 people.,ERROR:P0001:A circle holds between 1 and 1000 people.,'
   'ERROR:P0001:No such circle.,ERROR:P0001:There is a circle by that name.,ERROR:P0001:There is a circle by that name.',
   tests.g50_val(:'admin', 'select public.admin_set_circle(null, '''', 5)') || ',' ||
   tests.g50_val(:'admin', 'select public.admin_set_circle(null, ''   '', 5)') || ',' ||
   tests.g50_val(:'admin', format('select public.admin_set_circle(null, %L, 5)', repeat('x', 41))) || ',' ||
   tests.g50_val(:'admin', 'select public.admin_set_circle(null, null, 5)') || ',' ||
   tests.g50_val(:'admin', 'select public.admin_set_circle(null, ''Circle three'', 0)') || ',' ||
   tests.g50_val(:'admin', 'select public.admin_set_circle(null, ''Circle three'', 1001)') || ',' ||
   tests.g50_val(:'admin', 'select public.admin_set_circle(null, ''Circle three'', null)') || ',' ||
   tests.g50_val(:'admin', 'select public.admin_set_circle(2147483647, ''Circle three'', 5)') || ',' ||
   tests.g50_val(:'admin', 'select public.admin_set_circle(null, ''circle 1'', 5)') || ',' ||
   tests.g50_val(:'admin', format('select public.admin_set_circle(%s, ''CIRCLE 1'', 5)', (select id from g50_circle where what = 'two')))),
  ('circles: a name of 40 is taken, and nothing refused was stored', 'true,3',
   (tests.g50_val(:'admin', format('select public.admin_set_circle(null, %L, 5)', repeat('y', 40))) like 'OK:%')::text || ',' ||
   tests.g50_now('select count(*) from public.circles'));

-- Marking: members only.
insert into tests.results (name, expected, actual) values
  ('marking: @-names, case and spaces read as usernames; an applicant, a house account and an unknown name handed back',
   '{"marked": ["g50.ana", "g50.ben"], "not_found": ["g50.house", "g50.pip", "kim"]}',
   substr(tests.g50_val(:'admin', format('select public.admin_mark_circle(%s, array[''@G50.Ana'', ''g50.ben'', '' g50.ben '', ''g50.pip'', ''@g50.house'', ''Kim'', '''', null])',
                                         (select id from g50_circle where what = 'one'))), 4)),
  ('marking: nothing is stored of a name not found: the rows are the members'' ids, and no column holds a name but a circle''s',
   'g50.ana,g50.ben|circle_id,created_at,id,marked_at,name,profile_id,target',
   tests.g50_now('select p.username from public.circle_members m join public.profiles p on p.id = m.profile_id order by 1') || '|' ||
   tests.g50_now('select column_name from information_schema.columns where table_schema = ''public'' and table_name in (''circles'', ''circle_members'') order by 1'));
insert into tests.results (name, expected, actual) values
  ('marking: a member marked in another circle moves to it', '{"marked": ["g50.ben"], "not_found": []},g50.ana|g50.ben',
   substr(tests.g50_val(:'admin', format('select public.admin_mark_circle(%s, array[''g50.ben''])', (select id from g50_circle where what = 'two'))), 4) || ',' ||
   tests.g50_now(format('select string_agg(p.username, ''|'' order by m.circle_id) from public.circle_members m join public.profiles p on p.id = m.profile_id where m.circle_id in (%s, %s)',
                        (select id from g50_circle where what = 'one'), (select id from g50_circle where what = 'two'))));
insert into tests.results (name, expected, actual) values
  ('marking: an unknown circle, and more than 200 names, are refused in words', 'ERROR:P0001:No such circle.,ERROR:P0001:At most 200 names at a time.',
   tests.g50_val(:'admin', 'select public.admin_mark_circle(2147483647, array[''g50.ana''])') || ',' ||
   tests.g50_val(:'admin', format('select public.admin_mark_circle(%s, (select array_agg(''n'' || g) from generate_series(1, 201) g))', (select id from g50_circle where what = 'one')))),
  ('marking: a mark taken off', 'OK:-,g50.ben',
   tests.g50_val(:'admin', format('select public.admin_unmark_circle(%L)', :'ana')) || ',' ||
   tests.g50_now('select p.username from public.circle_members m join public.profiles p on p.id = m.profile_id order by 1'));

-- Progress: approved members only; a deleted account takes its mark with it.
select tests.g50_val(:'admin', format('select public.admin_mark_circle(%s, array[''g50.ana'', ''g50.ben'', ''g50.cal'', ''g50.gone''])', (select id from g50_circle where what = 'one'))) \g /dev/null
create temp table g50_progress (n serial, launch jsonb);
insert into g50_progress (launch) select tests.g50_launch(:'admin');
update public.profiles set status = 'suspended' where id = :'cal';
insert into g50_progress (launch) select tests.g50_launch(:'admin');
delete from auth.users where id = :'gon';
insert into g50_progress (launch) select tests.g50_launch(:'admin');
update public.profiles set status = 'approved' where id = :'cal';
insert into tests.results (name, expected, actual) values
  ('progress: marked members who are approved, of the target; suspended, one drops out (its mark kept); a deleted account''s mark goes with it',
   '4 of 120,3 of 120,2 of 120|g50.ana g50.ben|3',
   (select string_agg(c->>'marked' || ' of ' || (c->>'target'), ',' order by g.n)
      from g50_progress g, jsonb_array_elements(g.launch->'circles') c where c->>'name' = 'Circle 1') || '|' ||
   (select string_agg(m->>'username', ' ' order by m->>'username')
      from g50_progress g, jsonb_array_elements(g.launch->'circles') c, jsonb_array_elements(c->'members') m
     where g.n = 3 and c->>'name' = 'Circle 1') || '|' ||
   (select count(*)::text from public.circle_members where circle_id = (select id from g50_circle where what = 'one')));
select tests.g50_val(:'admin', format('select public.admin_mark_circle(%s, array[''g50.dee''])', (select id from g50_circle where what = 'two'))) \g /dev/null
create temp table g50_two as select count(*) as marks from public.circle_members where circle_id = (select id from g50_circle where what = 'two');
delete from public.circles where id = (select id from g50_circle where what = 'two');
insert into tests.results (name, expected, actual) values
  ('a circle deleted takes its marks with it', '1,0',
   (select marks::text from g50_two) || ',' ||
   (select count(*)::text from public.circle_members m join public.profiles p on p.id = m.profile_id where p.username = 'g50.dee'));

-- ---------------------------------------------------------------------------
-- 5. admin_launch over the club
-- ---------------------------------------------------------------------------
delete from public.applications;
insert into public.applications (user_id, full_name, desired_username, reason, status, created_at, decided_at) values
  (:'pip', 'Pip', 'g50.pip', 'Photographs', 'pending', now() - interval '2 days', null),
  (:'pia', 'Pia', 'g50.pia', 'Photographs', 'pending', now() - interval '5 days', null),
  (:'pat', 'Pat', 'g50.pat', 'Photographs', 'pending', now() - interval '8 days', null),
  (:'wes', 'Wes', 'g50.wes', 'Photographs', 'waitlisted', now() - interval '10 days', now() - interval '9 days');

-- Ana and Old, Ben, Cal, Dee and Eve follow each other, made in her first week; a house account too.
insert into public.follows (follower_id, followee_id, status, created_at)
select a, b, 'accepted', now() - interval '1 day'
  from (select :'ana'::uuid as a, x as b from unnest(array[:'old', :'ben', :'cal', :'dee', :'eve', :'hou']::uuid[]) x
        union all
        select x, :'ana'::uuid from unnest(array[:'old', :'ben', :'cal', :'dee', :'eve', :'hou']::uuid[]) x) f(a, b);
-- She asked to follow Kit, who has not let her.
insert into public.follows (follower_id, followee_id, status, created_at) values (:'ana', :'kit', 'pending', now() - interval '1 day');
-- What their Home held: Old's four, Ben's two, Cal's one (Eve's was removed); the house account's and Kit's are not counted.
insert into public.posts (author_id, media_type, media_path, filter_id, caption, created_at, removed_at)
select a, 'photo', a::text || '/' || g || '.jpg', 'kodachrome', 'theirs', c, r
  from (values (:'old'::uuid, 4, now() - interval '35 days', null::timestamptz),
               (:'ben'::uuid, 2, now() - interval '1 day', null),
               (:'cal'::uuid, 1, now() - interval '3 days', null),
               (:'eve'::uuid, 1, now() - interval '3 days', now() - interval '2 days'),
               (:'hou'::uuid, 2, now() - interval '3 days', null),
               (:'kit'::uuid, 1, now() - interval '3 days', null)) v(a, k, c, r),
       generate_series(1, k) g;
-- Ana's three, and a fourth removed.
insert into public.posts (author_id, media_type, media_path, filter_id, caption, created_at, removed_at)
select :'ana'::uuid, 'photo', :'ana' || '/' || g || '.jpg', 'kodachrome', 'first week', now() - interval '1 day', case when g = 4 then now() end
  from generate_series(1, 4) g;

create temp table g50_runs (label text primary key, l jsonb);
insert into g50_runs values ('club', tests.g50_launch(:'admin'));

insert into tests.results (name, expected, actual) values
  ('launch: every key, and no other', 'applications,as_of,circles,founding,invitations,newcomers',
   (select string_agg(k, ',' order by k collate "C") from g50_runs, jsonb_object_keys(l) k where label = 'club')),
  ('launch: founding is the setting and the last number given', 'true',
   (select (l->'founding' = jsonb_build_object('limit', 10000, 'last_number', (select max(member_no) from public.profiles)))::text from g50_runs where label = 'club')),
  ('launch: the circles, each with its marked members', '[{"name": "Circle 1", "marked": 3, "target": 120, "members": ["g50.ana", "g50.ben", "g50.cal"]}, {"name": "yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy", "marked": 0, "target": 5, "members": []}]',
   (select jsonb_agg(jsonb_build_object('name', c->>'name', 'target', (c->>'target')::int, 'marked', (c->>'marked')::int,
                                        'members', (select coalesce(jsonb_agg(m->>'username' order by k), '[]'::jsonb) from jsonb_array_elements(c->'members') with ordinality e(m, k)))
                     order by (c->>'id')::int)::text
      from g50_runs, jsonb_array_elements(l->'circles') c where label = 'club')),
  ('launch: out of invitations, exactly those who took up all they had, the latest to run out first (Cal''s Ivy today, Old''s two 2 days ago), with nothing else about them; how many; the step is the default',
   '50|2|[{"used": 1, "username": "g50.cal", "invite_quota": 1}, {"used": 2, "username": "g50.old", "invite_quota": 2}]|true',
   (select (l->'invitations'->>'step') || '|' || (l->'invitations'->>'out_total') || '|' ||
           (select jsonb_agg(o - 'id' - 'avatar_url' - 'full_name' order by n) from jsonb_array_elements(l->'invitations'->'out') with ordinality x(o, n))::text || '|' ||
           (select bool_and(o->>'id' = p.id::text and o ? 'full_name' and o ? 'avatar_url')::text
              from jsonb_array_elements(l->'invitations'->'out') o join public.profiles p on p.username = o->>'username')
      from g50_runs where label = 'club')),
  ('launch: pending applications 2, 5 and 8 days old (and one waitlisted, which has had its answer)', '{"due": 1, "late": 1, "pending": 3, "oldest_days": 8}',
   (select (l->'applications')::text from g50_runs where label = 'club')),
  ('launch: the newcomers of 30 days, newest first: no house account, no one excluded or invited by them, no one 40 days in',
   'g50.zed,g50.ana,g50.ben,g50.cal,g50.dee,g50.eve,g50.kit',
   (select string_agg(x->>'username', ',' order by n) from g50_runs, jsonb_array_elements(l->'newcomers') with ordinality a(x, n) where label = 'club')),
  ('launch: Ana''s first week, from follows and posts: 5 follow back, 7 from friends, 3 posted', '5,7,3',
   (select (x->>'mutual') || ',' || (x->>'friends_posts') || ',' || (x->>'posts')
      from g50_runs, jsonb_array_elements(l->'newcomers') x where label = 'club' and x->>'username' = 'g50.ana')),
  ('launch: Zed''s, with nothing yet', '0,0,0',
   (select (x->>'mutual') || ',' || (x->>'friends_posts') || ',' || (x->>'posts')
      from g50_runs, jsonb_array_elements(l->'newcomers') x where label = 'club' and x->>'username' = 'g50.zed')),
  ('launch: a newcomer is the profile it names, joined when it was let in', 'true',
   (select bool_and(x->>'id' = p.id::text and (x->>'joined_at')::timestamptz = p.approved_at and x ? 'full_name' and x ? 'avatar_url')::text
      from g50_runs, jsonb_array_elements(l->'newcomers') x join public.profiles p on p.username = x->>'username' where label = 'club'));

-- Opening days added change nothing: Launch never reads them.
insert into public.member_days (user_id, day)
select a, (now() at time zone 'utc')::date - d
  from unnest(array[:'ana', :'ben', :'zed', :'old']::uuid[]) a, generate_series(0, 2) d
on conflict do nothing;
insert into g50_runs values ('with days', tests.g50_launch(:'admin'));
insert into tests.results (name, expected, actual) values
  ('launch: opening days added change nothing, and its source reads neither them nor likes', 'true,false,false',
   ((select l - 'as_of' from g50_runs where label = 'club') = (select l - 'as_of' from g50_runs where label = 'with days'))::text || ',' ||
   (select (p.prosrc ~ 'member_days')::text || ',' || (p.prosrc ~ 'likes')::text from pg_proc p where p.oid = 'public.admin_launch()'::regprocedure));

-- One tap: the existing admin_set_invite_quota, quota + step.
insert into tests.results (name, expected, actual) values
  ('launch: given 50 more, Old leaves the list, and is told so', 'OK:52,g50.cal,The admins have given you 50 more invitations.',
   tests.g50_val(:'admin', format('select public.admin_set_invite_quota(%L, %s)', :'old',
                                  2 + (select (l->'invitations'->>'step')::int from g50_runs where label = 'club'))) || ',' ||
   (select string_agg(o->>'username', ',') from jsonb_array_elements(tests.g50_launch(:'admin')->'invitations'->'out') o) || ',' ||
   tests.g50_now(format('select message from public.activity where recipient_id = %L and message like ''The admins have given you%%''', :'old')));

-- Withdrawn: an admin takes Cal's allowance down (house rule II), and he
-- is not listed, though he has taken up more than he now has; given one
-- back later, he is listed again. (Here in one transaction both notes
-- would carry the same time: the first is put a minute back, as two
-- separate changes would be.)
create temp table g50_withdrawn (n serial, said text, out text);
insert into g50_withdrawn (said) select tests.g50_val(:'admin', format('select public.admin_set_invite_quota(%L, 0)', :'cal'));
update public.moderation_actions set created_at = now() - interval '1 minute'
 where target_profile_id = :'cal' and note = 'Invitations set to 0 (was 1).';
update g50_withdrawn set out = coalesce((select string_agg(o->>'username', ',') from jsonb_array_elements(tests.g50_launch(:'admin')->'invitations'->'out') o), '-')
 where n = (select max(n) from g50_withdrawn);
insert into g50_withdrawn (said) select tests.g50_val(:'admin', format('select public.admin_set_invite_quota(%L, 1)', :'cal'));
update g50_withdrawn set out = coalesce((select string_agg(o->>'username', ',') from jsonb_array_elements(tests.g50_launch(:'admin')->'invitations'->'out') o), '-')
 where n = (select max(n) from g50_withdrawn);
insert into tests.results (name, expected, actual) values
  ('launch: a member whose invitations an admin took down is not listed (nothing to Give back by one tap); given more since, listed again',
   'OK:0 -,OK:1 g50.cal',
   (select string_agg(said || ' ' || out, ',' order by n) from g50_withdrawn));

-- ---------------------------------------------------------------------------
-- 6. the functions and the tables
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('the four run as their owner with an empty search_path; members may call them, visitors not', '4',
   (select count(*)::text from pg_proc p
     where p.oid in ('public.admin_launch()'::regprocedure, 'public.admin_set_circle(integer,text,integer)'::regprocedure,
                     'public.admin_mark_circle(integer,text[])'::regprocedure, 'public.admin_unmark_circle(uuid)'::regprocedure)
       and p.prosecdef and p.proconfig = array['search_path=""']
       and has_function_privilege('authenticated', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute'))),
  ('both tables: row-level security on, no policies; a mark goes with its member and its circle', 'true,true,0,c,c',
   (select relrowsecurity::text from pg_class where oid = 'public.circles'::regclass) || ',' ||
   (select relrowsecurity::text from pg_class where oid = 'public.circle_members'::regclass) || ',' ||
   (select count(*)::text from pg_policies where schemaname = 'public' and tablename in ('circles', 'circle_members')) || ',' ||
   (select string_agg(confdeltype::text, ',') from pg_constraint where conrelid = 'public.circle_members'::regclass and contype = 'f'));

-- ---------------------------------------------------------------------------
-- 7. its rollback, and once more
-- ---------------------------------------------------------------------------
drop function if exists public.admin_launch();
drop function if exists public.admin_set_circle(integer, text, integer);
drop function if exists public.admin_mark_circle(integer, text[]);
drop function if exists public.admin_unmark_circle(uuid);
drop table if exists public.circle_members;
drop table if exists public.circles;
create or replace function public.founding_member_limit() returns integer language sql immutable set search_path = public as $$ select 10000 $$;
delete from public.app_settings where key = 'founding_member_limit';
drop function if exists public.admin_launch();
drop function if exists public.admin_set_circle(integer, text, integer);
drop function if exists public.admin_mark_circle(integer, text[]);
drop function if exists public.admin_unmark_circle(uuid);
drop table if exists public.circle_members;
drop table if exists public.circles;
insert into tests.results (name, expected, actual) values
  ('after its rollback, run twice as the header writes it: the app finds no function and no table; founding is a fixed 10000 again',
   'ERROR:42883,ERROR:42883,ERROR:42883,ERROR:42883,false,false,10000,i,false',
   split_part(tests.g50_val(:'admin', 'select public.admin_launch()'), ':', 1) || ':' || split_part(tests.g50_val(:'admin', 'select public.admin_launch()'), ':', 2) || ',' ||
   split_part(tests.g50_val(:'admin', 'select public.admin_set_circle(null, ''x'', 1)'), ':', 1) || ':' || split_part(tests.g50_val(:'admin', 'select public.admin_set_circle(null, ''x'', 1)'), ':', 2) || ',' ||
   split_part(tests.g50_val(:'admin', 'select public.admin_mark_circle(1, array[''x''])'), ':', 1) || ':' || split_part(tests.g50_val(:'admin', 'select public.admin_mark_circle(1, array[''x''])'), ':', 2) || ',' ||
   split_part(tests.g50_val(:'admin', format('select public.admin_unmark_circle(%L)', :'ana')), ':', 1) || ':' || split_part(tests.g50_val(:'admin', format('select public.admin_unmark_circle(%L)', :'ana')), ':', 2) || ',' ||
   (to_regclass('public.circles') is not null)::text || ',' ||
   (to_regclass('public.circle_members') is not null)::text || ',' ||
   public.founding_member_limit()::text || ',' ||
   (select p.provolatile::text from pg_proc p where p.oid = 'public.founding_member_limit()'::regprocedure) || ',' ||
   (exists (select 1 from public.app_settings where key = 'founding_member_limit'))::text);

\o /dev/null
\ir ../migrations/0050_one_circle_at_a_time.sql
\o
insert into tests.results (name, expected, actual) values
  ('and the file puts it back: the setting 10000, the function stable, a circle can be added', '10000,s,true',
   (select value::text from public.app_settings where key = 'founding_member_limit') || ',' ||
   (select p.provolatile::text from pg_proc p where p.oid = 'public.founding_member_limit()'::regprocedure) || ',' ||
   (tests.g50_val(:'admin', 'select public.admin_set_circle(null, ''Circle one'', 120)') like 'OK:%')::text);

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, g50_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, g50_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0050 one circle checks FAILED', v_failed;
  end if;
  raise notice '0050 one circle checks passed';
end
$verdict$;

rollback;
