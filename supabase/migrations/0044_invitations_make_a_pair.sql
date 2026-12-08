-- VINTAGE · 0044 · an invitation makes a pair
--
-- What. redeem_invite_link (0016), the one way the app takes up an
-- invitation, now also has the inviter and the new member follow each
-- other, and the inviter's note names the new member. Same signature, the
-- same answers ('joined', 'already_member', 'unknown', 'own', 'closed'),
-- the same refusals, the same allowance check under the same lock.
--
-- Why. A new member used to arrive to an empty Home ("A quiet start"),
-- following nobody, and the inviter heard only that "Someone" had joined.
-- The person who asked them in is the one member they surely know.
--
-- How, after the membership is granted and the number drawn (0016, as it
-- was):
--   * Unless either has blocked the other, two follows are filed: new
--     member to inviter, inviter to new member. 0038's trigger sets each
--     status from the followee, as for any member's follow (auth.uid() is
--     the new member here). The new member is public at join (is_private
--     defaults false, 0006), so the inviter's follow is accepted; the new
--     member's follow of a private inviter is a request, which the inviter
--     answers as any other. Accepting it for them would let a leaked link
--     open a private account. The function runs as its owner, past
--     row-level security, so the block check is made here.
--   * Both accepted: the two "is following you" notices (notify_follow)
--     give way to the named notes. The welcome ends "You and <inviter>
--     follow each other." and the inviter's note says "<name> joined
--     VINTAGE on your invitation. You follow each other now."
--   * A request: it stays in the inviter's Activity and Requests, filed
--     already claimed (pushed_at set), so the inviter's one push is the
--     named note, "<name> joined VINTAGE on your invitation and asked to
--     follow you.", which push v5 opens on Requests.
--   * Across a block: no follows, and the note names nobody: "Someone
--     joined VINTAGE on your invitation.", with no actor.
-- Every push runs after the transaction commits (push_event through
-- pg_net, 0017), so a notice deleted or claimed here is never sent.
--
-- Locks. The inviter's row is held for update from the allowance check
-- on, as before; 0038's trigger takes that row only for no key update,
-- which this transaction already holds. The new member's row is theirs.
--
-- Not changed: join_with_invite, redeem_invite and create_invite (0039),
-- notify_follow and claim_push_token. Grants as 0016 made them: members
-- (authenticated) may run it, nobody else.
--
-- lock_timeout, as in 0023. No begin or commit of its own: the SQL editor
-- and the migration runner apply the file in one transaction. Idempotent:
-- create or replace.
--
-- Rollback: run 0016_invitations_and_places.sql lines 130 to 207 again
-- (the whole create or replace function public.redeem_invite_link
-- statement, as 0016 made it), then its grants, lines 222 to 232 (the
-- whole revoke statement and the four grants; create or replace keeps the
-- grants, and they are restated so the rollback stands on its own).
-- Follows already filed stay; either member can unfollow.

set local lock_timeout = '5s';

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

-- As 0016 left them: members may run it, nobody else.
revoke execute on function public.redeem_invite_link(text) from public, anon, authenticated;
grant execute on function public.redeem_invite_link(text) to authenticated;
