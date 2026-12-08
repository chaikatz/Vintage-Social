-- VINTAGE · 0048 · a member's word that they are 18 or over, recorded
--
-- What. From release 1.2 the app asks everyone who applies, takes up an
-- invitation, or takes up an invitation from the waiting room to confirm
-- they are 18 or over, and records it here with its time and where it
-- was given: public.attest_adult(p_via), via 'apply', 'invite' or
-- 'waiting_room'. One row per account, the first confirmation; a second
-- changes nothing.
--
-- Why. The Terms and the Privacy Policy say VINTAGE is for people aged 18
-- and over. Until now nothing recorded that anyone had said so.
--
-- Not enforced by the database in 1.2: builds of 1.1 cannot confirm, so
-- refusing an account without a row would shut their members out. The
-- app treats a missing function as nothing to record (src/api/age.ts).
--
-- Security, as push_tickets (0027): row-level security on, no policies,
-- no privileges for members or signed-out visitors: nobody reads the
-- table through the API. The function runs as its owner with an empty
-- search_path; anyone signed in may call it (applicants are signed in),
-- for themselves only. A row goes with its account.
--
-- lock_timeout, as in 0023. No begin or commit of its own. Idempotent.
--
-- Rollback:
--   drop function if exists public.attest_adult(text);
-- The table is dropped only with the owner's approval (it is the record):
--   drop table if exists public.age_attestations;
-- 1.2 treats a missing function as nothing to record.

set local lock_timeout = '5s';

create table if not exists public.age_attestations (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  attested_at timestamptz not null default now(),
  via text not null check (via in ('apply','invite','waiting_room')));

alter table public.age_attestations enable row level security;
revoke all on public.age_attestations from public, anon, authenticated;

create or replace function public.attest_adult(p_via text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_via is null or p_via not in ('apply', 'invite', 'waiting_room') then
    raise exception 'invalid:via' using errcode = '22023';
  end if;
  insert into public.age_attestations (user_id, via) values (v_me, p_via)
  on conflict (user_id) do nothing;
end
$$;
revoke execute on function public.attest_adult(text) from public, anon, authenticated;
grant execute on function public.attest_adult(text) to authenticated;
