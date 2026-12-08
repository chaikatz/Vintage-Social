-- 0046 (supabase/migrations/0046_removal_requests_reach_the_admins.sql):
-- removal requests reach the admins.
--
-- The website's form is played here as the website calls the database: as
-- a signed-out visitor (anon), with the website's key, whose hash is
-- stored first as supabase/production/16_removal_request_key.sql stores
-- it. What the database asks of the push function is read from
-- net.http_post, replaced for this transaction by one that writes it
-- down. The file is applied once at the start, again over itself, and a
-- third time after its functional rollback (run twice) and the records
-- part of its full one. Runs in one transaction and rolls back.

begin;

create temp table r46_start as select coalesce(max(seq), 0) as seq from tests.results;

create temp table r46_calls (seq serial, body jsonb);
grant all on r46_calls to anon, authenticated;
grant all on sequence r46_calls_seq_seq to anon, authenticated;
create or replace function net.http_post(
  url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds integer default 5000)
returns bigint
language plpgsql
as $fn$
begin
  insert into pg_temp.r46_calls (body) values (body);
  return 1;
end
$fn$;
insert into public.app_settings (key, value) values
  ('push_hook', '{"url": "https://example.test/functions/v1/push"}')
on conflict (key) do update set value = excluded.value;

-- The website's key, as 16_removal_request_key.sql stores it.
insert into public.app_settings (key, value, updated_at)
values ('removal_request_key', jsonb_build_object('sha256', encode(sha256(convert_to('test-key-0046', 'UTF8')), 'hex')), now())
on conflict (key) do update set value = excluded.value, updated_at = now();

\o /dev/null
\ir ../migrations/0046_removal_requests_reach_the_admins.sql
\o

-- A valid request, as the form sends it; each test changes what it needs.
create or replace function tests.r46_base()
returns jsonb
language sql
as $fn$
  select jsonb_build_object(
    'key', 'test-key-0046', 'client', repeat('a', 64), 'kind', 'intimate',
    'email', 'jane@example.test', 'name', 'Jane  Doe', 'acting_for', 'self', 'relationship', null,
    'locations', 'https://vintagesocial.app/user/someone', 'description', 'A photograph of me, shared without my consent.',
    'work', null, 'good_faith', true, 'accurate', false, 'signature', 'jane doe', 'version', '1.2-1', 'suspect', false)
$fn$;

-- The form's request, filed as a signed-out visitor (or as a member):
-- outcome|reference, or the error's code and words.
create or replace function tests.r46_file(p jsonb, p_uid uuid default null)
returns text
language plpgsql
as $fn$
declare
  r record;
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
    select * into r from public.file_removal_request(
      p->>'key', p->>'client', p->>'kind', p->>'email', p->>'name', p->>'acting_for', p->>'relationship',
      p->>'locations', p->>'description', p->>'work', (p->>'good_faith')::boolean, (p->>'accurate')::boolean,
      p->>'signature', p->>'version', (p->>'suspect')::boolean);
    v := r.outcome || '|' || r.reference;
  exception when others then
    v := 'ERROR:' || sqlstate || ':' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

-- A statement as a member (null: a signed-out visitor): OK and how many
-- rows, NO PRIVILEGE, REFUSED BY POLICY, or the error's own words.
create or replace function tests.r46_as(p_uid uuid, p_sql text)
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

-- What is stored, as the owner: every value, in order, joined by commas.
create or replace function tests.r46_now(p_sql text)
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

