-- 0054 (supabase/migrations/0054_a_closed_link_stays_closed.sql): a
-- closed link stays closed, and five more corrections.
--
-- Chai closes her old link: the row stays, marked; her own 1.1 or 1.2
-- build is handed the same link with none left, not a new one; the page
-- names nobody; nobody joins by it by any door (ended to 1.3, unknown to
-- 1.1 and 1.2, false by the oldest); Dana cannot take its name; Chai
-- cannot rename or replace it; her one-person invitations still let
-- people in. The App Review account's link is shown as no old link, is
-- refused a close, and lets people in past the closing day with no list
-- written. One account takes up two members' invitations at one moment,
-- from two sessions: the second waits for the first, finds a member and
-- spends nothing; and one after the other, the same. The three ways in
-- hold the joiner's row. Ivy's old codes hold places in her allowance, so she
-- holds no more live invitations than she was given. Xan is owed Chai's
-- photograph after being told of Dana's newer one, and the combined
-- notice counts it; a photograph removed since is counted by nobody;
-- what 0052 left owed is written when the file runs again; the rows go
-- with the photograph. An admin is refused the deletion of a member, and
-- may delete them once suspended. 0053's way back stops, changing
-- nothing, while 0054 is there. Who may call what; and the way back
-- (supabase/tests/0054_rollback.sql, run as written, twice), which puts
-- back each function as the files before it made it (read against them
-- applied again), then 0054 again. The file is applied once at the start,
-- over itself (every migration ran before this file). What the database
-- asks of the push function is read from net.http_post, replaced for this
-- transaction by one that writes it down. Runs in one transaction and
-- rolls back.

begin;

create temp table d54_start as select coalesce(max(seq), 0) as seq from tests.results;
create temp table d54_seq as select last_value, is_called from public.member_no_seq;

