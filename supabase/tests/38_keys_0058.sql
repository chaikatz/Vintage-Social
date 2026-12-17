-- 0058 (supabase/migrations/0058_every_member_a_key.sql): every member a
-- key, as PostgreSQL runs it.
--
-- Every way in gives the member let in exactly one key, their own member
-- number its Nº, given by the club, and one note: an application approved
-- (decide_application), a shared link (join_with_invite) and a one-person
-- invitation (redeem_invitation). A second write of the same row gives
-- nothing: the status written again, another column, the link again. A
-- key reported lost, or revoked, then a suspension and a reinstatement:
-- nothing new (the admins issue it again). The App Review account (no
-- member number) and a house account are given none. A failure inside the
-- give still lets the member in, with no key and no note left behind. A
-- Nº issued by hand before a member is given that number: the member is
-- let in with none; Admin → Keys refuses a Nº that is another member's
-- number, and the member's own is theirs to be issued once the other key
-- is revoked. A member let in before 0058, and one suspended when it ran:
-- 0058 run again gives the first theirs, the suspended one none and
-- nobody twice; run a third time, nothing; the suspended member
-- reinstated is given theirs then. Every key the club gave is its
-- holder's own number. Runs in one transaction and rolls back.
--
-- A write and the check of what it wrote are never one statement: a
-- statement reads the tables as they were when it began, whatever the
-- functions it calls write.

begin;

create temp table k58_start as select coalesce(max(seq), 0) as seq from tests.results;

-- A statement as a member (null: a signed-out visitor): OK and the first
-- column of the first row ('-' for none), NO PRIVILEGE, or the error's words.
create or replace function tests.k58_val(p_uid text, p_sql text)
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

-- A member's keys as they are: how many rows, how many live, and of the
-- live one, whether its Nº is their member number and the club gave it
-- (no admin, no changer); then how many key notes they hold.
create or replace function tests.k58_keys(p_member uuid)
returns text
language sql
as $fn$
  select (select count(*)::text from public.member_keys k where k.holder_id = p_member) || '|' ||
         (select count(*)::text from public.member_keys k where k.holder_id = p_member and k.status in ('made', 'issued')) || '|' ||
         coalesce((select (k.key_no = p.member_no and k.issued_by is null and k.status_changed_by is null
                           and k.door_code ~ '^VK1[0-9A-F]{64}$')::text
                     from public.member_keys k join public.profiles p on p.id = k.holder_id
                    where k.holder_id = p_member and k.status = 'issued'), 'none') || '|' ||
         (select count(*)::text from public.activity a
           where a.recipient_id = p_member and a.type = 'moderation' and a.message = 'You’ve received your Vintage Key.')
$fn$;

-- Every answer worth keeping, in order.
create temp table k58_says (n serial, what text, said text);

\set admin '11111111-1111-1111-1111-111111111111'
\set lin   '0a580000-0000-4000-8000-0000000000b1'
\set ann   '0a580000-0000-4000-8000-0000000000b2'
\set jo    '0a580000-0000-4000-8000-0000000000b3'
\set ivy   '0a580000-0000-4000-8000-0000000000b4'
\set rev   '0a580000-0000-4000-8000-0000000000b5'
\set hou   '0a580000-0000-4000-8000-0000000000b6'
\set fay   '0a580000-0000-4000-8000-0000000000b7'
\set col   '0a580000-0000-4000-8000-0000000000b8'
\set pre   '0a580000-0000-4000-8000-0000000000b9'
\set ned   '0a580000-0000-4000-8000-0000000000ba'

-- Lin, a member who invites (no member number, so no key: as the review
-- account and the fixtures' members are, Lin is approved by a plain
-- write); Rev, the App Review account (approved, no number); a house
-- account; and six applicants.
insert into auth.users (id, email, raw_user_meta_data) values
  (:'lin', 'lin@keys58.test', '{"username":"k58.lin"}'),
  (:'ann', 'ann@keys58.test', '{"username":"k58.ann"}'),
  (:'jo',  'jo@keys58.test',  '{"username":"k58.jo"}'),
  (:'ivy', 'ivy@keys58.test', '{"username":"k58.ivy"}'),
  (:'rev', 'rev@keys58.test', '{"username":"k58.review"}'),
  (:'hou', 'hou@keys58.test', '{"username":"k58.house"}'),
  (:'fay', 'fay@keys58.test', '{"username":"k58.fay"}'),
  (:'col', 'col@keys58.test', '{"username":"k58.col"}'),
  (:'pre', 'pre@keys58.test', '{"username":"k58.pre"}'),
  (:'ned', 'ned@keys58.test', '{"username":"k58.ned"}');