-- The request and the report a reference names, as the admins read them.
create or replace function pg_temp.r46_report(p_ref text)
returns text
language sql
as $fn$
  select tests.r46_now(format(
    'select coalesce(r.reporter_id::text, ''no reporter'') || ''|'' || r.target_type || ''|'' || r.reason || ''|''
            || case when r.remove_by is null then ''no clock'' when r.remove_by = q.received_at + interval ''48 hours'' then ''48 hours'' else ''other clock'' end
            || ''|'' || case when r.pushed_at is null then ''to push'' else ''filed quietly'' end
            || ''|'' || coalesce(r.post_id::text, ''no photograph'')
       from public.reports r join public.removal_requests q on q.id = r.removal_request_id
      where q.reference = %L', p_ref))
$fn$;

\set ana   '0a460000-0000-4000-8000-0000000000a1'
\set ben   '0a460000-0000-4000-8000-0000000000a2'
\set admin '11111111-1111-1111-1111-111111111111'
\set p_ana '0a461000-0000-4000-8000-000000000001'
\set p_two '0a461000-0000-4000-8000-000000000002'
\set token '0123456789abcdef0123456789abcdef'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'ana', 'ana@removal46.test', '{"username":"r46.ana"}'),
  (:'ben', 'ben@removal46.test', '{"username":"r46.ben"}');
update public.profiles set status = 'approved', approved_at = now() where id in (:'ana', :'ben');
insert into public.posts (id, author_id, media_type, media_path, filter_id, caption) values
  (:'p_ana', :'ana', 'photo', :'ana' || '/1.jpg', 'kodachrome', 'ana'),
  (:'p_two', :'ana', 'photo', :'ana' || '/2.jpg', 'kodachrome', 'ana two');
insert into public.post_shares (token, post_id, owner_id, format, theme, revoked_at)
values (:'token', :'p_ana', :'ana', 'print', 'paper', now() - interval '1 day');

create temp table r46_refs (label text primary key, ref text);
create temp table r46_rows as select
  (select count(*) from public.removal_requests) as requests,
  (select count(*) from public.reports) as reports;

-- ---------------------------------------------------------------------------
-- 1. the key
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('no key: not the website', 'ERROR:42501:Not the website',
   tests.r46_file(tests.r46_base() - 'key')),
  ('an empty key: not the website', 'ERROR:42501:Not the website',
   tests.r46_file(tests.r46_base() || '{"key": ""}')),
  ('a wrong key: not the website', 'ERROR:42501:Not the website',
   tests.r46_file(tests.r46_base() || '{"key": "test-key-0047"}'));

-- ---------------------------------------------------------------------------
-- 2. every field checked
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('a kind not one of the three', 'ERROR:22023:invalid:kind', tests.r46_file(tests.r46_base() || '{"kind": "spam"}')),
  ('no kind', 'ERROR:22023:invalid:kind', tests.r46_file(tests.r46_base() - 'kind')),
  ('an email without an @', 'ERROR:22023:invalid:email', tests.r46_file(tests.r46_base() || '{"email": "jane.example.test"}')),
  ('an email with a space in it', 'ERROR:22023:invalid:email', tests.r46_file(tests.r46_base() || '{"email": "jane doe@example.test"}')),
  ('an email without a dot after the @', 'ERROR:22023:invalid:email', tests.r46_file(tests.r46_base() || '{"email": "jane@example"}')),
  ('an email longer than 254', 'ERROR:22023:invalid:email',
   tests.r46_file(tests.r46_base() || jsonb_build_object('email', repeat('j', 250) || '@example.test'))),
  ('a name of one letter', 'ERROR:22023:invalid:name', tests.r46_file(tests.r46_base() || '{"name": "J", "signature": "J"}')),
  ('a name longer than 120', 'ERROR:22023:invalid:name',
   tests.r46_file(tests.r46_base() || jsonb_build_object('name', repeat('n', 121), 'signature', repeat('n', 121)))),
  ('acting for neither self nor someone who asked', 'ERROR:22023:invalid:acting_for', tests.r46_file(tests.r46_base() || '{"acting_for": "friend"}')),
  ('acting for someone, without saying who to them', 'ERROR:22023:invalid:relationship',
   tests.r46_file(tests.r46_base() || '{"acting_for": "authorized", "relationship": "  "}')),
  ('no locations', 'ERROR:22023:invalid:locations', tests.r46_file(tests.r46_base() || '{"locations": " \n "}')),
  ('eleven locations', 'ERROR:22023:invalid:locations',
   tests.r46_file(tests.r46_base() || jsonb_build_object('locations', (select string_agg('https://vintagesocial.app/user/x' || g, E'\n') from generate_series(1, 11) g)))),
  ('locations longer than 2000', 'ERROR:22023:invalid:locations',
   tests.r46_file(tests.r46_base() || jsonb_build_object('locations', repeat('x', 2001)))),
  ('a description under 20', 'ERROR:22023:invalid:description', tests.r46_file(tests.r46_base() || '{"description": "Take it down."}')),
  ('a description over 4000', 'ERROR:22023:invalid:description',
   tests.r46_file(tests.r46_base() || jsonb_build_object('description', repeat('d', 4001)))),
  ('the good-faith statement not given, for an intimate image', 'ERROR:22023:invalid:good_faith',
   tests.r46_file(tests.r46_base() || '{"good_faith": false}')),
  ('nor for anything else', 'ERROR:22023:invalid:good_faith',
   tests.r46_file(tests.r46_base() || '{"kind": "other", "good_faith": false}')),
  ('nor for a copyright notice, nor left out', 'ERROR:22023:invalid:good_faith,ERROR:22023:invalid:good_faith',
   tests.r46_file(tests.r46_base() || '{"kind": "copyright", "work": "My photograph", "accurate": true, "good_faith": false}') || ',' ||
   tests.r46_file(tests.r46_base() - 'good_faith')),
  ('a copyright notice that names no work', 'ERROR:22023:invalid:work',
   tests.r46_file(tests.r46_base() || '{"kind": "copyright", "accurate": true, "work": " "}')),
  ('a work described in more than 1000', 'ERROR:22023:invalid:work',
   tests.r46_file(tests.r46_base() || jsonb_build_object('kind', 'copyright', 'accurate', true, 'work', repeat('w', 1001)))),
  ('a copyright notice without the accuracy statement', 'ERROR:22023:invalid:accurate',
   tests.r46_file(tests.r46_base() || '{"kind": "copyright", "work": "My photograph", "accurate": false}')),
  ('a signature that is not the name', 'ERROR:22023:invalid:signature', tests.r46_file(tests.r46_base() || '{"signature": "J. Doe"}')),
  ('no statement version', 'ERROR:22023:invalid:statement_version', tests.r46_file(tests.r46_base() || '{"version": ""}')),
  ('a statement version over 20', 'ERROR:22023:invalid:statement_version',
   tests.r46_file(tests.r46_base() || jsonb_build_object('version', repeat('1', 21))));
-- (Asked in a statement of its own, so it reads what the calls above left.)
insert into tests.results (name, expected, actual) values
  ('and none of those filed anything', 'true',
   ((select count(*) from public.removal_requests) = (select requests from r46_rows)
    and (select count(*) from public.reports) = (select reports from r46_rows))::text);

-- ---------------------------------------------------------------------------
-- 3. a request, filed: one request and one report
-- ---------------------------------------------------------------------------
insert into r46_refs values ('intimate', split_part(tests.r46_file(tests.r46_base() ||
  jsonb_build_object('locations', E'  https://vintagesocial.app/user/someone\r\n', 'description', E'A photograph of me,\nshared without my consent.\u0007'), :'ben'), '|', 2));
insert into tests.results (name, expected, actual) values
  ('a member may file one too: a reference of R- and eight characters', 'true',
   ((select ref from r46_refs where label = 'intimate') ~ '^R-[0-9A-F]{8}$')::text),
  ('one request, one report: no reporter, a removal, the intimate reason, 48 hours from receipt, to be pushed, no photograph',
   'no reporter|removal|Intimate image shared without consent|48 hours|to push|no photograph',
   pg_temp.r46_report((select ref from r46_refs where label = 'intimate'))),
  ('the request is stored cleaned: trimmed, no control characters, newlines kept in the description', E'https://vintagesocial.app/user/someone|A photograph of me,\nshared without my consent.|Jane  Doe|jane doe|1.2-1|false|true|false',
   tests.r46_now(format('select locations || ''|'' || description || ''|'' || name || ''|'' || signature || ''|'' || statement_version || ''|'' || accurate || ''|'' || good_faith || ''|'' || suspect from public.removal_requests where reference = %L', (select ref from r46_refs where label = 'intimate')))),
  ('the report''s details, as build 64 prints them', 'true',
   (select r.details = 'Removal request ' || q.reference || ', from outside the club. Remove by '
           || to_char(q.remove_by at time zone 'UTC', 'Dy DD Mon HH24:MI') || ' UTC (48 hours from receipt).' || E'\n'
           || 'From Jane  Doe jane@example.test, the person shown.' || E'\n'
           || 'Where: https://vintagesocial.app/user/someone' || E'\n'
           || E'What: A photograph of me,\nshared without my consent.' || E'\n'
           || 'Statements given (1.2-1); signed "jane doe", ' || to_char(q.received_at at time zone 'UTC', 'Dy DD Mon YYYY HH24:MI') || ' UTC.'
      from public.reports r join public.removal_requests q on q.id = r.removal_request_id
     where q.reference = (select ref from r46_refs where label = 'intimate'))::text),
  ('the admins were asked to be told of it, once', '1',
   (select count(*)::text from r46_calls c join public.reports r on r.id = (c.body->>'id')::uuid
     where c.body->>'kind' = 'report' and r.removal_request_id = (select id from public.removal_requests where reference = (select ref from r46_refs where label = 'intimate'))));

insert into r46_refs values ('copyright', split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
  'kind', 'copyright', 'acting_for', 'authorized', 'relationship', 'their agent', 'work', 'Harbour at dusk, 2019',
  'accurate', true, 'description', 'My client''s photograph, posted without a licence.', 'client', repeat('b', 64))), '|', 2));
