-- VINTAGE · 0057 · the first hundred keys
--
-- What. The owner's first hundred keys, in the app: who holds which Nº,
-- the evenings, who came in at Reception, and what an Apple Wallet card
-- needs. Four tables, nine functions for members and admins, five for
-- the service role, and four helpers:
--   1. public.member_keys: one row for each key issued (or made and not
--      yet handed over): its Nº (1 to 100), its holder, its status (made,
--      issued, lost or revoked), when and by which admin it was issued,
--      when and by whom its status last changed, its door code, and three
--      chip fields that stay empty until a later build reads the key's
--      chip (its UID, its key version, the last counter seen). The door
--      code is what the QR on the member's Wallet card says: VK1 and 64
--      random hexadecimal characters (two random UUIDs, about 244 random
--      bits), never the member number and never made from it. One live
--      key (made or issued) for each Nº, one issued key for each member.
--      A key lost or revoked keeps its row; its Nº is issued again as a
--      new row, with a new door code, so the old card opens nothing.
--   2. public.club_events: an evening, its name and its day, and the
--      admin who made it.
--   3. public.event_entries: one admission for each member and evening:
--      when, how (by the card, or by hand; a third way, the key itself,
--      is kept for the chip), which key, and which admin.
--   4. public.wallet_registrations: the devices Apple Wallet registers
--      for a card, with the push token Wallet hands over, for the card's
--      updates (a later build sends them).
--   For members: my_key() and report_my_key_lost(). For admins:
--   admin_list_keys(), admin_issue_key(p_key_no, p_member),
--   admin_set_key_status(p_key_no, p_status), admin_create_event(p_name,
--   p_held_on), admin_list_events(), reception_admit(p_event, p_code) and
--   reception_admit_member(p_event, p_member). For the service role (the
--   wallet-pass and wallet edge functions): wallet_key_for_member,
--   wallet_key_by_serial, wallet_register, wallet_unregister and
--   wallet_updated_serials. In private: new_door_code, key_record,
--   admission and admit.
--
-- Why. The owner's first hundred keys: a gold key for each of the first
-- hundred members, each one personal (its Nº engraved, its bit cut from
-- the number), handed over in person. The member sees their key in the
-- app, Nº and date, and adds its card to Apple Wallet. Admins issue the
-- keys at the handover, mark a key lost or revoke it, and admit members
-- at an evening, at Reception, by the card's QR or by name. (Reception,
-- not "the door": the app's sign-in gate has that name.) A key's Nº is
-- given by the admin who issues it, the member's own number when the
-- owner chooses so (the plan recommends it), and is never drawn from the
-- member numbers' sequence.
--
-- Older builds (1.1 to 1.4, build 75). They call nothing new, and nothing
-- they call changes: no table, function, policy or grant that exists is
-- touched. A build-76 binary before this file: no key line on the
-- profile, Keys and Reception say they need migration 0057, and the
-- Wallet button never shows (the app reads a missing function as "not
-- yet"; wallet-pass answers wallet_not_ready).
--
-- What is kept. Keys: the Nº, the holder, when it was issued and by which
-- admin, its status and when and by whom it last changed, the door code,
-- and the chip fields (empty in build 76). Evenings: the name, the day,
-- the admin who made it. Admissions: who, which evening, when, how, with
-- which key, and which admin. Wallet registrations: the device library id
-- Apple Wallet gives, its push token, the key, and its holder. What goes
-- with an account: its admissions and Wallet registrations go with it (on
-- delete cascade); a key's row keeps its Nº but loses its holder (an
-- issued key with no holder is one the admins see and revoke); and where
-- the account was the admin who issued a key, changed its status, made an
-- evening or admitted a member, that id is set null. The Privacy Policy
-- does not say this yet, and must before this file runs on production
-- (Order, below).
--
-- Security. The four tables: row-level security on, no policies, nothing
-- for members (authenticated) or signed-out visitors (anon), as circles
-- and circle_members (0050); everything goes through the functions, each
-- run as its owner with an empty search_path, and each checking who asks:
--   my_key, report_my_key_lost: members (authenticated), each about the
--     caller's own key alone.
--   admin_list_keys, admin_issue_key, admin_set_key_status,
--   admin_create_event, admin_list_events, reception_admit,
--   reception_admit_member: members (authenticated), and each answers
--     anyone but an admin 'Admins only' (42501).
--   wallet_key_for_member, wallet_key_by_serial, wallet_register,
--   wallet_unregister, wallet_updated_serials: the service role's alone
--     (the two edge functions, with the project's secret key); members
--     and signed-out visitors may not call them.
-- The door code leaves the database only through wallet_key_for_member
-- and wallet_key_by_serial, into the member's own signed card: my_key,
-- the admins' functions and Reception's never answer it. The four
-- helpers in private run as their caller (always one of the functions
-- above, as its owner) with an empty search_path, and are nobody's to
-- call. app_settings is not used: no secret is stored in the database.
-- Nothing here touches profiles, their policies or grants, member_no,
-- its sequence, or assign_member_no.
--
-- Races. Two admins issuing one Nº at once, or one member two keys at
-- once: the two partial unique indexes decide (one live key for each Nº,
-- one issued key for each member), and the one who loses is told in the
-- admins' words ("Nº 014 is already issued.", "They already hold
-- Nº 007."), not the database's. Two hosts admitting one member at once:
-- unique (event_id, profile_id) and on conflict do nothing decide, and the
-- second host is told the member is already in, since the first's time.
-- report_my_key_lost and admin_set_key_status hold the key's row (for
-- update), so a report and a revoke at one moment go one after the other.
--
-- Order. After 0056 (0055 is not needed, before or after). Only once the
-- Privacy Policy says what is kept (What is kept, above): its new words,
-- the owner's or counsel's, live on the website. Then this file, on
-- staging and then on production, in the SQL Editor. Then deploy the
-- wallet function, then wallet-pass, both with --no-verify-jwt (KEYS.md).
-- A build-76 binary before this file shows no key line, Keys and
-- Reception say they need 0057, and the Wallet button never shows.
--
-- lock_timeout, as in 0023. No begin or commit of its own. Idempotent:
-- the tables and their indexes if missing, every function replaced.
--
-- Rollback. First delete the Wallet secrets (KEYS.md), so the app's Wallet
-- button is gone before the cards' data. Then
-- supabase/tests/0057_rollback.sql, pasted whole into the SQL editor (one
-- run, one transaction, safe to run again). It runs
--   drop function if exists public.wallet_updated_serials(text, timestamptz);
--   drop function if exists public.wallet_unregister(text, uuid);
--   drop function if exists public.wallet_register(text, text, uuid);
--   drop function if exists public.wallet_key_by_serial(uuid);
--   drop function if exists public.wallet_key_for_member(uuid);
--   drop function if exists public.reception_admit_member(uuid, uuid);
--   drop function if exists public.reception_admit(uuid, text);
--   drop function if exists public.admin_list_events();
--   drop function if exists public.admin_create_event(text, date);
--   drop function if exists public.admin_set_key_status(integer, text);
--   drop function if exists public.admin_issue_key(integer, uuid);
--   drop function if exists public.admin_list_keys();
--   drop function if exists public.report_my_key_lost();
--   drop function if exists public.my_key();
--   drop function if exists private.admit(uuid, uuid, uuid, text);
--   drop function if exists private.admission(uuid, text, uuid, uuid, timestamptz);
--   drop function if exists private.key_record(uuid);
--   drop function if exists private.new_door_code();
--   drop table if exists public.wallet_registrations;
--   drop table if exists public.event_entries;
--   drop table if exists public.club_events;
--   drop table if exists public.member_keys;
-- The keys, the evenings, the admissions and the Wallet registrations go
-- with the tables (copy them first if they are wanted). Cards already in
-- Wallet stay there, and Reception no longer knows their codes. Build 76
-- then shows no key line, and Keys and Reception say they need 0057.