update public.profiles set status = 'approved', approved_at = now() - interval '30 days', invite_quota = 5 where id in (:'lin', :'rev');
update public.profiles set status = 'approved', approved_at = now() - interval '30 days', is_house = true where id = :'hou';
insert into public.applications (user_id, full_name, desired_username, reason, status) values
  (:'ann', 'Ann', 'k58.ann', 'Photographs', 'pending'),
  (:'fay', 'Fay', 'k58.fay', 'Photographs', 'pending'),
  (:'col', 'Col', 'k58.col', 'Photographs', 'pending'),
  (:'pre', 'Pre', 'k58.pre', 'Photographs', 'pending'),
  (:'ned', 'Ned', 'k58.ned', 'Photographs', 'pending');
-- Lin's shared link open (no closing day), and one invitation of Lin's.
delete from public.app_settings where key in ('shared_links_until', 'shared_links_kept');
insert into public.invite_links (owner_id, slug) values (:'lin', 'k58-lin');
insert into public.invitations (code, created_by, expires_at) values ('k58a-ivy0-0001', :'lin', now() + interval '30 days');

insert into tests.results (name, expected, actual) values
  ('before: none of them holds a key or a key note, and Lin and Rev have no member number', '0|0|none|0,0|0|none|0,0|0|none|0|true',
   tests.k58_keys(:'lin') || ',' || tests.k58_keys(:'rev') || ',' || tests.k58_keys(:'ann') || '|' ||
   (select bool_and(member_no is null)::text from public.profiles where id in (:'lin', :'rev')));

-- ---------------------------------------------------------------------------
-- 1. every way in gives one key, the member's own number, and one note
-- ---------------------------------------------------------------------------
insert into k58_says (what, said) values
  ('ann approved', tests.k58_val(:'admin', format('select public.decide_application(%L, ''approved'')',
                                                  (select id from public.applications where user_id = :'ann'))));
insert into k58_says (what, said) values
  ('jo by the link', tests.k58_val(:'jo', 'select public.join_with_invite(''k58-lin'')::text'));
insert into k58_says (what, said) values
  ('ivy by the invitation', tests.k58_val(:'ivy', 'select public.redeem_invitation(''k58a-ivy0-0001'')'));

insert into tests.results (name, expected, actual) values
  ('an application approved, a link and an invitation taken up: each lets them in', 'OK:-|OK:true|OK:joined',
   (select string_agg(said, '|' order by n) from k58_says where what in ('ann approved', 'jo by the link', 'ivy by the invitation'))),
  ('each is an approved member with a number', '3|3',
   (select count(*)::text from public.profiles where id in (:'ann', :'jo', :'ivy') and status = 'approved') || '|' ||
   (select count(*)::text from public.profiles where id in (:'ann', :'jo', :'ivy') and member_no is not null)),
  ('each holds one key, live, their own number as its Nº, given by the club, with one note',
   '1|1|true|1,1|1|true|1,1|1|true|1',
   tests.k58_keys(:'ann') || ',' || tests.k58_keys(:'jo') || ',' || tests.k58_keys(:'ivy')),
  ('and their welcome note too, each', '3',
   (select count(*)::text from public.activity a
     where a.recipient_id in (:'ann', :'jo', :'ivy') and a.message like 'Welcome to VINTAGE.%')),
  ('Ann''s key, as she reads it: her own number', 'true',
   (tests.k58_val(:'ann', 'select public.my_key() ->> ''key_no''') =
    'OK:' || (select member_no::text from public.profiles where id = :'ann'))::text);

-- ---------------------------------------------------------------------------
-- 2. the same row written again gives nothing
-- ---------------------------------------------------------------------------
update public.profiles set status = 'approved' where id in (:'ann', :'jo', :'ivy');
update public.profiles set bio = 'Photographs.' where id in (:'ann', :'jo', :'ivy');
insert into k58_says (what, said) values
  ('jo by the link again', tests.k58_val(:'jo', 'select public.join_with_invite(''k58-lin'')::text'));

