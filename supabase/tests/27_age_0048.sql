-- 0048 (supabase/migrations/0048_age_confirmed.sql): a member's word that
-- they are 18 or over, recorded.
--
-- An applicant confirms on Apply; a member confirms too (as an invitee
-- would on the invitation card); a bad place is refused; a signed-out
-- caller is refused; nobody reads the table. The file is applied once at
-- the start, again over itself, and a third time after its rollback.
-- Runs in one transaction and rolls back.

begin;

create temp table a48_start as select coalesce(max(seq), 0) as seq from tests.results;

\o /dev/null
\ir ../migrations/0048_age_confirmed.sql
\o

-- A statement as a member (null: a signed-out visitor; the empty uuid: a
-- request with the member's role but no member): OK and how many rows,
-- NO PRIVILEGE, or the error's code and words.
create or replace function tests.a48_as(p_uid uuid, p_sql text)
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
  elsif p_uid = '00000000-0000-0000-0000-000000000000' then
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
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
      v := case when sqlerrm like 'permission denied%' then 'NO PRIVILEGE' else 'ERROR:' || sqlstate || ':' || sqlerrm end;
    when others then v := 'ERROR:' || sqlstate || ':' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

-- What is stored, read as the owner when it is asked (a function, so it
-- sees what the statement it is asked in has done so far).
create or replace function tests.a48_now(p_sql text)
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

\set amy '0a480000-0000-4000-8000-0000000000a1'
\set bob '0a480000-0000-4000-8000-0000000000a2'
\set admin '11111111-1111-1111-1111-111111111111'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'amy', 'amy@age48.test', '{"username":"a48.amy"}'),
  (:'bob', 'bob@age48.test', '{"username":"a48.bob"}');
update public.profiles set status = 'approved', approved_at = now() where id = :'bob';

insert into tests.results (name, expected, actual) values
  ('an applicant confirms on Apply', 'OK:1', tests.a48_as(:'amy', 'select public.attest_adult(''apply'')')),
  ('one row: hers, from Apply, now', 'apply,true',
   tests.a48_now(format('select via || '','' || (attested_at = now())::text from public.age_attestations where user_id = %L', :'amy')));
update public.age_attestations set attested_at = attested_at - interval '1 day' where user_id = :'amy';
insert into tests.results (name, expected, actual) values
  ('a second confirmation, from elsewhere, is taken without complaint', 'OK:1', tests.a48_as(:'amy', 'select public.attest_adult(''waiting_room'')')),
  ('and changes nothing: the first stands', '1,apply,true',
   tests.a48_now(format('select count(*) from public.age_attestations where user_id = %L', :'amy')) || ',' ||
   tests.a48_now(format('select via || '','' || (attested_at < now())::text from public.age_attestations where user_id = %L', :'amy'))),
  ('a member confirms on the invitation card', 'OK:1,invite',
   tests.a48_as(:'bob', 'select public.attest_adult(''invite'')') || ',' ||
   tests.a48_now(format('select via from public.age_attestations where user_id = %L', :'bob'))),
  ('a place that is none of the three is refused', 'ERROR:22023:invalid:via',
   tests.a48_as(:'bob', 'select public.attest_adult(''network'')')),
  ('and none at all', 'ERROR:22023:invalid:via',
   tests.a48_as(:'bob', 'select public.attest_adult(null)')),
  ('a signed-out visitor may not call it', 'NO PRIVILEGE',
   tests.a48_as(null, 'select public.attest_adult(''apply'')')),
  ('a request with no member in it is refused as signed out', 'ERROR:42501:Not signed in',
   tests.a48_as('00000000-0000-0000-0000-000000000000', 'select public.attest_adult(''apply'')')),
  ('nobody reads the table: a member, an admin, a visitor', 'NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE',
   tests.a48_as(:'amy', 'select * from public.age_attestations') || ',' ||
   tests.a48_as(:'admin', 'select * from public.age_attestations') || ',' ||
   tests.a48_as(null, 'select * from public.age_attestations')),
  ('nor writes it but through the function', 'NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE',
   tests.a48_as(:'amy', format('insert into public.age_attestations (user_id, via) values (%L, ''apply'')', :'bob')) || ',' ||
   tests.a48_as(:'amy', 'update public.age_attestations set via = ''invite''') || ',' ||
   tests.a48_as(:'amy', 'delete from public.age_attestations')),
  ('row-level security on, no policies', 'true,0',
   (select relrowsecurity::text from pg_class where oid = 'public.age_attestations'::regclass) || ',' ||
   (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'age_attestations')),
  ('the function runs as its owner with an empty search_path; members may run it, visitors not', 'true,true,true,false',
   (select prosecdef::text || ',' || (proconfig = array['search_path=""'])::text from pg_proc where oid = 'public.attest_adult(text)'::regprocedure) || ',' ||
   has_function_privilege('authenticated', 'public.attest_adult(text)', 'execute')::text || ',' ||
   has_function_privilege('anon', 'public.attest_adult(text)', 'execute')::text),
  ('a row goes with its account', 'cascade',
   (select case confdeltype when 'c' then 'cascade' else confdeltype::text end from pg_constraint
     where conrelid = 'public.age_attestations'::regclass and contype = 'f'));

-- Again over itself, its rollback, and once more.
\o /dev/null
\ir ../migrations/0048_age_confirmed.sql
\o
insert into tests.results (name, expected, actual) values
  ('applied again over itself: the rows kept', '2',
   (select count(*)::text from public.age_attestations where user_id in (:'amy', :'bob')));
drop function if exists public.attest_adult(text);
insert into tests.results (name, expected, actual) values
  ('after its rollback the app finds no function, and the record stays', 'ERROR:42883,2',
   split_part(tests.a48_as(:'bob', 'select public.attest_adult(''invite'')'), ':', 1) || ':' ||
   split_part(tests.a48_as(:'bob', 'select public.attest_adult(''invite'')'), ':', 2) || ',' ||
   (select count(*)::text from public.age_attestations where user_id in (:'amy', :'bob')));
\o /dev/null
\ir ../migrations/0048_age_confirmed.sql
\o
insert into tests.results (name, expected, actual) values
  ('and the file puts it back', 'OK:1', tests.a48_as(:'bob', 'select public.attest_adult(''invite'')'));

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, a48_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, a48_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0048 age checks FAILED', v_failed;
  end if;
  raise notice '0048 age checks passed';
end
$verdict$;

rollback;
