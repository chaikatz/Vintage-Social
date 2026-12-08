-- 0043 · the database asks the push function without the legacy key
--
-- Supabase's legacy anon and service_role keys stop working at the end of
-- 2026. push_event (0017, 0040) sent the anon key on Authorization only so
-- the platform's JWT check would let the call through; the function itself
-- has admitted only the push hook's secret since 0040 (x-push-secret,
-- which the database makes and keeps in app_settings.push_hook). From
-- version 4 the push function runs with the platform's JWT check off
-- (supabase/config.toml: [functions.push] verify_jwt = false), and reads
-- the database with the project's secret key, so the database's calls
-- carry the secret and no key at all. The hook's "key" is no longer read;
-- it may stay where it is.
--
-- Without a secret the function admits nothing, so with no secret in the
-- hook nothing is asked for (0040's trigger gives the hook one whenever
-- it is written without). A call that cannot be asked for is still never
-- the like's or the comment's failure; it is now said in the database's
-- log, as a warning.
--
-- Order: deploy version 4 of the push function (JWT check off) first,
-- then run this. Run first, the platform turns every call away (401)
-- until the function is redeployed; nothing else breaks, and nothing is
-- sent twice.
--
-- Way back. The function first, and no SQL is needed: redeploy version 3
-- (the repository's push function before 0043) WITH the JWT check off
-- (--no-verify-jwt). Version 3 also refuses every call without the hook's
-- secret, so it takes this push_event's calls as they are. Redeployed with
-- the JWT check on, it turns every call of this push_event away (401):
-- then first run section 6's `create or replace function
-- public.push_event` from 0040_blocks_messages_and_files.sql again (it
-- sends the hook's "key", the legacy anon key, so leave "key" in the hook
-- until the legacy keys are off). Version 3 reads the database with the
-- legacy service key: once the legacy keys are turned off, there is no
-- way back to it.

create or replace function public.push_event(p_kind text, p_id uuid)
returns void
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  v_hook jsonb;
begin
  -- Read inside the block, so even a hook that cannot be read is only a
  -- warning, never the caller's failure.
  v_hook := public.push_hook();
  if v_hook is null
     or coalesce(v_hook->>'url', '') = ''
     or coalesce(v_hook->>'secret', '') = '' then
    return;
  end if;
  perform net.http_post(
    url     := v_hook->>'url',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-secret', v_hook->>'secret'
    ),
    body    := jsonb_build_object('kind', p_kind, 'id', p_id),
    timeout_milliseconds := 5000
  );
exception when others then
  -- A push that could not be asked for is a push that did not happen; the
  -- like or comment that caused it stands.
  raise warning 'push_event(%, %) could not ask the push function: %', p_kind, p_id, sqlerrm;
end;
$$;

-- As 0017 and 0040 left it: the database's own.
revoke execute on function public.push_event(text, uuid) from public, anon, authenticated;