insert into r46_refs values ('other', split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
  'kind', 'other', 'acting_for', 'authorized', 'relationship', 'her brother', 'description', 'My sister''s address is in a caption.', 'client', repeat('c', 64))), '|', 2));
insert into r46_refs values ('other, for themselves', split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
  'kind', 'other', 'description', 'A caption that names my workplace.', 'client', repeat('c', 64))), '|', 2));
insert into tests.results (name, expected, actual) values
  ('a copyright notice: its reason, no clock', 'no reporter|removal|Copyright notice|no clock|to push|no photograph',
   pg_temp.r46_report((select ref from r46_refs where label = 'copyright'))),
  ('its details say to act as soon as they can, who for, and the work', 'true',
   (select r.details = 'Removal request ' || q.reference || ', from outside the club. Act as soon as you can.' || E'\n'
           || 'From Jane  Doe jane@example.test, acting for the owner (their agent).' || E'\n'
           || 'Where: https://vintagesocial.app/user/someone' || E'\n'
           || 'What: My client''s photograph, posted without a licence.' || E'\n'
           || 'Work: Harbour at dusk, 2019' || E'\n'
           || 'Statements given (1.2-1); signed "jane doe", ' || to_char(q.received_at at time zone 'UTC', 'Dy DD Mon YYYY HH24:MI') || ' UTC.'
      from public.reports r join public.removal_requests q on q.id = r.removal_request_id
     where q.reference = (select ref from r46_refs where label = 'copyright'))::text),
  ('anything else: a removal request, no clock', 'no reporter|removal|Removal request|no clock|to push|no photograph',
   pg_temp.r46_report((select ref from r46_refs where label = 'other'))),
  ('who it is from, for each of the others', 'From Jane  Doe jane@example.test, acting for someone (her brother).,From Jane  Doe jane@example.test, asking for themselves.',
   tests.r46_now(format('select split_part(r.details, E''\n'', 2) from public.reports r join public.removal_requests q on q.id = r.removal_request_id where q.reference in (%L, %L) order by q.relationship nulls last',
     (select ref from r46_refs where label = 'other'), (select ref from r46_refs where label = 'other, for themselves')))),
  ('and an intimate image for someone else', 'acting for the person shown (her mother)',
   tests.r46_now(format('select substring(r.details from ''acting for the person shown \([^)]*\)'')
      from public.reports r join public.removal_requests q on q.id = r.removal_request_id where q.reference = %L',
     split_part(tests.r46_file(tests.r46_base() || jsonb_build_object('acting_for', 'authorized', 'relationship', 'her mother',
             'description', 'A photograph of my daughter, shared without consent.', 'client', repeat('d', 64))), '|', 2))));

-- ---------------------------------------------------------------------------
-- 4. what a location names
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('a share link names its photograph, even revoked', :'p_ana',
   split_part(pg_temp.r46_report(split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
     'kind', 'other', 'description', 'Found through a share link someone sent me.', 'client', repeat('e', 64),
     'locations', 'see https://vintagesocial.app/s/' || :'token' || '?x=1')), '|', 2)), '|', 6)),
  ('a photograph''s page names it', :'p_two',
   split_part(pg_temp.r46_report(split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
     'kind', 'other', 'description', 'This photograph shows my house number.', 'client', repeat('e', 64),
     'locations', 'https://vintagesocial.app/post/' || upper(:'p_two'))), '|', 2)), '|', 6)),
  ('a member''s name names nothing', 'no photograph',
   split_part(pg_temp.r46_report(split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
     'kind', 'other', 'description', 'Everything this member posts is of me.', 'client', repeat('e', 64),
     'locations', E'@r46.ana\nhttps://vintagesocial.app/user/r46.ana')), '|', 2)), '|', 6)),
  ('an unknown share link or photograph names nothing', 'no photograph',
   split_part(pg_temp.r46_report(split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
     'kind', 'other', 'description', 'Two links that lead nowhere now.', 'client', repeat('e', 64),
     'locations', E'https://vintagesocial.app/s/ffffffffffffffffffffffffffffffff\nhttps://vintagesocial.app/post/0a461000-0000-4000-8000-0000000000ff')), '|', 2)), '|', 6)),
  ('the first line that names one wins', :'p_two',
   split_part(pg_temp.r46_report(split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
     'kind', 'other', 'description', 'Three places this photograph appears.', 'client', repeat('e', 64),
     'locations', E'https://vintagesocial.app/user/r46.ana\nhttps://vintagesocial.app/post/' || :'p_two' || E'\nhttps://vintagesocial.app/s/' || :'token')), '|', 2)), '|', 6));

-- ---------------------------------------------------------------------------
-- 5. the same request again
-- ---------------------------------------------------------------------------
create temp table r46_before_dup as select (select count(*) from public.removal_requests) as requests, (select count(*) from public.reports) as reports,
  (select count(*) from public.removal_request_throttle) as throttle;
insert into tests.results (name, expected, actual) values
  ('the same request within a day: already received, the same reference', 'already_received|' || (select ref from r46_refs where label = 'intimate'),
   tests.r46_file(tests.r46_base() || jsonb_build_object('locations', 'https://vintagesocial.app/user/someone', 'description', E'A photograph of me,\nshared without my consent.', 'email', 'JANE@example.test', 'client', repeat('f', 64))));
insert into tests.results (name, expected, actual) values
  ('and nothing new is filed', 'true',
   ((select count(*) from public.removal_requests) = (select requests from r46_before_dup)
    and (select count(*) from public.reports) = (select reports from r46_before_dup)
    and (select count(*) from public.removal_request_throttle) = (select throttle from r46_before_dup))::text);
-- A day on, it is a new request.
update public.removal_requests set received_at = received_at - interval '25 hours'
 where reference = (select ref from r46_refs where label = 'intimate');
insert into tests.results (name, expected, actual) values
  ('a day later, the same request is filed afresh', 'received',
   split_part(tests.r46_file(tests.r46_base() || jsonb_build_object('locations', 'https://vintagesocial.app/user/someone', 'description', E'A photograph of me,\nshared without my consent.', 'client', repeat('f', 64))), '|', 1));

-- ---------------------------------------------------------------------------
-- 6. quiet, then refused past the ceiling
-- ---------------------------------------------------------------------------
-- Out of the last hour, so these counts start from nothing.
update public.reports set created_at = created_at - interval '2 hours' where target_type = 'removal';
update public.removal_request_throttle set at = at - interval '2 hours';

insert into r46_refs values ('suspect', split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
  'kind', 'other', 'description', 'Sent with the hidden field filled in.', 'suspect', true, 'client', repeat('1', 64))), '|', 2));