set local lock_timeout = '5s';

-- 0023 made the schema and its grants; made here too only so that this
-- file never stops on its absence.
create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 1. a door code
-- ---------------------------------------------------------------------------
-- VK1 and two random UUIDs in hexadecimal, upper case: 67 characters, about
-- 244 random bits. Never the member number, never made from it. The app
-- holds the same pattern (DOOR_CODE, src/utils/keys.ts), and reads a QR that
-- does not match it as another card, without asking the server.
create or replace function private.new_door_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select 'VK1' || upper(replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', ''))
$$;
revoke execute on function private.new_door_code() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. the keys
-- ---------------------------------------------------------------------------
-- No check ties 'issued' to a holder: on delete set null would then stop an
-- account's deletion (finish_account_deletion, delete_my_account). An issued
-- key with no holder is an account deleted; the admins see it and revoke it.
create table if not exists public.member_keys (
  id                uuid primary key default gen_random_uuid(),
  key_no            integer not null check (key_no between 1 and 100),
  holder_id         uuid references public.profiles (id) on delete set null,
  status            text not null default 'issued' check (status in ('made', 'issued', 'lost', 'revoked')),
  door_code         text not null unique check (door_code ~ '^VK1[0-9A-F]{64}$'),
  issued_at         timestamptz,
  issued_by         uuid references public.profiles (id) on delete set null,
  status_changed_at timestamptz not null default now(),
  status_changed_by uuid references public.profiles (id) on delete set null,
  -- The chip, for a later build: an NTAG 424 DNA's 7-byte UID, the version
  -- of its keys, and the last SUN counter seen (24 bits). Empty in build 76.
  chip_uid          text unique check (chip_uid ~ '^[0-9A-F]{14}$'),
  chip_key_version  smallint check (chip_key_version between 1 and 255),
  last_counter      integer check (last_counter between 0 and 16777215),
  -- When the card's contents last changed (issued, lost, revoked): what the
  -- wallet function tells Apple Wallet to fetch again.
  pass_updated_at   timestamptz not null default now(),
  created_at        timestamptz not null default now()
);
-- One live key for each Nº; one issued key for each member.
create unique index if not exists member_keys_live_no_idx on public.member_keys (key_no) where status in ('made', 'issued');
create unique index if not exists member_keys_live_holder_idx on public.member_keys (holder_id) where status = 'issued' and holder_id is not null;
create index if not exists member_keys_holder_idx on public.member_keys (holder_id);
-- Every foreign key to a member has an index that starts with it (verify
-- script 12, row 12), so an account's deletion finds its rows at once.
create index if not exists member_keys_issued_by_idx on public.member_keys (issued_by) where issued_by is not null;
create index if not exists member_keys_status_changed_by_idx on public.member_keys (status_changed_by) where status_changed_by is not null;
alter table public.member_keys enable row level security;
revoke all on public.member_keys from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. the evenings, and who came in
-- ---------------------------------------------------------------------------
create table if not exists public.club_events (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 60),
  held_on    date not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists club_events_held_idx on public.club_events (held_on desc, created_at desc);
create index if not exists club_events_created_by_idx on public.club_events (created_by) where created_by is not null;
alter table public.club_events enable row level security;
revoke all on public.club_events from public, anon, authenticated;

create table if not exists public.event_entries (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.club_events (id) on delete cascade,
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  key_id      uuid references public.member_keys (id) on delete set null,
  -- 'key' is kept for the chip, a later build's.
  method      text not null check (method in ('card', 'by_hand', 'key')),
  entered_at  timestamptz not null default now(),
  admitted_by uuid references public.profiles (id) on delete set null,
  unique (event_id, profile_id)
);
create index if not exists event_entries_profile_idx on public.event_entries (profile_id);
create index if not exists event_entries_key_idx on public.event_entries (key_id) where key_id is not null;
create index if not exists event_entries_admitted_by_idx on public.event_entries (admitted_by) where admitted_by is not null;
alter table public.event_entries enable row level security;
revoke all on public.event_entries from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. the devices Apple Wallet registers for a card
-- ---------------------------------------------------------------------------
create table if not exists public.wallet_registrations (
  device_library_id text not null check (char_length(device_library_id) between 1 and 128),
  key_id            uuid not null references public.member_keys (id) on delete cascade,
  -- The key's holder when the device registered.
  profile_id        uuid not null references public.profiles (id) on delete cascade,
  push_token        text not null check (char_length(push_token) between 1 and 256),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  primary key (device_library_id, key_id)
);
create index if not exists wallet_registrations_key_idx on public.wallet_registrations (key_id);
create index if not exists wallet_registrations_profile_idx on public.wallet_registrations (profile_id);
alter table public.wallet_registrations enable row level security;
revoke all on public.wallet_registrations from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. the helpers: a key, and an admission, as the app reads them
-- ---------------------------------------------------------------------------
-- A key as Admin → Keys shows it (KeyRecord, src/types/keys.ts): its holder
-- as their profile is now, the issuing admin by username, and whether a
-- chip is bound. Never its door code.
create or replace function private.key_record(p_key uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', k.id,
    'key_no', k.key_no,
    'status', k.status,
    'holder', case when h.id is null then null
                   else jsonb_build_object('id', h.id, 'username', h.username, 'full_name', h.full_name,
                                           'avatar_url', h.avatar_url, 'member_no', h.member_no, 'status', h.status) end,
    'issued_at', k.issued_at,
    'issued_by', i.username,
    'status_changed_at', k.status_changed_at,
    'created_at', k.created_at,
    'has_chip', k.chip_uid is not null)
    from public.member_keys k
    left join public.profiles h on h.id = k.holder_id
    left join public.profiles i on i.id = k.issued_by
   where k.id = p_key
$$;
revoke execute on function private.key_record(uuid) from public, anon, authenticated;

-- What Reception shows after a scan or a search (Admission,
-- src/types/keys.ts): the outcome, the member (portrait and names), the key
-- and its status, when they came in, and the evening's count now.
create or replace function private.admission(p_event uuid, p_outcome text, p_member uuid, p_key uuid, p_entered_at timestamptz)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'outcome', p_outcome,
    'member', (select jsonb_build_object('id', p.id, 'username', p.username, 'full_name', p.full_name,
                                         'avatar_url', p.avatar_url)
                 from public.profiles p where p.id = p_member),
    'key_no', k.key_no,
    'key_status', k.status,
    'key_status_at', k.status_changed_at,
    'entered_at', p_entered_at,
    'admitted', (select count(*)::integer from public.event_entries e where e.event_id = p_event))
    from (values (1)) as one (x)
    left join public.member_keys k on k.id = p_key