-- ---------------------------------------------------------------------------
-- 0. one person, one invitation, from two sessions at one moment
-- ---------------------------------------------------------------------------
-- As the race was found: one account, two members' invitations. First,
-- before this transaction holds any lock another session would wait for
-- (0054 applied over itself takes the invitation links' table). What a
-- session can see is only what is committed, so the three accounts and
-- the two invitations are made, and taken away again, by a third session
-- that commits (as 18_writes_0039.sql does). The first takes up one
-- invitation and holds the joiner's row (its join not yet committed); the
-- second, sent without waiting for its answer, must wait for that row;
-- once the first is committed, the second goes on, finds a member, and
-- spends nothing. (Under 0053 the second read the joiner's status without
-- the row, waited only to write it, and joined as well.)
create extension if not exists dblink;
select format('host=%s dbname=%s user=%s', split_part(current_setting('unix_socket_directories'), ',', 1),
              current_database(), current_user) as d54_cs \gset
\set ra '0a540000-0000-4000-8000-0000000000c1'
\set rb '0a540000-0000-4000-8000-0000000000c2'
\set rj '0a540000-0000-4000-8000-0000000000c3'
select dblink_connect('d54w0', :'d54_cs');
-- (Anything left from a run that stopped half way is taken away first.)
select dblink_exec('d54w0', format('delete from auth.users where id in (%L, %L, %L)', :'ra', :'rb', :'rj'));
select dblink_exec('d54w0', format($s$insert into auth.users (id, email, raw_user_meta_data) values
  (%L, 'ra@race54.test', '{"username":"d54.ra"}'), (%L, 'rb@race54.test', '{"username":"d54.rb"}'),
  (%L, 'rj@race54.test', '{"username":"d54.rj"}')$s$, :'ra', :'rb', :'rj'));
select dblink_exec('d54w0', format($s$update public.profiles set status = 'approved', approved_at = now(), invite_quota = 5 where id in (%L, %L)$s$, :'ra', :'rb'));
select dblink_exec('d54w0', format($s$insert into public.invitations (code, created_by, expires_at) values
  ('d54a-race-aaaa', %L, now() + interval '30 days'), ('d54b-race-bbbb', %L, now() + interval '30 days')$s$, :'ra', :'rb'));
select dblink_connect('d54w1', :'d54_cs');
select dblink_connect('d54w2', :'d54_cs');
select dblink_exec(c, 'set role authenticated'),
       dblink_exec(c, format('set request.jwt.claims = %L', json_build_object('sub', :'rj', 'role', 'authenticated')::text))
from (values ('d54w1'), ('d54w2')) v(c);
select dblink_exec('d54w2', $s$set lock_timeout = '10s'$s$);
select dblink_exec('d54w1', 'begin');
select x as d54_first from dblink('d54w1', $s$select public.redeem_invitation('d54a-race-aaaa')$s$) as t(x text) \gset
select dblink_send_query('d54w2', $s$select public.redeem_invitation('d54b-race-bbbb')$s$);
-- Until the second is waiting on a lock (five seconds at most).
do $wait$
begin
  for i in 1..50 loop
    perform pg_stat_clear_snapshot();
    exit when exists (select 1 from pg_stat_activity a
                       where a.pid <> pg_backend_pid() and a.wait_event_type = 'Lock' and a.query like '%d54b-race-bbbb%');
    perform pg_sleep(0.1);
  end loop;
end
$wait$;
select (exists (select 1 from pg_stat_activity a
                 where a.pid <> pg_backend_pid() and a.wait_event_type = 'Lock' and a.query like '%d54b-race-bbbb%'))::text as d54_waited \gset
select dblink_exec('d54w1', 'commit');
select x as d54_second from dblink_get_result('d54w2') as t(x text) \gset
select count(*) from dblink_get_result('d54w2') as t(x text);
select x as d54_after from dblink('d54w0', format($s$select coalesce(string_agg(i.code || ':' || coalesce(u.username, 'unused'), ',' order by i.code), '-')
   || '|' || (select coalesce(string_agg(r.username, ',' order by r.username), '-') from public.activity a join public.profiles r on r.id = a.recipient_id
              where a.actor_id = %L and a.type = 'moderation' and a.message like '%%joined VINTAGE on your invitation%%')
   || '|' || (select i2.username from public.profiles j join public.profiles i2 on i2.id = j.invited_by where j.id = %L)
  from public.invitations i left join public.profiles u on u.id = i.used_by where i.code in ('d54a-race-aaaa', 'd54b-race-bbbb')$s$, :'rj', :'rj'))
  as t(x text) \gset
insert into tests.results (name, expected, actual) values
  ('two sessions, one account, two members'' invitations: the first joins', 'joined', :'d54_first'),
  ('the second, at the same moment, waits for it', 'true', :'d54_waited'),
  ('and once the first is in, finds a member and spends nothing', 'already_member', :'d54_second'),
  ('one invitation spent, one note, one inviter', 'd54a-race-aaaa:d54.rj,d54b-race-bbbb:unused|d54.ra|d54.ra', :'d54_after');
select dblink_exec('d54w0', format('delete from auth.users where id in (%L, %L, %L)', :'ra', :'rb', :'rj'));
select dblink_disconnect(c) from (values ('d54w0'), ('d54w1'), ('d54w2')) v(c);

create temp table d54_calls (seq serial, body jsonb);
create or replace function net.http_post(
  url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds integer default 5000)
returns bigint
language plpgsql
as $fn$
begin
  insert into pg_temp.d54_calls (body) values (body);
  return 1;
end
$fn$;
insert into public.app_settings (key, value) values
  ('push_hook', '{"url": "https://example.test/functions/v1/push"}')
on conflict (key) do update set value = excluded.value;
delete from public.app_settings where key in ('shared_links_until', 'shared_links_kept');

\o /dev/null
\ir ../migrations/0054_a_closed_link_stays_closed.sql
\o

-- A statement as a member (null: a signed-out visitor; 'service': the
-- service role, as the push function calls): OK and the first column of
-- the first row ('-' for none), NO PRIVILEGE, or the error's words.
create or replace function tests.d54_val(p_uid text, p_sql text)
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

-- The invitation page's answer, as a signed-out visitor: inviter|open ('-' for nobody).
create or replace function pg_temp.d54_page(p_code text)
returns text
language sql
as $fn$
  select tests.d54_val(null, format('select coalesce(inviter, ''-'') || ''|'' || open from public.invite_link_owner(%L)', p_code))
$fn$;

-- What 1.1 and 1.2 are told on Invitations: slug|allowance|used.
create or replace function pg_temp.d54_ensure(p_uid text)
returns text
language sql
as $fn$
  select tests.d54_val(p_uid, 'select slug || ''|'' || allowance || ''|'' || used from public.ensure_invite_link()')
$fn$;

-- The push function's claim for a photograph: the usernames to tell now.
create or replace function pg_temp.d54_claim(p_post uuid, p_followers uuid[])
returns text
language sql
as $fn$
  select tests.d54_val('service', format(
    'select string_agg(p.username, '','' order by p.username) from unnest(public.post_notice_claim(%L, %L::uuid[])) u(id) join public.profiles p on p.id = u.id',
    p_post, p_followers))
$fn$;

-- The push function's digest: username:names:authors:photographs:films, each due member.
create or replace function pg_temp.d54_digest()
returns text
language sql
as $fn$
  select tests.d54_val('service',
    'select string_agg(p.username || '':'' || d.names::text || '':'' || d.authors || '':'' || d.photographs || '':'' || d.films, '';'' order by p.username)
       from public.post_notice_digest(500) d join public.profiles p on p.id = d.follower_id')
$fn$;

-- The photographs a member is owed, by id's last two characters, in order ('-' for none).
create or replace function pg_temp.d54_owed(p_uid uuid)
returns text
language sql
as $fn$
  select coalesce(string_agg(right(o.post_id::text, 2), ',' order by o.post_id), '-')
    from private.post_notices_owed o where o.follower_id = p_uid
$fn$;

-- A photograph by an author, made p_seconds before now, announced.
create or replace function pg_temp.d54_post(p_id uuid, p_author uuid, p_seconds integer)
returns uuid
language sql
as $fn$
  insert into public.posts (id, author_id, media_type, media_path, filter_id, caption, created_at, notified_at)
  values (p_id, p_author, 'photo', p_author::text || '/' || p_id::text || '.jpg', 'kodachrome', '',
          now() - make_interval(secs => p_seconds), now() - make_interval(secs => p_seconds))
  returning id
$fn$;

\set admin '11111111-1111-1111-1111-111111111111'
\set chai '0a540000-0000-4000-8000-0000000000a1'
\set dana '0a540000-0000-4000-8000-0000000000a2'
\set rev  '0a540000-0000-4000-8000-0000000000a3'
\set ivy  '0a540000-0000-4000-8000-0000000000a4'
\set xan  '0a540000-0000-4000-8000-0000000000a5'
\set gus  '0a540000-0000-4000-8000-0000000000a6'
\set ann  '0a540000-0000-4000-8000-0000000000b1'
\set bea  '0a540000-0000-4000-8000-0000000000b2'
\set cal  '0a540000-0000-4000-8000-0000000000b3'
\set dot  '0a540000-0000-4000-8000-0000000000b4'
\set eve  '0a540000-0000-4000-8000-0000000000b5'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'chai', 'chai@closed54.test', '{"username":"d54.chai","full_name":"Chai"}'),
  (:'dana', 'dana@closed54.test', '{"username":"d54.dana","full_name":"Dana"}'),
  (:'rev',  'rev@closed54.test',  '{"username":"app_review","full_name":"App Review"}'),
  (:'ivy',  'ivy@closed54.test',  '{"username":"d54.ivy","full_name":"Ivy"}'),
  (:'xan',  'xan@closed54.test',  '{"username":"d54.xan"}'),
  (:'gus',  'gus@closed54.test',  '{"username":"d54.gus"}'),
  (:'ann',  'ann@closed54.test',  '{"username":"d54.ann"}'),
  (:'bea',  'bea@closed54.test',  '{"username":"d54.bea"}'),
  (:'cal',  'cal@closed54.test',  '{"username":"d54.cal"}'),
  (:'dot',  'dot@closed54.test',  '{"username":"d54.dot"}'),
  (:'eve',  'eve@closed54.test',  '{"username":"d54.eve"}');
update public.profiles set status = 'approved', approved_at = now() - interval '30 days', invite_quota = 50
 where id in (:'chai', :'dana', :'xan', :'gus');
update public.profiles set status = 'approved', approved_at = now() - interval '30 days', invite_quota = 5 where id = :'rev';
update public.profiles set status = 'approved', approved_at = now() - interval '30 days', invite_quota = 3 where id = :'ivy';
insert into public.invite_links (owner_id, slug) values (:'rev', 'd54-review'), (:'ivy', 'd54-ivy');

-- ---------------------------------------------------------------------------
-- 1. a closed link stays closed
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('Chai''s 1.2 opens Invitations: her link, from her username, fifty, none used', 'OK:d54-chai|50|0', pg_temp.d54_ensure(:'chai'));
insert into tests.results (name, expected, actual) values
  ('1.3 shows it as her old link, with no closing day', '{"slug": "d54-chai", "until": null}',
   substr(tests.d54_val(:'chai', 'select (public.my_invitations()->''shared'')::text'), 4)),
  ('she closes it', 'OK:-', tests.d54_val(:'chai', 'select public.close_shared_link()::text'));
insert into tests.results (name, expected, actual) values
  ('the row stays, marked closed, under the same name; 1.3 shows no old link', '1|d54-chai|true|OK:null',
   (select count(*)::text from public.invite_links where owner_id = :'chai') || '|' ||
   (select slug from public.invite_links where owner_id = :'chai') || '|' ||
   (select (closed_at is not null)::text from public.invite_links where owner_id = :'chai') || '|' ||
   tests.d54_val(:'chai', 'select coalesce(public.my_invitations()->>''shared'', ''null'')'));
insert into tests.results (name, expected, actual) values
  ('her 1.2 opens Invitations again: the same link, none left, no new one made', 'OK:d54-chai|0|0|1',
   pg_temp.d54_ensure(:'chai') || '|' || (select count(*)::text from public.invite_links where owner_id = :'chai')),
  ('the page names nobody for it', 'OK:-|false', pg_temp.d54_page('d54-chai')),
  ('nobody joins by it: unknown to 1.1 and 1.2, ended to 1.3, false by the oldest door', 'OK:unknown|OK:ended|OK:false',
   tests.d54_val(:'ann', 'select public.redeem_invite_link(''d54-chai'')') || '|' ||
   tests.d54_val(:'ann', 'select public.redeem_invitation(''d54-chai'')') || '|' ||
   tests.d54_val(:'ann', 'select public.join_with_invite(''d54-chai'')::text'));
insert into tests.results (name, expected, actual) values
  ('and Ann is still waiting', 'applied', (select status from public.profiles where id = :'ann')),
  ('its name stays taken: Dana''s 1.2 cannot take it', 'OK:taken|ERROR:That suffix is already in use.',
   tests.d54_val(:'dana', 'select public.invite_slug_status(''d54-chai'')') || '|' ||
   tests.d54_val(:'dana', 'select public.set_invite_slug(''d54-chai'')')),
  ('nor can Chai''s 1.2 rename or replace it', 'ERROR:Your old link is closed.|ERROR:Your old link is closed.|d54-chai',
   tests.d54_val(:'chai', 'select public.set_invite_slug(''d54-chai-photographs'')') || '|' ||
   tests.d54_val(:'chai', 'select public.rotate_invite_link()') || '|' ||
   (select slug from public.invite_links where owner_id = :'chai'));
update public.invite_links set closed_at = now() - interval '1 day' where owner_id = :'chai';
insert into tests.results (name, expected, actual) values
  ('closed again', 'OK:-', tests.d54_val(:'chai', 'select public.close_shared_link()::text'));
insert into tests.results (name, expected, actual) values
  ('nothing changes, not even when', 'true',
   (select (closed_at = now() - interval '1 day')::text from public.invite_links where owner_id = :'chai'));
select substr(tests.d54_val(:'chai', 'select code from public.create_invitation()'), 4) as d54_chai_code \gset
insert into tests.results (name, expected, actual) values
  ('her one-person invitations still let their person in', 'OK:joined',
   tests.d54_val(:'bea', format('select public.redeem_invitation(%L)', :'d54_chai_code')));
insert into tests.results (name, expected, actual) values
  ('Bea is hers', 'd54.chai',
   (select i.username from public.profiles p join public.profiles i on i.id = p.invited_by where p.id = :'bea'));

-- ---------------------------------------------------------------------------
-- 2. the App Review account's link is kept
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('1.3 shows the App Review account no old link', 'OK:null',
   tests.d54_val(:'rev', 'select coalesce(public.my_invitations()->>''shared'', ''null'')')),
  ('and refuses it a close: the link as it was', 'ERROR:This link is kept open.|1|false',
   tests.d54_val(:'rev', 'select public.close_shared_link()::text') || '|' ||
   (select count(*)::text from public.invite_links where owner_id = :'rev') || '|' ||
   (select (closed_at is not null)::text from public.invite_links where owner_id = :'rev'));
-- A closing day already past, and no kept list written (script 23 runs only once 1.3 is on the App Store).
insert into public.app_settings (key, value) values ('shared_links_until', to_jsonb('2020-01-01T23:59:59Z'::text));
insert into tests.results (name, expected, actual) values
  ('past the closing day, with no list, it still lets App Review in; another member''s does not', 'OK:App Review|true|OK:joined|OK:-|false',
   pg_temp.d54_page('d54-review') || '|' ||
   tests.d54_val(:'cal', 'select public.redeem_invite_link(''d54-review'')') || '|' ||
   pg_temp.d54_page('d54-ivy'));
delete from public.app_settings where key = 'shared_links_until';
update public.profiles set is_house = true where id = :'rev';
insert into tests.results (name, expected, actual) values
  ('a house account named app_review is kept by nothing', 'false',
   (select private.shared_link_kept(:'rev'))::text);
update public.profiles set is_house = false where id = :'rev';

-- ---------------------------------------------------------------------------
-- 3. one person, one invitation
-- ---------------------------------------------------------------------------
select substr(tests.d54_val(:'chai', 'select code from public.create_invitation()'), 4) as d54_c2 \gset
select substr(tests.d54_val(:'dana', 'select code from public.create_invitation()'), 4) as d54_d1 \gset
insert into tests.results (name, expected, actual) values
  ('Dot takes up Chai''s invitation', 'OK:joined', tests.d54_val(:'dot', format('select public.redeem_invitation(%L)', :'d54_c2')));
insert into tests.results (name, expected, actual) values
  ('then Dana''s: already a member', 'OK:already_member',
   tests.d54_val(:'dot', format('select public.redeem_invitation(%L)', :'d54_d1')));
insert into tests.results (name, expected, actual) values
  ('and Dana''s invitation unused; one note, to Chai', 'unused|0|1',
   (select case when used_at is null and used_by is null then 'unused' else 'used' end from public.invitations where code = :'d54_d1') || '|' ||
   (select count(*)::text from public.activity where recipient_id = :'dana' and actor_id = :'dot') || '|' ||
   (select count(*)::text from public.activity where recipient_id = :'chai' and actor_id = :'dot' and type = 'moderation')),
  ('the three ways in read the joiner''s status with the joiner''s row held, before anything else', '3',
   (select count(*)::text from pg_proc p
     where (p.oid = 'private.take_up_invitation(text)'::regprocedure
            and p.prosrc ~ 'select p\.status into v_status from public\.profiles p where p\.id = v_user for update;')
        or (p.oid in ('public.join_with_invite(text)'::regprocedure, 'public.redeem_invite(text)'::regprocedure)
            and p.prosrc ~ 'select status into v_status from public\.profiles where id = v_user for update;')));
  -- (The same, from two sessions at one moment, is section 0.)

-- ---------------------------------------------------------------------------
-- 4. one allowance, the old codes counted
-- ---------------------------------------------------------------------------
select substr(tests.d54_val(:'ivy', 'select public.create_invite()'), 4) as d54_old1 \gset
insert into tests.results (name, expected, actual) values
  ('Ivy (three) makes an old code, and another', 'true',
   (tests.d54_val(:'ivy', 'select public.create_invite()') like 'OK:%')::text);
insert into tests.results (name, expected, actual) values
  ('two old codes hold two places: one one-person invitation', 'true',
   (tests.d54_val(:'ivy', 'select code from public.create_invitation()') ~ '^OK:[a-z0-9]{4}-')::text);
insert into tests.results (name, expected, actual) values
  ('then none', 'ERROR:You have no invitations left.', tests.d54_val(:'ivy', 'select code from public.create_invitation()'));
insert into tests.results (name, expected, actual) values
  ('she holds three, none left', '3|OK:0',
   (select private.invitations_held(:'ivy'))::text || '|' || tests.d54_val(:'ivy', 'select public.my_invitations()->>''left''')),
  ('nor another old code', 'ERROR:You have used all of your invitations', tests.d54_val(:'ivy', 'select public.create_invite()')),
  ('her shared link is full: the page says so', 'OK:Ivy|false', pg_temp.d54_page('d54-ivy'));
insert into tests.results (name, expected, actual) values
  ('an old code still lets its person in', 'OK:true', tests.d54_val(:'eve', format('select public.redeem_invite(%L)::text', :'d54_old1')));
insert into tests.results (name, expected, actual) values
  ('and its place is a join now: still three', '3', (select private.invitations_held(:'ivy'))::text);

-- ---------------------------------------------------------------------------
-- 5. every photograph told
-- ---------------------------------------------------------------------------
insert into public.follows (follower_id, followee_id, status) values
  (:'xan', :'chai', 'accepted'), (:'xan', :'dana', 'accepted')
on conflict (follower_id, followee_id) do update set status = 'accepted';
delete from private.post_notices where follower_id = :'xan';
select pg_temp.d54_post('0a541000-0000-4000-8000-0000000000a1', :'chai', 3) \gset
select pg_temp.d54_post('0a541000-0000-4000-8000-0000000000b1', :'dana', 2) \gset
insert into tests.results (name, expected, actual) values
  ('Dana''s photograph, the newer, handed over first: Xan told now', 'OK:d54.xan',
   pg_temp.d54_claim('0a541000-0000-4000-8000-0000000000b1', array[:'xan']::uuid[]));
insert into tests.results (name, expected, actual) values
  ('then Chai''s, the older: nobody told now', 'OK:-',
   pg_temp.d54_claim('0a541000-0000-4000-8000-0000000000a1', array[:'xan']::uuid[]));
insert into tests.results (name, expected, actual) values
  ('and Xan owed it by name', 'a1|owed',
   pg_temp.d54_owed(:'xan') || '|' ||
   (select case when owed_since is null then 'owes nothing' else 'owed' end from private.post_notices where follower_id = :'xan'));
update private.post_notices set told_at = told_at - interval '61 minutes' where follower_id = :'xan';
insert into tests.results (name, expected, actual) values
  ('the hour up: the combined notice counts Chai''s photograph', 'OK:d54.xan:{d54.chai}:1:1:0',
   pg_temp.d54_digest());
insert into tests.results (name, expected, actual) values
  ('and Xan is owed nothing after it', '-|owes nothing|OK:-',
   pg_temp.d54_owed(:'xan') || '|' ||
   (select case when owed_since is null then 'owes nothing' else 'owed' end from private.post_notices where follower_id = :'xan') || '|' ||
   pg_temp.d54_digest());
-- A photograph owed, then removed: counted by nobody, and the next told at once.
select pg_temp.d54_post('0a541000-0000-4000-8000-0000000000a2', :'chai', 1) \gset
insert into tests.results (name, expected, actual) values
  ('Chai''s next, within the hour: nobody told now', 'OK:-',
   pg_temp.d54_claim('0a541000-0000-4000-8000-0000000000a2', array[:'xan']::uuid[]));
insert into tests.results (name, expected, actual) values
  ('owed', 'a2', pg_temp.d54_owed(:'xan'));
update public.posts set removed_at = now() where id = '0a541000-0000-4000-8000-0000000000a2';
update private.post_notices set told_at = told_at - interval '61 minutes' where follower_id = :'xan';
insert into tests.results (name, expected, actual) values
  ('removed since: no notice', 'OK:-', pg_temp.d54_digest());
insert into tests.results (name, expected, actual) values
  ('nothing owed, no row left', 'owes nothing|-',
   (select case when owed_since is null then 'owes nothing' else 'owed' end from private.post_notices where follower_id = :'xan') || '|' ||
   pg_temp.d54_owed(:'xan'));
-- What 0052 left owed: a member owed, a photograph newer than the last told, no row. Written when the file runs.
select pg_temp.d54_post('0a541000-0000-4000-8000-0000000000b2', :'dana', 1) \gset
update private.post_notices set owed_since = now(), told_through = now() - interval '1500 milliseconds' where follower_id = :'xan';
\o /dev/null
\ir ../migrations/0054_a_closed_link_stays_closed.sql
\ir ../migrations/0054_a_closed_link_stays_closed.sql
\o
insert into tests.results (name, expected, actual) values
  ('what 0052 left owed is written when 0054 runs (twice: once), and not a removed one', 'b2',
   pg_temp.d54_owed(:'xan'));
delete from public.posts where id = '0a541000-0000-4000-8000-0000000000b2';
insert into tests.results (name, expected, actual) values
  ('a row goes with its photograph', '-', pg_temp.d54_owed(:'xan'));
insert into tests.results (name, expected, actual) values
  ('post_notices_owed: in private, row-level security on, no policies, nothing for members or visitors; it goes with the account and the photograph', 'true|0|false|false|c,c',
   (select relrowsecurity::text from pg_class where oid = 'private.post_notices_owed'::regclass) || '|' ||
   (select count(*)::text from pg_policies where schemaname = 'private' and tablename = 'post_notices_owed') || '|' ||
   has_table_privilege('anon', 'private.post_notices_owed', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')::text || '|' ||
   has_table_privilege('authenticated', 'private.post_notices_owed', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')::text || '|' ||
   (select string_agg(k.confdeltype::text, ',' order by k.confrelid::regclass::text) from pg_constraint k
     where k.conrelid = 'private.post_notices_owed'::regclass and k.contype = 'f'));

-- ---------------------------------------------------------------------------
-- 6. a member is suspended before their account is deleted
-- ---------------------------------------------------------------------------
delete from pg_temp.d54_calls;
insert into tests.results (name, expected, actual) values
  ('an admin is refused the deletion of a member: nothing recorded, nothing asked of the push function', 'ERROR:A member is suspended first, in Members.|approved|0|0',
   tests.d54_val(:'admin', format('select public.admin_delete_account(%L, ''other'')', :'gus')) || '|' ||
   (select status from public.profiles where id = :'gus') || '|' ||
   (select count(*)::text from public.account_deletions where profile_id = :'gus') || '|' ||
   (select count(*)::text from pg_temp.d54_calls));
update public.profiles set status = 'suspended' where id = :'gus';
insert into tests.results (name, expected, actual) values
  ('suspended first, it is deleted', 'OK:-',
   tests.d54_val(:'admin', format('select public.admin_delete_account(%L, ''other'')', :'gus')));
insert into tests.results (name, expected, actual) values
  ('suspended, recorded, and its files asked for', 'suspended|1|1',
   (select status from public.profiles where id = :'gus') || '|' ||
   (select count(*)::text from public.account_deletions where profile_id = :'gus' and was = 'suspended') || '|' ||
   (select count(*)::text from pg_temp.d54_calls where body->>'kind' = 'purge'));

-- ---------------------------------------------------------------------------
-- 7. who may call what
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('shared_link_kept: in private, run as its caller with an empty search path, nobody''s to call', '1',
   (select count(*)::text from pg_proc p
     where p.oid = 'private.shared_link_kept(uuid)'::regprocedure
       and not p.prosecdef and p.proconfig @> array['search_path=""']
       and not has_function_privilege('authenticated', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute')
       and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0))),
  ('the restated members'' functions keep their owner, search path and grants', 'true',
   (select bool_and(p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
                    and not has_function_privilege('anon', p.oid, 'execute')
                    and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0))::text
      from pg_proc p
     where p.oid in ('public.close_shared_link()'::regprocedure, 'public.my_invitations()'::regprocedure,
                     'public.set_invite_slug(text)'::regprocedure, 'public.rotate_invite_link()'::regprocedure,
                     'public.join_with_invite(text)'::regprocedure, 'public.redeem_invite(text)'::regprocedure,
                     'public.admin_delete_account(uuid,text)'::regprocedure))),
  ('the notices'' two are the service role''s alone', 'true',
   (select bool_and(p.prosecdef and has_function_privilege('service_role', p.oid, 'execute')
                    and not has_function_privilege('authenticated', p.oid, 'execute')
                    and not has_function_privilege('anon', p.oid, 'execute'))::text
      from pg_proc p
     where p.oid in ('public.post_notice_claim(uuid,uuid[])'::regprocedure, 'public.post_notice_digest(integer)'::regprocedure)));

-- ---------------------------------------------------------------------------
-- 8. 0053's way back waits for 0054's
-- ---------------------------------------------------------------------------
create temp table d54_fn as
  select p.oid::regprocedure::text as sig, md5(p.prosrc) as src, p.proacl::text as acl
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where (n.nspname = 'public' and p.proname in ('close_shared_link', 'my_invitations', 'set_invite_slug', 'rotate_invite_link',
                                               'join_with_invite', 'redeem_invite', 'admin_delete_account',
                                               'post_notice_claim', 'post_notice_digest'))
      or (n.nspname = 'private' and p.proname in ('shared_link_kept', 'shared_link_open', 'invitations_held', 'take_up_invitation'));
-- As the SQL editor runs it, one transaction the first error undoes: here
-- a savepoint, every statement after the first refused, then undone.
savepoint d54_order;
\set ON_ERROR_STOP 0
\o /dev/null
\ir 0053_rollback.sql
\o
\set ON_ERROR_STOP 1
rollback to savepoint d54_order;
insert into tests.results (name, expected, actual) values
  ('while 0054 is there, 0053''s way back stops at once and changes nothing', 'invitations|5|13',
   coalesce(to_regclass('public.invitations')::text, '-') || '|' ||
   (select count(*)::text from pg_proc p where p.oid in (to_regprocedure('public.create_invitation()'), to_regprocedure('public.my_invitations()'),
                                                        to_regprocedure('public.cancel_invitation(uuid)'), to_regprocedure('public.redeem_invitation(text)'),
                                                        to_regprocedure('public.close_shared_link()'))) || '|' ||
   (select count(*)::text from d54_fn f join pg_proc p on p.oid = to_regprocedure(f.sig) where md5(p.prosrc) = f.src and p.proacl::text is not distinct from f.acl));

-- ---------------------------------------------------------------------------
-- 9. its way back (run as written, twice), read against the files before
--    it applied again, and 0054 again
-- ---------------------------------------------------------------------------
\o /dev/null
\ir 0054_rollback.sql
\ir 0054_rollback.sql
\o
insert into tests.results (name, expected, actual) values
  ('after its way back: no helper, no column, no table of photographs owed', '-|0|-',
   coalesce(to_regprocedure('private.shared_link_kept(uuid)')::text, '-') || '|' ||
   (select count(*)::text from information_schema.columns
     where table_schema = 'public' and table_name = 'invite_links' and column_name = 'closed_at') || '|' ||
   coalesce(to_regclass('private.post_notices_owed')::text, '-')),
  ('Chai''s closed link is gone, as 0053 closed it; App Review''s is shown again', '0|{"slug": "d54-review", "until": null}',
   (select count(*)::text from public.invite_links where owner_id = :'chai') || '|' ||
   substr(tests.d54_val(:'rev', 'select (public.my_invitations()->''shared'')::text'), 4)),
  ('no function it puts back reads what 0054 added', '0',
   (select count(*)::text from pg_proc p join d54_fn f on to_regprocedure(f.sig) = p.oid
     where p.prosrc ~ 'closed_at|shared_link_kept|post_notices_owed|public\.invites v'));
create temp table d54_back as
  select p.oid::regprocedure::text as sig, md5(p.prosrc) as src, p.proacl::text as acl
    from pg_proc p join d54_fn f on to_regprocedure(f.sig) = p.oid;
-- The files before it, applied again: 0051, 0052, 0053 (each restates
-- what the next one restated, so in their order), and 0013.
\o /dev/null
\ir ../migrations/0051_a_no_holds_and_admins_delete.sql
\ir ../migrations/0052_one_notice_of_new_photographs_an_hour.sql
\ir ../migrations/0053_one_invitation_one_person.sql
\ir ../migrations/0013_invite_slug_message.sql
\o
insert into tests.results (name, expected, actual) values
  ('each function its way back put there is as those files make it, with the same grants (rotate_invite_link, 0012''s, read by the tests of the app)', '11',
   (select count(*)::text from d54_back b join pg_proc p on p.oid = to_regprocedure(b.sig)
     where b.sig <> 'rotate_invite_link()' and md5(p.prosrc) = b.src and p.proacl::text is not distinct from b.acl));

\o /dev/null
\ir ../migrations/0054_a_closed_link_stays_closed.sql
\o
insert into tests.results (name, expected, actual) values
  ('0054 applied once more: every function as it was, with its grants; the column and the table again', '13|1|private.post_notices_owed',
   (select count(*)::text from d54_fn f join pg_proc p on p.oid = to_regprocedure(f.sig)
     where md5(p.prosrc) = f.src and p.proacl::text is not distinct from f.acl) || '|' ||
   (select count(*)::text from information_schema.columns
     where table_schema = 'public' and table_name = 'invite_links' and column_name = 'closed_at') || '|' ||
   coalesce(to_regclass('private.post_notices_owed')::text, '-')),
  ('and App Review''s link is kept again', 'OK:null|ERROR:This link is kept open.',
   tests.d54_val(:'rev', 'select coalesce(public.my_invitations()->>''shared'', ''null'')') || '|' ||
   tests.d54_val(:'rev', 'select public.close_shared_link()::text'));

-- The numbers the joins drew, given back (a rollback does not).
\o /dev/null
select setval('public.member_no_seq', last_value, is_called) from d54_seq;
\o

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, d54_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, d54_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0054 closed-link checks FAILED', v_failed;
  end if;
  raise notice '0054 closed-link checks passed';
end
$verdict$;

rollback;
