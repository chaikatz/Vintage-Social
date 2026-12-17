-- 0044 (supabase/migrations/0044_invitations_make_a_pair.sql): an
-- invitation makes a pair.
--
-- Asked as the members it is about, through redeem_invite_link as the app
-- calls it (src/api/membership.ts). Ivy is public and invites Nat; Pia is
-- private and invites Pam; Bo has blocked Nel and invites her; Dee is
-- blocked by Ned and invites him; Cy has no invitations left. The file is
-- applied once at the start, again after the first joins (the same
-- answers for a second round of joiners), and a third time at the end,
-- where the function, its grants and the three functions 0039 made are
-- what they were. Runs in one transaction and rolls back.

begin;

create temp table i44_start as select coalesce(max(seq), 0) as seq from tests.results;
create temp table i44_seq as select last_value, is_called from public.member_no_seq;

-- What a caller is answered (null: a signed-out visitor): the first column
-- of the first row, '-' for nothing, or the error's own words.
create or replace function tests.i44_val(p_uid uuid, p_sql text)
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
    v := coalesce(nullif(v, ''), '-');
  exception
    when insufficient_privilege then v := 'DENIED';
    when others then v := 'ERROR:' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

-- What is stored, as the owner: every value, in order, joined by commas.
create or replace function tests.i44_now(p_sql text)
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

-- The prosrc of the three invitation functions 0044 must not touch.
create temp table i44_untouched as
  select p.proname, md5(p.prosrc) as src
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('join_with_invite', 'redeem_invite', 'create_invite');

\o /dev/null
\ir ../migrations/0044_invitations_make_a_pair.sql
\o

\set ivy  '0a440000-0000-4000-8000-0000000000a1'
\set pia  '0a440000-0000-4000-8000-0000000000a2'
\set bo   '0a440000-0000-4000-8000-0000000000a3'
\set dee  '0a440000-0000-4000-8000-0000000000a4'
\set cy   '0a440000-0000-4000-8000-0000000000a5'
\set nat  '0a440000-0000-4000-8000-0000000000b1'
\set pam  '0a440000-0000-4000-8000-0000000000b2'
\set nel  '0a440000-0000-4000-8000-0000000000b3'
\set ned  '0a440000-0000-4000-8000-0000000000b4'
\set sid  '0a440000-0000-4000-8000-0000000000b5'
\set ola  '0a440000-0000-4000-8000-0000000000b6'
\set pru  '0a440000-0000-4000-8000-0000000000b7'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'ivy', 'ivy@pair44.test', '{"username":"i44.ivy"}'),
  (:'pia', 'pia@pair44.test', '{"username":"i44.pia"}'),
  (:'bo',  'bo@pair44.test',  '{"username":"i44.bo"}'),
  (:'dee', 'dee@pair44.test', '{"username":"i44.dee"}'),
  (:'cy',  'cy@pair44.test',  '{"username":"i44.cy"}'),
  (:'nat', 'nat@pair44.test', '{"username":"i44.nat"}'),
  (:'pam', 'pam@pair44.test', '{"username":"i44.pam"}'),
  (:'nel', 'nel@pair44.test', '{"username":"i44.nel"}'),
  (:'ned', 'ned@pair44.test', '{"username":"i44.ned"}'),
  (:'sid', 'sid@pair44.test', '{"username":"i44.sid"}'),
  (:'ola', 'ola@pair44.test', '{"username":"i44.ola"}'),
  (:'pru', 'pru@pair44.test', '{"username":"i44.pru"}');
update public.profiles set status = 'approved', approved_at = now() - interval '30 days', invite_quota = 5
 where id in (:'ivy', :'pia', :'bo', :'dee', :'cy');
update public.profiles set invite_quota = 0 where id = :'cy';
update public.profiles set is_private = true where id = :'pia';
update public.profiles set status = 'suspended' where id = :'sid';
insert into public.invite_links (owner_id, slug) values
  (:'ivy', 'i44-ivy'), (:'pia', 'i44-pia'), (:'bo', 'i44-bo'), (:'dee', 'i44-dee'), (:'cy', 'i44-cy');
