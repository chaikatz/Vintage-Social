-- VINTAGE · production · the removal form's server key (release 1.2)
--
-- The website's removal form (/takedown) files each request through our
-- Vercel function, which calls file_removal_request(key, ...) in the
-- database (migration 0046). The function files nothing unless the key's
-- SHA-256 matches this row; until this is run it answers every call "Not
-- the website", and the page offers the support address instead. The key
-- itself lives in one place besides your head: the Vercel environment
-- variable REMOVAL_REQUEST_KEY (server-only; no EXPO_PUBLIC_ prefix, so it
-- is never in any app or web bundle).
--
-- Once, per project (staging, then production), after 0046: step 4 of
-- APP_STORE_LAUNCH.md, "Release 1.2", item 4.
--   1. Make a key on your Mac:        openssl rand -hex 32
--   2. Production only: Vercel → project → Settings → Environment Variables →
--      REMOVAL_REQUEST_KEY = <the key>, Production (and Preview), Sensitive.
--      No redeploy for it: the website that reads it goes live in item 5.
--      On staging, use a key made for staging only and add nothing on
--      Vercel: there is one website, and it talks to production.
--   3. Paste the same key below in place of PASTE_KEY_HERE and run this
--      file in the Supabase SQL editor. Only the hash is stored.
--
-- Rotating: repeat 1–3 with a new key, then redeploy the website.
-- Never commit this file with a real key in it.

insert into public.app_settings (key, value, updated_at)
values (
  'removal_request_key',
  jsonb_build_object('sha256', encode(sha256(convert_to('PASTE_KEY_HERE', 'UTF8')), 'hex')),
  now()
)
on conflict (key) do update set value = excluded.value, updated_at = now();

-- Check: one row, a 64-character hash, and no key anywhere.
select key, length(value ->> 'sha256') as hash_length, updated_at
from public.app_settings where key = 'removal_request_key';
