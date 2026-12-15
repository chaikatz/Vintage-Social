-- VINTAGE · 0056 · a new username, the old one kept
--
-- What. A member may change their own username, from Settings, through
-- one function, and the name they leave is kept for them for 14 days.
-- Six things:
--   1. private.username_changes: each change a member makes, the name
--      left, the name taken, when, and until when the name left is held
--      for them (held_until), or whether the change was a going back
--      (returned). It goes with the account (on delete cascade).
--   2. public.change_username(p_username): the one way a username
--      changes after sign-up. The rule is the one at sign-up (3 to 24
--      lowercase letters, numbers, dots or underscores, stored lowercase:
--      profiles.username's check) and the app's own (no dot first or
--      last, so a mention ends where the name does); what is typed is
--      trimmed and lowercased first, so names that differ only by case
--      or by spaces round them are one name. Only an approved member,
--      never a house account, and never the App Review account (its
--      username, app_review, is what private.shared_link_kept and the
--      owner's scripts 10, 13, 15, 17, 19, 20, 21 and 23 find it by).
--      Refused, in the member's words: a name another member has, a name
--      held for another member, a reserved name, and a name that is a
--      house account's or an admin's once dots and underscores are taken
--      out ("That username is taken."). Reserved: the invitation links'
--      list (public.reserved_invite_slugs) and app_review, each compared
--      with every dot, underscore and hyphen taken out, wherever they
--      stand, so admin_, _admin, vintage__social, a.pp_review and
--      app_review_ are reserved as admin, vintage-social and app_review
--      are. A name that only contains a reserved word (vintage.admins,
--      official.vintage, administrator, moderator) is not: the owner's
--      choice (APP_STORE_LAUNCH.md, "After 1.3 · Changing a username
--      (0056)"). At most one change every 14 days, counted from the last;
--      a second sooner is refused with the day it can be made ("You can
--      change your username again on 29 December.", the day in UTC, and
--      the moment itself as the error's detail, from which the app says
--      the day in the member's own time, as my_username's is said).
--   3. The hold. For 14 days after a change, the name left is the
--      member's alone: nobody else may take it, by this function, at
--      sign-up (handle_new_user gives the newcomer a suffixed name, as
--      for a name in use) or by the availability check the Apply and Join
--      forms make (username_available answers false). The member may go
--      back to it at any time while it is held, inside the 14 days too,
--      whatever else is true of it: even a name with a dot first or last,
--      which sign-up keeps from an email (dotty.) and the rule for a new
--      name would refuse. Going back ends that hold, holds nothing for
--      the name they leave (so no back and forth keeps two names), and
--      does not start the 14 days again. Nothing else names a member: an
--      application's desired_username is never written to a profile, and
--      an approval (decide_application) or an invitation taken up (0053,
--      0054) never changes a username, so they need no change.
--   4. public.my_username(): for Settings, the member's username, whether
--      they may change it, whether it is kept (the App Review account),
--      when they may next change it, and the name held for them and
--      until when.
--   5. public.username_now(p_username): for a link, a mention or a
--      recent search that names someone by a name they have left, while
--      it is held, the name they have now, so it still opens their
--      profile. Only for a member, only for a name nobody has now, and
--      never the name of a member who has blocked the one asking, or of
--      an account no longer approved. An admin is answered for any name
--      ever left, held or not, and whether or not someone has it now:
--      the name now of the member who left it last, for a removal request
--      that names someone by an old name (the admins' lookup says so when
--      the name has another member now).
--   6. public.username_available and public.handle_new_user, restated
--      with one change each: a held name counts as taken.
--
-- Why. The owner's request: "we need to allow users to change their
-- usernames". The 14 days, the hold and the going back are the defaults
-- chosen for it: a username is how members find, mention and invite one
-- another, so one that changed every day, or that someone else took the
-- moment it was left, would send people to the wrong member.
--
-- Older builds (1.1, 1.2, 1.3). They call nothing new, and nothing they
-- call changes signature or grants. username_available answers false for
-- a held name as well, so their Apply and Join forms say it is taken. A
-- link to a member's old name opens nobody on them ("Member not found"):
-- only a build that asks username_now follows it.
--
-- What is kept. private.username_changes: for each change, the member,
-- the name left, the name taken, when, and until when the old name is
-- held. It is kept with the account and deleted with it, so an account
-- deleted frees the names held for it at once. An admin can read a
-- member's former usernames (username_now, and the SQL in
-- SAFETY_OPERATIONS.md), for a removal request that names someone by one.
-- The Privacy Policy's "Account details." paragraph does not say so yet,
-- and must before this file runs on production (Order, below).
--
-- Security. One way to write a username: change_username runs as its
-- owner with an empty search_path, for members (authenticated) only, and
-- changes only its caller's row; members are granted no update of the
-- username column (0039 grants full_name, bio, avatar_url, city and
-- is_private, and 0041 show_member_no, as before). my_username and
-- username_now run as their owner with an empty search_path, for members
-- only, and read nothing but what they answer. username_changes is in
-- private, the schema the API does not publish: row-level security on,
-- no policies, nothing for members or signed-out visitors. The three
-- helpers in private run as their caller with an empty search_path and
-- are nobody's to call. username_available and handle_new_user keep
-- their owner, search_path and grants (create or replace keeps the
-- grants 0008 and 0018 left: anon may still ask username_available
-- before sign-up; nobody may call handle_new_user).
--
-- Races. No lock beyond the member's own row. The new username and the
-- hold on the old one are written in one transaction, so every reader
-- sees either the old name on the profile or the hold on it, and both
-- count as taken; each check reads both in one statement (or one stable
-- function), at one moment. Two members asking for the same new name at
-- once: the unique index on profiles.username decides, and the one who
-- loses is told "That username is taken." rather than the database's
-- words. One member asking twice at once: the second waits for the
-- first on the member's own row (for update), then finds the change made
-- and the 14 days begun. An advisory lock in handle_new_user was
-- considered and not taken: the owner's scripts make many accounts in
-- one transaction (08 makes 150; the harness's 09 makes 1,000).
--
-- Order. After 0054; 0055 is not needed, before or after. Only once the
-- Privacy Policy says what is kept now (What is kept, above): its new
-- words, the owner's or counsel's, live on the website, with
-- LEGAL_UPDATED their day (src/legal/documents.ts, built into
-- public/privacy.html by npm run build:legal). That is a release gate:
-- neither this file on production nor a build that offers Change
-- username submitted before it (APP_STORE_LAUNCH.md, "After 1.3 ·
-- Changing a username (0056)"). Then this file, on staging and then on
-- production, in the SQL Editor, before such a build reaches anyone:
-- until then such a build shows no Username row in Settings.
--
-- lock_timeout, as in 0023. No begin or commit of its own. Idempotent:
-- the table and its indexes if missing, every function replaced.
--
-- Rollback. supabase/tests/0056_rollback.sql, pasted whole into the SQL
-- editor (one run, one transaction, safe to run again). It puts back
-- 0002's username_available and 0001's handle_new_user, each with its
-- grants; then
--   drop function if exists public.username_now(text);
--   drop function if exists public.my_username();
--   drop function if exists public.change_username(text);
--   drop function if exists private.username_refusal(text, uuid);
--   drop function if exists private.username_held(text, uuid);
--   drop function if exists private.username_wait();
--   drop table if exists private.username_changes;
-- A username already changed stays as it is. The holds and the history
-- go: a name left is free to anyone at once, and an old name opens
-- nobody. The Privacy Policy's new words come out the same day.

set local lock_timeout = '5s';

-- 0023 made the schema and its grants; made here too only so that this
-- file never stops on its absence.
create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 1. how long: between two changes, and how long a name left is held
-- ---------------------------------------------------------------------------
-- The app keeps the same number (USERNAME_WAIT_DAYS, src/utils/validation.ts)
-- for its words; tests/usernames-0056.test.ts holds the two equal.
create or replace function private.username_wait()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '14 days' $$;
revoke execute on function private.username_wait() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. each change, and the name it holds
-- ---------------------------------------------------------------------------
create table if not exists private.username_changes (
  id           uuid primary key default gen_random_uuid(),
  member_id    uuid not null references public.profiles (id) on delete cascade,
  old_username text not null,
  new_username text not null,
  -- A going back to a name held: it holds nothing and does not start the wait.
  returned     boolean not null default false,
  changed_at   timestamptz not null default now(),
  -- Until when old_username is this member's alone; null for a going back.
  held_until   timestamptz
);
create index if not exists username_changes_member_idx on private.username_changes (member_id, changed_at desc);
create index if not exists username_changes_name_idx on private.username_changes (old_username, changed_at desc);
alter table private.username_changes enable row level security;
revoke all on private.username_changes from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. the helpers: whether a name is held, and why one may not be taken
-- ---------------------------------------------------------------------------
-- Whether a name is held now for a member other than p_member (null: for
-- anyone at all, as at sign-up).
create or replace function private.username_held(p_name text, p_member uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from private.username_changes c
                  where c.old_username = p_name and c.held_until > now()
                    and c.member_id is distinct from p_member)
$$;
revoke execute on function private.username_held(text, uuid) from public, anon, authenticated;

-- Why p_member may not take p_name (already trimmed and lowercased), or
-- null when they may: 'format', 'taken' or 'reserved'. A name held for
-- p_member is theirs to go back to, whatever else is true of it, so it is
-- asked first: it came from their own profile, which sign-up may have
-- given a dot first or last (handle_new_user keeps what an email gives),
-- and should another member have it all the same, the unique index says
-- so at the change. One stable function, so every question is asked of
-- one moment.
create or replace function private.username_refusal(p_name text, p_member uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when exists (select 1 from private.username_changes c
                  where c.member_id = p_member and c.old_username = p_name and c.held_until > now())
      then null
    when p_name is null or p_name !~ '^[a-z0-9_.]{3,24}$' or left(p_name, 1) = '.' or right(p_name, 1) = '.'
      then 'format'
    when exists (select 1 from public.profiles p where p.username = p_name and p.id is distinct from p_member)
      then 'taken'
    when private.username_held(p_name, p_member)
      then 'taken'
    -- A reserved word, or the App Review account's name, with every dot
    -- and underscore taken out wherever they stand (_admin, vintage__social,
    -- a.pp_review), as the words are with their hyphens taken out.
    when translate(p_name, '._', '') = 'appreview'
      or translate(p_name, '._', '') in (select translate(s.word, '-', '') from unnest(public.reserved_invite_slugs()) s(word))
      then 'reserved'
    -- A house account's or an admin's name with a dot or an underscore
    -- moved, added or taken out; an admin's own is theirs.
    when exists (select 1 from public.profiles h
                  where (h.is_house or h.role = 'admin') and h.id is distinct from p_member
                    and translate(h.username, '._', '') = translate(p_name, '._', ''))
      then 'taken'
    else null
  end
$$;
revoke execute on function private.username_refusal(text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. a member changes their username
-- ---------------------------------------------------------------------------
-- Answers the new username, whether a name is held for the member and
-- until when, and when the next change may be made.
create or replace function public.change_username(p_username text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me     uuid := auth.uid();
  v_old    text;
  v_status text;
  v_house  boolean;
  v_name   text;
  v_why    text;
  v_return boolean;
  v_next   timestamptz;
  v_held   text;
  v_until  timestamptz;
begin
  if v_me is null then
    raise exception 'Not signed in';
  end if;
  -- The member's own row, held: a second change at the same moment waits
  -- here, then finds this one made.
  select p.username, p.status, p.is_house into v_old, v_status, v_house
    from public.profiles p where p.id = v_me for update;
  if not found then
    raise exception 'Not signed in';
  end if;
  if v_house then
    raise exception 'A house account keeps its username.';
  end if;
  if v_status = 'suspended' then
    raise exception 'This account is suspended';
  end if;
  if v_status <> 'approved' then
    raise exception 'Only approved members can change their username.';
  end if;
  if v_old = 'app_review' then
    raise exception 'This account’s username is kept.';
  end if;

  v_name := lower(btrim(coalesce(p_username, '')));
  if v_name = v_old then
    raise exception 'That’s already your username.';
  end if;

  v_why := private.username_refusal(v_name, v_me);
  if v_why = 'format' then
    raise exception 'A username is 3 to 24 lowercase letters, numbers, dots or underscores, and cannot begin or end with a dot.';
  elsif v_why = 'reserved' then
    raise exception 'That username is reserved.';
  elsif v_why is not null then
    raise exception 'That username is taken.';
  end if;

  -- Going back to the name held for them: no wait.
  v_return := exists (select 1 from private.username_changes c
                       where c.member_id = v_me and c.old_username = v_name and c.held_until > now());
  if not v_return then
    select max(c.changed_at) + private.username_wait() into v_next
      from private.username_changes c where c.member_id = v_me and not c.returned;
    if v_next > now() then
      raise exception using
        message = 'You can change your username again on ' || to_char(v_next at time zone 'UTC', 'FMDD FMMonth') || '.',
        detail = to_char(v_next at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
    end if;
  end if;

  -- The unique index decides between two members asking for one name at once.
  begin
    update public.profiles set username = v_name where id = v_me;
  exception when unique_violation then
    raise exception 'That username is taken.';
  end;

  if v_return then
    update private.username_changes c set held_until = now()
     where c.member_id = v_me and c.old_username = v_name and c.held_until > now();
    insert into private.username_changes (member_id, old_username, new_username, returned, held_until)
    values (v_me, v_old, v_name, true, null);
  else
    insert into private.username_changes (member_id, old_username, new_username, returned, held_until)
    values (v_me, v_old, v_name, false, now() + private.username_wait());
  end if;

  select c.old_username, c.held_until into v_held, v_until
    from private.username_changes c
   where c.member_id = v_me and c.held_until > now()
   order by c.changed_at desc limit 1;
  select max(c.changed_at) + private.username_wait() into v_next
    from private.username_changes c where c.member_id = v_me and not c.returned;

  return jsonb_build_object(
    'username', v_name,
    'held', v_held,
    'held_until', v_until,
    'next_change_at', case when v_next > now() then v_next end);
end;
$$;
revoke execute on function public.change_username(text) from public, anon, authenticated;
grant execute on function public.change_username(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. what Settings shows
-- ---------------------------------------------------------------------------
-- Null for no caller or no profile.
create or replace function public.my_username()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'username', p.username,
    'can_change', p.status = 'approved' and not p.is_house and p.username <> 'app_review',
    'kept', p.username = 'app_review',
    'next_change_at', (select case when max(c.changed_at) + private.username_wait() > now()
                                   then max(c.changed_at) + private.username_wait() end
                         from private.username_changes c where c.member_id = p.id and not c.returned),
    'held', h.old_username,
    'held_until', h.held_until)
    from public.profiles p
    left join lateral (select c.old_username, c.held_until from private.username_changes c
                        where c.member_id = p.id and c.held_until > now()
                        order by c.changed_at desc limit 1) h on true
   where p.id = auth.uid()
$$;
revoke execute on function public.my_username() from public, anon, authenticated;
grant execute on function public.my_username() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. an old name, followed to the member who left it
-- ---------------------------------------------------------------------------
-- For a member, a name nobody has now: the name of the member who last
-- left it, while it is held for them, if they are approved and have not
-- blocked the one asking. For an admin, any name ever left, whether or
-- not someone has it now: the name now of the member who left it last
-- (the admins' removal lookup tells the two apart). Otherwise null.
create or replace function public.username_now(p_username text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  with asked as (
    select lower(btrim(coalesce(p_username, ''))) as name,
           auth.uid() as me,
           public.is_admin(auth.uid()) as admin
  )
  select p.username
    from asked a
    join private.username_changes c on c.old_username = a.name
    join public.profiles p on p.id = c.member_id
   where public.is_active_member(a.me)
     and (a.admin or not exists (select 1 from public.profiles q where q.username = a.name))
     and (c.held_until > now() or a.admin)
     and (a.admin or (p.status = 'approved'
                      and not exists (select 1 from public.blocks b where b.blocker_id = p.id and b.blocked_id = a.me)))
   order by c.changed_at desc
   limit 1
$$;
revoke execute on function public.username_now(text) from public, anon, authenticated;
grant execute on function public.username_now(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. the Apply and Join forms' check: a held name is taken
-- ---------------------------------------------------------------------------
-- As 0002 made it, and: a name held for a member other than the caller is
-- not available (to its own member it is, as theirs to go back to). One
-- statement, so both are asked of one moment. Its grants (0008: anon and
-- authenticated) are kept by create or replace.
create or replace function public.username_available(p_username text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select not exists (
    select 1 from public.profiles where username = lower(p_username)
  ) and not private.username_held(lower(p_username), auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- 8. sign-up: a held name is taken
-- ---------------------------------------------------------------------------
-- As 0001 made it, but for the one condition: a name held for a member
-- is suffixed, as a name in use is. Its grants (none: 0018) are kept by
-- create or replace. No reserved list here: sign-up is as it was, and a
-- newcomer may still take a reserved word nobody has (older than 0056; a
-- follow-up for the owner, APP_STORE_LAUNCH.md).
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_username text;
begin
  v_username := lower(coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1)));
  v_username := regexp_replace(v_username, '[^a-z0-9_.]', '', 'g');
  if char_length(v_username) < 3 then
    v_username := 'member_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  -- Guarantee uniqueness by suffixing if taken, or held for a member (0056).
  if exists (select 1 from public.profiles where username = v_username) or private.username_held(v_username, null) then
    v_username := substr(v_username, 1, 16) || '_' || substr(replace(new.id::text, '-', ''), 1, 6);
  end if;

  insert into public.profiles (id, username, full_name)
  values (new.id, v_username, new.raw_user_meta_data ->> 'full_name');
  return new;
end;
$$;