$$;
revoke execute on function private.admission(uuid, text, uuid, uuid, timestamptz) from public, anon, authenticated;

-- One admission for each member and evening. The unique pair decides
-- between two hosts at one moment: the second inserts nothing, then reads
-- the first's row, and is told the member is already in, since then.
create or replace function private.admit(p_event uuid, p_member uuid, p_key uuid, p_method text)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_at timestamptz;
begin
  insert into public.event_entries (event_id, profile_id, key_id, method, admitted_by)
  values (p_event, p_member, p_key, p_method, auth.uid())
  on conflict (event_id, profile_id) do nothing
  returning entered_at into v_at;
  if v_at is not null then
    return private.admission(p_event, 'admitted', p_member, p_key, v_at);
  end if;
  select e.entered_at into v_at
    from public.event_entries e
   where e.event_id = p_event and e.profile_id = p_member;
  return private.admission(p_event, 'already_in', p_member, p_key, v_at);
end
$$;
revoke execute on function private.admit(uuid, uuid, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. a member's own key
-- ---------------------------------------------------------------------------
-- The caller's issued key (MyKey: id, Nº, when it was issued), or null.
-- Never its door code: that is in the member's signed card alone.
create or replace function public.my_key()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', k.id, 'key_no', k.key_no, 'issued_at', k.issued_at)
    from public.member_keys k
   where k.holder_id = auth.uid() and k.status = 'issued'
$$;
revoke execute on function public.my_key() from public, anon, authenticated;
grant execute on function public.my_key() to authenticated;

-- The caller's key, reported lost: its card stops working at Reception at
-- once. Its Nº. A suspended member may report too: it protects them.
create or replace function public.report_my_key_lost()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me  uuid := auth.uid();
  v_key uuid;
  v_no  integer;
begin
  select k.id, k.key_no into v_key, v_no
    from public.member_keys k
   where k.holder_id = v_me and k.status = 'issued'
     for update;
  if v_key is null then
    raise exception 'You don’t hold a key.';
  end if;
  update public.member_keys k
     set status = 'lost', status_changed_at = now(), status_changed_by = v_me, pass_updated_at = now()
   where k.id = v_key;
  return v_no;
end
$$;
revoke execute on function public.report_my_key_lost() from public, anon, authenticated;
grant execute on function public.report_my_key_lost() to authenticated;

-- ---------------------------------------------------------------------------
-- 7. the admins: the keys
-- ---------------------------------------------------------------------------
-- Every key, live or not, by Nº and the newest first.
create or replace function public.admin_list_keys()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin((select auth.uid())) then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(private.key_record(k.id) order by k.key_no, k.created_at desc), '[]'::jsonb)
            from public.member_keys k);
