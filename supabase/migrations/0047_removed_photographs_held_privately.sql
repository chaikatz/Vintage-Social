-- VINTAGE · 0047 · removed photographs are held privately
--
-- What. When the admins remove a photograph (posts.removed_at set, by
-- admin_remove_post, 0030), its files leave the public buckets: the
-- record is written here (public.held_files), and push function version 5
-- moves the photograph and its thumbnail, server side, into a private
-- bucket, held. They are kept 90 days (keep_until), or for as long as an
-- admin marks them to be preserved (preserve, for a report to NCMEC or a
-- court), and then released (deleted) by a step only the owner runs:
-- select public.push_event('release', null);
--
-- Why. The media buckets are public (0004): removing a photograph hid
-- its row, but the file still answered at its public address to anyone
-- who had it, and admins cannot delete another member's files (0004).
-- An intimate image or a copyrighted work has to be gone, not hidden;
-- and what was removed must be kept a while, privately, for the record.
--
-- How. An AFTER UPDATE OF removed_at trigger, only when removed_at goes
-- from none to a time: one held_files row (once per photograph: a second
-- removal finds it there and does nothing), and, when the row was written
-- and has a file of ours to hold, push_event('hold', id). A path that is
-- an address (the house seed's https: photographs, a file: placeholder)
-- is not ours to move and is kept as none. The push runs after the
-- transaction commits (pg_net), so a removal undone in the same
-- transaction asks for nothing. held_files has no foreign key: the record
-- outlives the photograph and its author's account.
--
-- The bucket 'held' is private and has no storage policies: only the
-- push function, with the project's secret key, reads or writes it.
-- held_files is closed to every role but its owner. The trigger function
-- runs as its owner with an empty search_path, and nobody may call it.
--
-- A photograph restored (an admin clears removed_at, after a counter-
-- notice) gets its files back while version 5 is deployed:
--   select public.push_event('unhold', '<post id>');
-- moves them back to where they were and deletes its held_files row, so a
-- later removal holds them afresh.
--
-- Photographs removed before this file: supabase/production/18_hold_already_removed.sql,
-- run once on every release of 1.2, because the Privacy Policy promises
-- it (it doubles as a retry for a hold that failed).
--
-- Order: deploy push function version 5 first (it answers 'hold'; version
-- 4 answers "Unknown kind" and the files would stay public).
--
-- lock_timeout, as in 0023. No begin or commit of its own. Idempotent:
-- the bucket and the table if missing; the function replaced; the trigger
-- dropped and made again.
--
-- Rollback (one run): drop the trigger and its function, and do it BEFORE
-- push function version 4 is ever redeployed (version 4 answers "Unknown
-- kind" to 'hold', so removed photographs' files would quietly stay
-- public):
--   drop trigger if exists posts_removed_files_held on public.posts;
--   drop function if exists private.hold_removed_post();
-- Keep the bucket and public.held_files: a bucket holding files cannot be
-- dropped, and the rows are the record. To put a post's files back, clear
-- its removed_at and run select public.push_event('unhold', '<post id>');
-- while version 5 is deployed.

set local lock_timeout = '5s';

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 1. the private bucket (no storage policies: only the push function)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('held','held', false) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. the record
-- ---------------------------------------------------------------------------
create table if not exists public.held_files (
  post_id     uuid primary key,
  author_id   uuid not null,
  media_type  text not null,
  media_path  text,
  thumb_path  text,
  held_at     timestamptz,
  keep_until  timestamptz not null default now() + interval '90 days',
  preserve    boolean not null default false,
  released_at timestamptz,
  created_at  timestamptz not null default now()
);

alter table public.held_files enable row level security;
revoke all on public.held_files from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. a removal holds the files
-- ---------------------------------------------------------------------------
create or replace function private.hold_removed_post()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_media text := case when new.media_path ~* '^[a-z]+:' then null else new.media_path end;
  v_thumb text := case when new.thumb_path ~* '^[a-z]+:' then null else new.thumb_path end;
  v_rows  integer;
begin
  insert into public.held_files (post_id, author_id, media_type, media_path, thumb_path)
  values (new.id, new.author_id, new.media_type, v_media, v_thumb)
  on conflict (post_id) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows > 0 and (v_media is not null or v_thumb is not null) then
    perform public.push_event('hold', new.id);
  end if;
  return null;
end
$$;
revoke execute on function private.hold_removed_post() from public, anon, authenticated;

drop trigger if exists posts_removed_files_held on public.posts;
create trigger posts_removed_files_held after update of removed_at on public.posts for each row when (old.removed_at is null and new.removed_at is not null) execute function private.hold_removed_post();
