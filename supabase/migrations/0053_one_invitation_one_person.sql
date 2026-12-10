-- VINTAGE · 0053 · an invitation for one person
--
-- What. public.invitations: one row for each person a member invites,
-- with a code like k7mq-x2pd-9hrt (twelve characters of
-- abcdefghijkmnpqrstuvwxyz23456789, about sixty bits, from the random
-- bytes of gen_random_uuid()). The member makes it, the one person who
-- joins with it spends it, the member may cancel it while it is unused,
-- and it lapses 30 days after it was made. Members make, list and cancel
-- their own (create_invitation, my_invitations, cancel_invitation), and
-- close their old shared link (close_shared_link). Joining runs one core,
-- private.take_up_invitation, which keeps everything 0044 does (the
-- approval, the application settled, the number, the pair's follows, the
-- named notes) and 0051's refusals, behind two doors: redeem_invitation,
-- with every answer, for 1.3; and redeem_invite_link, with the five
-- answers 1.1 and 1.2 know.
--
-- Why. A link shared with everyone let in as many people as it had
-- invitations: a link that leaked let in fifty. Now an invitation that
-- leaks lets in one.
--
-- The shared links (the owner's decision B). Links already sent
-- (vintagesocial.app/i/<name>) keep letting people in, within the
-- member's invitations (joins plus unused one-person invitations), until
-- the end of the day kept in app_settings('shared_links_until') (UTC),
-- which the owner sets with supabase/production/23_shared_links_until.sql;
-- with none set they stay open. An account listed in
-- app_settings('shared_links_kept') is never closed: the App Review
-- account, which App Review joins with (the review notes' REVIEW-CODE).
-- After the day, invite_link_owner names nobody for a shared link,
-- redeem_invite_link answers unknown, join_with_invite false, and
-- ensure_invite_link hands 1.1 and 1.2 an allowance equal to what is used,
-- so those builds stop offering a link that lets no one in. The 1.3 app
-- never offers a shared link; it lets a member close their old one.
-- (0054 closes it by marking it, invite_links.closed_at, not by deleting
-- it as close_shared_link does here, so it stays closed on every build;
-- and keeps the App Review account's link open by its username too, out
-- of reach of Close it.)
--
-- One allowance. private.invitations_held(member) = the members who
-- joined on their invitations + their live unused one-person invitations
-- (not used, not cancelled, not lapsed). A new one-person invitation needs
-- held < allowance; a shared link admits while held < allowance; a
-- one-person invitation admits while joins < allowance (its place was held
-- when it was made). admin_set_invite_quota (0016) taking an allowance
-- down cancels the newest unused invitations beyond it. create_invite (the
-- old codes, 0039) counts unused one-person invitations too.
--
-- Who invited whom. profiles.invited_by, as before, and the invitation's
-- used_by and used_at.
--
-- Nothing about the person invited. An invitation holds no name, email or
-- note about the person it is for: a code, who made it, when, when it
-- lapses, and whether and by whom it was used, or when it was cancelled.
--
-- Older builds (1.1, 1.2). Every function they call keeps its signature
-- and its answers: redeem_invite_link (its answers mapped, below),
-- invite_link_owner (a live one-person code names its member, and is
-- open; a used, cancelled, lapsed or unknown one names nobody),
-- ensure_invite_link, set_invite_slug and invite_slug_status (a suffix
-- that is an invitation's code is taken), rotate_invite_link. Their join,
-- the web page and paste all take a code as they take a link's ending, so
-- an invitation made on 1.3 works on every build. redeem_invite_link maps
-- the answers they do not know (src/utils/invitationReasons.ts, fixed in
-- those builds, shows anything else as unknown):
--   joined, already_member, unknown, own, closed   as they are
--   used, expired                                  closed  ("no longer open": true)
--   cancelled, ended                               unknown ("… the link may have been
--                                                           replaced by the member who sent it")
--
-- Security. public.invitations: row-level security on, no policies,
-- nothing for members or signed-out visitors; members reach it only
-- through the functions. create_invitation, my_invitations,
-- cancel_invitation, redeem_invitation and close_shared_link run as their
-- owner with an empty search_path, for members (authenticated) only.
-- invite_link_owner keeps its grant (signed-out visitors: the invitation
-- page). The helpers in private are nobody's to call.
--
-- Order. After 0051 and push version 6. Before the 1.3 app reaches
-- anyone (App Review uses production): until then 1.3's Invitations says
-- invitations aren't ready on the server, and joining falls back to
-- redeem_invite_link.
--
-- lock_timeout, as in 0023. No begin or commit of its own. Idempotent: the
-- table and its indexes if missing, every function replaced.
--
-- Rollback. supabase/tests/0053_rollback.sql, pasted whole into the SQL
-- editor (one run, one transaction, safe to run again), after 0054's
-- (supabase/tests/0054_rollback.sql): while 0054 is there it stops at its
-- first statement, changing nothing. It runs:
--   drop function if exists public.create_invitation();
--   drop function if exists public.my_invitations();
--   drop function if exists public.cancel_invitation(uuid);
--   drop function if exists public.redeem_invitation(text);
--   drop function if exists public.close_shared_link();
-- then puts back 0051's redeem_invite_link and join_with_invite, 0012's
-- invite_slug_status, ensure_invite_link and invite_link_owner, 0039's
-- create_invite and 0016's admin_set_invite_quota, each with its grants,
-- then
--   drop function if exists private.take_up_invitation(text);
--   drop function if exists private.invitations_held(uuid);
--   drop function if exists private.shared_link_open(uuid);
--   drop function if exists private.invitation_by_code(text);
--   drop function if exists private.new_invitation_code();
--   drop table if exists public.invitations;
-- One-person invitations made meanwhile stop working: whoever holds one is
-- told the invitation isn't one we know. Every shared link opens again
-- (the closing day in app_settings is left, and does nothing; script 23's
-- undo deletes it). 17_release_1_2_verify.sql row 1 then reads
-- redeem_invite_link's own source again, as it did before.

set local lock_timeout = '5s';

-- 0023 made the schema and its grants; made here too only so that this
-- file never stops on its absence.
create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 1. an invitation for one person
-- ---------------------------------------------------------------------------
create table if not exists public.invitations (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique check (code ~ '^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$'),
  created_by   uuid not null references public.profiles (id) on delete cascade,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  used_by      uuid references public.profiles (id) on delete set null,
  used_at      timestamptz,
  cancelled_at timestamptz,
  check (used_at is null or cancelled_at is null)
);
create index if not exists invitations_created_by_idx on public.invitations (created_by, created_at desc);
create index if not exists invitations_used_by_idx on public.invitations (used_by) where used_by is not null;
alter table public.invitations enable row level security;
revoke all on public.invitations from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. the helpers (nobody's to call: the functions below run them as owner)
-- ---------------------------------------------------------------------------
-- A new code: twelve of gen_random_uuid()'s bytes, leaving out the two
-- that carry its version and variant bits, each into the 32 letters and
-- digits that cannot be misread (no l, o, 0 or 1), hyphens after the
-- fourth and eighth. 256 is a multiple of 32, so every letter is as
-- likely as any other.
create or replace function private.new_invitation_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  c_alphabet constant text := 'abcdefghijkmnpqrstuvwxyz23456789';
  v_bytes bytea := uuid_send(gen_random_uuid());
  v_code  text := '';
  i       integer;
begin
  foreach i in array array[0, 1, 2, 3, 4, 5, 7, 9, 10, 11, 12, 13] loop
    v_code := v_code || substr(c_alphabet, 1 + get_byte(v_bytes, i) % 32, 1);
  end loop;
  return substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4) || '-' || substr(v_code, 9, 4);
end
$$;

-- The invitation a code names, or null. As typed or pasted: any case,
-- spaces around it, and without its hyphens (twelve letters and digits)
-- when that is no shared link's name.
create or replace function private.invitation_by_code(p_code text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_id   uuid;
begin
  select i.id into v_id from public.invitations i where i.code = v_code;
  if v_id is null and v_code ~ '^[a-z0-9]{12}$'
     and not exists (select 1 from public.invite_links l where l.slug = v_code) then
    select i.id into v_id from public.invitations i
     where i.code = substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4) || '-' || substr(v_code, 9, 4);
  end if;
  return v_id;
end
$$;

-- One allowance: the members who joined on this member's invitations, and
-- their one-person invitations not used, not cancelled and not lapsed.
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

-- Whether this member's shared link (from before 1.3) still lets anyone
-- in: always for an account listed in shared_links_kept (the App Review
-- account); otherwise until the end of the day in shared_links_until, and
-- while none is set, or what is set is not a day as script 23 writes it.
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

-- Taking up an invitation, by either door: a one-person code or a shared
-- link's name. Runs as its caller, which is always one of the two doors
-- below (each runs as its owner). Answers:
--   joined          membership granted now, and the invitation spent
--   already_member  the caller was already a member; nothing spent
--   unknown         no such invitation or link, or its member is not one now
--   own             the caller's own invitation
--   closed          its member's invitations are all taken up
--   used            a one-person invitation someone has joined with
--   cancelled       a one-person invitation its member cancelled
--   expired         a one-person invitation nobody used within 30 days
--   ended           a shared link past the day shared links closed
-- The inviter's row is held for the check and the spend, so two people at
-- the same moment cannot both take the last place, and the invitation's
-- own row is held too, so two people cannot both spend one invitation.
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

revoke execute on function
  private.new_invitation_code(),
  private.invitation_by_code(text),
  private.invitations_held(uuid),
  private.shared_link_open(uuid),
  private.take_up_invitation(text)
from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. joining: 1.3's door, and the door 1.1 and 1.2 use
-- ---------------------------------------------------------------------------
create or replace function public.redeem_invitation(p_code text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return private.take_up_invitation(p_code);
end
$$;
revoke execute on function public.redeem_invitation(text) from public, anon, authenticated;
grant execute on function public.redeem_invitation(text) to authenticated;

-- The same, with the answers builds 1.1 and 1.2 know: their sentences are
-- fixed in those builds (src/utils/invitationReasons.ts at 7fd2fd0), and
-- anything else they show as unknown. A used or lapsed invitation is "no
-- longer open" (closed); a cancelled one, or a shared link past its day,
-- may have been "replaced by the member who sent it" (unknown).
create or replace function public.redeem_invite_link(p_slug text)
returns text
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_answer text;
begin
  v_answer := private.take_up_invitation(p_slug);
  return case v_answer
           when 'used' then 'closed'
           when 'expired' then 'closed'
           when 'cancelled' then 'unknown'
           when 'ended' then 'unknown'
           else v_answer
         end;
end;
$$;
-- As 0016 and 0044 left them: members may run it, nobody else.
revoke execute on function public.redeem_invite_link(text) from public, anon, authenticated;
grant execute on function public.redeem_invite_link(text) to authenticated;

-- As 0051 made it, and: a shared link past its day lets no one in, and
-- the count is the one allowance (unused one-person invitations hold
-- their places).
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
-- As 0012 and 0051 left it: members may run it, nobody else.
revoke execute on function public.join_with_invite(text) from public, anon, authenticated;
grant execute on function public.join_with_invite(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. the old functions, counting the one allowance
-- ---------------------------------------------------------------------------
-- As 0039 made it, and: unused one-person invitations hold their places.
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
       + (select count(*) from public.invitations j
           where j.created_by = v_user and j.used_at is null and j.cancelled_at is null and j.expires_at > now())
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
-- As 0008 and 0039 left it: members may run it, nobody else.
revoke execute on function public.create_invite() from public, anon, authenticated;
grant execute on function public.create_invite() to authenticated;

-- As 0012 made it, and: a suffix that is an invitation's code, with or
-- without its hyphens, is taken.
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
  if exists (
    select 1 from public.invitations i
    where i.code = v_slug
       or (v_slug ~ '^[a-z0-9]{12}$'
           and i.code = substr(v_slug, 1, 4) || '-' || substr(v_slug, 5, 4) || '-' || substr(v_slug, 9, 4))
  ) then
    return 'taken';
  end if;
  return 'ok';
end;
$$;
revoke execute on function public.invite_slug_status(text) from public, anon, authenticated;
grant execute on function public.invite_slug_status(text) to authenticated;

-- As 0012 made it, and: used is the one allowance held; past the day the
-- shared links closed, the allowance 1.1 and 1.2 are told is what is
-- used, so they say none is left.
create or replace function public.ensure_invite_link()
returns table (slug text, allowance integer, used integer)
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_user  uuid := auth.uid();
  v_slug  text;
  v_from  text;
  v_held  integer;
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
        exit when not exists (select 1 from public.invite_links where invite_links.slug = v_slug)
              and private.invitation_by_code(v_slug) is null;
      end loop;
    end if;
    insert into public.invite_links (owner_id, slug) values (v_user, v_slug)
    on conflict (owner_id) do nothing;
    select l.slug into v_slug from public.invite_links l where l.owner_id = v_user;
  end if;

  v_held := private.invitations_held(v_user);
  return query
  select v_slug,
         case when private.shared_link_open(v_user) then p.invite_quota else v_held end,
         v_held
  from public.profiles p where p.id = v_user;
end;
$$;
revoke execute on function public.ensure_invite_link() from public, anon, authenticated;
grant execute on function public.ensure_invite_link() to authenticated;

-- As 0012 made it, and: a live one-person code names its member and is
-- open while their joins are under their allowance; a used, cancelled or
-- lapsed one names nobody, as an unknown one. A shared link past its day
-- names nobody; before it, it is open while the one allowance has room.
-- Still says as little as it can: a name, and whether the door is open.
create or replace function public.invite_link_owner(p_slug text)
returns table (inviter text, open boolean)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_inv   uuid;
  v_owner uuid;
  v_name  text;
  v_quota integer;
  v_used  integer;
begin
  v_inv := private.invitation_by_code(p_slug);
  if v_inv is not null then
    select i.created_by into v_owner from public.invitations i
     where i.id = v_inv and i.used_at is null and i.cancelled_at is null and i.expires_at > now();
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
    return;
  end if;

  select l.owner_id into v_owner
  from public.invite_links l where l.slug = lower(trim(coalesce(p_slug, '')));

  if v_owner is null or not private.shared_link_open(v_owner) then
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

  v_used := private.invitations_held(v_owner);
  return query select v_name, (v_used < v_quota);
end;
$$;
-- As 0012 left it: the invitation page reads it before its visitor has an account.
revoke execute on function public.invite_link_owner(text) from public, anon, authenticated;
grant execute on function public.invite_link_owner(text) to anon, authenticated;

-- As 0016 made it, and: an allowance taken down below what the member
-- holds cancels their newest unused invitations, so what they hold fits.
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
  update public.invitations set cancelled_at = now()
   where id in (select i.id from public.invitations i
                 where i.created_by = p_profile_id and i.used_at is null and i.cancelled_at is null
                   and i.expires_at > now()
                 order by i.created_at desc, i.id desc
                 limit greatest(0, private.invitations_held(p_profile_id) - p_quota));
  return p_quota;
end;
$$;
-- As 0016 left it: admins call it through the app (it answers anyone else 'Admins only').
revoke execute on function public.admin_set_invite_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.admin_set_invite_quota(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. a member's own invitations
-- ---------------------------------------------------------------------------
-- An invitation for one person: its id, its code and when it lapses.
create or replace function public.create_invitation()
returns table (id uuid, code text, expires_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user    uuid := auth.uid();
  v_quota   integer;
  v_code    text;
  v_id      uuid;
  v_expires timestamptz;
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  if not public.is_active_member(v_user) then
    raise exception 'Only approved members have invitations';
  end if;

  -- The member's row held while counting: a second call waits, and counts this one's.
  select p.invite_quota into v_quota from public.profiles p where p.id = v_user for update;
  if private.invitations_held(v_user) >= v_quota then
    raise exception 'You have no invitations left.';
  end if;

  -- A code no invitation and no shared link has, with or without its hyphens.
  loop
    v_code := private.new_invitation_code();
    exit when not exists (select 1 from public.invitations i where i.code = v_code)
          and not exists (select 1 from public.invite_links l where l.slug in (v_code, replace(v_code, '-', '')));
  end loop;

  insert into public.invitations as i (code, created_by, expires_at)
  values (v_code, v_user, now() + interval '30 days')
  returning i.id, i.expires_at into v_id, v_expires;

  return query select v_id, v_code, v_expires;
end
$$;
revoke execute on function public.create_invitation() from public, anon, authenticated;
grant execute on function public.create_invitation() to authenticated;

-- The member's unused invitations (newest first, two hundred at most),
-- whether another can be made ("left": the app shows no number), and their
-- old shared link while it still lets people in, with the day it closes
-- (null: no day set, or kept open for good).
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

-- Cancel one of the member's own unused invitations: true when it was.
-- Its place is free again at once.
create or replace function public.cancel_invitation(p_id uuid)
returns boolean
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
  update public.invitations i set cancelled_at = now()
   where i.id = p_id and i.created_by = v_user and i.used_at is null and i.cancelled_at is null;
  return found;
end
$$;
revoke execute on function public.cancel_invitation(uuid) from public, anon, authenticated;
grant execute on function public.cancel_invitation(uuid) to authenticated;

-- Close the member's old shared link: no one else joins through it.
-- Everyone who joined on it stays theirs (profiles.invited_by).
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
