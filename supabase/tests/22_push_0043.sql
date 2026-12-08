-- 0043 (supabase/migrations/0043_push_without_the_legacy_key.sql): the
-- database asks the push function with the push hook's secret and no key.
--
-- What the database sends is read from net.http_post (pg_net's, or the
-- harness's stand-in), replaced here, for this transaction only, by one
-- that writes it down. The hook is written as 0017's instructions write
-- it, with the anon key in it, to show the key is no longer sent; then
-- without a key, without an address, without a secret and not at all.
-- Then a net.http_post that fails, which must not fail the caller. Then
-- the file is applied again over itself, its way back (0040's push_event)
-- is tried, and the file is applied once more. Runs in one transaction and
-- rolls back.

begin;

create temp table p43_start as select coalesce(max(seq), 0) as seq from tests.results;

create temp table p43_calls (seq serial, url text, headers jsonb, body jsonb);
create or replace function net.http_post(
  url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds integer default 5000)
returns bigint
language plpgsql
as $fn$
begin
  insert into pg_temp.p43_calls (url, headers, body) values (url, headers, body);
  return 1;
end
$fn$;

-- The last call: its headers' names, the secret or not, its address and body.
create or replace function pg_temp.p43_last()
returns text
language sql
as $fn$
  select coalesce((
    select (select string_agg(k, ',' order by k) from jsonb_object_keys(c.headers) k) || '|' ||
           case when c.headers->>'x-push-secret' = (select value->>'secret' from public.app_settings where key = 'push_hook')
                then 'the hook''s secret' else coalesce(c.headers->>'x-push-secret', 'no secret') end || '|' ||
           coalesce(c.headers->>'Authorization', 'no Authorization') || '|' ||
           (c.headers->>'Content-Type') || '|' || c.url || '|' || c.body::text
      from pg_temp.p43_calls c order by c.seq desc limit 1), 'no call')
$fn$;

-- The hook as 0017's instructions write it; 0040's trigger gives it a secret.
insert into public.app_settings (key, value) values
  ('push_hook', '{"url": "https://example.test/functions/v1/push", "key": "anon-key"}')
on conflict (key) do update set value = excluded.value;

-- ---------------------------------------------------------------------------
-- 1. the secret, and no key
-- ---------------------------------------------------------------------------
delete from p43_calls;
\o /dev/null
select public.push_event('memories', null);
\o
insert into tests.results (name, expected, actual) values
  ('the hook has its secret (0040)', 'true',
   (select ((value->>'secret') ~ '^[0-9a-f]{64}$')::text from public.app_settings where key = 'push_hook')),
  ('push_event sends the secret and no key, to the same address, with the same body',
   'Content-Type,x-push-secret|the hook''s secret|no Authorization|application/json|https://example.test/functions/v1/push|{"id": null, "kind": "memories"}',
   pg_temp.p43_last());

-- An event with an id, as the triggers send it.
delete from p43_calls;
\o /dev/null
select public.push_event('activity', '0a430000-0000-4000-8000-000000000001');
\o
insert into tests.results (name, expected, actual) values
  ('an activity is asked for the same way, with its id',
   'Content-Type,x-push-secret|the hook''s secret|no Authorization|application/json|https://example.test/functions/v1/push|{"id": "0a430000-0000-4000-8000-000000000001", "kind": "activity"}',
   pg_temp.p43_last());

-- ---------------------------------------------------------------------------
-- 2. the hook without a key, without an address, without a secret
-- ---------------------------------------------------------------------------
update public.app_settings set value = value - 'key' where key = 'push_hook';
delete from p43_calls;
\o /dev/null
select public.push_event('memories', null);
\o
insert into tests.results (name, expected, actual) values
  ('a hook with no key at all asks the same', 'Content-Type,x-push-secret|the hook''s secret|no Authorization|1',
   (select split_part(pg_temp.p43_last(), '|', 1) || '|' || split_part(pg_temp.p43_last(), '|', 2) || '|' ||
           split_part(pg_temp.p43_last(), '|', 3) || '|' || count(*) from p43_calls));

update public.app_settings set value = value || '{"url": ""}' where key = 'push_hook';
delete from p43_calls;
\o /dev/null
select public.push_event('memories', null);
\o
update public.app_settings set value = value - 'url' where key = 'push_hook';
\o /dev/null
select public.push_event('memories', null);
\o
insert into tests.results (name, expected, actual) values
  ('a hook with an empty address, or none, asks nothing', '0', (select count(*)::text from p43_calls));
update public.app_settings set value = value || '{"url": "https://example.test/functions/v1/push"}' where key = 'push_hook';

-- No secret at all (the trigger that gives it one off, as before 0040).
alter table public.app_settings disable trigger app_settings_push_hook_secret;
update public.app_settings set value = value - 'secret' where key = 'push_hook';
delete from p43_calls;
\o /dev/null
select public.push_event('memories', null);
\o
update public.app_settings set value = value || '{"secret": ""}' where key = 'push_hook';
\o /dev/null
select public.push_event('memories', null);
\o
alter table public.app_settings enable trigger app_settings_push_hook_secret;
insert into tests.results (name, expected, actual) values
  ('without a secret, or with an empty one, nothing is asked: the function would admit nothing', '0',
   (select count(*)::text from p43_calls));

-- No hook at all.
delete from public.app_settings where key = 'push_hook';
delete from p43_calls;
\o /dev/null
select public.push_event('memories', null);
\o
insert into tests.results (name, expected, actual) values
  ('with no hook, nothing is asked, as before', '0', (select count(*)::text from p43_calls));

-- Made afresh, the hook gets a secret again, and is asked with it.
insert into public.app_settings (key, value) values
  ('push_hook', '{"url": "https://example.test/functions/v1/push"}');
delete from p43_calls;
\o /dev/null
select public.push_event('post', '0a430000-0000-4000-8000-000000000002');
\o
insert into tests.results (name, expected, actual) values
  ('a hook made afresh, with only its address, is asked with its new secret', 'Content-Type,x-push-secret|the hook''s secret',
   split_part(pg_temp.p43_last(), '|', 1) || '|' || split_part(pg_temp.p43_last(), '|', 2));

-- ---------------------------------------------------------------------------
-- 3. a call that cannot be made is never the caller's failure
-- ---------------------------------------------------------------------------
create or replace function net.http_post(
  url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds integer default 5000)
returns bigint
language plpgsql
as $fn$
begin
  raise exception 'pg_net is down';
end
$fn$;

create temp table p43_failed (outcome text);
-- Its warning is expected here; kept off the harness's output.
set client_min_messages = error;
do $do$
begin
  perform public.push_event('memories', null);
  insert into pg_temp.p43_failed values ('returned');
exception when others then
  insert into pg_temp.p43_failed values ('raised: ' || sqlerrm);
end
$do$;
reset client_min_messages;
insert into tests.results (name, expected, actual) values
  ('when pg_net fails, push_event still returns', 'returned', (select string_agg(outcome, ',') from p43_failed)),
  ('and says so in the log, as a warning', 'true',
   (pg_get_functiondef('public.push_event(text, uuid)'::regprocedure) ~
      'exception when others then.*raise warning ''push_event\(%, %\) could not ask the push function: %'', p_kind, p_id, sqlerrm;')::text);

-- The recorder back.
create or replace function net.http_post(
  url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds integer default 5000)
returns bigint
language plpgsql
as $fn$
begin
  insert into pg_temp.p43_calls (url, headers, body) values (url, headers, body);
  return 1;
end
$fn$;

-- ---------------------------------------------------------------------------
-- 4. who may call it
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('push_event: run as its owner, with the search path it had, nobody''s to call', 'true|{"search_path=public, extensions"}|false|false|false',
   (select p.prosecdef::text || '|' || p.proconfig::text from pg_proc p where p.oid = 'public.push_event(text, uuid)'::regprocedure) || '|' ||
   has_function_privilege('anon', 'public.push_event(text, uuid)', 'execute')::text || '|' ||
   has_function_privilege('authenticated', 'public.push_event(text, uuid)', 'execute')::text || '|' ||
   has_function_privilege('public', 'public.push_event(text, uuid)', 'execute')::text);

-- ---------------------------------------------------------------------------
-- 5. the file run again, its way back, and the file once more
-- ---------------------------------------------------------------------------
update public.app_settings set value = value || '{"key": "anon-key"}' where key = 'push_hook';
\o /dev/null
\ir ../migrations/0043_push_without_the_legacy_key.sql
\ir ../migrations/0043_push_without_the_legacy_key.sql
\o
delete from p43_calls;
\o /dev/null
select public.push_event('memories', null);
\o
insert into tests.results (name, expected, actual) values
  ('run twice, it asks as the first time', 'Content-Type,x-push-secret|the hook''s secret|no Authorization',
   split_part(pg_temp.p43_last(), '|', 1) || '|' || split_part(pg_temp.p43_last(), '|', 2) || '|' || split_part(pg_temp.p43_last(), '|', 3));

-- The way back: 0040's push_event (the whole of 0040, which is safe to run again).
\o /dev/null
\ir ../migrations/0040_blocks_messages_and_files.sql
\o
delete from p43_calls;
\o /dev/null
select public.push_event('memories', null);
\o
insert into tests.results (name, expected, actual) values
  ('the way back sends the key again, beside the secret', 'Authorization,Content-Type,x-push-secret|the hook''s secret|Bearer anon-key',
   split_part(pg_temp.p43_last(), '|', 1) || '|' || split_part(pg_temp.p43_last(), '|', 2) || '|' || split_part(pg_temp.p43_last(), '|', 3));

\o /dev/null
\ir ../migrations/0043_push_without_the_legacy_key.sql
\o
delete from p43_calls;
\o /dev/null
select public.push_event('memories', null);
\o
insert into tests.results (name, expected, actual) values
  ('and the file once more takes the key out again', 'Content-Type,x-push-secret|the hook''s secret|no Authorization',
   split_part(pg_temp.p43_last(), '|', 1) || '|' || split_part(pg_temp.p43_last(), '|', 2) || '|' || split_part(pg_temp.p43_last(), '|', 3)),
  ('and nobody may call it still', 'false|false',
   has_function_privilege('anon', 'public.push_event(text, uuid)', 'execute')::text || '|' ||
   has_function_privilege('authenticated', 'public.push_event(text, uuid)', 'execute')::text);

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, p43_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, p43_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0043 push checks FAILED', v_failed;
  end if;
  raise notice '0043 push checks passed';
end
$verdict$;

rollback;
