-- VINTAGE · production · verify release 1.2 (0044-0049: an invitation
-- makes a pair; house accounts for their followers; removal requests reach
-- the admins; removed photographs held privately; a member's word that
-- they are 18 or over; presence and growth)
--
-- Run after applying 0044_invitations_make_a_pair.sql to
-- 0049_presence_and_growth.sql, and 16_removal_request_key.sql. Paste the
-- whole file into the SQL editor and run it once. Read-only: the block at
-- the start reads whether the App Review account is among the house
-- viewers and keeps the answer in a setting of this session, and the one
-- SELECT at the end reads the catalogues, the settings and that answer.
-- Nothing is written. The same script runs on the policy harness at the
-- end of npm run test:rls, in both of its databases, so its expectations
-- are tested too.
--
-- The result is one table, the last statement's, which is the one the
-- SQL editor shows: each row says what it checked, what it found and what
-- it should be. Every `ok` must read true. If any does not, do not ship
-- build 1.2.0; each migration's header says how to roll it back. Run
-- before the migrations, it runs just the same and says false (or
-- missing) where they have not been applied. Verify script 12 still
-- checks 0023-0042, and leaves 1.2's nine policies to rows 3, 12, 24 and
-- 25 here.

-- Whether the App Review account (if there is one) is a house viewer: the
-- table is 0045's, so it is read only once it is there. Kept in the
-- setting vintage.verify_1_2_viewers. It never stops the script.
do $viewers$
declare
  v_answer text;
begin
  if to_regclass('private.house_viewers') is null then
    v_answer := 'no house_viewers';
  elsif not exists (select 1 from public.profiles where username = 'app_review' and not is_house) then
    v_answer := 'true';
  else
    execute 'select exists (select 1 from private.house_viewers v join public.profiles p on p.id = v.user_id
                             where p.username = ''app_review'' and not p.is_house)::text'
      into v_answer;
  end if;
  perform set_config('vintage.verify_1_2_viewers', v_answer, false);
exception when others then
  perform set_config('vintage.verify_1_2_viewers', 'could not read: ' || sqlerrm, false);
end
$viewers$;

