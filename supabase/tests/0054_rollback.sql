-- VINTAGE · undo 0054 (a closed link stays closed), should it ever be
-- wanted
--
-- Puts back what 0054 restated as the files before it made it, each with
-- its grants: 0053's shared_link_open, invitations_held,
-- take_up_invitation, join_with_invite, my_invitations and
-- close_shared_link; 0013's set_invite_slug and 0012's
-- rotate_invite_link; 0051's redeem_invite and admin_delete_account; and
-- 0052's post_notice_claim and post_notice_digest. Then it drops
-- private.shared_link_kept, deletes the links their members closed (as
-- 0053 closed them), drops invite_links.closed_at and drops
-- private.post_notices_owed.
--
-- What changes. A link its member closed is gone, as 0053 left it, which
-- a 1.1 or 1.2 build makes again the next time it opens Invitations. The
-- App Review account's link is shown in 1.3's Invitations and can be
-- closed again. Two invitations taken up at one moment by one account are
-- both spent. The old codes of the first builds stop holding places in
-- an allowance. A notice owed counts the photographs newer than the last
-- told, and which photographs were owed is dropped. An approved member
-- can be deleted without being suspended first. The Privacy Policy's
-- "Device token." paragraph then says one thing too many: APP_STORE_LAUNCH.md
-- step 4, "Release 1.3", "The text live since item 1".
--
-- Undo in the reverse of the order applied: this file first, before
-- 0053's, 0052's or 0051's way back (0053's file stops, changing nothing,
-- while 0054 is there).
--
-- Paste the whole file into the SQL editor and run it once: one run is
-- one transaction, and a lock not granted within five seconds stops it
-- and undoes all of it. Safe to run again. No begin or commit of its own
-- (the policy harness runs it inside its own transaction:
-- supabase/tests/34_closed_stays_closed_0054.sql, which checks it leaves
-- things so, then applies 0054 again).

set local lock_timeout = '5s';

-- shared_link_open, as 0053 made it.
create or replace function private.shared_link_open(p_owner uuid)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_until text;
begin
  if exists (select 1 from public.app_settings a
              where a.key = 'shared_links_kept' and jsonb_typeof(a.value) = 'array'
                and a.value ? p_owner::text) then
    return true;
  end if;
  select a.value #>> '{}' into v_until from public.app_settings a
   where a.key = 'shared_links_until' and jsonb_typeof(a.value) = 'string';
  if v_until is null or v_until !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T23:59:59Z$' then
    return true;
  end if;
  begin
    return now() <= v_until::timestamptz;
  exception when others then
    return true;
  end;
end
$$;
revoke execute on function private.shared_link_open(uuid) from public, anon, authenticated;

