-- VINTAGE · undo 0057 (the first hundred keys), should it ever be wanted
--
-- Drops what 0057 made: the five functions for the service role, the
-- seven for admins and the two for members, the four helpers in private,
-- and the four tables (public.wallet_registrations, public.event_entries,
-- public.club_events and public.member_keys). 0057 changed nothing that
-- was there before it, so nothing is put back.
--
-- What changes. The keys, the evenings, the admissions and the Wallet
-- registrations go with the tables: copy them first if they are wanted
-- (select * from public.member_keys; and the other three). Delete the
-- Wallet secrets first (KEYS.md): wallet-pass then answers
-- wallet_not_ready and the app shows no Wallet button, and the wallet
-- function answers Apple Wallet "not ready" rather than failing on a
-- function that is gone. Cards already in Wallet stay there; nothing
-- reads their codes any more. Build 76 then shows no key line on the
-- profile, and Keys and Reception say they need migration 0057 (a build
-- that asks my_key or admin_list_keys is answered "no such function"). The
-- Privacy Policy's words about keys, admissions and Wallet registrations
-- can then come out.
--
-- Paste the whole file into the SQL editor and run it once: one run is
-- one transaction, and a lock not granted within five seconds stops it
-- and undoes all of it. Safe to run again: whatever is already gone is
-- skipped. No begin or commit of its own (the policy harness runs it
-- inside its own transaction: supabase/tests/37_keys_0057.sql, which
-- checks it leaves things so, runs it twice, then applies 0057 again).

set local lock_timeout = '5s';

drop function if exists public.wallet_updated_serials(text, timestamptz);
drop function if exists public.wallet_unregister(text, uuid);
drop function if exists public.wallet_register(text, text, uuid);
drop function if exists public.wallet_key_by_serial(uuid);
drop function if exists public.wallet_key_for_member(uuid);
drop function if exists public.reception_admit_member(uuid, uuid);
drop function if exists public.reception_admit(uuid, text);
drop function if exists public.admin_list_events();
drop function if exists public.admin_create_event(text, date);
drop function if exists public.admin_set_key_status(integer, text);
drop function if exists public.admin_issue_key(integer, uuid);
drop function if exists public.admin_list_keys();
drop function if exists public.report_my_key_lost();
drop function if exists public.my_key();
drop function if exists private.admit(uuid, uuid, uuid, text);
drop function if exists private.admission(uuid, text, uuid, uuid, timestamptz);
drop function if exists private.key_record(uuid);
drop function if exists private.new_door_code();
drop table if exists public.wallet_registrations;
drop table if exists public.event_entries;
drop table if exists public.club_events;
drop table if exists public.member_keys;
