-- VINTAGE · 0051 · a no holds, and admins delete an account
--
-- What. Five things:
--   1. The three ways in that take up an invitation refuse an account
--      whose profile is rejected, as they refuse a suspended one, before
--      anything is read or written: "This account can’t take up an
--      invitation." They are redeem_invite_link (0044's, the one way the
--      app joins), and 0039's join_with_invite and redeem_invite. Each is
--      restated here as that file made it, but for those three lines,
--      which come right after its check for a suspended account (kept
--      word for word: verify 12 row 60 reads it).
--   2. public.account_deletions: the admins' record of an account they
--      deleted.
--   3. admin_delete_account(p_profile_id, p_reason), admins only: the
--      account is suspended at once, the deletion recorded, and the push
--      function asked to remove its files.
--   4. finish_account_deletion(p_profile_id), the service role's alone:
--      what delete_my_account does (0047, section 5), for that account,
--      once its files are gone. Push version 6 calls it.
--   5. The job vintage-deletion-retry, every ten minutes: a deletion asked
--      for more than five minutes ago and not done yet is asked for again.
--
-- Why. Since 0029 a rejection is written to the profile, but every way in
-- checked only for "suspended", so an applicant the admins turned down
-- (an impersonation, spam) could still be let in by any member's link,
-- and the 1.2 waiting room offered them a field to do it. And admins had
-- no way to delete an account, someone under 18's included, but by hand
-- in the dashboard (APP_STORE_LAUNCH.md step 10). A no given by mistake
-- is taken back as before, with no invitation: Admin → Applications →
-- rejected → Approve (decide_application).
--
-- Why two steps. delete_my_account relies on the member's own app having
-- removed their files through the Storage API first (src/api/account.ts).
-- An admin's session cannot remove another member's files (the storage
-- policies are a member's own folder only, 0023), and deleting rows of
-- storage.objects in SQL leaves the files themselves in place, public by
-- address. So the push function removes the files with the project's
-- secret key, then calls finish_account_deletion. Until then (seconds;
-- a deletion whose call was lost is asked for again within ten minutes)
-- the account is suspended: it can post, comment, message and join
-- nothing, and what it posted stays where it was.
--
-- What is kept. account_deletions keeps the deleted account's id (to find
-- its folders while its files are removed; it brings nothing back), its
-- membership number (never reissued), the status it had, why (under_18,
-- impersonation_or_spam, other), which admin, when it was asked for and
-- when it was done. Never its name, username, email or anything it
-- posted. No moderation_actions row is written (those go with the account
-- they are about: on delete cascade, 0001), and no note is filed in the
-- account's Activity. Held files (0047) are kept under their photographs'
-- ids and are never touched.
--
-- Not deleted from here: an admin's account, the caller's own (Settings →
-- Delete account), and a house account (14_remove_empty_house_accounts.sql).
-- The 1.3 app offers Delete only for an account that is not approved, so
-- a member is suspended first.
--
-- Older builds. 1.1 and 1.2 call redeem_invite_link as before: the same
-- signature, the same five answers. A rejected account is now refused as
-- a suspended one is, with the sentence above, which they show as it is.
-- 1.2's waiting room still offers a rejected account the field.
--
-- Security. account_deletions: row-level security on, no policies,
-- nothing for members or signed-out visitors. admin_delete_account runs
-- as its owner with an empty search_path; members (authenticated) may
-- call it, signed-out visitors not; it answers anyone but an admin
-- 'Admins only' (42501). finish_account_deletion runs as its owner with an
-- empty search_path, and only the service role may call it (the push
-- function, with the project's secret key). The three ways in keep their
-- grants: members only. The job runs as the database's owner.
--
-- Order. Push version 6 first: its purge door removes the files. Applied
-- before it, a deletion waits, the account suspended, and the job asks
-- every ten minutes until version 6 answers (version 5 answers "Unknown
-- kind", which changes nothing). Before the 1.3 app reaches admins; until
-- then 1.3's Delete says it needs migration 0051.
--
-- lock_timeout, as in 0023. No begin or commit of its own. Idempotent:
-- the table and its indexes if not there, every function replaced, the
-- job replaced by name.
--
-- Rollback. First check that no deletion is waiting:
--   select count(*) from public.account_deletions where done_at is null;
-- must read 0 (finish one that waits by hand, as APP_STORE_LAUNCH.md step
-- 10 says, then set its done_at). Then supabase/tests/0051_rollback.sql,
-- pasted whole into the SQL editor (one run, one transaction, safe to run
-- again). It runs:
--   select cron.unschedule(jobid) from cron.job where jobname = 'vintage-deletion-retry';
--   drop function if exists public.admin_delete_account(uuid, text);
--   drop function if exists public.finish_account_deletion(uuid);
--   drop table if exists public.account_deletions;
-- and puts back the three ways in as 0044 and 0039 made them, with their
-- grants. A rejected account can then take up an invitation again, and
-- the record of the deletions done goes with the table (copy it first if
-- it is wanted: select * from public.account_deletions;). 1.3's Delete
-- then says it needs migration 0051. Undo in the reverse of the order
-- applied: 0054 and 0053 before 0051 (this file's way back puts back
-- 0044's redeem_invite_link and 0039's join_with_invite, which would also
-- undo 0053's), and 0052 before push version 6. The rollback file stops
-- at its first statement, changing nothing, while 0053 is there.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. the three ways in refuse a rejected account
-- ---------------------------------------------------------------------------
-- As 0044 made it, and: a rejected account is refused, as a suspended one.
create or replace function public.redeem_invite_link(p_slug text)
returns text
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_user   uuid := auth.uid();
  v_status text;
  v_owner  uuid;
  v_quota  integer;
  v_used   integer;
  v_no     integer;
  v_blocked  boolean;
  v_in       text;
  v_out      text;
  v_pair     boolean;
  v_new_name text;
  v_inv_name text;
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;

  select status into v_status from public.profiles where id = v_user;
  if v_status = 'approved' then
    return 'already_member';
  end if;
  if v_status = 'suspended' then
    raise exception 'This account is suspended';
  end if;
  if v_status = 'rejected' then
    raise exception 'This account can’t take up an invitation.';
  end if;

  select l.owner_id into v_owner
  from public.invite_links l where l.slug = lower(trim(coalesce(p_slug, '')));
  if v_owner is null then
    return 'unknown';
  end if;
  if v_owner = v_user then
    return 'own';
  end if;

  -- Lock the inviter so the count cannot move under us.
  select p.invite_quota into v_quota
  from public.profiles p where p.id = v_owner and p.status = 'approved'
  for update;
  if v_quota is null then
    return 'unknown';
  end if;

  select count(*)::integer into v_used from public.profiles c where c.invited_by = v_owner;
  if v_used >= v_quota then
    return 'closed';
  end if;

  update public.profiles
  set status       = 'approved',
      approved_at  = coalesce(approved_at, now()),
      invite_quota = greatest(invite_quota, public.default_invite_quota()),
      invited_by   = v_owner
  where id = v_user;

  -- An application, if one was filed, is settled by the invitation.
  update public.applications
  set status = 'approved', decided_at = coalesce(decided_at, now())
  where user_id = v_user and status in ('pending', 'waitlisted');

  v_no := public.assign_member_no(v_user);

  -- The pair: nothing across a block, either way.
  v_blocked := exists (select 1 from public.blocks b
    where (b.blocker_id = v_owner and b.blocked_id = v_user) or (b.blocker_id = v_user and b.blocked_id = v_owner));
  if not v_blocked then
    -- 0038's trigger sets each status from the followee (auth.uid() is the caller here); notify_follow files the notice
    insert into public.follows (follower_id, followee_id) values (v_user, v_owner) on conflict (follower_id, followee_id) do nothing;
    insert into public.follows (follower_id, followee_id) values (v_owner, v_user) on conflict (follower_id, followee_id) do nothing;
    select status into v_in from public.follows where follower_id = v_user and followee_id = v_owner;
    select status into v_out from public.follows where follower_id = v_owner and followee_id = v_user;
  end if;
  v_pair := coalesce(v_in = 'accepted' and v_out = 'accepted', false);
  if v_pair then
    -- created_at = now() is this transaction's rows only
    delete from public.activity where type = 'follow' and created_at = now()
      and ((recipient_id = v_owner and actor_id = v_user) or (recipient_id = v_user and actor_id = v_owner));
  elsif v_in = 'pending' then
    -- the request stays in Activity and Requests; the named note below is the inviter's one push
    update public.activity set pushed_at = now()
     where type = 'follow_request' and created_at = now() and recipient_id = v_owner and actor_id = v_user and pushed_at is null;
  end if;
  select username into v_new_name from public.profiles where id = v_user;
  select username into v_inv_name from public.profiles where id = v_owner;
  if v_no is not null then
    insert into public.activity (recipient_id, actor_id, type, message) values (v_user, null, 'moderation',
      case when v_no <= public.founding_member_limit()
        then 'Welcome to VINTAGE. You are founding member no. ' || lpad(v_no::text, 5, '0') || '.'
        else 'Welcome to VINTAGE. You are member no. ' || lpad(v_no::text, 5, '0') || '.' end
      || case when v_pair then ' You and ' || v_inv_name || ' follow each other.' else '' end);
  end if;
  insert into public.activity (recipient_id, actor_id, type, message) values (v_owner,
    case when v_blocked then null else v_user end, 'moderation',
    case when v_blocked then 'Someone joined VINTAGE on your invitation.'
         when v_pair then v_new_name || ' joined VINTAGE on your invitation. You follow each other now.'
         when v_in = 'pending' then v_new_name || ' joined VINTAGE on your invitation and asked to follow you.'
         else v_new_name || ' joined VINTAGE on your invitation.' end);
  return 'joined';
end;
$$;

-- As 0016 and 0044 left them: members may run it, nobody else.
revoke execute on function public.redeem_invite_link(text) from public, anon, authenticated;
grant execute on function public.redeem_invite_link(text) to authenticated;

-- As 0039 made it, and: a rejected account is refused, as a suspended one.
create or replace function public.join_with_invite(p_slug text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user   uuid := auth.uid();
  v_status text;
  v_owner  uuid;
  v_quota  integer;
  v_used   integer;
  v_no     integer;
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;

  select status into v_status from public.profiles where id = v_user;
  if v_status = 'approved' then
    return false;
  end if;
  if v_status = 'suspended' then
    raise exception 'This account is suspended';
  end if;
  if v_status = 'rejected' then
    raise exception 'This account can’t take up an invitation.';
  end if;

  select l.owner_id into v_owner
  from public.invite_links l where l.slug = lower(trim(coalesce(p_slug, '')));
  if v_owner is null then
    return false;
  end if;
  if v_owner = v_user then
    return false;
  end if;

  -- Lock the inviter so the count cannot move under us.
  select p.invite_quota into v_quota
  from public.profiles p where p.id = v_owner and p.status = 'approved'
  for update;
  if v_quota is null then
    return false;
  end if;

  select count(*)::integer into v_used from public.profiles c where c.invited_by = v_owner;
  if v_used >= v_quota then
    return false;
  end if;

  update public.profiles
  set status       = 'approved',
      approved_at  = coalesce(approved_at, now()),
      invite_quota = greatest(invite_quota, public.default_invite_quota()),
      invited_by   = coalesce(invited_by, v_owner)
  where id = v_user;

  v_no := public.assign_member_no(v_user);

  if v_no is not null then
    insert into public.activity (recipient_id, actor_id, type, message)
    values (
      v_user, null, 'moderation',
      case
        when v_no <= public.founding_member_limit()
          then 'Welcome to VINTAGE. You are founding member no. ' || lpad(v_no::text, 5, '0') || '.'
        else 'Welcome to VINTAGE. You are member no. ' || lpad(v_no::text, 5, '0') || '.'
      end
    );
  end if;

  insert into public.activity (recipient_id, actor_id, type, message)
  values (v_owner, v_user, 'moderation', 'Someone joined VINTAGE on your invitation.');

  return true;
end;
$$;

-- As 0039 made it, and: a rejected account is refused, as a suspended one.
create or replace function public.redeem_invite(p_code text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user   uuid := auth.uid();
  v_status text;
  v_invite public.invites%rowtype;
  v_quota  integer;
  v_used   integer;
  v_no     integer;
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;

  select status into v_status from public.profiles where id = v_user;
  if v_status = 'approved' then
    return false;
  end if;
  if v_status = 'suspended' then
    raise exception 'This account is suspended';
  end if;
  if v_status = 'rejected' then
    raise exception 'This account can’t take up an invitation.';
  end if;

  select * into v_invite
  from public.invites
  where code = upper(trim(p_code)) and used_by is null and used_at is null
  for update;

  if not found then
    return false;
  end if;
  if v_invite.created_by is null or v_invite.created_by = v_user then
    return false;
  end if;

  -- Lock the code's maker so the count cannot move under us: one
  -- allowance, the link's, whichever way someone comes in.
  select p.invite_quota into v_quota
  from public.profiles p where p.id = v_invite.created_by and p.status = 'approved'
  for update;
  if v_quota is null then
    return false;
  end if;

  select count(*)::integer into v_used from public.profiles c where c.invited_by = v_invite.created_by;
  if v_used >= v_quota then
    return false;
  end if;

  update public.invites
  set used_by = v_user, used_at = now()
  where id = v_invite.id;

  update public.profiles
  set status = 'approved',
      approved_at = coalesce(approved_at, now()),
      invite_quota = greatest(invite_quota, public.default_invite_quota()),
      invited_by = coalesce(invited_by, v_invite.created_by)
  where id = v_user;

  v_no := public.assign_member_no(v_user);

  if v_no is not null then
    insert into public.activity (recipient_id, actor_id, type, message)
    values (
      v_user, null, 'moderation',
      case
        when v_no <= public.founding_member_limit()
          then 'Welcome to VINTAGE. You are founding member no. ' || lpad(v_no::text, 5, '0') || '.'
        else 'Welcome to VINTAGE. You are member no. ' || lpad(v_no::text, 5, '0') || '.'
      end
    );
  end if;

  insert into public.activity (recipient_id, actor_id, type, message)
  values (v_invite.created_by, v_user, 'moderation', 'Your invitation was accepted.');

  return true;
end;
$$;

-- As 0012 and 0008 left them: members may run them, nobody else.
revoke execute on function public.join_with_invite(text), public.redeem_invite(text) from public, anon, authenticated;
grant execute on function public.join_with_invite(text), public.redeem_invite(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. the admins' record of an account they deleted
-- ---------------------------------------------------------------------------
-- No foreign key on profile_id: the account goes, the record stays.
create table if not exists public.account_deletions (
  profile_id uuid primary key,
  admin_id   uuid references public.profiles (id) on delete set null,
  reason     text not null check (reason in ('under_18', 'impersonation_or_spam', 'other')),
  was        text not null,
  member_no  integer,
  asked_at   timestamptz not null default now(),
  done_at    timestamptz
);
create index if not exists account_deletions_admin_idx on public.account_deletions (admin_id);
create index if not exists account_deletions_pending_idx on public.account_deletions (asked_at) where done_at is null;
alter table public.account_deletions enable row level security;
revoke all on public.account_deletions from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. an admin deletes an account: suspended now, its files asked for
-- ---------------------------------------------------------------------------
create or replace function public.admin_delete_account(p_profile_id uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_admin   uuid := (select auth.uid());
  v_profile record;
begin
  if not public.is_admin(v_admin) then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_reason is null or p_reason not in ('under_18', 'impersonation_or_spam', 'other') then
    raise exception 'Say why the account is deleted.';
  end if;
  if p_profile_id = v_admin then
    raise exception 'Your own account is deleted from Settings → Delete account.';
  end if;

  select p.id, p.role, p.status, p.is_house, p.member_no into v_profile
    from public.profiles p where p.id = p_profile_id
     for update;
  if not found then
    raise exception 'No such account.';
  end if;
  if v_profile.role = 'admin' then
    raise exception 'An admin’s account isn’t deleted from here.';
  end if;
  if v_profile.is_house then
    raise exception 'A house account isn’t deleted from here.';
  end if;

  -- Asked again (the first call's push lost, or a second tap): one record, the first.
  insert into public.account_deletions (profile_id, admin_id, reason, was, member_no)
  values (p_profile_id, v_admin, p_reason, v_profile.status, v_profile.member_no)
  on conflict (profile_id) do nothing;

  -- Suspended at once, with no note to anyone and nothing in moderation_actions.
  update public.profiles set status = 'suspended' where id = p_profile_id;

  -- The push function removes its files, then calls finish_account_deletion.
  perform public.push_event('purge', p_profile_id);
end
$$;
revoke execute on function public.admin_delete_account(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_delete_account(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. once its files are gone: what delete_my_account does, for that account
-- ---------------------------------------------------------------------------
-- 'not asked' for an account no admin asked to delete, 'done already' for
-- one deleted before, 'deleted' when this call deleted it. An account
-- already gone (its member deleted it from the waiting screen meanwhile)
-- is marked done.
create or replace function public.finish_account_deletion(p_profile_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_done timestamptz;
begin
  select d.done_at into v_done from public.account_deletions d where d.profile_id = p_profile_id for update;
  if not found then
    return 'not asked';
  end if;
  if v_done is not null then
    return 'done already';
  end if;
  if exists (select 1 from public.profiles p where p.id = p_profile_id and p.role = 'admin') then
    raise exception 'An admin’s account isn’t deleted from here.';
  end if;

  -- Release the references that would otherwise keep the row alive (0047, section 5).
  update public.applications set decided_by = null where decided_by = p_profile_id;
  update public.invites set used_by = null where used_by = p_profile_id;
  update public.posts set removed_by = null where removed_by = p_profile_id;
  update public.comments set removed_by = null where removed_by = p_profile_id;
  update public.reports set resolved_by = null where resolved_by = p_profile_id;
  delete from public.moderation_actions where admin_id = p_profile_id
    and not exists (select 1 from public.profiles where id = target_profile_id and id <> p_profile_id);
  update public.moderation_actions set admin_id = target_profile_id where admin_id = p_profile_id;

  -- Files, where direct deletion is permitted; the push function has
  -- already removed them through the Storage API. Only the account's own
  -- buckets: never held, whose folders are photographs' ids.
  begin
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.objects where bucket_id in ('avatars', 'media', 'thumbnails') and (storage.foldername(name))[1] = p_profile_id::text;
  exception when others then
    null;
  end;

  delete from auth.users where id = p_profile_id;
  update public.account_deletions set done_at = now() where profile_id = p_profile_id;
  return 'deleted';
end
$$;
revoke execute on function public.finish_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.finish_account_deletion(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 5. a deletion not done is asked for again (replaced by name when run again)
-- ---------------------------------------------------------------------------
select cron.schedule('vintage-deletion-retry', '*/10 * * * *', $$select public.push_event('purge', d.profile_id) from public.account_deletions d where d.done_at is null and d.asked_at < now() - interval '5 minutes' order by d.asked_at limit 20$$);
