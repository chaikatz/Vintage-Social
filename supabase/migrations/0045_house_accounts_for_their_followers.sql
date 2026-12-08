-- VINTAGE · 0045 · house accounts, for their followers
--
-- What. The house accounts (0011, supabase/production/08_house_accounts.sql)
-- are seen only by the members who follow them (an accepted follow), by
-- the admins, and by the accounts in private.house_viewers (the App Review
-- account, app_review). Everyone else reads none of their profiles,
-- photographs, comments, follows, era names or tags. Nothing is deleted:
-- a member who follows one keeps seeing it, and unfollowing it hides it.
--
-- Why. They were made so the club was not empty at its start. From
-- release 1.2 a new member arrives following the member who invited them
-- (0044), so the club is no longer empty for them, and the Terms from 1.2
-- say: "Only members who already follow them see them."
--
-- How. Seven restrictive policies, written as 0033's is (restrictive, no
-- `to` clause, so they narrow every role's reads and widen nothing):
--   posts, comments, era_edits    SELECT: not by a hidden house account
--   follows                       SELECT: the member's own follows, or a
--                                 pair with no hidden house account in it
--                                 (a pending request to a private house
--                                 account stays the requester's to see)
--   follows                       INSERT: not of a house account the
--                                 member cannot see
--   post_tags                     SELECT: neither the tagged nor the
--                                 tagger a hidden house account
--   profiles                      SELECT: not a hidden house account
-- The hidden accounts are read once a statement, through
-- private.house_hidden_from_me() (an InitPlan, as 0023's block lists are).
-- profiles asks private.house_hidden(id) row by row instead: a subquery
-- in a profiles read policy makes the update policy 0023 replaced fail
-- with 42P17 (infinite recursion) in supabase/tests/08_policy_rewrite.sql's
-- run before 0023, and the per-row form keeps the house account a member
-- has blocked readable to them, so Settings, Blocked members, can unblock
-- it (src/api/blocks.ts). It asks only of a house account's row: a
-- member's row passes on its own is_house, without the call (asked of
-- every row, a search of every name on a club of 1,000 members took 90 ms
-- rather than 2). Its photographs stay hidden by the block
-- policies. Never ship the profiles policy without the posts one: posts'
-- "members read live" decides privacy through a read of profiles under
-- the caller's row-level security (0023), and a private house account's
-- profile hidden would read as public there.
--
-- The functions run as their owner, with an empty search_path, and only
-- members (authenticated) may run them. private.house_viewers is read
-- only by them.
--
-- Before this file: run supabase/production/15_house_reach_check.sql and
-- see every row read ok (the reaches these policies do not cover: likes,
-- comments and follows by house accounts on members, notices, tags and
-- conversations between the two).
--
-- lock_timeout, as in 0023 (creating a policy locks its table). No begin
-- or commit of its own. Idempotent: each policy and function is dropped or
-- replaced and made again; the table and its row are made if missing.
--
-- Rollback (one run):
--   drop policy if exists "posts: house accounts to their followers" on public.posts;
--   drop policy if exists "comments: house accounts to their followers" on public.comments;
--   drop policy if exists "follows: house accounts to their followers" on public.follows;
--   drop policy if exists "follows: no house account you cannot see" on public.follows;
--   drop policy if exists "era_edits: house accounts to their followers" on public.era_edits;
--   drop policy if exists "post_tags: house accounts to their followers" on public.post_tags;
--   drop policy if exists "profiles: house accounts to their followers" on public.profiles;
--   drop function if exists private.house_hidden_from_me();
--   drop function if exists private.house_hidden(uuid);
--   drop table if exists private.house_viewers;

set local lock_timeout = '5s';

-- 0023 made the schema and its grants; made here too only so that this
-- file never stops on its absence.
create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 1. who sees every house account: the App Review account
-- ---------------------------------------------------------------------------
create table if not exists private.house_viewers (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now());
alter table private.house_viewers enable row level security;
revoke all on private.house_viewers from public, anon, authenticated;
insert into private.house_viewers (user_id) select id from public.profiles
  where username = 'app_review' and not is_house on conflict (user_id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. the two helpers
-- ---------------------------------------------------------------------------
-- house accounts the caller may not see: for posts, comments, follows, era_edits, post_tags
create or replace function private.house_hidden_from_me() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(h.id), '{}'::uuid[]) from public.profiles h
  where h.is_house
    and not public.is_admin((select auth.uid()))
    and not exists (select 1 from private.house_viewers v where v.user_id = (select auth.uid()))
    and not exists (select 1 from public.follows f where f.follower_id = (select auth.uid())
                    and f.followee_id = h.id and f.status = 'accepted')
$$;
-- the profile row alone: also readable by a member who blocked it, so Settings -> Blocked members can unblock (src/api/blocks.ts:29-36)
create or replace function private.house_hidden(p_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles h where h.id = p_profile and h.is_house
    and not public.is_admin((select auth.uid()))
    and not exists (select 1 from private.house_viewers v where v.user_id = (select auth.uid()))
    and not exists (select 1 from public.follows f where f.follower_id = (select auth.uid()) and f.followee_id = h.id and f.status = 'accepted')
    and not exists (select 1 from public.blocks b where b.blocker_id = (select auth.uid()) and b.blocked_id = h.id))
$$;
revoke execute on function private.house_hidden_from_me(), private.house_hidden(uuid) from public, anon, authenticated;
grant execute on function private.house_hidden_from_me(), private.house_hidden(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. the seven policies
-- ---------------------------------------------------------------------------
drop policy if exists "posts: house accounts to their followers" on public.posts;
create policy "posts: house accounts to their followers" on public.posts
  as restrictive for select using (
    author_id <> all ((select private.house_hidden_from_me())::uuid[])
  );

drop policy if exists "comments: house accounts to their followers" on public.comments;
create policy "comments: house accounts to their followers" on public.comments
  as restrictive for select using (
    author_id <> all ((select private.house_hidden_from_me())::uuid[])
  );

drop policy if exists "follows: house accounts to their followers" on public.follows;
create policy "follows: house accounts to their followers" on public.follows
  as restrictive for select using (
    follower_id = (select auth.uid())
    or not (array[follower_id, followee_id] && (select private.house_hidden_from_me()))
  );

drop policy if exists "follows: no house account you cannot see" on public.follows;
create policy "follows: no house account you cannot see" on public.follows
  as restrictive for insert with check (
    followee_id <> all ((select private.house_hidden_from_me())::uuid[])
  );

drop policy if exists "era_edits: house accounts to their followers" on public.era_edits;
create policy "era_edits: house accounts to their followers" on public.era_edits
  as restrictive for select using (
    author_id <> all ((select private.house_hidden_from_me())::uuid[])
  );

drop policy if exists "post_tags: house accounts to their followers" on public.post_tags;
create policy "post_tags: house accounts to their followers" on public.post_tags
  as restrictive for select using (
    user_id <> all ((select private.house_hidden_from_me())::uuid[])
    and tagged_by <> all ((select private.house_hidden_from_me())::uuid[])
  );

drop policy if exists "profiles: house accounts to their followers" on public.profiles;
create policy "profiles: house accounts to their followers" on public.profiles
  as restrictive for select using (
    not is_house or not private.house_hidden(id)
  );