with checks as (
  -- 0044: the invitation makes a pair. From 0053 (release 1.3)
  -- redeem_invite_link runs private.take_up_invitation, which does it: then
  -- that function's source is read.
  select 1 as n, '0044: redeem_invite_link files the pair''s follows, the named notes and an already-claimed request' as what,
         coalesce((select case when (p.prosrc like '%insert into public.follows%'
                                     and p.prosrc like '%joined VINTAGE on your invitation%'
                                     and p.prosrc like '%follow_request%')
                                 or (p.prosrc like '%private.take_up_invitation(%'
                                     and exists (select 1 from pg_proc c
                                                  where c.oid = to_regprocedure('private.take_up_invitation(text)')
                                                    and c.prosrc like '%insert into public.follows%'
                                                    and c.prosrc like '%joined VINTAGE on your invitation%'
                                                    and c.prosrc like '%follow_request%'))
                                then 'yes' else 'no' end
                     from pg_proc p where p.oid = to_regprocedure('public.redeem_invite_link(text)')), 'missing') as found,
         'yes' as expected
  union all
  select 2, '0044: it runs as its owner; members may call it, signed-out visitors not',
         coalesce((select (p.prosecdef
                           and has_function_privilege('authenticated', p.oid, 'execute')
                           and not has_function_privilege('anon', p.oid, 'execute'))::text
                     from pg_proc p where p.oid = to_regprocedure('public.redeem_invite_link(text)')), 'missing'),
         'true'
  union all
  -- 0045: house accounts for their followers.
  select 3, '0045: the seven house policies, restrictive, for every role, each with its command', count(*)::text, '7'
  from pg_policies
  where schemaname = 'public' and permissive = 'RESTRICTIVE' and roles = '{public}'
    and (tablename, policyname, cmd) in (
      ('posts', 'posts: house accounts to their followers', 'SELECT'),
      ('comments', 'comments: house accounts to their followers', 'SELECT'),
      ('follows', 'follows: house accounts to their followers', 'SELECT'),
      ('follows', 'follows: no house account you cannot see', 'INSERT'),
      ('era_edits', 'era_edits: house accounts to their followers', 'SELECT'),
      ('post_tags', 'post_tags: house accounts to their followers', 'SELECT'),
      ('profiles', 'profiles: house accounts to their followers', 'SELECT'))
  union all
  select 4, '0045: house_hidden_from_me and house_hidden in private, run as their owner with an empty search path, members only', count(*)::text, '2'
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private' and p.proname in ('house_hidden_from_me', 'house_hidden')
    and p.prosecdef and p.proconfig @> array['search_path=""']
    and has_function_privilege('authenticated', p.oid, 'execute')
    and not has_function_privilege('anon', p.oid, 'execute')
  union all
  select 5, '0045: the App Review account is a house viewer (or there is no such account)',
         coalesce(current_setting('vintage.verify_1_2_viewers', true), 'not read'), 'true'
  union all
  -- 0046: removal requests reach the admins.
  select 6, '0046: a report may name a removal request',
         (exists (select 1 from pg_constraint k
                   where k.conrelid = 'public.reports'::regclass and k.contype = 'c'
                     and pg_get_constraintdef(k.oid) like '%target_type%'
                     and pg_get_constraintdef(k.oid) like '%''removal''%'))::text,
         'true'
  union all
  select 7, '0046: reports.removal_request_id, remove_by and reminded_at', count(*)::text, '3'
  from pg_attribute a
  where a.attrelid = 'public.reports'::regclass and not a.attisdropped
    and a.attname in ('removal_request_id', 'remove_by', 'reminded_at')
  union all
  select 8, '0046: of them, those members or visitors may file or change', count(*)::text, '0'
  from pg_attribute a, (values ('anon'), ('authenticated')) r(role), (values ('INSERT'), ('UPDATE')) w(privilege)
  where a.attrelid = 'public.reports'::regclass and not a.attisdropped
    and a.attname in ('removal_request_id', 'remove_by', 'reminded_at')
    and has_column_privilege(r.role, a.attrelid, a.attnum, w.privilege)
  union all
  select 9, '0046: removal_requests: row-level security on, one policy (admins read), nothing for members or visitors to write',
         coalesce((select (c.relrowsecurity
                           and (select count(*) from pg_policies pp where pp.schemaname = 'public' and pp.tablename = 'removal_requests') = 1
                           and exists (select 1 from pg_policies pp where pp.schemaname = 'public' and pp.tablename = 'removal_requests'
                                        and pp.policyname = 'removal_requests: admins read' and pp.cmd = 'SELECT' and pp.permissive = 'PERMISSIVE')
                           and not has_table_privilege('anon', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')
                           and not has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE'))::text
                     from pg_class c where c.oid = to_regclass('public.removal_requests')), 'missing'),
         'true'
  union all
  select 10, '0046: removal_request_throttle: row-level security on, no policies, nothing for members or visitors',
         coalesce((select (c.relrowsecurity
                           and not exists (select 1 from pg_policies pp where pp.schemaname = 'public' and pp.tablename = 'removal_request_throttle')
                           and not has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                           and not has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))::text
                     from pg_class c where c.oid = to_regclass('public.removal_request_throttle')), 'missing'),
         'true'
  union all
  select 11, '0046: file_removal_request runs as its owner with an empty search path; the website (a signed-out visitor) may call it',
         coalesce((select (p.prosecdef and p.proconfig @> array['search_path=""']
                           and has_function_privilege('anon', p.oid, 'execute'))::text
                     from pg_proc p
                    where p.oid = to_regprocedure('public.file_removal_request(text,text,text,text,text,text,text,text,text,text,boolean,boolean,text,text,boolean)')), 'missing'),
         'true'
  union all
  select 12, '0046: members may not file a removal report (restrictive, on a new row)', count(*)::text, '1'
  from pg_policies
  where schemaname = 'public' and tablename = 'reports' and policyname = 'reports: removals only from the form'
    and permissive = 'RESTRICTIVE' and cmd = 'INSERT' and with_check ~ 'removal'
  union all
  select 13, '0046: an intimate image takes the 48-hour clock (a trigger; its function in private, nobody''s to call)',
         (exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid join pg_namespace n on n.oid = p.pronamespace
                   where t.tgrelid = 'public.reports'::regclass and t.tgname = 'reports_take_the_clock'
                     and n.nspname = 'private' and p.proname = 'report_takes_the_clock'
                     and p.prosecdef and p.proconfig @> array['search_path=""']
                     and not has_function_privilege('anon', p.oid, 'execute')
                     and not has_function_privilege('authenticated', p.oid, 'execute')))::text,
         'true'
  union all
  select 14, '0046: the reminder and the purge, callable by visitors and members (anon, authenticated, anon, authenticated)',
         coalesce(has_function_privilege('anon', to_regprocedure('public.remind_removal_requests()'), 'execute')::text, 'missing') || ',' ||
         coalesce(has_function_privilege('authenticated', to_regprocedure('public.remind_removal_requests()'), 'execute')::text, 'missing') || ',' ||
         coalesce(has_function_privilege('anon', to_regprocedure('public.purge_old_removal_records()'), 'execute')::text, 'missing') || ',' ||
         coalesce(has_function_privilege('authenticated', to_regprocedure('public.purge_old_removal_records()'), 'execute')::text, 'missing'),
         'false,false,false,false'
  union all
  select 15, '0046: the website key''s SHA-256 is stored (16_removal_request_key.sql)',
         coalesce((select (length(a.value ->> 'sha256') = 64 and a.value ->> 'sha256' ~ '^[0-9a-f]{64}$')::text
                     from public.app_settings a where a.key = 'removal_request_key'), 'missing'),
         'true'
  union all
  -- 0047: removed photographs held privately.
  select 16, '0047: the bucket held is public',
         coalesce((select b.public::text from storage.buckets b where b.id = 'held'), 'missing'), 'false'
  union all
  select 17, '0047: held_files: row-level security on, no policies, nothing for members or visitors',
         coalesce((select (c.relrowsecurity
                           and not exists (select 1 from pg_policies pp where pp.schemaname = 'public' and pp.tablename = 'held_files')
                           and not has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                           and not has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))::text
                     from pg_class c where c.oid = to_regclass('public.held_files')), 'missing'),
         'true'
  union all
  select 18, '0047: a removal holds its files (a trigger; its function in private, nobody''s to call)',
         (exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid join pg_namespace n on n.oid = p.pronamespace
                   where t.tgrelid = 'public.posts'::regclass and t.tgname = 'posts_removed_files_held'
                     and n.nspname = 'private' and p.proname = 'hold_removed_post'
                     and p.prosecdef and p.proconfig @> array['search_path=""']
                     and not has_function_privilege('anon', p.oid, 'execute')
                     and not has_function_privilege('authenticated', p.oid, 'execute')))::text,
         'true'
  union all
  -- 0048: a member's word that they are 18 or over.
  select 19, '0048: age_attestations: row-level security on, no policies, nothing for members or visitors',
         coalesce((select (c.relrowsecurity
                           and not exists (select 1 from pg_policies pp where pp.schemaname = 'public' and pp.tablename = 'age_attestations')
                           and not has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                           and not has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))::text
                     from pg_class c where c.oid = to_regclass('public.age_attestations')), 'missing'),
         'true'
  union all
  select 20, '0048: attest_adult, callable by members and by visitors',
         coalesce(has_function_privilege('authenticated', to_regprocedure('public.attest_adult(text)'), 'execute')::text, 'missing') || ',' ||
         coalesce(has_function_privilege('anon', to_regprocedure('public.attest_adult(text)'), 'execute')::text, 'missing'),
         'true,false'
  union all
  -- 0049: presence and growth.
  select 21, '0049: member_days: row-level security on, no policies, nothing for members or visitors',
         coalesce((select (c.relrowsecurity
                           and not exists (select 1 from pg_policies pp where pp.schemaname = 'public' and pp.tablename = 'member_days')
                           and not has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                           and not has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))::text
                     from pg_class c where c.oid = to_regclass('public.member_days')), 'missing'),
         'true'
  union all
  select 22, '0049: note_presence and admin_growth run as their owner with an empty search path, members only', count(*)::text, '2'
  from pg_proc p
  where p.oid in (to_regprocedure('public.note_presence()'), to_regprocedure('public.admin_growth()'))
    and p.prosecdef and p.proconfig @> array['search_path=""']
    and has_function_privilege('authenticated', p.oid, 'execute')
    and not has_function_privilege('anon', p.oid, 'execute')
  union all
  select 23, '0049: the presence_since setting is there (JSON null until release day)',
         (exists (select 1 from public.app_settings a where a.key = 'presence_since'))::text, 'true'
  union all
  -- The totals: verify 12's 86 and 28, and release 1.2's nine, eight of them restrictive.
  select 24, 'policies on public', count(*)::text, '95'
  from pg_policies where schemaname = 'public'
  union all
  select 25, 'restrictive policies on public', count(*)::text, '36'
  from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE'
  union all
  select 26, 'of release 1.2''s functions in public, those a signed-out visitor may call',
         coalesce((select string_agg(p.proname, ',' order by p.proname)
                     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public'
                      and p.proname in ('redeem_invite_link', 'file_removal_request', 'remind_removal_requests',
                                        'purge_old_removal_records', 'attest_adult', 'note_presence', 'admin_growth')
                      and has_function_privilege('anon', p.oid, 'execute')), 'none'),
         'file_removal_request'
)
select n, what, found, expected, coalesce(found = expected, false) as ok from checks order by n;
