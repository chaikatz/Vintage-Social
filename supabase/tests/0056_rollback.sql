-- VINTAGE · undo 0056 (a new username, the old one kept), should it ever
-- be wanted
--
-- Puts back what 0056 restated as the files before it made it, each with
-- its grants: 0002's username_available (anon and authenticated, as 0008
-- granted it) and 0001's handle_new_user (nobody's to call, as 0018 left
-- it). Then it drops change_username, my_username and username_now, the
-- three helpers in private, and private.username_changes.
--
-- What changes. A username already changed stays as it is: nothing here
-- writes a profile. The holds and the history go: a name a member left
-- is free to anyone at once, at sign-up and by the Apply and Join forms'
-- check, and an old name opens nobody (a build that asks username_now is
-- answered "no such function", and shows "Member not found" as before).
-- Settings shows no Username row (a build that asks my_username is
-- answered "no such function", and leaves the row out). The Privacy
-- Policy's "Account details." paragraph then says one thing too many:
-- its new words about former usernames come out the same day
-- (APP_STORE_LAUNCH.md, "After 1.3 · Changing a username (0056)").
--
-- Paste the whole file into the SQL editor and run it once: one run is
-- one transaction, and a lock not granted within five seconds stops it
-- and undoes all of it. Safe to run again. No begin or commit of its own
-- (the policy harness runs it inside its own transaction:
-- supabase/tests/36_usernames_0056.sql, which checks it leaves things so,
-- then applies 0056 again).

set local lock_timeout = '5s';

-- username_available, as 0002 made it, with 0008's grants.
create or replace function public.username_available(p_username text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select not exists (
    select 1 from public.profiles where username = lower(p_username)
  );
$$;
revoke execute on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;

-- handle_new_user, as 0001 made it, with 0018's revoke.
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
  -- Guarantee uniqueness by suffixing if taken.
  if exists (select 1 from public.profiles where username = v_username) then
    v_username := substr(v_username, 1, 16) || '_' || substr(replace(new.id::text, '-', ''), 1, 6);
  end if;

  insert into public.profiles (id, username, full_name)
  values (new.id, v_username, new.raw_user_meta_data ->> 'full_name');
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Then what 0056 added.
drop function if exists public.username_now(text);
drop function if exists public.my_username();
drop function if exists public.change_username(text);
drop function if exists private.username_refusal(text, uuid);
drop function if exists private.username_held(text, uuid);
drop function if exists private.username_wait();
drop table if exists private.username_changes;