end
$$;
revoke execute on function public.admin_list_keys() from public, anon, authenticated;
grant execute on function public.admin_list_keys() to authenticated;

-- A key issued to a member at the handover, by its Nº, which the admin
-- gives (the member's own number when the owner chooses so). Only an
-- approved member, never a house account; a member number is not needed
-- (the App Review account may be given one: the owner's choice). A Nº made
-- and not yet handed over (status made, a chip perhaps bound) is the same
-- row, handed over; otherwise a new row, with a new door code. Never
-- touches the member's number or its sequence.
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
  if p_key_no is null or p_key_no not between 1 and 100 then
    raise exception 'A key’s number is from 1 to 100.';
  end if;
  if not exists (select 1 from public.profiles p
                  where p.id = p_member and p.status = 'approved' and not p.is_house) then
    raise exception 'Only an approved member can hold a key.';
  end if;
  if exists (select 1 from public.member_keys k where k.key_no = p_key_no and k.status = 'issued') then
    raise exception '% is already issued.', 'Nº ' || lpad(p_key_no::text, 3, '0');
  end if;
  select k.key_no into v_held
    from public.member_keys k
   where k.holder_id = p_member and k.status = 'issued';
  if v_held is not null then
    raise exception 'They already hold %.', 'Nº ' || lpad(v_held::text, 3, '0');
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
      raise exception 'They already hold %.', 'Nº ' || lpad(v_held::text, 3, '0');
    end if;
    raise exception '% is already issued.', 'Nº ' || lpad(p_key_no::text, 3, '0');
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

-- A live key (made or issued) marked lost or revoked: its card stops
-- working at Reception at once. The holder is kept, as the record of whose
-- it was.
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
  if p_key_no is null or p_key_no not between 1 and 100 then
    raise exception 'A key’s number is from 1 to 100.';
  end if;
  select k.id into v_key
    from public.member_keys k
   where k.key_no = p_key_no and k.status in ('made', 'issued')
     for update;
  if v_key is null then
    raise exception '% isn’t issued.', 'Nº ' || lpad(p_key_no::text, 3, '0');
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
-- 8. the admins: the evenings
-- ---------------------------------------------------------------------------
-- An evening, by name and day (ClubEvent, src/types/keys.ts).
create or replace function public.admin_create_event(p_name text, p_held_on date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id   uuid;
begin
  if not public.is_admin((select auth.uid())) then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 60 then
    raise exception 'An evening’s name is 1 to 60 characters.';
  end if;
  if p_held_on is null then
    raise exception 'Choose the evening’s date.';
  end if;
  insert into public.club_events (name, held_on, created_by)
  values (v_name, p_held_on, auth.uid())
  returning id into v_id;
  return (select jsonb_build_object('id', e.id, 'name', e.name, 'held_on', e.held_on,
                                    'created_at', e.created_at, 'admitted', 0)
            from public.club_events e where e.id = v_id);
end
$$;
revoke execute on function public.admin_create_event(text, date) from public, anon, authenticated;
grant execute on function public.admin_create_event(text, date) to authenticated;

-- The latest hundred evenings, the latest first, each with how many came in.
create or replace function public.admin_list_events()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin((select auth.uid())) then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', e.id, 'name', e.name, 'held_on', e.held_on, 'created_at', e.created_at,
                   'admitted', (select count(*)::integer from public.event_entries x where x.event_id = e.id))
                 order by e.held_on desc, e.created_at desc), '[]'::jsonb)
            from (select c.id, c.name, c.held_on, c.created_at
                    from public.club_events c
                   order by c.held_on desc, c.created_at desc
                   limit 100) e);
