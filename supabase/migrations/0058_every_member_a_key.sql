-- VINTAGE · 0058 · every member a key
--
-- What. Every accepted member holds a key, given by the club itself: nobody
-- issues keys by hand any more. Its Nº is the member's own member number,
-- any number from 1 (0057 numbered them 1 to 100). Five changes, and
-- nothing else:
--   1. public.member_keys.key_no: a whole number from 1. 0057's check
--      (key_no between 1 and 100), member_keys_key_no_check, is replaced
--      by one of the same name (key_no >= 1).
--   2. public.admin_issue_key and public.admin_set_key_status: 0057's, as
--      they were, but for the number they take, a whole number from 1
--      ("A key’s number is a whole number from 1."), and the Nº in their
--      refusals, written whole past 999 ("Nº 1204 is already issued.", not
--      "Nº 120"), as the app and the Wallet card write it (keyNumberText).
--      admin_issue_key refuses one Nº more: another member's number ("Nº 012
--      is another member’s number."), kept for that member even while no
--      key holds it (theirs lost or revoked), so a key issued by hand never
--      takes a number a member has.
--   3. private.give_member_key(p_member): gives a member their key: Nº
--      their member number, issued now, by the club (issued_by null, as no
--      admin issued it), with a new door code; and files the Activity note
--      in the owner's words, "You’ve received your Vintage Key." (0057's:
--      the push function, version 8, pushes it, and it opens their key).
--      Only to an approved member with a member number who is not a house
--      account; only to a member who never held a key (a member whose key
--      was reported lost or revoked is the admins' to issue again, in
--      Admin → Keys); and only while no live key (made or issued) holds
--      that Nº (a key issued by hand under it, before the member was given
--      that number, is the admins' to settle: a warning in the database's
--      log names the member's id). True when it gave one; false, with no
--      note, otherwise.
--   4. A trigger on public.profiles, profiles_member_gets_their_key: after
--      a profile is inserted, or its status or member_no updated, when the
--      row is now an approved member with a number and not a house account
--      and was not one before, private.member_gets_their_key gives them
--      their key at once. A member is let in (an application approved, an
--      invitation or a link redeemed) by two writes in one transaction: the
--      status, then the number (assign_member_no, 0007 and 0011: a plain
--      update after the status, with no trigger of its own). The second
--      gives the key, so the trigger sees the number. A suspended member
--      let back in who never held a key is given theirs then.
--   5. Every member approved now, with a member number, not a house
--      account: given their key as this file runs, in member number order,
--      each told by the same note. 0017's activity trigger pushes the notes:
--      the owner wants every member told.
-- The App Review account (approved, with no member number) is given none,
-- as before; Admin → Keys can still issue it one by name, under a Nº that
-- is no member's number. A Nº above every member's number is a later
-- member's own: that member would be given none, so Admin → Keys (build 78)
-- says so before it is issued, and asks for a Nº far above the members'.
--
-- Why. The owner, after build 77 (17 December 2026): every accepted member
-- should get a key, without anyone handing it out: "it should just be part
-- of the game". Build 77 issued keys by hand (Admin → Keys), one at a time
-- or to the first hundred at once, each member's own number as its Nº.
-- The keys are digital, so there is nothing to hand over: from this file
-- the club gives each member theirs the moment they are let in.
--
-- Older builds (1.1 to 1.4, builds 75 to 77). Nothing they call changes
-- shape: no table, column, policy or grant is added or taken away, and the
-- two admin functions take and answer what they did. Builds 76 and 77: a
-- member given their key sees it as one issued by hand (the key line, the
-- key screen, the Wallet card); Admin → Keys lists it, issued by nobody;
-- its "Issue keys to the first hundred" finds nothing left to issue;
-- issuing by name still refuses a number above 100 on the phone, before
-- asking; and a Nº that is another member's number is refused, in the
-- database's words, as any refusal is shown. Builds 75 and earlier know
-- nothing of keys: they show the note in Activity as an admin's note, and
-- its notice, tapped, opens the app at home (/key is an address they do not
-- know, and such an address goes home: app/+not-found.tsx, since before
-- 1.1).
--
-- What is kept. Nothing new: a key's row as 0057 keeps it, issued_by and
-- status_changed_by empty for a key the club gave. The Nº is the member's
-- own number, which 0041 shows to other members only by the member's
-- choice: it is on their own key and their Wallet card, and in the admins'
-- Keys and Reception, as build 77's "Issue keys to the first hundred" made
-- it (the owner's choice), never where other members see it.
--
-- Security. No row-level security, policy or grant changes, and no
-- function is added to public. admin_issue_key and admin_set_key_status
-- keep their grants (members, authenticated; each answers anyone but an
-- admin 'Admins only'), restated as 0057 has them. The two new functions
-- are in private, nobody's to call (execute revoked from public, anon and
-- authenticated, and granted to no one), and run as their owner with an
-- empty search_path: give_member_key writes member_keys and activity,
-- which no member may; the trigger's function runs whoever wrote the
-- profile, so that a status written by any role gives the key. Neither
-- answers a door code. The member numbers, their sequence and
-- assign_member_no are read, never written or called.
--
-- Races. A member let in while this file runs: the trigger, once made,
-- holds a lock on profiles until the file commits, so the admission waits,
-- then gives the key itself; none is missed between the trigger and the
-- members given theirs below. Two gives for one member at one moment, or a
-- give and an admin issuing that member a key by name: the live-holder
-- index decides, and the give that loses returns false, with no note. An
-- admin issuing by name, at the moment a member is let in, the Nº that is
-- the member's number: the live-Nº index decides; if the admin wins, the
-- member is given none (a warning in the database's log names them, and the
-- admins settle it, in Admin → Keys); if the give wins, the admin is told
-- "Nº 014 is already issued.". A key that cannot be given for any other
-- reason never stops a member being let in: the trigger's function lets the
-- admission through without the key, with a warning in the database's log,
-- and Admin → Keys shows the member holding none.
--
-- Order. After 0057. Deploy build 78's wallet-pass and wallet functions
-- first: their card says "One of the first hundred keys." only for Nº 1
-- to 100, and build 77's says it for every Nº. Then this file, on staging
-- and then on production, in the SQL Editor: every member is told the
-- moment it runs (build 77 and later open their key from the note). To
-- undo 0057 after this file, undo this file first.
--
-- lock_timeout, as in 0023. No begin or commit of its own. Idempotent: the
-- check replaced by its name, every function replaced, the trigger made
-- again; and the members given their key below are only those who never
-- held one, so a second run gives no key twice and tells nobody twice.
--
-- Rollback. supabase/tests/0058_rollback.sql, pasted whole into the SQL
-- editor (one run, one transaction, safe to run again). It first checks
-- that no key is numbered above 100, and if one is, says so and changes
-- nothing (0057's check allows 1 to 100 only). Otherwise it runs
--   drop trigger if exists profiles_member_gets_their_key on public.profiles;
--   drop function if exists private.member_gets_their_key();
--   drop function if exists private.give_member_key(uuid);
-- then puts back 0057's admin_issue_key and admin_set_key_status, with
-- their grants, and 0057's check (key_no between 1 and 100). The keys the
-- club gave stay, as if issued by hand, with their notes; from then on, a
-- member let in is given none until an admin issues it.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. a key's Nº: a whole number from 1
-- ---------------------------------------------------------------------------
-- 0057's check, by the name PostgreSQL gave it, replaced by one of the same
-- name; run again, the same.
alter table public.member_keys drop constraint if exists member_keys_key_no_check;
alter table public.member_keys add constraint member_keys_key_no_check check (key_no >= 1);

-- ---------------------------------------------------------------------------
-- 2. the admins: a key issued by name, and a key's status
-- ---------------------------------------------------------------------------
-- 0057's, as it was, but for the number it takes (a whole number from 1),
-- the Nº in its refusals (written whole past 999), and one refusal more: a
-- Nº that is another member's number ("Nº 012 is another member’s
-- number."), kept for them even while no key holds it. A key issued to a
-- member at the handover, by its Nº, which the admin gives (the member's
-- own number when the owner chooses so). Only an approved member, never a
-- house account; a member number is not needed (the App Review account
-- may be given one: the owner's choice). A Nº made and not yet handed over
-- (status made, a chip perhaps bound) is the same row, handed over;
-- otherwise a new row, with a new door code. Never touches the member's
-- number or its sequence.
create or replace function public.admin_issue_key(p_key_no integer, p_member uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me   uuid := auth.uid();
  v_held integer;
  v_made uuid;
  v_key  uuid;
begin
  if not public.is_admin((select auth.uid())) then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_key_no is null or p_key_no < 1 then
    raise exception 'A key’s number is a whole number from 1.';
  end if;
  if not exists (select 1 from public.profiles p
                  where p.id = p_member and p.status = 'approved' and not p.is_house) then
    raise exception 'Only an approved member can hold a key.';
  end if;
  if exists (select 1 from public.member_keys k where k.key_no = p_key_no and k.status = 'issued') then
    raise exception '% is already issued.', 'Nº ' || lpad(p_key_no::text, greatest(3, char_length(p_key_no::text)), '0');
  end if;
  select k.key_no into v_held
    from public.member_keys k
   where k.holder_id = p_member and k.status = 'issued';
  if v_held is not null then
    raise exception 'They already hold %.', 'Nº ' || lpad(v_held::text, greatest(3, char_length(v_held::text)), '0');
  end if;
  -- A Nº that is another member's number is theirs alone (every member's
  -- key is their own number), even while no key holds it.
  if exists (select 1 from public.profiles p where p.member_no = p_key_no and p.id <> p_member) then
    raise exception '% is another member’s number.', 'Nº ' || lpad(p_key_no::text, greatest(3, char_length(p_key_no::text)), '0');
  end if;

  -- The two partial unique indexes decide between two admins at one moment;
  -- the one who loses is told in the admins' words.
  begin
    select k.id into v_made
      from public.member_keys k
     where k.key_no = p_key_no and k.status = 'made'
       for update;
    if v_made is not null then
      update public.member_keys k
         set status = 'issued', holder_id = p_member, issued_at = now(), issued_by = v_me,
             status_changed_at = now(), status_changed_by = v_me, pass_updated_at = now()
       where k.id = v_made
      returning k.id into v_key;
    else
      insert into public.member_keys (key_no, holder_id, status, door_code, issued_at, issued_by,
                                      status_changed_at, status_changed_by, pass_updated_at)
      values (p_key_no, p_member, 'issued', private.new_door_code(), now(), v_me, now(), v_me, now())
      returning id into v_key;
    end if;
  exception when unique_violation then
    select k.key_no into v_held
      from public.member_keys k
     where k.holder_id = p_member and k.status = 'issued';
    if v_held is not null then
      raise exception 'They already hold %.', 'Nº ' || lpad(v_held::text, greatest(3, char_length(v_held::text)), '0');
    end if;
    raise exception '% is already issued.', 'Nº ' || lpad(p_key_no::text, greatest(3, char_length(p_key_no::text)), '0');
  end;

  -- The member is told, in the owner's words (17 December 2026): an
  -- Activity note, which the push function sends (version 8) and which
  -- opens their key. Every issue tells them, a new key after a lost one too.
  insert into public.activity (recipient_id, type, message)
  values (p_member, 'moderation', 'You’ve received your Vintage Key.');

  return private.key_record(v_key);
end
$$;
revoke execute on function public.admin_issue_key(integer, uuid) from public, anon, authenticated;
grant execute on function public.admin_issue_key(integer, uuid) to authenticated;

-- 0057's, as it was, but for the number it takes and the Nº in its
-- refusal. A live key (made or issued) marked lost or revoked: its card
-- stops working at Reception at once. The holder is kept, as the record of
-- whose it was.
create or replace function public.admin_set_key_status(p_key_no integer, p_status text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me  uuid := auth.uid();
  v_key uuid;
begin
  if not public.is_admin((select auth.uid())) then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('lost', 'revoked') then
    raise exception 'A key is marked lost or revoked.';
  end if;
  if p_key_no is null or p_key_no < 1 then
    raise exception 'A key’s number is a whole number from 1.';
  end if;
  select k.id into v_key
    from public.member_keys k
   where k.key_no = p_key_no and k.status in ('made', 'issued')
     for update;
  if v_key is null then
    raise exception '% isn’t issued.', 'Nº ' || lpad(p_key_no::text, greatest(3, char_length(p_key_no::text)), '0');
  end if;
  update public.member_keys k
     set status = p_status, status_changed_at = now(), status_changed_by = v_me, pass_updated_at = now()
   where k.id = v_key;
  return private.key_record(v_key);
end
$$;
revoke execute on function public.admin_set_key_status(integer, text) from public, anon, authenticated;
grant execute on function public.admin_set_key_status(integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. a member given their key
-- ---------------------------------------------------------------------------
-- Their own number as its Nº, issued now by the club, with a new door code,
-- and the note that tells them. Nothing, and false, for anyone but an
-- approved member with a number who is not a house account; for a member
-- who ever held a key (lost or revoked: the admins issue it again); and
-- while a live key holds the Nº, which says so in the database's log, by
-- the member's id (a Nº issued by hand before they were given that
-- number: the admins' to settle). Two gives at one moment: the partial
-- unique indexes decide, and the one that loses gives nothing and tells
-- nobody.
create or replace function private.give_member_key(p_member uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_no integer;
begin
  select p.member_no into v_no
    from public.profiles p
   where p.id = p_member and p.status = 'approved' and not p.is_house and p.member_no is not null;
  if v_no is null then
    return false;
  end if;
  if exists (select 1 from public.member_keys k where k.holder_id = p_member) then
    return false;
  end if;
  if exists (select 1 from public.member_keys k where k.key_no = v_no and k.status in ('made', 'issued')) then
    raise warning 'No key given to member %: a live key holds their number. Settle it in Admin → Keys.', p_member;
    return false;
  end if;

  begin
    insert into public.member_keys (key_no, holder_id, status, door_code, issued_at, issued_by,
                                    status_changed_at, status_changed_by, pass_updated_at)
    values (v_no, p_member, 'issued', private.new_door_code(), now(), null, now(), null, now());
  exception when unique_violation then
    -- Theirs given at the same moment: nothing to say. Their Nº issued by
    -- hand at that moment: said, as above.
    if not exists (select 1 from public.member_keys k where k.holder_id = p_member and k.status = 'issued') then
      raise warning 'No key given to member %: a live key holds their number. Settle it in Admin → Keys.', p_member;
    end if;
    return false;
  end;

  -- The owner's words, as admin_issue_key files them: pushed (version 8),
  -- and it opens their key.
  insert into public.activity (recipient_id, type, message)
  values (p_member, 'moderation', 'You’ve received your Vintage Key.');
  return true;
end
$$;
revoke execute on function private.give_member_key(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. a member let in is given their key
-- ---------------------------------------------------------------------------
-- After the write that makes a profile an approved member with a number
-- (the trigger's when), unless it was one already. A key that cannot be
-- given never stops the member being let in: the admission goes through
-- without it, a warning says why in the database's log, and Admin → Keys
-- shows the member holding none.
create or replace function private.member_gets_their_key()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status = 'approved' and old.member_no is not null and not old.is_house then
      return null;
    end if;
  end if;
  begin
    perform private.give_member_key(new.id);
  exception when others then
    raise warning 'No key given to member %: % (%)', new.id, sqlerrm, sqlstate;
  end;
  return null;
end
$$;
revoke execute on function private.member_gets_their_key() from public, anon, authenticated;

drop trigger if exists profiles_member_gets_their_key on public.profiles;
create trigger profiles_member_gets_their_key
  after insert or update of status, member_no on public.profiles
  for each row
  when (new.status = 'approved' and new.member_no is not null and not new.is_house)
  execute function private.member_gets_their_key();

-- ---------------------------------------------------------------------------
-- 5. the members approved now
-- ---------------------------------------------------------------------------
-- Each given their key, in member number order, and told. After the
-- trigger, so a member let in while this runs waits for it and is given
-- theirs by the trigger.
do $give$
declare
  v_member uuid;
  v_given  integer := 0;
begin
  for v_member in
    select p.id
      from public.profiles p
     where p.status = 'approved' and not p.is_house and p.member_no is not null
     order by p.member_no
  loop
    if private.give_member_key(v_member) then
      v_given := v_given + 1;
    end if;
  end loop;
  raise notice '0058: % members given their key', v_given;
end
$give$;
