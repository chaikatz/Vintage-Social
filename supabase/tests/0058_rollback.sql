-- VINTAGE · undo 0058 (every member a key), should it ever be wanted
--
-- First a check: no key may be numbered above 100, live or not, since
-- 0057's check allows 1 to 100 only. If one is, it says how many and
-- stops, and nothing is changed: keep 0058 (or, once those keys are copied
-- and no longer wanted, delete them, which takes their Wallet
-- registrations with them, and run this again). Otherwise it drops the
-- trigger that gives a member let in their key, and the two functions in
-- private behind it; then puts back 0057's admin_issue_key and
-- admin_set_key_status, each with its grants, and 0057's check on a key's
-- Nº (key_no between 1 and 100, by the same name).
--
-- What changes. The keys the club gave stay, as if issued by hand, and so
-- do their notes. From then on, a member let in is given no key until an
-- admin issues one in Admin → Keys, by a number from 1 to 100. Build 78's
-- key button shows for a member who holds one, as before.
--
-- Undo this before 0057's way back (supabase/tests/0057_rollback.sql),
-- never after it: it needs 0057's table.
--
-- Paste the whole file into the SQL editor and run it once: one run is
-- one transaction, and a lock not granted within five seconds stops it
-- and undoes all of it. Safe to run again. No begin or commit of its own
-- (the policy harness runs it inside its own transaction:
-- supabase/tests/37_keys_0057.sql runs it before 0057's way back, then
-- applies 0057 and 0058 again).

set local lock_timeout = '5s';

do $check$
declare
  v_over integer;
begin
  select count(*)::integer into v_over from public.member_keys k where k.key_no > 100;
  if v_over > 0 then
    raise exception '0058 was not undone: % numbered above 100, and 0057 allows 1 to 100 only. Nothing was changed.',
      case when v_over = 1 then '1 key is' else v_over || ' keys are' end
      using hint = 'Keep 0058. They are: select key_no, status, holder_id from public.member_keys where key_no > 100;';
  end if;
end
$check$;

drop trigger if exists profiles_member_gets_their_key on public.profiles;
drop function if exists private.member_gets_their_key();
drop function if exists private.give_member_key(uuid);

-- admin_issue_key, as 0057 made it, with its grants.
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

-- admin_set_key_status, as 0057 made it, with its grants.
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

-- 0057's check on a key's Nº, by the same name.
alter table public.member_keys drop constraint if exists member_keys_key_no_check;
alter table public.member_keys add constraint member_keys_key_no_check check (key_no between 1 and 100);
