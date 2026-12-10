-- VINTAGE · undo 0053 (an invitation for one person), should it ever be
-- wanted
--
-- Drops the five functions members call for one-person invitations
-- (create_invitation, my_invitations, cancel_invitation,
-- redeem_invitation, close_shared_link), puts back the functions 0053
-- restated as the files before it made them, with their grants
-- (redeem_invite_link and join_with_invite as 0051 made them,
-- invite_slug_status, ensure_invite_link and invite_link_owner as 0012,
-- create_invite as 0039, admin_set_invite_quota as 0016), then drops the
-- helpers in private and public.invitations.
--
-- One-person invitations made meanwhile stop working: whoever holds one
-- is told the invitation isn't one we know, and the record of which were
-- made and used goes with the table (copy it first if it is wanted:
-- select * from public.invitations;). Who joined on whose invitation stays
-- in profiles.invited_by. Every shared link lets people in again, within
-- the allowance counted as before 0053 (joins only); the closing day in
-- app_settings is left, and does nothing (23_shared_links_until.sql's
-- undo deletes it). 1.3's Invitations then says invitations aren't ready
-- on the server, and its joining falls back to redeem_invite_link.
--
-- Undo in the reverse of the order applied: 0054 first
-- (supabase/tests/0054_rollback.sql), which restates seven of the
-- functions here. While 0054 is there this file stops at its first
-- statement, changing nothing: "Undo 0054 first".
--
-- Paste the whole file into the SQL editor and run it once: one run is
-- one transaction, and a lock not granted within five seconds stops it
-- and undoes all of it. Safe to run again. No begin or commit of its own
-- (the policy harness runs it inside its own transaction:
-- supabase/tests/33_one_person_0053.sql, which checks it leaves things
-- so, then applies 0053 again).

set local lock_timeout = '5s';

do $order$
begin
  if to_regprocedure('private.shared_link_kept(uuid)') is not null
     or to_regclass('private.post_notices_owed') is not null then
    raise exception 'Undo 0054 first: supabase/tests/0054_rollback.sql.';
  end if;
end
$order$;

drop function if exists public.create_invitation();
drop function if exists public.my_invitations();
drop function if exists public.cancel_invitation(uuid);
drop function if exists public.redeem_invitation(text);
drop function if exists public.close_shared_link();

-- redeem_invite_link, as 0051 made it, with its grants.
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

-- join_with_invite, as 0051 made it, with its grants.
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
revoke execute on function public.join_with_invite(text) from public, anon, authenticated;
grant execute on function public.join_with_invite(text) to authenticated;

-- create_invite, as 0039 made it, with its grants.
create or replace function public.create_invite()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := auth.uid();
  v_quota integer;
  v_spent integer;
  v_code  text;
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  if not public.is_active_member(v_user) then
    raise exception 'Only approved members can invite';
  end if;

  select invite_quota into v_quota from public.profiles where id = v_user for update;

  select (select count(*) from public.profiles c where c.invited_by = v_user)
       + (select count(*) from public.invites i
           where i.created_by = v_user and i.used_by is null and i.used_at is null)
    into v_spent;
  if v_spent >= v_quota then
    raise exception 'You have used all of your invitations';
  end if;

  loop
    v_code := public.generate_invite_code();
    begin
      insert into public.invites (code, created_by) values (v_code, v_user);
      return v_code;
    exception when unique_violation then
      -- astronomically unlikely; try another code
    end;
  end loop;
end;
$$;
revoke execute on function public.create_invite() from public, anon, authenticated;
grant execute on function public.create_invite() to authenticated;

-- invite_slug_status, as 0012 made it, with its grants.
create or replace function public.invite_slug_status(p_slug text)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  v_slug text := lower(trim(coalesce(p_slug, '')));
begin
  if v_slug !~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$' then
    return 'format';
  end if;
  -- A reserved word is out on its own, but also as the whole of a suffix
  -- padded with hyphens ("the-vintage" is fine, "vintage" is not).
  if v_slug = any (public.reserved_invite_slugs()) then
    return 'reserved';
  end if;
  if exists (
    select 1 from public.invite_links l
    where l.slug = v_slug and l.owner_id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
  ) then
    return 'taken';
  end if;
  return 'ok';