end
$$;
revoke execute on function public.admin_list_events() from public, anon, authenticated;
grant execute on function public.admin_list_events() to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Reception
-- ---------------------------------------------------------------------------
-- A card's QR, read at an evening. The code is trimmed and upper-cased
-- first. An unknown code, a key no longer live (lost, revoked, made, or
-- with no holder) and a holder no longer a member are answered with what
-- the host needs to know, and nothing is recorded; otherwise the member is
-- admitted, once.
create or replace function public.reception_admit(p_event uuid, p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code   text := upper(btrim(coalesce(p_code, '')));
  v_key    uuid;
  v_status text;
  v_holder uuid;
  v_member text;
begin
  if not public.is_admin((select auth.uid())) then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if not exists (select 1 from public.club_events e where e.id = p_event) then
    raise exception 'No such evening.';
  end if;
  select k.id, k.status, k.holder_id into v_key, v_status, v_holder
    from public.member_keys k
   where k.door_code = v_code;
  if v_key is null then
    return private.admission(p_event, 'unknown_code', null, null, null);
  end if;
  if v_status <> 'issued' or v_holder is null then
    return private.admission(p_event, 'key_not_live', v_holder, v_key, null);
  end if;
  select p.status into v_member from public.profiles p where p.id = v_holder;
  if v_member is distinct from 'approved' then
    return private.admission(p_event, 'not_a_member', v_holder, v_key, null);
  end if;
  return private.admit(p_event, v_holder, v_key, 'card');
end
$$;
revoke execute on function public.reception_admit(uuid, text) from public, anon, authenticated;
grant execute on function public.reception_admit(uuid, text) to authenticated;

-- A member found by name and admitted by hand, once the host has compared
-- their face with their portrait. Someone no longer a member (or a house
-- account) is answered as such, with their key if they hold one, and
-- nothing is recorded.
create or replace function public.reception_admit_member(p_event uuid, p_member uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_house  boolean;
  v_key    uuid;
begin
  if not public.is_admin((select auth.uid())) then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if not exists (select 1 from public.club_events e where e.id = p_event) then
    raise exception 'No such evening.';
  end if;
  select p.status, p.is_house into v_status, v_house
    from public.profiles p
   where p.id = p_member;
  if not found then
    raise exception 'No such member.';
  end if;
  select k.id into v_key
    from public.member_keys k
   where k.holder_id = p_member and k.status = 'issued';
  if v_status <> 'approved' or v_house then
    return private.admission(p_event, 'not_a_member', p_member, v_key, null);
  end if;
  return private.admit(p_event, p_member, v_key, 'by_hand');
end
$$;
revoke execute on function public.reception_admit_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reception_admit_member(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. the service role: the card, and Apple Wallet's web service
-- ---------------------------------------------------------------------------
-- The key a member's card is made from (wallet-pass): their issued key,
-- only while they are an approved member and not a house account; or null.
-- The one place, with the next, where the door code leaves the database.
create or replace function public.wallet_key_for_member(p_profile uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', k.id,
    'key_no', k.key_no,
    'issued_at', coalesce(k.issued_at, k.created_at),
    'door_code', k.door_code,
    'full_name', p.full_name,
    'username', p.username,
    'live', true,
    'pass_updated_at', k.pass_updated_at)
    from public.member_keys k
    join public.profiles p on p.id = k.holder_id
   where k.holder_id = p_profile and k.status = 'issued'
     and p.status = 'approved' and not p.is_house
$$;
revoke execute on function public.wallet_key_for_member(uuid) from public, anon, authenticated;
grant execute on function public.wallet_key_for_member(uuid) to service_role;

-- Any key by its card's serial (its id), live or not (wallet: the latest
-- card for Apple Wallet, voided when not live), or null. With no holder
-- (an account deleted), no name: the username is empty.
create or replace function public.wallet_key_by_serial(p_serial uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', k.id,
    'key_no', k.key_no,
    'issued_at', coalesce(k.issued_at, k.created_at),
    'door_code', k.door_code,
    'full_name', p.full_name,
    'username', coalesce(p.username, ''),
    'live', k.status = 'issued' and k.holder_id is not null
            and coalesce(p.status = 'approved' and not p.is_house, false),
    'pass_updated_at', k.pass_updated_at)
    from public.member_keys k
    left join public.profiles p on p.id = k.holder_id
   where k.id = p_serial
$$;
revoke execute on function public.wallet_key_by_serial(uuid) from public, anon, authenticated;
grant execute on function public.wallet_key_by_serial(uuid) to service_role;

-- A device registers for a card: 'created', 'exists' (its push token
-- refreshed), or 'unknown' (no such key, a key with no holder, or what
-- Apple sent does not fit: never an error).
create or replace function public.wallet_register(p_device text, p_push_token text, p_serial uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_holder uuid;
  v_new    boolean;
begin
  if p_device is null or char_length(p_device) not between 1 and 128
     or p_push_token is null or char_length(p_push_token) not between 1 and 256
     or p_serial is null then
    return 'unknown';
  end if;
  select k.holder_id into v_holder
    from public.member_keys k
   where k.id = p_serial;
  if v_holder is null then
    return 'unknown';
  end if;
  insert into public.wallet_registrations (device_library_id, key_id, profile_id, push_token)
  values (p_device, p_serial, v_holder, p_push_token)
  on conflict (device_library_id, key_id) do update
    set push_token = excluded.push_token, updated_at = now()
  returning (xmax = 0) into v_new;
  return case when v_new then 'created' else 'exists' end;
end
$$;
revoke execute on function public.wallet_register(text, text, uuid) from public, anon, authenticated;
grant execute on function public.wallet_register(text, text, uuid) to service_role;

-- A device unregisters from a card: whether it was registered.
create or replace function public.wallet_unregister(p_device text, p_serial uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from public.wallet_registrations r
   where r.device_library_id = p_device and r.key_id = p_serial;
  return found;
end
$$;
revoke execute on function public.wallet_unregister(text, uuid) from public, anon, authenticated;
grant execute on function public.wallet_unregister(text, uuid) to service_role;

-- The cards registered to a device that changed after p_since (all of them
-- for null), and the latest change among all its cards: Apple Wallet's
-- passesUpdatedSince tag.
create or replace function public.wallet_updated_serials(p_device text, p_since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'serials', coalesce((select jsonb_agg(k.id::text order by k.id::text)
                           from public.wallet_registrations r
                           join public.member_keys k on k.id = r.key_id
                          where r.device_library_id = p_device
                            and k.pass_updated_at > coalesce(p_since, '-infinity'::timestamptz)), '[]'::jsonb),
    'last_updated', (select max(k.pass_updated_at)
                       from public.wallet_registrations r
                       join public.member_keys k on k.id = r.key_id
                      where r.device_library_id = p_device))
$$;
revoke execute on function public.wallet_updated_serials(text, timestamptz) from public, anon, authenticated;
grant execute on function public.wallet_updated_serials(text, timestamptz) to service_role;