-- invitations_held, as 0053 made it.
create or replace function private.invitations_held(p_owner uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select (select count(*) from public.profiles c where c.invited_by = p_owner)::integer
       + (select count(*) from public.invitations i
           where i.created_by = p_owner and i.used_at is null and i.cancelled_at is null
             and i.expires_at > now())::integer
$$;
revoke execute on function private.invitations_held(uuid) from public, anon, authenticated;

-- take_up_invitation, as 0053 made it.
create or replace function private.take_up_invitation(p_code text)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_user     uuid := auth.uid();
  v_status   text;
  v_inv      uuid;
  v_row      record;
  v_owner    uuid;
  v_quota    integer;
  v_used     integer;
  v_no       integer;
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

  select p.status into v_status from public.profiles p where p.id = v_user;
  if v_status = 'approved' then
    return 'already_member';
  end if;
  if v_status = 'suspended' then
    raise exception 'This account is suspended';
  end if;
  if v_status = 'rejected' then
    raise exception 'This account can’t take up an invitation.';
  end if;

  v_inv := private.invitation_by_code(p_code);
  if v_inv is not null then
    -- One person's invitation.
    select i.created_by into v_owner from public.invitations i where i.id = v_inv;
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
    -- And the invitation, so it is spent once.
    select i.used_at, i.cancelled_at, i.expires_at into v_row
    from public.invitations i where i.id = v_inv
    for update;
    if v_row.used_at is not null then
      return 'used';
    end if;
    if v_row.cancelled_at is not null then
      return 'cancelled';
    end if;
    if v_row.expires_at <= now() then
      return 'expired';
    end if;
    -- Its place was held when it was made: only the joins count here.
    select count(*)::integer into v_used from public.profiles c where c.invited_by = v_owner;
    if v_used >= v_quota then
      return 'closed';
    end if;
    update public.invitations set used_by = v_user, used_at = now() where id = v_inv;
  else
    -- A shared link, from before 1.3.
    select l.owner_id into v_owner
    from public.invite_links l where l.slug = lower(btrim(coalesce(p_code, '')));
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
    if not private.shared_link_open(v_owner) then
      return 'ended';
    end if;
    if private.invitations_held(v_owner) >= v_quota then
      return 'closed';
    end if;
  end if;

  -- The join, as 0044 made it.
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
    select f.status into v_in from public.follows f where f.follower_id = v_user and f.followee_id = v_owner;
    select f.status into v_out from public.follows f where f.follower_id = v_owner and f.followee_id = v_user;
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
  select p.username into v_new_name from public.profiles p where p.id = v_user;
  select p.username into v_inv_name from public.profiles p where p.id = v_owner;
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
end
$$;
revoke execute on function private.take_up_invitation(text) from public, anon, authenticated;

-- join_with_invite, as 0053 made it, with its grants.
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
  if not private.shared_link_open(v_owner) then
    return false;
  end if;

  v_used := private.invitations_held(v_owner);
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

-- my_invitations, as 0053 made it, with its grants.
create or replace function public.my_invitations()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_quota  integer;
  v_unused jsonb;
  v_slug   text;
  v_until  text;
  v_shared jsonb;
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  if not public.is_active_member(v_user) then
    raise exception 'Only approved members have invitations';
  end if;

  select p.invite_quota into v_quota from public.profiles p where p.id = v_user;

  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'code', u.code, 'created_at', u.created_at,
                                               'expires_at', u.expires_at)
                            order by u.created_at desc, u.id desc), '[]'::jsonb)
    into v_unused
    from (select i.id, i.code, i.created_at, i.expires_at from public.invitations i
           where i.created_by = v_user and i.used_at is null and i.cancelled_at is null and i.expires_at > now()
           order by i.created_at desc, i.id desc
           limit 200) u;

  select l.slug into v_slug from public.invite_links l where l.owner_id = v_user;
  if v_slug is not null and private.shared_link_open(v_user) then
    if not exists (select 1 from public.app_settings a
                    where a.key = 'shared_links_kept' and jsonb_typeof(a.value) = 'array'
                      and a.value ? v_user::text) then
      select a.value #>> '{}' into v_until from public.app_settings a
       where a.key = 'shared_links_until' and jsonb_typeof(a.value) = 'string'
         and (a.value #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T23:59:59Z$';
    end if;
    v_shared := jsonb_build_object('slug', v_slug, 'until', v_until);
  end if;

  return jsonb_build_object(
    'unused', v_unused,
    'left', greatest(0, coalesce(v_quota, 0) - private.invitations_held(v_user)),
    'shared', v_shared);
end
$$;
revoke execute on function public.my_invitations() from public, anon, authenticated;
grant execute on function public.my_invitations() to authenticated;

-- close_shared_link, as 0053 made it, with its grants.
create or replace function public.close_shared_link()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  if not public.is_active_member(v_user) then
    raise exception 'Only approved members have invitations';
  end if;
  delete from public.invite_links l where l.owner_id = v_user;
end
$$;
revoke execute on function public.close_shared_link() from public, anon, authenticated;
grant execute on function public.close_shared_link() to authenticated;

-- set_invite_slug, as 0013 made it, with its grants.
create or replace function public.set_invite_slug(p_slug text)
returns text
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_user   uuid := auth.uid();
  v_slug   text := lower(trim(coalesce(p_slug, '')));
  v_status text;
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  if not public.is_active_member(v_user) then
    raise exception 'Only approved members have invitations';
  end if;

  v_status := public.invite_slug_status(v_slug);
  if v_status = 'format' then
    raise exception 'A suffix is 3 to 64 letters, numbers or hyphens, and cannot begin or end with a hyphen.';
  elsif v_status = 'reserved' then
    raise exception 'That suffix is reserved.';
  elsif v_status = 'taken' then
    raise exception 'That suffix is already in use.';
  end if;

  insert into public.invite_links (owner_id, slug) values (v_user, v_slug)
  on conflict (owner_id) do update set slug = excluded.slug, updated_at = now();

  return v_slug;
end;
$$;
revoke execute on function public.set_invite_slug(text) from public, anon, authenticated;
grant execute on function public.set_invite_slug(text) to authenticated;

-- rotate_invite_link, as 0012 made it, with its grants.
create or replace function public.rotate_invite_link()
returns text
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_slug text;
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  if not public.is_active_member(v_user) then
    raise exception 'Only approved members have invitations';
  end if;

  loop
    v_slug := public.random_invite_slug();
    exit when not exists (select 1 from public.invite_links where invite_links.slug = v_slug);
  end loop;

  insert into public.invite_links (owner_id, slug) values (v_user, v_slug)
  on conflict (owner_id) do update set slug = excluded.slug, updated_at = now();

  return v_slug;
end;
$$;
revoke execute on function public.rotate_invite_link() from public, anon, authenticated;
grant execute on function public.rotate_invite_link() to authenticated;

-- redeem_invite, as 0051 made it, with its grants.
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
revoke execute on function public.redeem_invite(text) from public, anon, authenticated;
grant execute on function public.redeem_invite(text) to authenticated;

-- admin_delete_account, as 0051 made it, with its grants.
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

-- post_notice_claim, as 0052 made it, with its grants.
create or replace function public.post_notice_claim(p_post uuid, p_followers uuid[])
returns uuid[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_at  timestamptz;
  v_now uuid[];
begin
  select greatest(p.created_at, now() - interval '1 hour') into v_at from public.posts p where p.id = p_post;
  if v_at is null or coalesce(cardinality(p_followers), 0) = 0 then
    return '{}'::uuid[];
  end if;

  -- In the followers' order, so two photographs' claims for the same
  -- members take their rows in the same order and never wait on each
  -- other in a circle.
  with told as (
    insert into private.post_notices as n (follower_id, told_at, told_through, owed_since)
    select distinct f.id, now(), v_at, null::timestamptz
      from unnest(p_followers) as f(id)
     where exists (select 1 from public.profiles pr where pr.id = f.id)
     order by f.id
    on conflict (follower_id) do update
      set told_at = now(), told_through = greatest(n.told_through, excluded.told_through)
      where n.told_at <= now() - interval '1 hour' and n.owed_since is null
    returning n.follower_id
  )
  select coalesce(array_agg(t.follower_id), '{}'::uuid[]) into v_now from told t;

  update private.post_notices n
     set owed_since = coalesce(n.owed_since, now())
   where n.follower_id = any (p_followers)
     and not (n.follower_id = any (v_now));

  return v_now;
end
$$;
revoke execute on function public.post_notice_claim(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.post_notice_claim(uuid, uuid[]) to service_role;

-- post_notice_digest, as 0052 made it, with its grants.
create or replace function public.post_notice_digest(p_limit integer)
returns table (follower_id uuid, names text[], authors integer, photographs integer, films integer)
language sql
volatile
security definer
set search_path = ''
as $$
  with due as (
    select n.follower_id, n.told_through
      from private.post_notices n
     where n.owed_since is not null
       and n.told_at <= now() - interval '1 hour'
     order by n.owed_since, n.follower_id
     limit least(greatest(coalesce(p_limit, 1), 1), 1000)
       for update skip locked
  ), seen as (
    select d.follower_id, p.author_id, a.username, p.media_type, p.created_at
      from due d
      join public.follows f on f.follower_id = d.follower_id and f.status = 'accepted'
      join public.posts p on p.author_id = f.followee_id
      join public.profiles a on a.id = p.author_id
     where p.created_at > d.told_through
       and p.created_at <= now()
       and p.notified_at is not null
       and p.removed_at is null
       and a.status = 'approved'
       and not a.is_house
       and not exists (select 1 from public.blocks b
                        where (b.blocker_id = d.follower_id and b.blocked_id = p.author_id)
                           or (b.blocker_id = p.author_id and b.blocked_id = d.follower_id))
  ), summary as (
    select s.follower_id,
           count(distinct s.author_id)::integer as authors,
           (count(*) filter (where s.media_type <> 'video'))::integer as photographs,
           (count(*) filter (where s.media_type = 'video'))::integer as films,
           max(s.created_at) as through
      from seen s
     group by s.follower_id
  ), latest as (
    select s.follower_id, s.username, max(s.created_at) as at
      from seen s
     group by s.follower_id, s.username
  ), named as (
    select l.follower_id, (array_agg(l.username order by l.at desc, l.username))[1:2] as names
      from latest l
     group by l.follower_id
  ), told as (
    update private.post_notices n
       set told_at = now(), told_through = greatest(n.told_through, s.through), owed_since = null
      from summary s
     where n.follower_id = s.follower_id
    returning n.follower_id
  ), cleared as (
    update private.post_notices n
       set owed_since = null
      from due d
     where n.follower_id = d.follower_id
       and not exists (select 1 from summary s where s.follower_id = d.follower_id)
    returning n.follower_id
  )
  select s.follower_id, nm.names, s.authors, s.photographs, s.films
    from summary s
    join named nm on nm.follower_id = s.follower_id
    join told t on t.follower_id = s.follower_id
   order by s.follower_id
$$;
revoke execute on function public.post_notice_digest(integer) from public, anon, authenticated;
grant execute on function public.post_notice_digest(integer) to service_role;

-- Then what 0054 added. The links their members closed are deleted, as
-- 0053 closed them (the column is read only while it is there, so a
-- second run finds nothing to do).
drop function if exists private.shared_link_kept(uuid);
do $closed$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'invite_links' and column_name = 'closed_at') then
    execute 'delete from public.invite_links where closed_at is not null';
  end if;
end
$closed$;
alter table public.invite_links drop column if exists closed_at;
drop table if exists private.post_notices_owed;
