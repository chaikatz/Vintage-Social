-- VINTAGE · 0047 · removed photographs are held privately
--
-- What. When the admins remove a photograph (posts.removed_at set, by
-- admin_remove_post, 0030), its files leave the public buckets: the
-- record is written here (public.held_files), and push function version 5
-- moves the photograph and its thumbnail, server side, into a private
-- bucket, held. They are kept 90 days (keep_until), or for as long as an
-- admin marks them to be preserved (preserve, for a report to NCMEC or a
-- court: a year from the report, and let go only by hand), and then
-- released (deleted) by a job this file schedules, every day at 05:37 UTC
-- (vintage-held-release): select public.push_event('release', null);
-- Applying this file turns that automatic deletion on. A released record
-- keeps only the photograph's id, its kind and the dates: who posted it
-- and where its files were are cleared (version 5 does both).
--
-- A hold that did not finish is asked for again: every ten minutes
-- (vintage-hold-retry), for up to fifty photographs still removed whose
-- record is over five minutes old, names a file of ours and is not held
-- yet. pg_net asks once and never again, so without it one failed call
-- would leave a removed photograph's files public.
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
-- outlives the photograph and its author's account, minimised once its
-- files are released.
--
-- The bucket 'held' is private and has no storage policies: only the
-- push function, with the project's secret key, reads or writes it.
-- held_files is closed to every role but its owner. The trigger function
-- runs as its owner with an empty search_path, and nobody may call it.
-- The two jobs run as the database's owner.
--
-- A photograph restored (an admin clears removed_at, after a counter-
-- notice) gets its files back while version 5 is deployed:
--   select public.push_event('unhold', '<post id>');
-- moves them back to where they were and deletes its held_files row, so a
-- later removal holds them afresh. The release leaves alone the record of
-- a photograph that is live again.
--
-- Photographs removed before this file: supabase/production/18_hold_already_removed.sql,
-- run once on every release of 1.2, because the Privacy Policy promises
-- it (it doubles as a retry for a hold that failed).
--
-- Order: deploy push function version 5 first (it answers 'hold' and
-- 'release'; version 4 answers "Unknown kind" and the files would stay
-- public).
--
-- lock_timeout, as in 0023. No begin or commit of its own. Idempotent:
-- the bucket and the table if missing; the function replaced; the trigger
-- dropped and made again; the two jobs replaced by name.
--
-- Rollback (one run, safe to run again: a job already gone is skipped):
-- stop the two jobs and drop the trigger and its function, and do it
-- BEFORE push function version 4 is ever redeployed (version 4 answers
-- "Unknown kind" to 'hold', so removed photographs' files would quietly
-- stay public):
--   select cron.unschedule(jobid) from cron.job where jobname = 'vintage-held-release';
--   select cron.unschedule(jobid) from cron.job where jobname = 'vintage-hold-retry';
--   drop trigger if exists posts_removed_files_held on public.posts;
--   drop function if exists private.hold_removed_post();
-- Keep the bucket and public.held_files: a bucket holding files cannot be
-- dropped, and the rows are the record. To put a post's files back, clear
-- its removed_at and run select public.push_event('unhold', '<post id>');
-- while version 5 is deployed. With the release job stopped, nothing
-- deletes held files when their 90 days are over, as the Privacy Policy
-- says it does: while version 5 is deployed run
-- select public.push_event('release', null); by hand each day, and once
-- version 4 is back delete them by hand (Storage, the held bucket).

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
  author_id   uuid,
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

-- ---------------------------------------------------------------------------
-- 4. the two jobs (each replaced by name when run again)
-- ---------------------------------------------------------------------------
select cron.schedule('vintage-held-release', '37 5 * * *', $$select public.push_event('release', null)$$);
select cron.schedule('vintage-hold-retry', '*/10 * * * *', $$select public.push_event('hold', h.post_id) from public.held_files h join public.posts p on p.id = h.post_id and p.removed_at is not null where h.held_at is null and h.released_at is null and (h.media_path is not null or h.thumb_path is not null) and h.created_at < now() - interval '5 minutes' limit 50$$);
