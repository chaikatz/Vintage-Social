-- VINTAGE · production · verify release 1.3 (0050: one circle at a time;
-- 0051: a no holds, and admins delete an account; 0052: one notice of new
-- photographs an hour; 0053: an invitation for one person; 0054: a closed
-- link stays closed; the review account's photographs; the invitations a
-- new member is given)
--
-- Run after applying 0050_one_circle_at_a_time.sql,
-- 0051_a_no_holds_and_admins_delete.sql,
-- 0052_one_notice_of_new_photographs_an_hour.sql,
-- 0053_one_invitation_one_person.sql, 0054_a_closed_link_stays_closed.sql,
-- 19_reviewer_posts.sql and 20_invitation_allowance.sql (APP_STORE_LAUNCH.md step 4, "Release
-- 1.3", item 10). Paste the whole file into the SQL editor and run it once.
-- Read-only: the three blocks at the start count the marked members who
-- were never let in, and the account deletions waiting over an hour with
-- the job that asks for them again, and read the job that sends the
-- combined notices, and keep the answers in settings of this session (the
-- tables are 0050's and 0051's, and the jobs pg_cron's, so each is read
-- only once it is there), and the one SELECT at the end reads the
-- catalogues, the settings, the posts and those answers. Nothing is
-- written. The same script runs on the
-- policy harness at the end of npm run test:rls, in both of its
-- databases, and once more there with a stand-in review account before
-- and after 19, so its expectations are tested too.
--
-- The result is one table, the last statement's, which is the one the SQL
-- editor shows: each row says what it checked, what it found and what it
-- should be. Every `ok` must read true. If any does not, do not ship build
-- 1.3.0; each file's header says how to undo it. Run before 0050, it runs
-- just the same and says false (or missing) where it has not been
-- applied.
--
-- Row 14 reads 50 once `20_invitation_allowance.sql` has run (before it,
-- production's 10). Row 20 counts the deletions an admin asked for over
-- an hour ago that push version 6 has not finished: more than 0 means the
-- push function is not answering (its version, or the hook's secret), and
-- those accounts wait suspended. Row 28 reads ok with no closing day for
-- the shared links, and once 23_shared_links_until.sql has written one.
-- Rows 29 to 32 read 0054.

-- Members marked in a circle who were never let in (an applicant, a house
-- account): 0050's table, read only once it is there. Kept in the setting
-- vintage.verify_1_3_marks. It never stops the script.
do $marks$
declare
  v_answer text;
begin
  if to_regclass('public.circle_members') is null then
    v_answer := 'missing';
  else
    execute 'select count(*)::text from public.circle_members m join public.profiles p on p.id = m.profile_id
              where p.status not in (''approved'', ''suspended'') or p.is_house'
      into v_answer;
  end if;
  perform set_config('vintage.verify_1_3_marks', v_answer, false);
exception when others then
  perform set_config('vintage.verify_1_3_marks', 'could not read: ' || sqlerrm, false);
end
$marks$;

-- The account deletions an admin asked for over an hour ago and not done
-- (0051's table), and the job that asks for them again (pg_cron's), each
-- read only once it is there. Kept in vintage.verify_1_3_deletions and
-- vintage.verify_1_3_deletion_job. It never stops the script.
do $deletions$
declare
  v_waiting text;
  v_job     text;
begin
  if to_regclass('public.account_deletions') is null then
    v_waiting := 'missing';
  else
    execute 'select count(*)::text from public.account_deletions d where d.done_at is null and d.asked_at < now() - interval ''1 hour'''
      into v_waiting;
  end if;
  if to_regclass('cron.job') is null then
    v_job := 'no pg_cron';
  else
    execute 'select coalesce((select j.jobname || ''|'' || j.schedule from cron.job j where j.jobname = ''vintage-deletion-retry''), ''missing'')'
      into v_job;
  end if;
  perform set_config('vintage.verify_1_3_deletions', v_waiting, false);
  perform set_config('vintage.verify_1_3_deletion_job', v_job, false);
exception when others then
  perform set_config('vintage.verify_1_3_deletions', 'could not read: ' || sqlerrm, false);
  perform set_config('vintage.verify_1_3_deletion_job', 'could not read: ' || sqlerrm, false);
end
$deletions$;

-- The job that asks the push function for the combined notices of new
-- photographs (0052; pg_cron's table), read only once it is there. Kept in
-- vintage.verify_1_3_digest_job. It never stops the script.
do $digest$
declare
  v_job text;
begin
  if to_regclass('cron.job') is null then
    v_job := 'no pg_cron';
  else
    execute 'select coalesce((select j.jobname || ''|'' || j.schedule from cron.job j where j.jobname = ''vintage-post-digest''), ''missing'')'
      into v_job;
  end if;
  perform set_config('vintage.verify_1_3_digest_job', v_job, false);
exception when others then
  perform set_config('vintage.verify_1_3_digest_job', 'could not read: ' || sqlerrm, false);
end
$digest$;

with checks as (
  -- 0050: founding, a setting.
  select 1 as n, '0050: founding_member_limit() reads its setting, runs as its caller, stable, and is nobody''s to call' as what,
         coalesce((select case when p.prosrc like '%founding_member_limit%' and p.prosrc like '%app_settings%'
                                and not p.prosecdef and p.provolatile = 's'
                                and not has_function_privilege('authenticated', p.oid, 'execute')
                                and not has_function_privilege('anon', p.oid, 'execute') then 'yes' else 'no' end
                     from pg_proc p where p.oid = to_regprocedure('public.founding_member_limit()')), 'missing') as found,
         'yes' as expected
  union all
  select 2, '0050: the founding setting is a whole number, and the function gives it',
         (exists (select 1 from public.app_settings a
                   where a.key = 'founding_member_limit' and jsonb_typeof(a.value) = 'number'
                     and (a.value #>> '{}') ~ '^[0-9]{1,9}$'
                     and (a.value #>> '{}')::integer = public.founding_member_limit()))::text,
         'true'
  union all
  -- 0050: circles, members only, admins only.
  select 3, '0050: circles: row-level security on, no policies, nothing for members or visitors',
         coalesce((select (c.relrowsecurity
                           and not exists (select 1 from pg_policies pp where pp.schemaname = 'public' and pp.tablename = 'circles')
                           and not has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                           and not has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))::text
                     from pg_class c where c.oid = to_regclass('public.circles')), 'missing'),
         'true'
  union all
  select 4, '0050: circle_members: the same',
         coalesce((select (c.relrowsecurity
                           and not exists (select 1 from pg_policies pp where pp.schemaname = 'public' and pp.tablename = 'circle_members')
                           and not has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                           and not has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))::text
                     from pg_class c where c.oid = to_regclass('public.circle_members')), 'missing'),
         'true'
  union all
  select 5, '0050: a mark goes with its member''s account and with its circle (on delete cascade)', count(*)::text, '2'
  from pg_constraint k
  where k.conrelid = to_regclass('public.circle_members') and k.contype = 'f' and k.confdeltype = 'c'
    and k.confrelid in ('public.profiles'::regclass, to_regclass('public.circles'))
  union all
  select 6, '0050: nobody marked who was never let in (no applicant, no house account)',
         coalesce(current_setting('vintage.verify_1_3_marks', true), 'not read'), '0'
  union all
  select 7, '0050: admin_launch, admin_set_circle, admin_mark_circle and admin_unmark_circle run as their owner with an empty search path, members only',
         count(*)::text, '4'
  from pg_proc p
  where p.oid in (to_regprocedure('public.admin_launch()'), to_regprocedure('public.admin_set_circle(integer,text,integer)'),
                  to_regprocedure('public.admin_mark_circle(integer,text[])'), to_regprocedure('public.admin_unmark_circle(uuid)'))
    and p.prosecdef and p.proconfig @> array['search_path=""']
    and has_function_privilege('authenticated', p.oid, 'execute')
    and not has_function_privilege('anon', p.oid, 'execute')
  union all
  select 8, 'of release 1.3''s functions in public, those a signed-out visitor may call',
         coalesce((select string_agg(p.proname, ',' order by p.proname)
                     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public'
                      and p.proname in ('founding_member_limit', 'admin_launch', 'admin_set_circle', 'admin_mark_circle', 'admin_unmark_circle',
                                        'admin_delete_account', 'finish_account_deletion', 'post_notice_claim', 'post_notice_digest',
                                        'create_invitation', 'my_invitations', 'cancel_invitation', 'redeem_invitation',
                                        'close_shared_link')
                      and has_function_privilege('anon', p.oid, 'execute')), '<none>'),
         '<none>'
  union all
  select 9, '0050: admin_launch reads no opening days and no likes',
         coalesce((select (p.prosrc !~ 'member_days' and p.prosrc !~ 'likes')::text
                     from pg_proc p where p.oid = to_regprocedure('public.admin_launch()')), 'missing'),
         'true'
  union all
  -- The totals: release 1.2's, unchanged (0050 adds no policy).
  select 10, 'policies on public', count(*)::text, '95'
  from pg_policies where schemaname = 'public'
  union all
  select 11, 'restrictive policies on public', count(*)::text, '36'
  from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE'
  union all
  select 12, 'foreign keys without a covering index', count(*)::text, '0'
  from pg_constraint k
  join pg_class t on t.oid = k.conrelid
  join pg_namespace n on n.oid = t.relnamespace
  where k.contype = 'f' and n.nspname = 'public'
    and array_length(k.conkey, 1) = 1
    and not exists (
      select 1 from pg_index i
      where i.indrelid = k.conrelid and i.indkey[0] = k.conkey[1])
  union all
  select 13, 'public tables without row-level security', count(*)::text, '0'
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
  union all
  -- 20_invitation_allowance.sql.
  select 14, 'the invitations a new member is given (20_invitation_allowance.sql)',
         coalesce((select a.value #>> '{}' from public.app_settings a where a.key = 'default_invite_quota'), 'missing'), '50'
  union all
  -- 19_reviewer_posts.sql.
  select 15, 'the App Review account has three photographs of its own, each with its place on the map (19_reviewer_posts.sql), or there is no such account',
         (not exists (select 1 from public.profiles r where r.username = 'app_review' and not r.is_house)
          or (select count(*) from public.posts p join public.profiles r on r.id = p.author_id
               where r.username = 'app_review' and p.removed_at is null
                 and p.location is not null and p.lat is not null and p.lng is not null
                 and p.id in ('0a190000-0000-4000-8000-000000000001', '0a190000-0000-4000-8000-000000000002',
                              '0a190000-0000-4000-8000-000000000003')) = 3)::text,
         'true'
  union all
  select 16, 'and they are from Wikimedia Commons',
         (not exists (select 1 from public.posts p
                       where p.id in ('0a190000-0000-4000-8000-000000000001', '0a190000-0000-4000-8000-000000000002',
                                      '0a190000-0000-4000-8000-000000000003')
                         and (p.media_path !~ '^https://(upload|thumb)\.wikimedia\.org/'
                              or coalesce(p.thumb_path, p.media_path) !~ '^https://(upload|thumb)\.wikimedia\.org/')))::text,
         'true'
  union all
  -- 0051: a no holds, and admins delete an account.
  -- (From 0053 redeem_invite_link runs private.take_up_invitation, which
  -- refuses them: row 27.)
  select 17, '0051: the ways in refuse a rejected account as well as a suspended one', count(*)::text, '3'
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where ((n.nspname = 'public' and p.proname in ('join_with_invite', 'redeem_invite'))
         or (n.nspname = 'private' and p.proname = 'take_up_invitation'))
    and p.prosrc like '%if v_status = ''rejected'' then%'
    and p.prosrc like '%This account can’t take up an invitation.%'
  union all
  select 18, '0051: admin_delete_account runs as its owner with an empty search path, members only; finish_account_deletion is the service role''s alone',
         coalesce((select (a.prosecdef and a.proconfig @> array['search_path=""']
                           and has_function_privilege('authenticated', a.oid, 'execute')
                           and not has_function_privilege('anon', a.oid, 'execute')
                           and f.prosecdef and f.proconfig @> array['search_path=""']
                           and has_function_privilege('service_role', f.oid, 'execute')
                           and not has_function_privilege('authenticated', f.oid, 'execute')
                           and not has_function_privilege('anon', f.oid, 'execute'))::text
                     from pg_proc a, pg_proc f
                    where a.oid = to_regprocedure('public.admin_delete_account(uuid,text)')
                      and f.oid = to_regprocedure('public.finish_account_deletion(uuid)')), 'missing'),
         'true'
  union all
  select 19, '0051: account_deletions: row-level security on, no policies, nothing for members or visitors',
         coalesce((select (c.relrowsecurity
                           and not exists (select 1 from pg_policies pp where pp.schemaname = 'public' and pp.tablename = 'account_deletions')
                           and not has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                           and not has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))::text
                     from pg_class c where c.oid = to_regclass('public.account_deletions')), 'missing'),
         'true'
  union all
  select 20, '0051: no account deletion has waited more than an hour (push version 6 finishes each)',
         coalesce(current_setting('vintage.verify_1_3_deletions', true), 'not read'), '0'
  union all
  select 21, '0051: the deletion retry job',
         coalesce(current_setting('vintage.verify_1_3_deletion_job', true), 'not read'), 'vintage-deletion-retry|*/10 * * * *'
  union all
  -- 0052: one notice of new photographs an hour.
  select 22, '0052: post_notice_claim and post_notice_digest run as their owner with an empty search path, for the service role alone',
         count(*)::text, '2'
  from pg_proc p
  where p.oid in (to_regprocedure('public.post_notice_claim(uuid,uuid[])'), to_regprocedure('public.post_notice_digest(integer)'))
    and p.prosecdef and p.proconfig @> array['search_path=""']
    and has_function_privilege('service_role', p.oid, 'execute')
    and not has_function_privilege('authenticated', p.oid, 'execute')
    and not has_function_privilege('anon', p.oid, 'execute')
  union all
  select 23, '0052: post_notices is in private, out of the API: row-level security on, nothing for members or visitors',
         coalesce((select (c.relrowsecurity
                           and not has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                           and not has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))::text
                     from pg_class c where c.oid = to_regclass('private.post_notices')), 'missing'),
         'true'
  union all
  select 24, '0052: the digest job',
         coalesce(current_setting('vintage.verify_1_3_digest_job', true), 'not read'), 'vintage-post-digest|*/10 * * * *'
  union all
  -- 0053: an invitation for one person.
  select 25, '0053: invitations: row-level security on, no policies, nothing for members or visitors',
         coalesce((select (c.relrowsecurity
                           and not exists (select 1 from pg_policies pp where pp.schemaname = 'public' and pp.tablename = 'invitations')
                           and not has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                           and not has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))::text
                     from pg_class c where c.oid = to_regclass('public.invitations')), 'missing'),
         'true'
  union all
  select 26, '0053: create_invitation, my_invitations, cancel_invitation, redeem_invitation and close_shared_link run as their owner with an empty search path, members only',
         count(*)::text, '5'
  from pg_proc p
  where p.oid in (to_regprocedure('public.create_invitation()'), to_regprocedure('public.my_invitations()'),
                  to_regprocedure('public.cancel_invitation(uuid)'), to_regprocedure('public.redeem_invitation(text)'),
                  to_regprocedure('public.close_shared_link()'))
    and p.prosecdef and p.proconfig @> array['search_path=""']
    and has_function_privilege('authenticated', p.oid, 'execute')
    and not has_function_privilege('anon', p.oid, 'execute')
  union all
  select 27, '0053: the app''s old join path takes up the same invitations (redeem_invite_link calls private.take_up_invitation)',
         coalesce((select case when p.prosrc like '%private.take_up_invitation(%'
                                and to_regprocedure('private.take_up_invitation(text)') is not null then 'yes' else 'no' end
                     from pg_proc p where p.oid = to_regprocedure('public.redeem_invite_link(text)')), 'missing'),
         'yes'
  union all
  select 28, '0053: the shared links'' closing day is none, or a day (23_shared_links_until.sql)',
         coalesce((select case when jsonb_typeof(a.value) = 'string'
                                and (a.value #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T23:59:59Z$' then 'ok'
                               else 'not a day: ' || a.value::text end
                     from public.app_settings a where a.key = 'shared_links_until'), 'ok'),
         'ok'
  union all
  -- 0054: a closed link stays closed, and five more.
  select 29, '0054: a closed link stays closed: close_shared_link marks invite_links.closed_at and deletes nothing, and a closed link lets no one in',
         coalesce((select case when exists (select 1 from information_schema.columns c
                                             where c.table_schema = 'public' and c.table_name = 'invite_links' and c.column_name = 'closed_at')
                                and p.prosrc like '%closed_at = coalesce(l.closed_at, now())%'
                                and p.prosrc not like '%delete from public.invite_links%'
                                and o.prosrc like '%l.closed_at is not null%' then 'yes' else 'no' end
                     from pg_proc p, pg_proc o
                    where p.oid = to_regprocedure('public.close_shared_link()')
                      and o.oid = to_regprocedure('private.shared_link_open(uuid)')), 'missing'),
         'yes'
  union all
  select 30, '0054: the App Review account''s link is kept (private.shared_link_kept, nobody''s to call): never shown to close, never closed',
         coalesce((select case when not k.prosecdef and k.proconfig @> array['search_path=""']
                                and not has_function_privilege('authenticated', k.oid, 'execute')
                                and not has_function_privilege('anon', k.oid, 'execute')
                                and k.prosrc like '%app_review%'
                                and c.prosrc like '%private.shared_link_kept(v_user)%'
                                and m.prosrc like '%private.shared_link_kept(v_user)%' then 'yes' else 'no' end
                     from pg_proc k, pg_proc c, pg_proc m
                    where k.oid = to_regprocedure('private.shared_link_kept(uuid)')
                      and c.oid = to_regprocedure('public.close_shared_link()')
                      and m.oid = to_regprocedure('public.my_invitations()')), 'missing'),
         'yes'
  union all
  select 31, '0054: post_notices_owed is in private, out of the API: row-level security on, nothing for members or visitors; the digest counts it',
         coalesce((select (c.relrowsecurity
                           and not has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                           and not has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                           and exists (select 1 from pg_proc d where d.oid = to_regprocedure('public.post_notice_digest(integer)')
                                         and d.prosrc like '%private.post_notices_owed%'))::text
                     from pg_class c where c.oid = to_regclass('private.post_notices_owed')), 'missing'),
         'true'
  union all
  select 32, '0054: the three ways in hold the joiner''s row; old codes count in one allowance; admin_delete_account refuses a member',
         (select count(*)::text from pg_proc p
           where (p.oid = to_regprocedure('private.take_up_invitation(text)')
                  and p.prosrc like '%from public.profiles p where p.id = v_user for update;%')
              or (p.oid in (to_regprocedure('public.join_with_invite(text)'), to_regprocedure('public.redeem_invite(text)'))
                  and p.prosrc like '%from public.profiles where id = v_user for update;%')
              or (p.oid = to_regprocedure('private.invitations_held(uuid)') and p.prosrc like '%from public.invites v%')
              or (p.oid = to_regprocedure('public.admin_delete_account(uuid,text)')
                  and p.prosrc like '%if v_profile.status = ''approved'' then%')),
         '5'
)
select n, what, found, expected, coalesce(found = expected, false) as ok from checks order by n;