insert into tests.results (name, expected, actual) values
  ('the status written again, another column, the link again: still one key and one note each',
   'OK:false|1|1|true|1,1|1|true|1,1|1|true|1',
   (select said from k58_says where what = 'jo by the link again') || '|' ||
   tests.k58_keys(:'ann') || ',' || tests.k58_keys(:'jo') || ',' || tests.k58_keys(:'ivy'));

-- ---------------------------------------------------------------------------
-- 3. lost or revoked, suspended, reinstated: nothing new
-- ---------------------------------------------------------------------------
select member_no as ann_no from public.profiles where id = :'ann' \gset
select member_no as jo_no from public.profiles where id = :'jo' \gset
insert into k58_says (what, said) values
  ('ann reports', tests.k58_val(:'ann', 'select public.report_my_key_lost()::text'));
insert into k58_says (what, said) values
  ('jo revoked', tests.k58_val(:'admin', format('select public.admin_set_key_status(%s, ''revoked'') ->> ''status''', :'jo_no')));
insert into k58_says (what, said) values
  ('ann suspended', tests.k58_val(:'admin', format('select public.admin_set_suspension(%L, true, ''test'')', :'ann')));
insert into k58_says (what, said) values
  ('jo suspended', tests.k58_val(:'admin', format('select public.admin_set_suspension(%L, true, ''test'')', :'jo')));
insert into k58_says (what, said) values
  ('ann reinstated', tests.k58_val(:'admin', format('select public.admin_set_suspension(%L, false, ''test'')', :'ann')));
insert into k58_says (what, said) values
  ('jo reinstated', tests.k58_val(:'admin', format('select public.admin_set_suspension(%L, false, ''test'')', :'jo')));

insert into tests.results (name, expected, actual) values
  ('Ann reports hers lost, an admin revokes Jo''s; each suspended and reinstated', 'OK:' || :'ann_no' || '|OK:revoked|OK:-|OK:-|OK:-|OK:-',
   (select string_agg(said, '|' order by n) from k58_says
     where what in ('ann reports', 'jo revoked', 'ann suspended', 'jo suspended', 'ann reinstated', 'jo reinstated'))),
  ('approved again, each with the key they had and no other, and no new note (the admins issue it again)',
   'approved|approved|1|0|none|1,1|0|none|1',
   (select string_agg(status, '|' order by id) from public.profiles where id in (:'ann', :'jo')) || '|' ||
   tests.k58_keys(:'ann') || ',' || tests.k58_keys(:'jo'));

-- ---------------------------------------------------------------------------
-- 4. the App Review account and a house account: none
-- ---------------------------------------------------------------------------
update public.profiles set status = 'approved' where id in (:'rev', :'hou');
insert into tests.results (name, expected, actual) values
  ('no number, no key: the App Review account, and a house account (numbered never)', '0|0|none|0,0|0|none|0|true',
   tests.k58_keys(:'rev') || ',' || tests.k58_keys(:'hou') || '|' ||
   (select bool_and(member_no is null)::text from public.profiles where id in (:'rev', :'hou')));

-- ---------------------------------------------------------------------------
-- 5. a failure inside the give never stops the member being let in
-- ---------------------------------------------------------------------------
-- The key's note refused, for this section only: the key written before it
-- goes with it, and the member is let in.
create or replace function tests.k58_refuse_key_note()
returns trigger
language plpgsql
as $fn$
begin
  if new.message = 'You’ve received your Vintage Key.' then
    raise exception 'the note is refused (test)';
  end if;
  return new;
end
$fn$;
create trigger k58_refuse_key_note before insert on public.activity
  for each row execute function tests.k58_refuse_key_note();
insert into k58_says (what, said) values
  ('fay approved', tests.k58_val(:'admin', format('select public.decide_application(%L, ''approved'')',
                                                  (select id from public.applications where user_id = :'fay'))));
drop trigger k58_refuse_key_note on public.activity;
drop function tests.k58_refuse_key_note();

insert into tests.results (name, expected, actual) values
  ('the give fails: Fay is let in all the same, with her number and her welcome, and no key or note is left',
   'OK:-|approved|true|1|0|0|none|0',
   (select said from k58_says where what = 'fay approved') || '|' ||
   (select status || '|' || (member_no is not null)::text from public.profiles where id = :'fay') || '|' ||
   (select count(*)::text from public.activity where recipient_id = :'fay' and message like 'Welcome to VINTAGE.%') || '|' ||
   tests.k58_keys(:'fay'));