end;
$$;
revoke execute on function public.invite_slug_status(text) from public, anon, authenticated;
grant execute on function public.invite_slug_status(text) to authenticated;

-- ensure_invite_link, as 0012 made it, with its grants.
create or replace function public.ensure_invite_link()
returns table (slug text, allowance integer, used integer)
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_user  uuid := auth.uid();
  v_slug  text;
  v_from  text;
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  if not public.is_active_member(v_user) then
    raise exception 'Only approved members have invitations';
  end if;

  select l.slug into v_slug from public.invite_links l where l.owner_id = v_user;

  if v_slug is null then
    -- Try the username first: "chai.katz" reads as "chai-katz". A link that
    -- carries the member's own name is the point; a token is the fallback.
    select translate(p.username, '._', '--') into v_from from public.profiles p where p.id = v_user;
    if public.invite_slug_status(v_from) = 'ok' then
      v_slug := v_from;
    else
      loop
        v_slug := public.random_invite_slug();
        exit when not exists (select 1 from public.invite_links where invite_links.slug = v_slug);
      end loop;
    end if;
    insert into public.invite_links (owner_id, slug) values (v_user, v_slug)
    on conflict (owner_id) do nothing;
    select l.slug into v_slug from public.invite_links l where l.owner_id = v_user;
  end if;

  return query
  select v_slug,
         p.invite_quota,
         (select count(*)::integer from public.profiles c where c.invited_by = v_user)
  from public.profiles p where p.id = v_user;
end;
$$;
revoke execute on function public.ensure_invite_link() from public, anon, authenticated;
grant execute on function public.ensure_invite_link() to authenticated;

-- invite_link_owner, as 0012 made it, with its grants.
create or replace function public.invite_link_owner(p_slug text)
returns table (inviter text, open boolean)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_owner uuid;
  v_name  text;
  v_quota integer;
  v_used  integer;
begin
  select l.owner_id into v_owner
  from public.invite_links l where l.slug = lower(trim(coalesce(p_slug, '')));

  if v_owner is null then
    return query select null::text, false;
    return;
  end if;

  select coalesce(nullif(p.full_name, ''), p.username), p.invite_quota
    into v_name, v_quota
  from public.profiles p where p.id = v_owner and p.status = 'approved';

  if v_name is null then
    return query select null::text, false;
    return;
  end if;

  select count(*)::integer into v_used from public.profiles c where c.invited_by = v_owner;
  return query select v_name, (v_used < v_quota);
end;
$$;
revoke execute on function public.invite_link_owner(text) from public, anon, authenticated;
grant execute on function public.invite_link_owner(text) to anon, authenticated;

-- admin_set_invite_quota, as 0016 made it, with its grants.
create or replace function public.admin_set_invite_quota(p_profile_id uuid, p_quota integer)
returns integer
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_old   integer;
begin
  if not public.is_admin(v_admin) then
    raise exception 'Admins only';
  end if;
  if p_quota is null or p_quota < 0 or p_quota > 1000 then
    raise exception 'An allowance is between 0 and 1000.';
  end if;
  select invite_quota into v_old from public.profiles where id = p_profile_id for update;
  if v_old is null then
    raise exception 'No such member';
  end if;
  update public.profiles set invite_quota = p_quota where id = p_profile_id;
  insert into public.moderation_actions (admin_id, target_profile_id, action, note)
  values (v_admin, p_profile_id, 'warning', 'Invitations set to ' || p_quota || ' (was ' || v_old || ').');
  if p_quota > v_old then
    insert into public.activity (recipient_id, actor_id, type, message)
    values (p_profile_id, null, 'moderation',
      'The admins have given you ' || (p_quota - v_old) || ' more ' ||
      case when p_quota - v_old = 1 then 'invitation.' else 'invitations.' end);
  end if;
  return p_quota;
end;
$$;
revoke execute on function public.admin_set_invite_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.admin_set_invite_quota(uuid, integer) to authenticated;

-- Then the helpers, which nothing calls now, and the invitations.
drop function if exists private.take_up_invitation(text);
drop function if exists private.invitations_held(uuid);
drop function if exists private.shared_link_open(uuid);
drop function if exists private.invitation_by_code(text);
drop function if exists private.new_invitation_code();
drop table if exists public.invitations;