insert into public.blocks (blocker_id, blocked_id) values (:'bo', :'nel'), (:'ned', :'dee');

-- A pair's follows, each way, as follower>followee:status.
create or replace function pg_temp.i44_follows(a uuid, b uuid)
returns text
language sql
as $fn$
  select tests.i44_now(format(
    'select replace(fr.username, ''i44.'', '''') || ''>'' || replace(fe.username, ''i44.'', '''') || '':'' || f.status
       from public.follows f join public.profiles fr on fr.id = f.follower_id join public.profiles fe on fe.id = f.followee_id
      where (f.follower_id = %L and f.followee_id = %L) or (f.follower_id = %L and f.followee_id = %L)
      order by 1', a, b, b, a))
$fn$;

-- A member's Activity from one actor (or from nobody): type|message|claimed or not.
create or replace function pg_temp.i44_notices(p_to uuid, p_from uuid)
returns text
language sql
as $fn$
  select tests.i44_now(format(
    'select type || ''|'' || coalesce(message, ''-'') || ''|'' || case when pushed_at is null then ''to push'' else ''claimed'' end
       from public.activity where recipient_id = %L and actor_id is not distinct from %L
      order by type, message', p_to, p_from))
$fn$;

-- ---------------------------------------------------------------------------
-- 1. a public inviter: both follows accepted, the follow notices give way
-- ---------------------------------------------------------------------------
create temp table i44_counts as
  select id, follower_count, following_count from public.profiles where id in (:'ivy', :'pia');

insert into tests.results (name, expected, actual) values
  ('Nat takes up Ivy''s invitation', 'joined',
   tests.i44_val(:'nat', 'select public.redeem_invite_link(''i44-ivy'')')),
  ('Nat is a member, invited by Ivy, with a number', 'approved,true,true',
   tests.i44_now(format('select status || '','' || (invited_by = %L)::text || '','' || (member_no is not null)::text from public.profiles where id = %L', :'ivy', :'nat'))),
  ('they follow each other, both accepted', 'ivy>nat:accepted,nat>ivy:accepted',
   pg_temp.i44_follows(:'ivy', :'nat')),
  ('the counts moved: Ivy has a follower and follows one more; Nat the same', '1,1,1,1',
   tests.i44_now(format('select (p.follower_count - c.follower_count) || '','' || (p.following_count - c.following_count) from public.profiles p join i44_counts c on c.id = p.id where p.id = %L', :'ivy'))
   || ',' || tests.i44_now(format('select follower_count || '','' || following_count from public.profiles where id = %L', :'nat'))),
  ('no "is following you" notice either way', '0',
   tests.i44_now(format('select count(*) from public.activity where type = ''follow'' and ((recipient_id = %L and actor_id = %L) or (recipient_id = %L and actor_id = %L))', :'ivy', :'nat', :'nat', :'ivy'))),
  ('Nat''s welcome names Ivy', 'true',
   tests.i44_now(format('select message ~ ''^Welcome to VINTAGE\. You are (founding )?member no\. [0-9]{5}\. You and i44\.ivy follow each other\.$'' from public.activity where recipient_id = %L and actor_id is null and type = ''moderation'' and message like ''Welcome to VINTAGE%%''', :'nat'))),
  ('Ivy''s note names Nat, from Nat, to be pushed', 'moderation|i44.nat joined VINTAGE on your invitation. You follow each other now.|to push',
   pg_temp.i44_notices(:'ivy', :'nat'));

-- ---------------------------------------------------------------------------
-- 2. a private inviter: a request, filed already claimed; one push
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('Pam takes up Pia''s invitation', 'joined',
   tests.i44_val(:'pam', 'select public.redeem_invite_link(''i44-pia'')')),
  ('Pam''s follow of private Pia is a request; Pia''s of Pam is accepted', 'pam>pia:pending,pia>pam:accepted',
   pg_temp.i44_follows(:'pia', :'pam')),
  ('Pia''s Activity holds the request, already claimed, and the named note, to be pushed',
   'follow_request|-|claimed,moderation|i44.pam joined VINTAGE on your invitation and asked to follow you.|to push',
   pg_temp.i44_notices(:'pia', :'pam')),
  ('Pia''s counts: one more followed, no follower until she accepts', '0,1',
   tests.i44_now(format('select (p.follower_count - c.follower_count) || '','' || (p.following_count - c.following_count) from public.profiles p join i44_counts c on c.id = p.id where p.id = %L', :'pia'))),
  ('Pam''s welcome does not say they follow each other', 'false',
   tests.i44_now(format('select message like ''%%follow each other%%'' from public.activity where recipient_id = %L and actor_id is null and type = ''moderation'' and message like ''Welcome to VINTAGE%%''', :'pam'))),
  ('Pam is told Pia follows her, as any follow is told', 'follow|-|to push',
   pg_temp.i44_notices(:'pam', :'pia')),
  ('Pia accepts the request as any other (followee accepts, 0038)', 'OK',
   case when tests.i44_val(:'pia', format('with u as (update public.follows set status = ''accepted'' where follower_id = %L and followee_id = %L returning 1) select count(*)::text from u', :'pam', :'pia')) = '1' then 'OK' else 'NO' end),
  ('and its request leaves her Activity', 'moderation|i44.pam joined VINTAGE on your invitation and asked to follow you.|to push',
   pg_temp.i44_notices(:'pia', :'pam'));

-- ---------------------------------------------------------------------------
-- 3. across a block, either way: no follows, and the note names nobody
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('Nel, whom Bo blocked, takes up Bo''s invitation', 'joined',
   tests.i44_val(:'nel', 'select public.redeem_invite_link(''i44-bo'')')),
  ('no follows between them', '-', pg_temp.i44_follows(:'bo', :'nel')),
  ('Bo''s note names nobody and has no actor', 'moderation|Someone joined VINTAGE on your invitation.|to push',
   pg_temp.i44_notices(:'bo', null)),
  ('nor anything from Nel in Bo''s Activity', '-', pg_temp.i44_notices(:'bo', :'nel')),
  ('Ned, who blocked Dee, takes up Dee''s invitation', 'joined',
   tests.i44_val(:'ned', 'select public.redeem_invite_link(''i44-dee'')')),
  ('no follows between them', '-', pg_temp.i44_follows(:'dee', :'ned')),
  ('Dee''s note names nobody and has no actor', 'moderation|Someone joined VINTAGE on your invitation.|to push',
   pg_temp.i44_notices(:'dee', null)),
  ('Ned''s welcome does not name Dee', 'false',
   tests.i44_now(format('select message like ''%%i44.dee%%'' from public.activity where recipient_id = %L and actor_id is null and type = ''moderation'' and message like ''Welcome to VINTAGE%%''', :'ned')));

-- ---------------------------------------------------------------------------
-- 4. every other answer, as before
-- ---------------------------------------------------------------------------
insert into public.invite_links (owner_id, slug) values (:'ola', 'i44-ola');
insert into tests.results (name, expected, actual) values
  ('a spent allowance: closed, and Ola is still an applicant', 'closed,applied,-',
   tests.i44_val(:'ola', 'select public.redeem_invite_link(''i44-cy'')') || ',' ||
   tests.i44_now(format('select status from public.profiles where id = %L', :'ola')) || ',' ||
   pg_temp.i44_follows(:'cy', :'ola')),
  -- A link held by someone not yet a member (a member is already_member first).
  ('one''s own link: own', 'own',
   tests.i44_val(:'ola', 'select public.redeem_invite_link(''i44-ola'')')),
  ('no such link: unknown', 'unknown',
   tests.i44_val(:'ola', 'select public.redeem_invite_link(''i44-nobody'')')),
  ('a member already: already_member, and nothing filed', 'already_member,ivy>nat:accepted,nat>ivy:accepted',
   tests.i44_val(:'nat', 'select public.redeem_invite_link(''i44-pia'')') || ',' || pg_temp.i44_follows(:'ivy', :'nat')),
  ('a suspended account is refused in the same words', 'ERROR:This account is suspended',
   tests.i44_val(:'sid', 'select public.redeem_invite_link(''i44-ivy'')')),
  ('and nothing is filed for it', '-', pg_temp.i44_follows(:'ivy', :'sid')),
  ('a signed-out visitor may not call it', 'DENIED',
   tests.i44_val(null, 'select public.redeem_invite_link(''i44-ivy'')'));

-- ---------------------------------------------------------------------------
-- 5. again over itself: a second round answers the same
-- ---------------------------------------------------------------------------
\o /dev/null
\ir ../migrations/0044_invitations_make_a_pair.sql
\o
insert into tests.results (name, expected, actual) values
  ('applied again, Pru takes up Ivy''s invitation and they follow each other', 'joined,ivy>pru:accepted,pru>ivy:accepted',
   tests.i44_val(:'pru', 'select public.redeem_invite_link(''i44-ivy'')') || ',' || pg_temp.i44_follows(:'ivy', :'pru')),
  ('Ivy''s note names Pru', 'moderation|i44.pru joined VINTAGE on your invitation. You follow each other now.|to push',
   pg_temp.i44_notices(:'ivy', :'pru'));
delete from public.invite_links where owner_id = :'ola';
-- Cy is given room, as an admin would (admin_set_invite_quota), then Ola asks again.
update public.profiles set invite_quota = 1 where id = :'cy';
insert into tests.results (name, expected, actual) values
  ('Ola, given room on Cy''s link, joins and they follow each other', 'joined,cy>ola:accepted,ola>cy:accepted',
   tests.i44_val(:'ola', 'select public.redeem_invite_link(''i44-cy'')') || ',' || pg_temp.i44_follows(:'cy', :'ola'));

-- ---------------------------------------------------------------------------
-- 6. a third time: the function as a function, and what it left alone
-- ---------------------------------------------------------------------------
create temp table i44_src as
  select md5(prosrc) as src from pg_proc where oid = 'public.redeem_invite_link(text)'::regprocedure;
\o /dev/null
\ir ../migrations/0044_invitations_make_a_pair.sql
\o
insert into tests.results (name, expected, actual) values
  ('the same function after a third apply', 'true',
   ((select md5(prosrc) from pg_proc where oid = 'public.redeem_invite_link(text)'::regprocedure) = (select src from i44_src))::text),
  ('the same signature, run as its owner, search_path as 0016 set it', 'text,true,{search_path=public}',
   (select format_type(prorettype, null) || ',' || prosecdef::text || ',' || proconfig::text
      from pg_proc where oid = 'public.redeem_invite_link(text)'::regprocedure)),
  ('members may run it, a signed-out visitor may not', 'true,false',
   has_function_privilege('authenticated', 'public.redeem_invite_link(text)', 'execute')::text || ',' ||
   has_function_privilege('anon', 'public.redeem_invite_link(text)', 'execute')::text),
  ('join_with_invite, redeem_invite and create_invite are as they were', '<none>',
   coalesce((select string_agg(u.proname, ',') from i44_untouched u
              join pg_proc p on p.proname = u.proname join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
             where md5(p.prosrc) <> u.src), '<none>')),
  ('and all three are there to compare', '3', (select count(*)::text from i44_untouched));

-- The numbers the joins drew, given back (a rollback does not).
\o /dev/null
select setval('public.member_no_seq', last_value, is_called) from i44_seq;
\o

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, i44_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, i44_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0044 invitation checks FAILED', v_failed;
  end if;
  raise notice '0044 invitation checks passed';
end
$verdict$;

rollback;