-- ---------------------------------------------------------------------------
-- 6. a Nº issued by hand before a member is given that number
-- ---------------------------------------------------------------------------
-- The number the next member let in is given, read (never drawn).
select (last_value + case when is_called then 1 else 0 end) as next_no from public.member_no_seq \gset
insert into k58_says (what, said) values
  ('rev issued the next number', tests.k58_val(:'admin', format('select public.admin_issue_key(%s, %L) ->> ''key_no''', :'next_no', :'rev')));
insert into k58_says (what, said) values
  ('col approved', tests.k58_val(:'admin', format('select public.decide_application(%L, ''approved'')',
                                                  (select id from public.applications where user_id = :'col'))));

insert into tests.results (name, expected, actual) values
  ('an admin issues the App Review account the number no member has yet', 'OK:' || :'next_no',
   (select said from k58_says where what = 'rev issued the next number')),
  ('Col is let in, given that number, and no key: it is held; no note', 'OK:-|' || :'next_no' || '|0|0|none|0|1',
   (select said from k58_says where what = 'col approved') || '|' ||
   (select member_no::text from public.profiles where id = :'col' and status = 'approved') || '|' ||
   tests.k58_keys(:'col') || '|' ||
   (select count(*)::text from public.member_keys where key_no = :next_no and holder_id = :'rev' and status = 'issued'));

