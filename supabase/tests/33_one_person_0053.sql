-- 0053 (supabase/migrations/0053_one_invitation_one_person.sql): an
-- invitation for one person.
--
-- A member makes invitations up to their allowance, and no further; one
-- that lapses frees its place. They list their own unused ones, with
-- whether another can be made and their old shared link. The invitation
-- page (as a signed-out visitor) names the member behind a live code, with
-- or without its hyphens, and nobody behind a used, cancelled, lapsed or
-- unknown one. Joining with redeem_invitation: the pair and the named
-- notes as 0044 files them, who invited whom; the same code a second time
-- is used, a cancelled one cancelled, a lapsed one expired, an applicant's
-- own own, one whose member was suspended unknown; a rejected account is
-- refused as 0051 refuses it; an allowance an admin takes down cancels the
-- newest unused invitations. The older builds' path, redeem_invite_link:
-- a live code joins, the new answers mapped to the five those builds know,
-- and a shared link counted against the one allowance. Then the closing
-- day, written by script 23 itself (run.mjs hands this file a copy with
-- yesterday's date, as :links23): a shared link lets no one in by any
-- door, previews nobody, and 1.1 and 1.2 are told none is left; the App
-- Review account's link still lets people in; a one-person invitation is
-- not touched by the day. Script 23 as committed, with no day, and before
-- 0053, refuses and writes nothing. A suffix that is a code is taken;
-- cancelling and closing; who may call what; and the way back
-- (supabase/tests/0053_rollback.sql, after 0054's, run as written,
-- twice), then 0053 again. 0054 restates seven of these functions: this
-- file applies 0053 over it at the start, so it reads 0053 as 0053 made
-- it (34 reads 0054). The file is applied once at the start, over itself (every
-- migration ran before this file). Runs in one transaction and rolls back.

begin;

create temp table d53_start as select coalesce(max(seq), 0) as seq from tests.results;
create temp table d53_seq as select last_value, is_called from public.member_no_seq;

\o /dev/null
\ir ../migrations/0053_one_invitation_one_person.sql
\o

-- A statement as a member (null: a signed-out visitor): OK and the first
-- column of the first row ('-' for none), NO PRIVILEGE, or the error's words.
create or replace function tests.d53_val(p_uid text, p_sql text)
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

-- What is stored, as the owner: every value, in order, joined by commas.
create or replace function tests.d53_now(p_sql text)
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

-- The follows between two accounts, as follower>followee:status.
create or replace function pg_temp.d53_follows(a uuid, b uuid)
returns text
language sql
as $fn$
  select tests.d53_now(format(
    'select replace(fr.username, ''d53.'', '''') || ''>'' || replace(fe.username, ''d53.'', '''') || '':'' || f.status
       from public.follows f join public.profiles fr on fr.id = f.follower_id join public.profiles fe on fe.id = f.followee_id
      where (f.follower_id = %L and f.followee_id = %L) or (f.follower_id = %L and f.followee_id = %L)
      order by 1', a, b, b, a))
$fn$;

-- The invitation page's answer, as a signed-out visitor: inviter|open ('-' for nobody).
create or replace function pg_temp.d53_page(p_code text)
returns text
language sql
as $fn$
  select tests.d53_val(null, format('select coalesce(inviter, ''-'') || ''|'' || open from public.invite_link_owner(%L)', p_code))
$fn$;

-- An invitation's state: used by whom (or unused), cancelled or not.
create or replace function pg_temp.d53_state(p_code text)
returns text
language sql
as $fn$
  select coalesce((select coalesce(replace(u.username, 'd53.', ''), case when i.used_at is null then 'unused' else 'used' end)
                          || '|' || case when i.cancelled_at is null then 'live' else 'cancelled' end
                     from public.invitations i left join public.profiles u on u.id = i.used_by
                    where i.code = p_code), 'none')
$fn$;

\set admin  '11111111-1111-1111-1111-111111111111'
\set member '22222222-2222-2222-2222-222222222222'
\set rej    '44444444-4444-4444-4444-444444444444'
\set sam    '55555555-5555-5555-5555-555555555555'
\set ivy  '0a530000-0000-4000-8000-0000000000a1'
\set kai  '0a530000-0000-4000-8000-0000000000a2'
\set rev  '0a530000-0000-4000-8000-0000000000a3'
\set lia  '0a530000-0000-4000-8000-0000000000a4'
\set ned  '0a530000-0000-4000-8000-0000000000a5'
\set mo   '0a530000-0000-4000-8000-0000000000a6'
\set pam  '0a530000-0000-4000-8000-0000000000a7'
\set ann  '0a530000-0000-4000-8000-0000000000b1'
\set bea  '0a530000-0000-4000-8000-0000000000b2'
\set cal  '0a530000-0000-4000-8000-0000000000b3'
\set dot  '0a530000-0000-4000-8000-0000000000b4'
\set eve  '0a530000-0000-4000-8000-0000000000b5'
\set fay  '0a530000-0000-4000-8000-0000000000b6'
\set gus  '0a530000-0000-4000-8000-0000000000b7'
\set hal  '0a530000-0000-4000-8000-0000000000b8'
\set ida  '0a530000-0000-4000-8000-0000000000b9'
\set jo   '0a530000-0000-4000-8000-0000000000ba'
\set kit  '0a530000-0000-4000-8000-0000000000bb'
\set lou  '0a530000-0000-4000-8000-0000000000bc'
\set max  '0a530000-0000-4000-8000-0000000000bd'
\set noa  '0a530000-0000-4000-8000-0000000000be'
\set oz   '0a530000-0000-4000-8000-0000000000bf'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'ivy', 'ivy@one53.test', '{"username":"d53.ivy","full_name":"Ivy"}'),
  (:'kai', 'kai@one53.test', '{"username":"d53.kai","full_name":"Kai"}'),
  (:'rev', 'rev@one53.test', '{"username":"app_review","full_name":"App Review"}'),
  (:'lia', 'lia@one53.test', '{"username":"d53.lia","full_name":"Lia"}'),
  (:'ned', 'ned@one53.test', '{"username":"d53.ned","full_name":"Ned"}'),
  (:'mo',  'mo@one53.test',  '{"username":"d53.mo","full_name":"Mo"}'),
  (:'pam', 'pam@one53.test', '{"username":"d53.pam","full_name":"Pam"}'),
  (:'ann', 'ann@one53.test', '{"username":"d53.ann"}'),
  (:'bea', 'bea@one53.test', '{"username":"d53.bea"}'),
  (:'cal', 'cal@one53.test', '{"username":"d53.cal"}'),
  (:'dot', 'dot@one53.test', '{"username":"d53.dot"}'),
  (:'eve', 'eve@one53.test', '{"username":"d53.eve"}'),
  (:'fay', 'fay@one53.test', '{"username":"d53.fay"}'),
  (:'gus', 'gus@one53.test', '{"username":"d53.gus"}'),
  (:'hal', 'hal@one53.test', '{"username":"d53.hal"}'),
  (:'ida', 'ida@one53.test', '{"username":"d53.ida"}'),
  (:'jo',  'jo@one53.test',  '{"username":"d53.jo"}'),
  (:'kit', 'kit@one53.test', '{"username":"d53.kit"}'),
  (:'lou', 'lou@one53.test', '{"username":"d53.lou"}'),
  (:'max', 'max@one53.test', '{"username":"d53.max"}'),
  (:'noa', 'noa@one53.test', '{"username":"d53.noa"}'),
  (:'oz',  'oz@one53.test',  '{"username":"d53.oz"}');
update public.profiles set status = 'approved', approved_at = now() - interval '30 days', invite_quota = 3 where id in (:'ivy', :'mo');
update public.profiles set status = 'approved', approved_at = now() - interval '30 days', invite_quota = 10 where id = :'kai';
update public.profiles set status = 'approved', approved_at = now() - interval '30 days', invite_quota = 5 where id in (:'rev', :'ned', :'pam');
update public.profiles set status = 'approved', approved_at = now() - interval '30 days', invite_quota = 2 where id = :'lia';
insert into public.invite_links (owner_id, slug) values
  (:'rev', 'd53-review'), (:'lia', 'd53-lia'), (:'pam', 'd53-pam');
-- Invitations made as create_invitation makes them (codes chosen here, to be read).
insert into public.invitations (code, created_by, created_at, expires_at, cancelled_at) values
  ('kaia-aaaa-aaaa', :'kai', now() - interval '6 days', now() + interval '24 days', null),
  ('kaib-bbbb-bbbb', :'kai', now() - interval '5 days', now() + interval '25 days', now() - interval '1 day'),
  ('kaic-cccc-cccc', :'kai', now() - interval '31 days', now() - interval '1 day', null),
  ('kaid-dddd-dddd', :'kai', now() - interval '3 days', now() + interval '27 days', null),
  ('kaif-ffff-ffff', :'kai', now() - interval '2 days', now() + interval '28 days', null),
  ('liaa-aaaa-aaaa', :'lia', now() - interval '2 days', now() + interval '28 days', null),
  ('neda-aaaa-aaaa', :'ned', now() - interval '2 days', now() + interval '28 days', null),
  ('moaa-aaaa-aaaa', :'mo', now() - interval '2 days', now() + interval '28 days', null),
  ('mobb-bbbb-bbbb', :'mo', now() - interval '1 day', now() + interval '29 days', null),
  ('evea-aaaa-aaaa', :'eve', now() - interval '1 day', now() + interval '29 days', null);

-- ---------------------------------------------------------------------------
-- 1. making an invitation, up to the allowance
-- ---------------------------------------------------------------------------
select tests.d53_val(:'ivy', 'select code from public.create_invitation()') as d53_first \gset
insert into tests.results (name, expected, actual) values
  ('a member makes an invitation for one person: a code of three fours, in letters and digits that cannot be misread', 'true',
   (:'d53_first' ~ '^OK:[a-km-np-z2-9]{4}-[a-km-np-z2-9]{4}-[a-km-np-z2-9]{4}$')::text),
  ('it is hers, unused, and lapses in 30 days', '1',
   (select count(*)::text from public.invitations
     where code = substr(:'d53_first', 4) and created_by = :'ivy' and used_by is null and used_at is null
       and cancelled_at is null and expires_at = now() + interval '30 days')),
  ('a signed-out visitor makes none', 'NO PRIVILEGE',
   tests.d53_val(null, 'select code from public.create_invitation()')),
  ('nor an applicant', 'ERROR:Only approved members have invitations',
   tests.d53_val(:'ann', 'select code from public.create_invitation()')),
  ('nor a suspended member', 'ERROR:Only approved members have invitations',
   tests.d53_val(:'sam', 'select code from public.create_invitation()'));
insert into tests.results (name, expected, actual) values
  ('a second', 'true', (tests.d53_val(:'ivy', 'select code from public.create_invitation()') ~ '^OK:[a-z0-9]{4}-')::text);
insert into tests.results (name, expected, actual) values
  ('and a third', 'true', (tests.d53_val(:'ivy', 'select code from public.create_invitation()') ~ '^OK:[a-z0-9]{4}-')::text);
insert into tests.results (name, expected, actual) values
  ('three is her allowance: a fourth is refused, and none is made', 'ERROR:You have no invitations left.|3',
   tests.d53_val(:'ivy', 'select code from public.create_invitation()') || '|' ||
   (select count(*)::text from public.invitations where created_by = :'ivy'));
insert into tests.results (name, expected, actual) values
  ('what she holds is her joins and her live unused invitations: three, all different', '3|3',
   (select private.invitations_held(:'ivy'))::text || '|' ||
   (select count(distinct code)::text from public.invitations where created_by = :'ivy'));
update public.invitations set expires_at = now() - interval '1 second' where code = substr(:'d53_first', 4);
insert into tests.results (name, expected, actual) values
  ('one that lapsed holds no place', '2', (select private.invitations_held(:'ivy'))::text);
insert into tests.results (name, expected, actual) values
  ('so she can make another', 'true', (tests.d53_val(:'ivy', 'select code from public.create_invitation()') ~ '^OK:[a-z0-9]{4}-')::text);

-- ---------------------------------------------------------------------------
-- 2. a member's own invitations
-- ---------------------------------------------------------------------------
-- Ivy's made a minute apart, so "newest first" can be read (one transaction is one instant).
update public.invitations i set created_at = now() - (r.n || ' minutes')::interval
  from (select id, row_number() over (order by code) as n from public.invitations where created_by = :'ivy') r
 where r.id = i.id;
insert into tests.results (name, expected, actual) values
  ('my_invitations: her three unused, newest first (not the lapsed one, nobody else''s); none left; no old link', 'true|3|0|null',
   ((select tests.d53_val(:'ivy', 'select string_agg(u->>''code'', '','' order by o) from jsonb_array_elements(public.my_invitations()->''unused'') with ordinality x(u, o)'))
      = 'OK:' || tests.d53_now(format('select code from public.invitations where created_by = %L and expires_at > now() order by created_at desc', :'ivy')))::text
   || '|' || substr(tests.d53_val(:'ivy', 'select jsonb_array_length(public.my_invitations()->''unused'')::text'), 4)
   || '|' || substr(tests.d53_val(:'ivy', 'select public.my_invitations()->>''left'''), 4)
   || '|' || substr(tests.d53_val(:'ivy', 'select coalesce(public.my_invitations()->>''shared'', ''null'')'), 4)),
  ('each with its id, its code, when it was made and when it lapses: nothing about whom it is for', 'code,created_at,expires_at,id',
   substr(tests.d53_val(:'ivy', 'select string_agg(k, '','' order by k) from jsonb_object_keys(public.my_invitations()->''unused''->0) k'), 4)),
  ('nor anywhere in the table', 'id,code,created_by,created_at,expires_at,used_by,used_at,cancelled_at',
   (select string_agg(attname, ',' order by attnum) from pg_attribute
     where attrelid = 'public.invitations'::regclass and attnum > 0 and not attisdropped)),
  ('Kai: his three live unused (not the cancelled or the lapsed), seven left', '3|7',
   substr(tests.d53_val(:'kai', 'select jsonb_array_length(public.my_invitations()->''unused'')::text'), 4) || '|' ||
   substr(tests.d53_val(:'kai', 'select public.my_invitations()->>''left'''), 4)),
  ('Pam: her old shared link, with no closing day', '{"slug": "d53-pam", "until": null}',
   substr(tests.d53_val(:'pam', 'select (public.my_invitations()->''shared'')::text'), 4)),
  ('an applicant has none to list', 'ERROR:Only approved members have invitations',
   tests.d53_val(:'ann', 'select public.my_invitations()::text')),
  ('a signed-out visitor may not ask', 'NO PRIVILEGE', tests.d53_val(null, 'select public.my_invitations()::text'));

-- ---------------------------------------------------------------------------
-- 3. the invitation page, as a signed-out visitor
-- ---------------------------------------------------------------------------
select code as d53_ivy_live from public.invitations
 where created_by = :'ivy' and expires_at > now() order by created_at desc limit 1 \gset
insert into tests.results (name, expected, actual) values
  ('a live code names its member, and is open', 'OK:Kai|true', pg_temp.d53_page('kaia-aaaa-aaaa')),
  ('typed without its hyphens, in capitals, with spaces round it: the same', 'OK:Kai|true', pg_temp.d53_page('  KAIAAAAAAAAA ')),
  ('a code made by create_invitation names its member', 'OK:Ivy|true', pg_temp.d53_page(:'d53_ivy_live')),
  ('a cancelled one names nobody', 'OK:-|false', pg_temp.d53_page('kaib-bbbb-bbbb')),
  ('nor a lapsed one', 'OK:-|false', pg_temp.d53_page('kaic-cccc-cccc')),
  ('nor one nobody made', 'OK:-|false', pg_temp.d53_page('zzzz-zzzz-zzzz')),
  ('a shared link with room, before any closing day: as before', 'OK:Pam|true', pg_temp.d53_page('d53-pam'));

-- ---------------------------------------------------------------------------
-- 4. joining with an invitation (redeem_invitation, 1.3)
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('Ann joins with Kai''s invitation', 'OK:joined', tests.d53_val(:'ann', 'select public.redeem_invitation(''kaia-aaaa-aaaa'')'));
insert into tests.results (name, expected, actual) values
  ('she is a member, invited by Kai, and the invitation is spent by her', 'approved|kai|ann|live',
   (select p.status || '|' || replace(i.username, 'd53.', '') from public.profiles p join public.profiles i on i.id = p.invited_by where p.id = :'ann')
   || '|' || pg_temp.d53_state('kaia-aaaa-aaaa')),
  ('they follow each other, as 0044 makes the pair', 'ann>kai:accepted,kai>ann:accepted', pg_temp.d53_follows(:'ann', :'kai')),
  ('Kai''s note names her', 'd53.ann joined VINTAGE on your invitation. You follow each other now.',
   (select message from public.activity where recipient_id = :'kai' and actor_id = :'ann' and type = 'moderation')),
  ('and her welcome names him', 'true',
   (select (message like 'Welcome to VINTAGE. You are % no. %. You and d53.kai follow each other.')::text
      from public.activity where recipient_id = :'ann' and type = 'moderation' and actor_id is null)),
  ('Kai holds his join and his live unused invitations', '3',
   (select private.invitations_held(:'kai'))::text),
  ('the page names nobody for it now', 'OK:-|false', pg_temp.d53_page('kaia-aaaa-aaaa'));
insert into tests.results (name, expected, actual) values
  ('the same invitation, by a second account: used', 'OK:used', tests.d53_val(:'bea', 'select public.redeem_invitation(''kaia-aaaa-aaaa'')'));
insert into tests.results (name, expected, actual) values
  ('and nothing happens: Bea waits, the invitation is Ann''s, Kai has one join', 'applied|ann|live|1',
   (select status from public.profiles where id = :'bea') || '|' || pg_temp.d53_state('kaia-aaaa-aaaa') || '|' ||
   (select count(*)::text from public.profiles where invited_by = :'kai'));
insert into tests.results (name, expected, actual) values
  ('Ann asks again: already a member, nothing spent', 'OK:already_member',
   tests.d53_val(:'ann', 'select public.redeem_invitation(''kaia-aaaa-aaaa'')')),
  ('a cancelled invitation: cancelled', 'OK:cancelled', tests.d53_val(:'cal', 'select public.redeem_invitation(''kaib-bbbb-bbbb'')')),
  ('a lapsed one: expired', 'OK:expired', tests.d53_val(:'dot', 'select public.redeem_invitation(''kaic-cccc-cccc'')')),
  ('one nobody made: unknown', 'OK:unknown', tests.d53_val(:'dot', 'select public.redeem_invitation(''zzzz-zzzz-zzzz'')')),
  ('an applicant''s own: own', 'OK:own', tests.d53_val(:'eve', 'select public.redeem_invitation(''evea-aaaa-aaaa'')')),
  ('a rejected account is refused, as 0051 refuses it', 'ERROR:This account can’t take up an invitation.',
   tests.d53_val(:'rej', 'select public.redeem_invitation(''kaid-dddd-dddd'')')),
  ('a suspended one, as before', 'ERROR:This account is suspended',
   tests.d53_val(:'sam', 'select public.redeem_invitation(''kaid-dddd-dddd'')')),
  ('a signed-out visitor may not call it', 'NO PRIVILEGE', tests.d53_val(null, 'select public.redeem_invitation(''kaid-dddd-dddd'')')),
  ('every refusal left Cal, Dot, Eve and the rejected account where they were, and the invitations unused',
   'applied,applied,applied,rejected|unused|cancelled,unused|live,unused|live',
   tests.d53_now(format('select status from public.profiles where id in (%L, %L, %L, %L) order by status, id', :'cal', :'dot', :'eve', :'rej'))
   || '|' || pg_temp.d53_state('kaib-bbbb-bbbb') || ',' || pg_temp.d53_state('kaic-cccc-cccc') || ',' || pg_temp.d53_state('kaid-dddd-dddd'));
update public.profiles set status = 'suspended' where id = :'ned';
insert into tests.results (name, expected, actual) values
  ('the member who made it was suspended since: unknown, and the page names nobody', 'OK:unknown|OK:-|false',
   tests.d53_val(:'fay', 'select public.redeem_invitation(''neda-aaaa-aaaa'')') || '|' || pg_temp.d53_page('neda-aaaa-aaaa'));
-- An admin takes Mo's allowance down: from 3 to 1, then to 0.
insert into tests.results (name, expected, actual) values
  ('an admin takes Mo''s allowance from 3 to 1', 'OK:1',
   tests.d53_val(:'admin', format('select public.admin_set_invite_quota(%L, 1)::text', :'mo')));
insert into tests.results (name, expected, actual) values
  ('her newer unused invitation is cancelled, the older kept: what she holds fits', 'cancelled|live|1',
   split_part(pg_temp.d53_state('mobb-bbbb-bbbb'), '|', 2) || '|' || split_part(pg_temp.d53_state('moaa-aaaa-aaaa'), '|', 2) || '|' ||
   (select private.invitations_held(:'mo'))::text);
insert into tests.results (name, expected, actual) values
  ('then to 0', 'OK:0', tests.d53_val(:'admin', format('select public.admin_set_invite_quota(%L, 0)::text', :'mo')));
insert into tests.results (name, expected, actual) values
  ('the other is cancelled too', 'cancelled|0', split_part(pg_temp.d53_state('moaa-aaaa-aaaa'), '|', 2) || '|' ||
   (select private.invitations_held(:'mo'))::text),
  ('and whoever holds it is told so', 'OK:cancelled', tests.d53_val(:'max', 'select public.redeem_invitation(''moaa-aaaa-aaaa'')'));
insert into tests.results (name, expected, actual) values
  ('given 3 again: nothing cancelled comes back', 'OK:3|cancelled,cancelled',
   tests.d53_val(:'admin', format('select public.admin_set_invite_quota(%L, 3)::text', :'mo')) || '|' ||
   split_part(pg_temp.d53_state('moaa-aaaa-aaaa'), '|', 2) || ',' || split_part(pg_temp.d53_state('mobb-bbbb-bbbb'), '|', 2));

-- ---------------------------------------------------------------------------
-- 5. the older builds' path (redeem_invite_link, 1.1 and 1.2)
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('a live one-person code joins by the older builds'' door', 'OK:joined',
   tests.d53_val(:'gus', 'select public.redeem_invite_link(''kaid-dddd-dddd'')'));
insert into tests.results (name, expected, actual) values
  ('with the pair, the note and who invited whom', 'gus>kai:accepted,kai>gus:accepted|d53.gus joined VINTAGE on your invitation. You follow each other now.|kai|gus|live',
   pg_temp.d53_follows(:'gus', :'kai') || '|' ||
   (select message from public.activity where recipient_id = :'kai' and actor_id = :'gus' and type = 'moderation') || '|' ||
   (select replace(i.username, 'd53.', '') from public.profiles p join public.profiles i on i.id = p.invited_by where p.id = :'gus') || '|' ||
   pg_temp.d53_state('kaid-dddd-dddd'));
insert into tests.results (name, expected, actual) values
  ('a used one: closed, the answer those builds know ("no longer open")', 'OK:closed',
   tests.d53_val(:'hal', 'select public.redeem_invite_link(''kaia-aaaa-aaaa'')')),
  ('a lapsed one: closed', 'OK:closed', tests.d53_val(:'hal', 'select public.redeem_invite_link(''kaic-cccc-cccc'')')),
  ('a cancelled one: unknown ("the member … may have replaced it")', 'OK:unknown',
   tests.d53_val(:'hal', 'select public.redeem_invite_link(''kaib-bbbb-bbbb'')')),
  ('and the rejected account refused there too', 'ERROR:This account can’t take up an invitation.',
   tests.d53_val(:'rej', 'select public.redeem_invite_link(''d53-pam'')')),
  ('Hal is still waiting', 'applied', (select status from public.profiles where id = :'hal'));
-- Lia: an allowance of 2, one unused one-person invitation; her shared link has one place.
insert into tests.results (name, expected, actual) values
  ('Lia''s shared link, with one place left beside her unused invitation: open', 'OK:Lia|true', pg_temp.d53_page('d53-lia'));
insert into tests.results (name, expected, actual) values
  ('Ida joins on it by the older builds'' door', 'OK:joined', tests.d53_val(:'ida', 'select public.redeem_invite_link(''d53-lia'')'));
insert into tests.results (name, expected, actual) values
  ('her join and the unused invitation fill the allowance: the shared link is closed, by either door', '2|OK:closed|OK:closed|OK:false|OK:Lia|false',
   (select private.invitations_held(:'lia'))::text || '|' ||
   tests.d53_val(:'jo', 'select public.redeem_invite_link(''d53-lia'')') || '|' ||
   tests.d53_val(:'jo', 'select public.redeem_invitation(''d53-lia'')') || '|' ||
   tests.d53_val(:'jo', 'select public.join_with_invite(''d53-lia'')::text') || '|' ||
   pg_temp.d53_page('d53-lia'));
insert into tests.results (name, expected, actual) values
  ('the invitation she made still lets its person in (its place was held), typed without hyphens', 'OK:joined',
   tests.d53_val(:'lou', 'select public.redeem_invitation(''liaaaaaaaaaa'')'));
insert into tests.results (name, expected, actual) values
  ('Lou is Lia''s, and the invitation is spent by Lou', 'lia|lou|live',
   (select replace(i.username, 'd53.', '') from public.profiles p join public.profiles i on i.id = p.invited_by where p.id = :'lou') || '|' ||
   pg_temp.d53_state('liaa-aaaa-aaaa'));
insert into tests.results (name, expected, actual) values
  ('Kit joins on Pam''s shared link before any closing day', 'OK:joined', tests.d53_val(:'kit', 'select public.redeem_invite_link(''d53-pam'')'));
insert into tests.results (name, expected, actual) values
  ('1.1 and 1.2 are told Pam''s link, her allowance and what she holds', 'OK:d53-pam|5|1',
   tests.d53_val(:'pam', 'select slug || ''|'' || allowance || ''|'' || used from public.ensure_invite_link()'));

-- ---------------------------------------------------------------------------
-- 6. the shared links' closing day (script 23)
-- ---------------------------------------------------------------------------
-- As committed, with no day: its refusal, and nothing written. Each
-- statement in a savepoint of its own (ON_ERROR_ROLLBACK), so the refusal
-- is read from LAST_ERROR_MESSAGE and the file goes on.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
\o /dev/null
\ir ../production/23_shared_links_until.sql
\o
\set ON_ERROR_ROLLBACK off
\set ON_ERROR_STOP 1
insert into tests.results (name, expected, actual) values
  ('script 23 as committed, with no day written: its refusal, and nothing written', 'Write the day in place of PASTE_DATE_HERE.|0',
   :'LAST_ERROR_MESSAGE' || '|' ||
   (select count(*)::text from public.app_settings where key in ('shared_links_until', 'shared_links_kept')));
-- A day ahead, set by hand: the links stay open, and a member sees the day.
insert into public.app_settings (key, value) values ('shared_links_until', to_jsonb('2099-01-01T23:59:59Z'::text));
insert into tests.results (name, expected, actual) values
  ('a closing day ahead: Pam''s link is open, and she is shown the day', 'OK:Pam|true|{"slug": "d53-pam", "until": "2099-01-01T23:59:59Z"}',
   pg_temp.d53_page('d53-pam') || '|' || substr(tests.d53_val(:'pam', 'select (public.my_invitations()->''shared'')::text'), 4));
update public.app_settings set value = to_jsonb('next tuesday'::text) where key = 'shared_links_until';
insert into tests.results (name, expected, actual) values
  ('what is not a day as script 23 writes it closes nothing', 'OK:Pam|true', pg_temp.d53_page('d53-pam'));
delete from public.app_settings where key = 'shared_links_until';

-- Yesterday, written by script 23 itself (run.mjs's copy), twice.
\o /dev/null
\i :links23
\i :links23
\o
insert into tests.results (name, expected, actual) values
  ('script 23 keeps the end of the day it was given, and the App Review account''s link open for good', 'true|["' || :'rev' || '"]',
   (select (value #>> '{}' = to_char(now() at time zone 'utc' - interval '1 day', 'YYYY-MM-DD') || 'T23:59:59Z')::text
      from public.app_settings where key = 'shared_links_until') || '|' ||
   (select value::text from public.app_settings where key = 'shared_links_kept'));
insert into tests.results (name, expected, actual) values
  ('past the day, a shared link lets no one in: ended to 1.3', 'OK:ended', tests.d53_val(:'jo', 'select public.redeem_invitation(''d53-pam'')')),
  ('unknown to 1.1 and 1.2', 'OK:unknown', tests.d53_val(:'jo', 'select public.redeem_invite_link(''d53-pam'')')),
  ('nothing by the oldest door', 'OK:false', tests.d53_val(:'jo', 'select public.join_with_invite(''d53-pam'')::text')),
  ('the page names nobody for it', 'OK:-|false', pg_temp.d53_page('d53-pam')),
  ('1.1 and 1.2 are told none is left (allowance what is used)', 'OK:d53-pam|1|1',
   tests.d53_val(:'pam', 'select slug || ''|'' || allowance || ''|'' || used from public.ensure_invite_link()')),
  ('1.3 shows her no old link', 'OK:null', tests.d53_val(:'pam', 'select coalesce(public.my_invitations()->>''shared'', ''null'')')),
  ('and Jo is still waiting', 'applied', (select status from public.profiles where id = :'jo'));
insert into tests.results (name, expected, actual) values
  ('the App Review account''s link is still open, with no day shown', 'OK:App Review|true|{"slug": "d53-review", "until": null}',
   pg_temp.d53_page('d53-review') || '|' || substr(tests.d53_val(:'rev', 'select (public.my_invitations()->''shared'')::text'), 4));
insert into tests.results (name, expected, actual) values
  ('and lets in whoever App Review signs up', 'OK:joined', tests.d53_val(:'noa', 'select public.redeem_invite_link(''d53-review'')'));
insert into tests.results (name, expected, actual) values
  ('a one-person invitation is not touched by the day', 'OK:Kai|true|OK:joined',
   pg_temp.d53_page('kaif-ffff-ffff') || '|' || tests.d53_val(:'oz', 'select public.redeem_invitation(''kaif-ffff-ffff'')'));

-- ---------------------------------------------------------------------------
-- 7. a suffix that is an invitation's code is taken
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('invite_slug_status: a code is taken, with or without its hyphens', 'OK:taken|OK:taken',
   tests.d53_val(:'ivy', 'select public.invite_slug_status(''kaid-dddd-dddd'')') || '|' ||
   tests.d53_val(:'ivy', 'select public.invite_slug_status(''kaiddddddddd'')')),
  ('set_invite_slug refuses it', 'ERROR:That suffix is already in use.',
   tests.d53_val(:'ivy', 'select public.set_invite_slug(''kaid-dddd-dddd'')')),
  ('a suffix nobody has is still ok', 'OK:ok', tests.d53_val(:'ivy', 'select public.invite_slug_status(''d53-ivy-photographs'')'));

-- ---------------------------------------------------------------------------
-- 8. cancelling, and closing an old link
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('Ivy cancels her own unused invitation', 'OK:true',
   tests.d53_val(:'ivy', format('select public.cancel_invitation(%L)::text', (select id from public.invitations where code = :'d53_ivy_live'))));
insert into tests.results (name, expected, actual) values
  ('it is cancelled, its place free again, and the page names nobody for it', 'unused|cancelled|2|OK:-|false',
   pg_temp.d53_state(:'d53_ivy_live') || '|' || (select private.invitations_held(:'ivy'))::text || '|' || pg_temp.d53_page(:'d53_ivy_live')),
  ('again: nothing to cancel', 'OK:false',
   tests.d53_val(:'ivy', format('select public.cancel_invitation(%L)::text', (select id from public.invitations where code = :'d53_ivy_live')))),
  ('another member''s: nothing', 'OK:false',
   tests.d53_val(:'ivy', format('select public.cancel_invitation(%L)::text', (select id from public.invitations where code = 'kaib-bbbb-bbbb')))),
  ('a used one, by its own member: nothing', 'OK:false|ann|live',
   tests.d53_val(:'kai', format('select public.cancel_invitation(%L)::text', (select id from public.invitations where code = 'kaia-aaaa-aaaa')))
   || '|' || pg_temp.d53_state('kaia-aaaa-aaaa')),
  ('a signed-out visitor may not call it', 'NO PRIVILEGE',
   tests.d53_val(null, format('select public.cancel_invitation(%L)::text', (select id from public.invitations where code = 'kaid-dddd-dddd'))));
insert into tests.results (name, expected, actual) values
  ('Lia closes her old link', 'OK:-', tests.d53_val(:'lia', 'select public.close_shared_link()::text'));
insert into tests.results (name, expected, actual) values
  ('it is gone, the page names nobody, and Ida, who joined on it, stays hers', '0|OK:-|false|lia',
   (select count(*)::text from public.invite_links where owner_id = :'lia') || '|' || pg_temp.d53_page('d53-lia') || '|' ||
   (select replace(i.username, 'd53.', '') from public.profiles p join public.profiles i on i.id = p.invited_by where p.id = :'ida')),
  ('an applicant has none to close', 'ERROR:Only approved members have invitations',
   tests.d53_val(:'hal', 'select public.close_shared_link()::text'));

-- ---------------------------------------------------------------------------
-- 9. who may call what
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('invitations: row-level security on, no policies, nothing for members or visitors', 'true|0|false|false',
   (select relrowsecurity::text from pg_class where oid = 'public.invitations'::regclass) || '|' ||
   (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'invitations') || '|' ||
   has_table_privilege('anon', 'public.invitations', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')::text || '|' ||
   has_table_privilege('authenticated', 'public.invitations', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')::text),
  ('a member reading it directly is refused', 'NO PRIVILEGE', tests.d53_val(:'kai', 'select count(*)::text from public.invitations')),
  ('the five run as their owner with an empty search path, for members only', '5',
   (select count(*)::text from pg_proc p
     where p.oid in ('public.create_invitation()'::regprocedure, 'public.my_invitations()'::regprocedure,
                     'public.cancel_invitation(uuid)'::regprocedure, 'public.redeem_invitation(text)'::regprocedure,
                     'public.close_shared_link()'::regprocedure)
       and p.prosecdef and p.proconfig @> array['search_path=""']
       and has_function_privilege('authenticated', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute')
       and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0))),
  ('the five helpers are in private, run as their caller, and nobody''s to call', '5',
   (select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private'
       and p.proname in ('new_invitation_code', 'invitation_by_code', 'invitations_held', 'shared_link_open', 'take_up_invitation')
       and not p.prosecdef and p.proconfig @> array['search_path=""']
       and not has_function_privilege('authenticated', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute')
       and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0))),
  ('the invitation page''s lookup is still the signed-out visitor''s; the older doors still members''', 'true|true,true,true,true,true|false,false,false,false,false',
   has_function_privilege('anon', 'public.invite_link_owner(text)', 'execute')::text || '|' ||
   tests.d53_now('select has_function_privilege(''authenticated'', p, ''execute'')::text from unnest(array[''public.redeem_invite_link(text)'', ''public.join_with_invite(text)'', ''public.ensure_invite_link()'', ''public.invite_slug_status(text)'', ''public.create_invite()'']::regprocedure[]) p') || '|' ||
   tests.d53_now('select has_function_privilege(''anon'', p, ''execute'')::text from unnest(array[''public.redeem_invite_link(text)'', ''public.join_with_invite(text)'', ''public.ensure_invite_link()'', ''public.invite_slug_status(text)'', ''public.create_invite()'']::regprocedure[]) p'));

-- ---------------------------------------------------------------------------
-- 10. its way back (run as written, twice), and 0053 again
-- ---------------------------------------------------------------------------
-- Each function's signature as it reads with public on the search path
-- (the helpers' with private. before them), its source and its grants.
create temp table d53_fn as
  select p.oid::regprocedure::text as sig, md5(p.prosrc) as src, p.proacl::text as acl
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where (n.nspname = 'public' and p.proname in ('create_invitation', 'my_invitations', 'cancel_invitation', 'redeem_invitation',
                                               'close_shared_link', 'redeem_invite_link', 'join_with_invite', 'create_invite',
                                               'invite_slug_status', 'ensure_invite_link', 'invite_link_owner', 'admin_set_invite_quota'))
      or (n.nspname = 'private' and p.proname in ('new_invitation_code', 'invitation_by_code', 'invitations_held',
                                                'shared_link_open', 'take_up_invitation'));
-- 0054's way back first, as the guide says (reverse order): 0053's
-- stops, changing nothing, while 0054 is there (34 checks it).
\o /dev/null
\ir 0054_rollback.sql
\ir 0053_rollback.sql
\ir 0053_rollback.sql
\o
insert into tests.results (name, expected, actual) values
  ('after its way back: no table, none of the five, no helper', '-|0|0',
   coalesce(to_regclass('public.invitations')::text, '-') || '|' ||
   (select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('create_invitation', 'my_invitations', 'cancel_invitation', 'redeem_invitation', 'close_shared_link')) || '|' ||
   (select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private' and p.proname in ('new_invitation_code', 'invitation_by_code', 'invitations_held', 'shared_link_open', 'take_up_invitation'))),
  ('redeem_invite_link as 0051 made it (the pair in its own source, a rejected account refused), with its grants', 'true|true|true',
   (select (p.prosrc like '%insert into public.follows%' and p.prosrc like '%if v_status = ''rejected'' then%'
            and p.prosrc not like '%take_up_invitation%')::text from pg_proc p where p.oid = 'public.redeem_invite_link(text)'::regprocedure) || '|' ||
   has_function_privilege('authenticated', 'public.redeem_invite_link(text)', 'execute')::text || '|' ||
   (not has_function_privilege('anon', 'public.redeem_invite_link(text)', 'execute'))::text),
  ('the others as they were before 0053, with the grants they had', '7',
   (select count(*)::text from d53_fn f join pg_proc p on p.oid = to_regprocedure(f.sig)
     where f.sig in ('redeem_invite_link(text)', 'join_with_invite(text)', 'create_invite()', 'invite_slug_status(text)',
                     'ensure_invite_link()', 'invite_link_owner(text)', 'admin_set_invite_quota(uuid,integer)')
       and p.proacl::text = f.acl and p.prosrc not like '%private.%' and p.prosrc not like '%public.invitations%')),
  ('so a shared link lets people in again, whatever day is kept', 'OK:Pam|true', pg_temp.d53_page('d53-pam'));
-- Before 0053, script 23 refuses and writes nothing (the day already kept stays as it was).
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
\o /dev/null
\i :links23
\o
\set ON_ERROR_ROLLBACK off
\set ON_ERROR_STOP 1
insert into tests.results (name, expected, actual) values
  ('script 23 before 0053: its refusal', 'Apply 0053_one_invitation_one_person.sql first.', :'LAST_ERROR_MESSAGE');

\o /dev/null
\ir ../migrations/0053_one_invitation_one_person.sql
\o
insert into tests.results (name, expected, actual) values
  ('0053 applied once more: every function as it was, with its grants; the table again, empty', '17|0',
   (select count(*)::text from d53_fn f join pg_proc p on p.oid = to_regprocedure(f.sig)
     where md5(p.prosrc) = f.src and p.proacl::text is not distinct from f.acl) || '|' ||
   (select count(*)::text from public.invitations)),
  ('and Hal, waiting, can be invited again', 'OK:joined',
   tests.d53_val(:'hal', 'select public.redeem_invite_link(''d53-review'')'));

-- The numbers the joins drew, given back (a rollback does not).
\o /dev/null
select setval('public.member_no_seq', last_value, is_called) from d53_seq;
\o

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, d53_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, d53_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0053 one-person invitation checks FAILED', v_failed;
  end if;
  raise notice '0053 one-person invitation checks passed';
end
$verdict$;

rollback;
