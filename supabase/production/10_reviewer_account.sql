-- VINTAGE · production · the App Review account
--
-- Apple must be able to walk through a membership-gated app without waiting
-- for an invitation or an approval. This creates one approved account for
-- them — a guest of the club, not a member of the founding run (no
-- membership number is issued) — following the twelve most-published house
-- accounts so the feed has something in it, and holding an invitation code
-- they can hand to a second account to test the door. The code is drawn at
-- random, never written here: this file is public, and the first one
-- (`applereview`) was replaced on 3 December for that reason.
-- `node scripts/reviewer-password.mjs verify` prints the current code.
--
-- Nothing about membership security changes for anyone else. There is no
-- special role or flag: the reviewer is an approved member whose password
-- was set here instead of at sign-up, with one exception from 0045: it is
-- in private.house_viewers, so a house account it unfollows stays visible
-- to it and can be followed again, which real members cannot do.
--
-- Applied to production on 2026-09-15. To rotate the password, run the
-- UPDATE at the bottom with a new value. The password itself is not in this
-- repository; it lives in App Store Connect → App Review Information.

-- ---------------------------------------------------------------------------
-- create (run once; raises if the account exists)
-- ---------------------------------------------------------------------------
do $$
declare
  v_id uuid := gen_random_uuid();
  v_email text := 'appreview@vintagesocial.app';
  v_pass text := :'password';   -- psql variable; paste the value when running by hand
  v_house uuid;
begin
  if exists (select 1 from auth.users where email = v_email) then
    raise exception 'reviewer already exists';
  end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current,
    phone_change, phone_change_token, reauthentication_token, is_sso_user, is_anonymous)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt(v_pass, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('username', 'app_review', 'full_name', 'App Review'),
    now(), now(), '', '', '', '', '', '', '', '', false, false);
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id::text, v_id,
    jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
    'email', now(), now(), now());

  update public.profiles
    set status = 'approved', bio = 'Reviewing VINTAGE for the App Store.', city = 'Cupertino', invite_quota = 5
    where id = v_id;

  for v_house in select id from public.profiles where is_house and status = 'approved' order by post_count desc limit 12 loop
    insert into public.follows (follower_id, followee_id, status) values (v_id, v_house, 'accepted') on conflict do nothing;
    perform public.recount_follows(v_id, v_house);
  end loop;

  -- A random code, and the one the account already has is kept: run again,
  -- this never puts a published code back.
  insert into public.invite_links (owner_id, slug) values (v_id, public.random_invite_slug())
    on conflict (owner_id) do nothing;

  -- From 0045 the house accounts are shown only to their followers, the
  -- admins and the accounts in private.house_viewers: this one.
  if to_regclass('private.house_viewers') is not null then execute 'insert into private.house_viewers (user_id) values ($1) on conflict (user_id) do nothing' using v_id; end if;
end $$;

-- ---------------------------------------------------------------------------
-- the house accounts it sees (0045): for the account as it already is
-- ---------------------------------------------------------------------------
-- The block above raises when the account exists. Run this block on its
-- own to put an existing review account back among the house viewers (it
-- does nothing before 0045, or when there is no such account; safe to run
-- again).
do $$
declare
  v_id uuid;
begin
  select id into v_id from auth.users where email = 'appreview@vintagesocial.app';
  if v_id is null then
    return;
  end if;
  if to_regclass('private.house_viewers') is not null then execute 'insert into private.house_viewers (user_id) values ($1) on conflict (user_id) do nothing' using v_id; end if;
end $$;

-- ---------------------------------------------------------------------------
-- rotate the password
-- ---------------------------------------------------------------------------
-- Preferred: on your Mac,  node scripts/reviewer-password.mjs hash
-- It asks for the new password without echoing it, hashes it locally, and
-- prints an UPDATE that carries only the hash — so the password never
-- appears in the SQL editor or its history. Then
--   node scripts/reviewer-password.mjs verify
-- signs in as the reviewer against production and checks the feed.
--
-- By hand (puts the password in the editor's history; avoid):
-- update auth.users
--   set encrypted_password = extensions.crypt('NEW-PASSWORD', extensions.gen_salt('bf')), updated_at = now()
--   where email = 'appreview@vintagesocial.app';

-- ---------------------------------------------------------------------------
-- remove the account after approval, if wanted
-- ---------------------------------------------------------------------------
-- delete from auth.users where email = 'appreview@vintagesocial.app';
