-- VINTAGE · undo 0051 (a no holds, and admins delete an account), should
-- it ever be wanted
--
-- Stops the retry job, drops admin_delete_account,
-- finish_account_deletion and account_deletions (the record of the
-- deletions done goes with it: copy it first if it is wanted), and puts
-- the three ways in back as 0044 and 0039 made them, with their grants:
-- a rejected account can then take up an invitation again. 1.3's Delete
-- then says it needs migration 0051.
--
-- First check that no deletion is waiting:
--   select count(*) from public.account_deletions where done_at is null;
-- must read 0. A deletion that waits is finished by hand, as
-- APP_STORE_LAUNCH.md step 10 says, and its done_at set; dropped while it
-- waits, the account stays suspended, and nothing asks for its files.
--
-- Undo in the reverse of the order applied: 0054 and 0053 first
-- (supabase/tests/0054_rollback.sql, then supabase/tests/0053_rollback.sql).
-- This file puts back 0044's redeem_invite_link and 0039's
-- join_with_invite, which would undo 0053's way in for builds 1.1 and 1.2
-- too, so while 0053 is there it stops at its first statement, changing
-- nothing: "Undo 0053 first".
--
-- Paste the whole file into the SQL editor and run it once: one run is
-- one transaction, and a lock not granted within five seconds stops it
-- and undoes all of it. Safe to run again: a job already gone is skipped.
-- No begin or commit of its own (the policy harness runs it inside its
-- own transaction: supabase/tests/31_refused_and_deleted_0051.sql, which
-- checks it leaves things so, then applies 0051 again).

set local lock_timeout = '5s';

do $order$
begin
  if to_regclass('public.invitations') is not null then
    raise exception 'Undo 0053 first: supabase/tests/0053_rollback.sql.';
  end if;
end
$order$;

select cron.unschedule(jobid) from cron.job where jobname = 'vintage-deletion-retry';
drop function if exists public.admin_delete_account(uuid, text);
drop function if exists public.finish_account_deletion(uuid);
drop table if exists public.account_deletions;

-- redeem_invite_link, as 0044 made it, with its grants.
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

revoke execute on function public.redeem_invite_link(text) from public, anon, authenticated;
grant execute on function public.redeem_invite_link(text) to authenticated;

-- join_with_invite and redeem_invite, as 0039 made them, with their grants.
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

revoke execute on function public.join_with_invite(text), public.redeem_invite(text) from public, anon, authenticated;
grant execute on function public.join_with_invite(text), public.redeem_invite(text) to authenticated;