-- Admin → Keys: a Nº that is another member's number is refused, even with
-- no key under it (Ann's, lost), and is the member's own to be issued.
insert into k58_says (what, said) values
  ('ann''s number to lin', tests.k58_val(:'admin', format('select public.admin_issue_key(%s, %L)::text', :'ann_no', :'lin')));
insert into k58_says (what, said) values
  ('rev revoked', tests.k58_val(:'admin', format('select public.admin_set_key_status(%s, ''revoked'') ->> ''status''', :'next_no')));
insert into k58_says (what, said) values
  ('col''s number to lin', tests.k58_val(:'admin', format('select public.admin_issue_key(%s, %L)::text', :'next_no', :'lin')));
insert into k58_says (what, said) values
  ('col issued his own', tests.k58_val(:'admin', format('select public.admin_issue_key(%s, %L) ->> ''key_no''', :'next_no', :'col')));
insert into k58_says (what, said) values
  ('ann issued her own again', tests.k58_val(:'admin', format('select public.admin_issue_key(%s, %L) ->> ''key_no''', :'ann_no', :'ann')));

insert into tests.results (name, expected, actual) values
  ('another member''s number is refused, theirs lost or with no key under it',
   'ERROR:' || 'Nº ' || lpad(:'ann_no', greatest(3, char_length(:'ann_no')), '0') || ' is another member’s number.|OK:revoked|'
   || 'ERROR:' || 'Nº ' || lpad(:'next_no', greatest(3, char_length(:'next_no')), '0') || ' is another member’s number.',
   (select said from k58_says where what = 'ann''s number to lin') || '|' ||
   (select said from k58_says where what = 'rev revoked') || '|' ||
   (select said from k58_says where what = 'col''s number to lin')),
  ('and each member''s own number is theirs to be issued, by hand: a key each, and a note (Ann''s second)',
   'OK:' || :'next_no' || '|OK:' || :'ann_no' || '|1|1|true|1,2|1|true|2',
   (select said from k58_says where what = 'col issued his own') || '|' ||
   (select said from k58_says where what = 'ann issued her own again') || '|' ||
   (select count(*)::text from public.member_keys k where k.holder_id = :'col' and k.issued_by = :'admin') || '|' ||
   (select count(*)::text from public.member_keys k where k.holder_id = :'ann' and k.issued_by = :'admin') || '|' ||
   (select (k.key_no = :next_no)::text from public.member_keys k where k.holder_id = :'col' and k.status = 'issued') || '|' ||
   (select count(*)::text from public.activity a where a.recipient_id = :'col' and a.message = 'You’ve received your Vintage Key.') || ',' ||
   (select count(*)::text from public.member_keys k where k.holder_id = :'ann') || '|' ||
   (select count(*)::text from public.member_keys k where k.holder_id = :'ann' and k.status = 'issued') || '|' ||
   (select (k.key_no = :ann_no)::text from public.member_keys k where k.holder_id = :'ann' and k.status = 'issued') || '|' ||
   (select count(*)::text from public.activity a where a.recipient_id = :'ann' and a.message = 'You’ve received your Vintage Key.'));

-- ---------------------------------------------------------------------------
-- 7. 0058 run again, and again
-- ---------------------------------------------------------------------------
-- Pre is let in as before 0058 (the trigger off for the one write), and so
-- is Ned, who is then suspended: as 0058 found them.
alter table public.profiles disable trigger profiles_member_gets_their_key;
insert into k58_says (what, said) values
  ('pre approved', tests.k58_val(:'admin', format('select public.decide_application(%L, ''approved'')',
                                                  (select id from public.applications where user_id = :'pre'))));
insert into k58_says (what, said) values
  ('ned approved', tests.k58_val(:'admin', format('select public.decide_application(%L, ''approved'')',
                                                  (select id from public.applications where user_id = :'ned'))));
alter table public.profiles enable trigger profiles_member_gets_their_key;
insert into k58_says (what, said) values
  ('ned suspended', tests.k58_val(:'admin', format('select public.admin_set_suspension(%L, true, ''test'')', :'ned')));

create temp table k58_before as
  select (select count(*) from public.member_keys) as keys,
         (select count(*) from public.activity where message = 'You’ve received your Vintage Key.') as notes;

insert into tests.results (name, expected, actual) values
  ('Pre and Ned let in with no key (as before 0058); Ned suspended', 'OK:-|OK:-|OK:-|0|0|none|0,0|0|none|0|suspended',
   (select string_agg(said, '|' order by n) from k58_says where what in ('pre approved', 'ned approved', 'ned suspended')) || '|' ||
   tests.k58_keys(:'pre') || ',' || tests.k58_keys(:'ned') || '|' ||
   (select status from public.profiles where id = :'ned'));

\o /dev/null
\ir ../migrations/0058_every_member_a_key.sql
\o

insert into tests.results (name, expected, actual) values
  ('0058 again: Pre is given theirs, and Fay hers (she never held one); Ned, suspended, none; nobody else anything',
   '1|1|true|1,1|1|true|1,0|0|none|0|2|2',
   tests.k58_keys(:'pre') || ',' || tests.k58_keys(:'fay') || ',' || tests.k58_keys(:'ned') || '|' ||
   (select ((select count(*) from public.member_keys) - b.keys)::text || '|' ||
           ((select count(*) from public.activity where message = 'You’ve received your Vintage Key.') - b.notes)::text
      from k58_before b));

drop table k58_before;
create temp table k58_before as
  select (select count(*) from public.member_keys) as keys,
         (select count(*) from public.activity where message = 'You’ve received your Vintage Key.') as notes;

\o /dev/null
\ir ../migrations/0058_every_member_a_key.sql
\o

insert into tests.results (name, expected, actual) values
  ('0058 a third time: no key and no note', '0|0',
   (select ((select count(*) from public.member_keys) - b.keys)::text || '|' ||
           ((select count(*) from public.activity where message = 'You’ve received your Vintage Key.') - b.notes)::text
      from k58_before b));

insert into k58_says (what, said) values
  ('ned reinstated', tests.k58_val(:'admin', format('select public.admin_set_suspension(%L, false, ''test'')', :'ned')));
insert into tests.results (name, expected, actual) values
  ('Ned reinstated, never having held one: given his own, with its note', 'OK:-|1|1|true|1',
   (select said from k58_says where what = 'ned reinstated') || '|' || tests.k58_keys(:'ned'));

-- ---------------------------------------------------------------------------
-- 8. every key the club gave is its holder's own number
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('every key the club gave: issued, no admin''s, its holder''s own number; nobody holds two', 'true|0',
   (select coalesce(bool_and(k.key_no = p.member_no), true)::text
      from public.member_keys k join public.profiles p on p.id = k.holder_id
     where k.issued_by is null and k.status = 'issued') || '|' ||
   (select count(*)::text from (select k.holder_id from public.member_keys k
                                 where k.status = 'issued' group by k.holder_id having count(*) > 1) x));

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, k58_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, k58_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0058 keys checks FAILED', v_failed;
  end if;
  raise notice '0058 keys checks passed';
end
$verdict$;

rollback;