insert into tests.results (name, expected, actual) values
  ('the hidden field filled in: received, filed quietly, marked', 'no reporter|removal|Removal request|no clock|filed quietly|no photograph,true,true',
   pg_temp.r46_report((select ref from r46_refs where label = 'suspect')) || ',' ||
   tests.r46_now(format('select suspect from public.removal_requests where reference = %L', (select ref from r46_refs where label = 'suspect'))) || ',' ||
   tests.r46_now(format('select r.details like ''%%Act as soon as you can. Sent with the form''''s hidden field filled in: possibly automated.%%'' from public.reports r join public.removal_requests q on q.id = r.removal_request_id where q.reference = %L', (select ref from r46_refs where label = 'suspect'))));

do $five$
begin
  for i in 1..6 loop
    insert into r46_refs values ('client ' || i, split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
      'kind', 'other', 'description', 'From one connection, request number ' || i || '.', 'client', repeat('2', 64))), '|', 2));
  end loop;
end
$five$;
insert into tests.results (name, expected, actual) values
  ('five from one connection in an hour are pushed; the sixth is received and filed quietly', 'to push,to push,to push,to push,to push,filed quietly',
   (select string_agg(split_part(pg_temp.r46_report(ref), '|', 5), ',' order by label) from r46_refs where label like 'client %')),
  ('another connection meanwhile is pushed', 'to push',
   split_part(pg_temp.r46_report(split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
     'kind', 'other', 'description', 'From another connection, meanwhile.', 'client', repeat('3', 64))), '|', 2)), '|', 5));

-- Twenty from one connection in a day, none in the last hour.
insert into public.removal_request_throttle (client_hash, at)
select repeat('4', 64), now() - interval '3 hours' from generate_series(1, 20);
insert into tests.results (name, expected, actual) values
  ('the twenty-first from one connection in a day is filed quietly', 'filed quietly',
   split_part(pg_temp.r46_report(split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
     'kind', 'other', 'description', 'The twenty-first from one connection today.', 'client', repeat('4', 64))), '|', 2)), '|', 5));

-- Ten removal reports in the last hour, from any connection.
update public.reports set created_at = created_at - interval '2 hours' where target_type = 'removal';
insert into public.reports (reporter_id, target_type, reason, details)
select null, 'removal', 'Removal request', 'filler ' || g from generate_series(1, 10) g;
insert into tests.results (name, expected, actual) values
  ('after ten removal reports in an hour, the next is received and filed quietly', 'received,filed quietly',
   (select split_part(f, '|', 1) || ',' || split_part(pg_temp.r46_report(split_part(f, '|', 2)), '|', 5)
      from (select tests.r46_file(tests.r46_base() || jsonb_build_object(
              'kind', 'other', 'description', 'One more, in a busy hour.', 'client', repeat('5', 64))) as f) x));

-- A connection code that is not one is kept as nothing.
create temp table r46_throttle as select count(*) as n from public.removal_request_throttle;
create temp table r46_malformed as select
  split_part(tests.r46_file(tests.r46_base() || jsonb_build_object('kind', 'other', 'description', 'Sent with a code that is not one.', 'client', 'not-a-code; drop table x')), '|', 1) as plain,
  split_part(tests.r46_file(tests.r46_base() || jsonb_build_object('kind', 'other', 'description', 'Sent with a code in capital letters.', 'client', repeat('A', 64))), '|', 1) as capitals,
  split_part(tests.r46_file(tests.r46_base() || jsonb_build_object('kind', 'other', 'description', 'Sent with a code one character short.', 'client', repeat('a', 63))), '|', 1) as short;
insert into tests.results (name, expected, actual) values
  ('a malformed connection code, one in capitals, one too short: each received, and no code kept', 'received,received,received,0,true',
   (select plain || ',' || capitals || ',' || short from r46_malformed) || ',' ||
   (select count(*)::text from public.removal_request_throttle where client_hash !~ '^[a-f0-9]{64}$') || ',' ||
   ((select count(*) from public.removal_request_throttle) = (select n from r46_throttle))::text);

-- Ten requests marked possibly automated in the hour, from ten
-- connections, mute nothing: they push nobody, so they are not counted.
update public.reports set created_at = created_at - interval '2 hours' where target_type = 'removal';
update public.removal_request_throttle set at = at - interval '2 hours';
do $suspects$
begin
  for i in 1..10 loop
    perform tests.r46_file(tests.r46_base() || jsonb_build_object(
      'kind', 'other', 'description', 'Possibly automated, request number ' || i || '.', 'suspect', true,
      'client', lpad(to_hex(4096 + i), 64, 'c')));
  end loop;
end
$suspects$;
insert into tests.results (name, expected, actual) values
  ('ten marked possibly automated in an hour: each filed quietly', '10',
   (select count(*)::text from public.reports r join public.removal_requests q on q.id = r.removal_request_id
     where q.suspect and r.created_at > now() - interval '1 hour' and r.pushed_at is not null));
insert into tests.results (name, expected, actual) values
  ('and an intimate request after them, from a new connection, is still pushed', 'received,to push',
   (select split_part(f, '|', 1) || ',' || split_part(pg_temp.r46_report(split_part(f, '|', 2)), '|', 5)
      from (select tests.r46_file(tests.r46_base() || jsonb_build_object(
              'description', 'A photograph of me, after a run of automated requests.', 'client', repeat('7', 64))) as f) x));

-- Ten ordinary requests in the hour from one connection, none marked
-- possibly automated (five pushed, then five quiet), make the hour quiet
-- for every kind but an intimate image, whose 48 hours have started.
update public.reports set created_at = created_at - interval '2 hours' where target_type = 'removal';
update public.removal_request_throttle set at = at - interval '2 hours';
do $busy$
begin
  for i in 1..10 loop
    perform tests.r46_file(tests.r46_base() || jsonb_build_object(
      'kind', 'other', 'description', 'From one busy connection, request number ' || i || '.', 'client', repeat('0', 64)));
  end loop;
end
$busy$;
insert into tests.results (name, expected, actual) values
  ('ten ordinary requests from one connection in an hour: five to push, five filed quietly, none marked', '5,5,0',
   (select (count(*) filter (where r.pushed_at is null))::text || ',' || (count(*) filter (where r.pushed_at is not null))::text || ',' || (count(*) filter (where q.suspect))::text
      from public.reports r join public.removal_requests q on q.id = r.removal_request_id
     where q.description like 'From one busy connection, request number %'));
insert into tests.results (name, expected, actual) values
  ('then an intimate request from a new connection is still pushed', 'received,to push',
   (select split_part(f, '|', 1) || ',' || split_part(pg_temp.r46_report(split_part(f, '|', 2)), '|', 5)
      from (select tests.r46_file(tests.r46_base() || jsonb_build_object(
              'description', 'A photograph of me, in an hour of ordinary requests.', 'client', repeat('0', 63) || '1')) as f) x));
insert into tests.results (name, expected, actual) values
  ('and one of any other kind from a new connection is filed quietly', 'received,filed quietly',
   (select split_part(f, '|', 1) || ',' || split_part(pg_temp.r46_report(split_part(f, '|', 2)), '|', 5)
      from (select tests.r46_file(tests.r46_base() || jsonb_build_object(
              'kind', 'other', 'description', 'Another request, in an hour of ordinary requests.', 'client', repeat('0', 63) || '2')) as f) x));

-- The ceiling, per connection: thirty in a day. Twenty-nine already, none
-- in the last hour; the thirtieth is filed (quietly), the thirty-first is
-- refused and writes nothing.
insert into public.removal_request_throttle (client_hash, at)
select repeat('8', 64), now() - interval '3 hours' from generate_series(1, 29);
insert into tests.results (name, expected, actual) values
  ('the thirtieth from one connection in a day is filed', 'received,filed quietly',
   (select split_part(f, '|', 1) || ',' || split_part(pg_temp.r46_report(split_part(f, '|', 2)), '|', 5)
      from (select tests.r46_file(tests.r46_base() || jsonb_build_object(
              'kind', 'other', 'description', 'The thirtieth from one connection today.', 'client', repeat('8', 64))) as f) x));
create temp table r46_before_busy as select (select count(*) from public.removal_requests) as requests, (select count(*) from public.reports) as reports,
  (select count(*) from public.removal_request_throttle) as throttle;
insert into tests.results (name, expected, actual) values
  ('the thirty-first is refused: busy, which the website answers with its email', 'ERROR:53400:busy',
   tests.r46_file(tests.r46_base() || jsonb_build_object('kind', 'other', 'description', 'The thirty-first from one connection today.', 'client', repeat('8', 64))));
insert into tests.results (name, expected, actual) values
  ('and nothing of it is written: no request, no report, no connection code', 'true',
   ((select count(*) from public.removal_requests) = (select requests from r46_before_busy)
    and (select count(*) from public.reports) = (select reports from r46_before_busy)
    and (select count(*) from public.removal_request_throttle) = (select throttle from r46_before_busy))::text),
  ('a request already filed, sent again from there, still gets its reference', 'already_received|' || (select ref from r46_refs where label = 'client 1'),
   tests.r46_file(tests.r46_base() || jsonb_build_object('kind', 'other', 'description', 'From one connection, request number 1.', 'client', repeat('8', 64)))),
  ('another connection meanwhile is filed', 'received',
   split_part(tests.r46_file(tests.r46_base() || jsonb_build_object('kind', 'other', 'description', 'From another connection, while one is refused.', 'client', repeat('6', 64))), '|', 1));

-- The ceiling, for everyone: five hundred in a day. Filled to 499; the
-- five hundredth is filed, then every request is refused, from any
-- connection or none.
insert into public.removal_requests (kind, email, name, acting_for, locations, description, good_faith, signature, statement_version, dedupe_key)
select 'other', 'filler@example.test', 'Filler', 'self', 'x', 'A filler request, to make a busy day.', true, 'Filler', '1', 'filler ' || g
  from generate_series(1, 499 - (select count(*) from public.removal_requests where received_at > now() - interval '1 day')) g;
insert into tests.results (name, expected, actual) values
  ('four hundred and ninety-nine in the day', '499',
   (select count(*)::text from public.removal_requests where received_at > now() - interval '1 day'));
insert into tests.results (name, expected, actual) values
  ('the five hundredth from everyone in a day is filed', 'received',
   split_part(tests.r46_file(tests.r46_base() || jsonb_build_object('kind', 'other', 'description', 'The five hundredth today, from anyone.', 'client', repeat('d', 63) || 'e')), '|', 1));
insert into tests.results (name, expected, actual) values
  ('then any other is refused, from a new connection or with none', 'ERROR:53400:busy,ERROR:53400:busy,500',
   tests.r46_file(tests.r46_base() || jsonb_build_object('kind', 'other', 'description', 'The five hundred and first today.', 'client', repeat('d', 63) || 'f')) || ',' ||
   tests.r46_file(tests.r46_base() || jsonb_build_object('kind', 'other', 'description', 'The five hundred and first, with no code.', 'client', '')) || ',' ||
   (select count(*)::text from public.removal_requests where received_at > now() - interval '1 day'));
-- A day on, the fillers are gone.
delete from public.removal_requests where dedupe_key like 'filler %';

-- ---------------------------------------------------------------------------
-- 7. members' reports, and who reads and writes what
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('a member may not file a removal report', 'REFUSED BY POLICY',
   tests.r46_as(:'ben', format('insert into public.reports (reporter_id, target_type, post_id, reason) values (%L, ''removal'', %L, ''Removal request'')', :'ben', :'p_ana'))),
  ('a member''s report of an intimate image takes the 48-hour clock', 'OK:1,true',
   tests.r46_as(:'ben', format('insert into public.reports (reporter_id, target_type, post_id, reason) values (%L, ''post'', %L, ''Intimate image shared without consent'')', :'ben', :'p_ana')) || ',' ||
   tests.r46_now(format('select remove_by = now() + interval ''48 hours'' from public.reports where reporter_id = %L and post_id = %L', :'ben', :'p_ana'))),
  ('and any other reason does not', 'OK:1,no clock',
   tests.r46_as(:'ben', format('insert into public.reports (reporter_id, target_type, post_id, reason) values (%L, ''post'', %L, ''Spam'')', :'ben', :'p_two')) || ',' ||
   tests.r46_now(format('select coalesce(remove_by::text, ''no clock'') from public.reports where reporter_id = %L and post_id = %L', :'ben', :'p_two'))),
  ('a member may not set the clock, the reminder or the request themselves', 'NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE',
   tests.r46_as(:'ben', format('insert into public.reports (reporter_id, target_type, post_id, reason, remove_by) values (%L, ''post'', %L, ''Spam'', now())', :'ben', :'p_two')) || ',' ||
   tests.r46_as(:'ben', format('insert into public.reports (reporter_id, target_type, post_id, reason, reminded_at) values (%L, ''post'', %L, ''Spam'', now())', :'ben', :'p_two')) || ',' ||
   tests.r46_as(:'ben', format('update public.reports set removal_request_id = null where reporter_id = %L', :'ben'))),
  ('a signed-out visitor writes no table', 'NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE',
   tests.r46_as(null, 'insert into public.removal_requests (kind, email, name, acting_for, locations, description, good_faith, signature, statement_version, dedupe_key) values (''other'', ''a@b.co'', ''Al'', ''self'', ''x'', ''twenty characters at least'', true, ''Al'', ''1'', ''k'')') || ',' ||
   tests.r46_as(null, 'insert into public.removal_request_throttle (client_hash) values (''x'')') || ',' ||
   tests.r46_as(null, 'insert into public.reports (target_type, reason) values (''removal'', ''Removal request'')')),
  ('nor reads one', 'NO PRIVILEGE,NO PRIVILEGE',
   tests.r46_as(null, 'select * from public.removal_requests') || ',' ||
   tests.r46_as(null, 'select * from public.removal_request_throttle')),
  ('a member reads no request and no connection code', 'OK:0,NO PRIVILEGE',
   tests.r46_as(:'ben', 'select * from public.removal_requests') || ',' ||
   tests.r46_as(:'ben', 'select * from public.removal_request_throttle')),
  ('nor writes one', 'NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE',
   tests.r46_as(:'ben', 'update public.removal_requests set suspect = false') || ',' ||
   tests.r46_as(:'ben', 'delete from public.removal_requests') || ',' ||
   tests.r46_as(:'ben', 'insert into public.removal_request_throttle (client_hash) values (''x'')')),
  ('the admins read every request', 'true',
   (tests.r46_as(:'admin', 'select * from public.removal_requests') = 'OK:' || (select count(*) from public.removal_requests))::text);

-- ---------------------------------------------------------------------------
-- 8. reminders: one due report a run
-- ---------------------------------------------------------------------------
-- Two open reports due within the day, the earlier first, each pushed
-- when it was filed; one due in two days, filed quietly a moment ago.
update public.reports set remove_by = null where remove_by is not null;
update public.reports set remove_by = now() + interval '3 hours', pushed_at = now()
 where removal_request_id = (select id from public.removal_requests where reference = (select ref from r46_refs where label = 'copyright'));
update public.reports set remove_by = now() + interval '1 hour', pushed_at = now()
 where removal_request_id = (select id from public.removal_requests where reference = (select ref from r46_refs where label = 'other'));
update public.reports set remove_by = now() + interval '2 days', created_at = now(), pushed_at = now()
 where removal_request_id = (select id from public.removal_requests where reference = (select ref from r46_refs where label = 'suspect'));
delete from r46_calls;

-- One run: what it answered, the request whose report it asked to be
-- pushed (from the last call), and how many calls there have been.
create or replace function pg_temp.r46_remind()
returns text
language plpgsql
as $fn$
declare
  v_n int;
  v_ref text;
  v_calls int;
begin
  v_n := public.remind_removal_requests();
  select count(*) into v_calls from pg_temp.r46_calls;
  select q.reference into v_ref from public.reports r join public.removal_requests q on q.id = r.removal_request_id
   where r.id = (select (c.body->>'id')::uuid from pg_temp.r46_calls c order by c.seq desc limit 1);
  return v_n || ':' || case when v_n = 0 then 'none' else coalesce(v_ref, 'none') end || ':' || v_calls;
end
$fn$;

create temp table r46_runs (n serial, said text);
insert into r46_runs (said) values (pg_temp.r46_remind());
insert into tests.results (name, expected, actual) values
  ('the first run reminds of the earliest due, and only it', '1:' || (select ref from r46_refs where label = 'other') || ':1',
   (select said from r46_runs where n = 1)),
  ('it is claimable again, and marked reminded', 'to push,true',
   split_part(pg_temp.r46_report((select ref from r46_refs where label = 'other')), '|', 5) || ',' ||
   tests.r46_now(format('select reminded_at = now() from public.reports r join public.removal_requests q on q.id = r.removal_request_id where q.reference = %L', (select ref from r46_refs where label = 'other'))));
insert into r46_runs (said) values (pg_temp.r46_remind());
insert into r46_runs (said) values (pg_temp.r46_remind());
insert into tests.results (name, expected, actual) values
  ('the next run, the next due', '1:' || (select ref from r46_refs where label = 'copyright') || ':2',
   (select said from r46_runs where n = 2)),
  ('then nothing until six hours have passed', '0:none:2',
   (select said from r46_runs where n = 3));
update public.reports set reminded_at = now() - interval '7 hours'
 where removal_request_id = (select id from public.removal_requests where reference = (select ref from r46_refs where label = 'other'));
update public.reports set status = 'resolved'
 where removal_request_id = (select id from public.removal_requests where reference = (select ref from r46_refs where label = 'copyright'));
insert into r46_runs (said) values (pg_temp.r46_remind());
insert into r46_runs (said) values (pg_temp.r46_remind());
insert into tests.results (name, expected, actual) values
  ('six hours on, the first again; a resolved one never', '1:' || (select ref from r46_refs where label = 'other') || ':3,0:none:3',
   (select said from r46_runs where n = 4) || ',' || (select said from r46_runs where n = 5));

-- An intimate request filed quietly is reminded of once it is an hour
-- old, though not due within the day: the first push anyone gets for it.
-- Quiet, from a connection over its hourly limit; marked possibly
-- automated; quiet, but only just filed; and one pushed as it was filed.
insert into public.removal_request_throttle (client_hash, at)
select c, now() from (values (repeat('0', 62) || 'a1'), (repeat('0', 62) || 'a3')) v(c), generate_series(1, 5);
insert into r46_refs values ('quiet intimate', split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
  'description', 'A photograph of me, sent from a busy connection.', 'client', repeat('0', 62) || 'a1')), '|', 2));
insert into r46_refs values ('suspect intimate', split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
  'description', 'A photograph of me, with the hidden field filled in.', 'suspect', true, 'client', repeat('0', 62) || 'a2')), '|', 2));
insert into r46_refs values ('quiet intimate, just filed', split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
  'description', 'A photograph of me, sent from another busy connection.', 'client', repeat('0', 62) || 'a3')), '|', 2));
insert into r46_refs values ('pushed intimate', split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
  'description', 'A photograph of me, sent from a quiet connection.', 'client', repeat('0', 62) || 'a4')), '|', 2));
insert into tests.results (name, expected, actual) values
  ('four intimate requests: three filed quietly, one to push', 'filed quietly,filed quietly,filed quietly,to push',
   split_part(pg_temp.r46_report((select ref from r46_refs where label = 'quiet intimate')), '|', 5) || ',' ||
   split_part(pg_temp.r46_report((select ref from r46_refs where label = 'suspect intimate')), '|', 5) || ',' ||
   split_part(pg_temp.r46_report((select ref from r46_refs where label = 'quiet intimate, just filed')), '|', 5) || ',' ||
   split_part(pg_temp.r46_report((select ref from r46_refs where label = 'pushed intimate')), '|', 5));
-- The push function claims the fourth's push a moment after it is filed.
update public.reports set pushed_at = created_at + interval '2 seconds'
 where removal_request_id = (select id from public.removal_requests where reference = (select ref from r46_refs where label = 'pushed intimate'));
-- An hour on, for all but the one just filed; the one marked possibly
-- automated filed a minute sooner, so due a minute sooner.
update public.reports r
   set created_at = r.created_at - interval '61 minutes', pushed_at = r.pushed_at - interval '61 minutes', remove_by = r.remove_by - interval '61 minutes'
  from public.removal_requests q
 where q.id = r.removal_request_id and q.reference in (select ref from r46_refs where label in ('quiet intimate', 'pushed intimate'));
update public.reports r
   set created_at = r.created_at - interval '62 minutes', pushed_at = r.pushed_at - interval '62 minutes', remove_by = r.remove_by - interval '62 minutes'
  from public.removal_requests q
 where q.id = r.removal_request_id and q.reference = (select ref from r46_refs where label = 'suspect intimate');
delete from r46_calls;
insert into r46_runs (said) values (pg_temp.r46_remind());
insert into r46_runs (said) values (pg_temp.r46_remind());
insert into r46_runs (said) values (pg_temp.r46_remind());
insert into tests.results (name, expected, actual) values
  ('an hour on, the quiet one is reminded of, then the one marked possibly automated, though due sooner',
   '1:' || (select ref from r46_refs where label = 'quiet intimate') || ':1,1:' || (select ref from r46_refs where label = 'suspect intimate') || ':2',
   (select said from r46_runs where n = 6) || ',' || (select said from r46_runs where n = 7)),
  ('then nothing: not one filed quietly under an hour ago, nor one pushed as it was filed', '0:none:2,0',
   (select said from r46_runs where n = 8) || ',' ||
   (select count(*)::text from public.reports r join public.removal_requests q on q.id = r.removal_request_id
     where q.reference in (select ref from r46_refs where label in ('quiet intimate, just filed', 'pushed intimate')) and r.reminded_at is not null));

-- One whose push was never claimed (the push function or the network
-- failed as it was filed) is reminded of once it is an hour old, like one
-- filed quietly: its 48 hours do not wait for the last day.
insert into r46_refs values ('unclaimed intimate', split_part(tests.r46_file(tests.r46_base() || jsonb_build_object(
  'description', 'A photograph of me, whose notice never went out.', 'client', repeat('0', 62) || 'a5')), '|', 2));
insert into tests.results (name, expected, actual) values
  ('an intimate request from a quiet connection is filed to push', 'to push',
   split_part(pg_temp.r46_report((select ref from r46_refs where label = 'unclaimed intimate')), '|', 5));
update public.reports r
   set created_at = r.created_at - interval '61 minutes', remove_by = r.remove_by - interval '61 minutes'
  from public.removal_requests q
 where q.id = r.removal_request_id and q.reference = (select ref from r46_refs where label = 'unclaimed intimate');
delete from r46_calls;
insert into r46_runs (said) values (pg_temp.r46_remind());
insert into r46_runs (said) values (pg_temp.r46_remind());
insert into tests.results (name, expected, actual) values
  ('an hour on, one whose push was never claimed is reminded of too, once',
   '1:' || (select ref from r46_refs where label = 'unclaimed intimate') || ':1,0:none:1',
   (select said from r46_runs where n = 9) || ',' || (select said from r46_runs where n = 10));

-- ---------------------------------------------------------------------------
-- 9. the year's purge
-- ---------------------------------------------------------------------------
update public.removal_requests set received_at = now() - interval '367 days'
 where reference = (select ref from r46_refs where label = 'copyright');
update public.removal_requests set received_at = now() - interval '365 days'
 where reference = (select ref from r46_refs where label = 'other');
create temp table r46_purged as select id from public.reports
 where removal_request_id = (select id from public.removal_requests where reference = (select ref from r46_refs where label = 'copyright'));
insert into public.removal_request_throttle (client_hash, at) values (repeat('9', 64), now() - interval '3 days'), (repeat('9', 64), now() - interval '1 day');
do $purge$ begin perform public.purge_old_removal_records(); end $purge$;
insert into tests.results (name, expected, actual) values
  ('a request received more than 366 days ago is deleted; one of 365 days is kept', '0,1',
   (select count(*)::text from public.removal_requests where reference = (select ref from r46_refs where label = 'copyright')) || ',' ||
   (select count(*)::text from public.removal_requests where reference = (select ref from r46_refs where label = 'other'))),
  ('its report stays, says so, and names no request', 'Removal request ' || (select ref from r46_refs where label = 'copyright') || ' (its record was deleted after a year).|none',
   tests.r46_now('select details || ''|'' || coalesce(removal_request_id::text, ''none'') from public.reports where id in (select id from r46_purged)')),
  ('connection codes older than two days go', '0,1',
   (select count(*)::text from public.removal_request_throttle where client_hash = repeat('9', 64) and at < now() - interval '2 days') || ',' ||
   (select count(*)::text from public.removal_request_throttle where client_hash = repeat('9', 64)));

-- ---------------------------------------------------------------------------
-- 10. the functions, the tables, the columns
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('file_removal_request runs as its owner with an empty search_path, for anyone', 'true,true,true,true',
   (select prosecdef::text || ',' || (proconfig = array['search_path=""'])::text from pg_proc where oid = 'public.file_removal_request(text,text,text,text,text,text,text,text,text,text,boolean,boolean,text,text,boolean)'::regprocedure) || ',' ||
   has_function_privilege('anon', 'public.file_removal_request(text,text,text,text,text,text,text,text,text,text,boolean,boolean,text,text,boolean)', 'execute')::text || ',' ||
   has_function_privilege('authenticated', 'public.file_removal_request(text,text,text,text,text,text,text,text,text,text,boolean,boolean,text,text,boolean)', 'execute')::text),
  ('the reminder, the purge and the clock are nobody''s to call', 'false,false,false,false,false,false',
   has_function_privilege('anon', 'public.remind_removal_requests()', 'execute')::text || ',' ||
   has_function_privilege('authenticated', 'public.remind_removal_requests()', 'execute')::text || ',' ||
   has_function_privilege('anon', 'public.purge_old_removal_records()', 'execute')::text || ',' ||
   has_function_privilege('authenticated', 'public.purge_old_removal_records()', 'execute')::text || ',' ||
   has_function_privilege('anon', 'private.report_takes_the_clock()', 'execute')::text || ',' ||
   has_function_privilege('authenticated', 'private.report_takes_the_clock()', 'execute')::text),
  ('each of the four with an empty search_path, as its owner', '4',
   (select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname, p.proname) in (('public', 'file_removal_request'), ('public', 'remind_removal_requests'),
                                      ('public', 'purge_old_removal_records'), ('private', 'report_takes_the_clock'))
       and p.prosecdef and p.proconfig = array['search_path=""'])),
  ('the new report columns are granted to nobody', '0',
   (select count(*)::text from (values ('anon'), ('authenticated')) r(role), (values ('removal_request_id'), ('remove_by'), ('reminded_at')) c(col)
     where has_column_privilege(r.role, 'public.reports', c.col, 'insert') or has_column_privilege(r.role, 'public.reports', c.col, 'update'))),
  ('row-level security on both tables; removal_requests one policy, the throttle none', 'true,true,removal_requests: admins read:SELECT:PERMISSIVE,0',
   (select relrowsecurity::text from pg_class where oid = 'public.removal_requests'::regclass) || ',' ||
   (select relrowsecurity::text from pg_class where oid = 'public.removal_request_throttle'::regclass) || ',' ||
   (select string_agg(policyname || ':' || cmd || ':' || permissive, ',') from pg_policies where schemaname = 'public' and tablename = 'removal_requests') || ',' ||
   (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'removal_request_throttle')),
  ('the reports check allows a removal, and one restrictive insert policy keeps it the form''s', 'true,RESTRICTIVE:INSERT:{public}',
   (select (pg_get_constraintdef(oid) like '%removal%')::text from pg_constraint where conrelid = 'public.reports'::regclass and conname = 'reports_target_type_check') || ',' ||
   (select permissive || ':' || cmd || ':' || roles::text from pg_policies where tablename = 'reports' and policyname = 'reports: removals only from the form')),
  ('one target-type check, one clock trigger', '1,1',
   (select count(*)::text from pg_constraint where conrelid = 'public.reports'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%target_type%') || ',' ||
   (select count(*)::text from pg_trigger where tgrelid = 'public.reports'::regclass and tgname = 'reports_take_the_clock'));

-- ---------------------------------------------------------------------------
-- 11. again over itself, its rollbacks, and once more
-- ---------------------------------------------------------------------------
\o /dev/null
\ir ../migrations/0046_removal_requests_reach_the_admins.sql
\o
insert into tests.results (name, expected, actual) values
  ('applied again over itself: one check, one trigger, the same two policies, every request kept', '1,1,2,true',
   (select count(*)::text from pg_constraint where conrelid = 'public.reports'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%target_type%') || ',' ||
   (select count(*)::text from pg_trigger where tgrelid = 'public.reports'::regclass and tgname = 'reports_take_the_clock') || ',' ||
   (select count(*)::text from pg_policies where policyname in ('removal_requests: admins read', 'reports: removals only from the form')) || ',' ||
   ((select count(*) from public.removal_requests) > 0)::text);

-- The header's functional rollback, as written there.
\o /dev/null
select cron.unschedule(jobid) from cron.job where jobname = 'vintage-removal-reminders';
\o
drop function if exists public.file_removal_request(text, text, text, text, text, text, text, text, text, text, boolean, boolean, text, text, boolean);
drop function if exists public.remind_removal_requests();
drop trigger if exists reports_take_the_clock on public.reports;
drop function if exists private.report_takes_the_clock();
drop policy if exists "reports: removals only from the form" on public.reports;
insert into tests.results (name, expected, actual) values
  ('after the functional rollback the website finds no function, and every record is kept', 'ERROR:42883,true',
   split_part(tests.r46_file(tests.r46_base()), ':', 1) || ':' || split_part(tests.r46_file(tests.r46_base()), ':', 2) || ',' ||
   ((select count(*) from public.removal_requests) > 0)::text),
  ('the reminder''s job is gone; the year''s purge and its job stay, so the records still go on time', '0,1,true',
   (select count(*)::text from cron.job where jobname = 'vintage-removal-reminders') || ',' ||
   (select count(*)::text from cron.job where jobname = 'vintage-removal-purge') || ',' ||
   (to_regprocedure('public.purge_old_removal_records()') is not null)::text);

-- Run again, the header's form has nothing to do; pg_cron's by name would fail.
create temp table r46_again (n serial, said text);
do $again$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'vintage-removal-reminders';
  insert into r46_again (said) values ('again: nothing to do');
  begin
    perform cron.unschedule('vintage-removal-reminders');
    insert into r46_again (said) values ('by name: no error');
  exception when others then
    insert into r46_again (said) values ('by name: refused');
  end;
end
$again$;
drop function if exists public.file_removal_request(text, text, text, text, text, text, text, text, text, text, boolean, boolean, text, text, boolean);
drop function if exists public.remind_removal_requests();
drop trigger if exists reports_take_the_clock on public.reports;
drop function if exists private.report_takes_the_clock();
drop policy if exists "reports: removals only from the form" on public.reports;
insert into tests.results (name, expected, actual) values
  ('the functional rollback runs again without an error', 'again: nothing to do,by name: refused',
   (select string_agg(said, ',' order by n) from r46_again));

-- The header's full rollback, while an app from 1.2 is in use: the records
-- only. 1.2's Reports still reads every report, with its request.
\o /dev/null
delete from public.reports where target_type = 'removal';
update public.reports set remove_by = null, reminded_at = null where remove_by is not null or reminded_at is not null;
delete from public.removal_requests;
delete from public.removal_request_throttle;
delete from public.app_settings where key = 'removal_request_key';
\o
insert into tests.results (name, expected, actual) values
  ('the full rollback deletes every request, its report, the codes and the key, and no clock is left', '0,0,0,0,0',
   (select count(*)::text from public.reports where target_type = 'removal') || ',' ||
   (select count(*)::text from public.removal_requests) || ',' ||
   (select count(*)::text from public.removal_request_throttle) || ',' ||
   (select count(*)::text from public.app_settings where key = 'removal_request_key') || ',' ||
   (select count(*)::text from public.reports where remove_by is not null or reminded_at is not null)),
  ('and keeps what 1.2''s Reports reads: the three columns, the table, the check', '3,true,true',
   (select count(*)::text from information_schema.columns where table_schema = 'public' and table_name = 'reports'
     and column_name in ('removal_request_id', 'remove_by', 'reminded_at')) || ',' ||
   (to_regclass('public.removal_requests') is not null)::text || ',' ||
   (select (pg_get_constraintdef(oid) like '%removal%')::text from pg_constraint where conrelid = 'public.reports'::regclass and conname = 'reports_target_type_check')),
  ('so an admin still reads the reports with their requests and deadlines, as 1.2 asks for them', 'OK:',
   left(tests.r46_as(:'admin', 'select r.id, q.reference, q.kind, r.remove_by from public.reports r left join public.removal_requests q on q.id = r.removal_request_id where r.remove_by is null order by r.remove_by nulls last'), 3));

-- The file again, and the website's key again (16).
\o /dev/null
\ir ../migrations/0046_removal_requests_reach_the_admins.sql
\o
insert into public.app_settings (key, value, updated_at)
values ('removal_request_key', jsonb_build_object('sha256', encode(sha256(convert_to('test-key-0046', 'UTF8')), 'hex')), now())
on conflict (key) do update set value = excluded.value, updated_at = now();
insert into tests.results (name, expected, actual) values
  ('and the file puts it back, both jobs with it', 'received,1,1',
   split_part(tests.r46_file(tests.r46_base() || jsonb_build_object('kind', 'other', 'description', 'Filed after the way back and forward again.')), '|', 1) || ',' ||
   (select count(*)::text from cron.job where jobname = 'vintage-removal-reminders') || ',' ||
   (select count(*)::text from cron.job where jobname = 'vintage-removal-purge'));

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, r46_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, r46_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0046 removal request checks FAILED', v_failed;
  end if;
  raise notice '0046 removal request checks passed';
end
$verdict$;

rollback;
