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
-- from none to a time: one held_files row per photograph, and, when the
-- row was written and has a file of ours to hold, push_event('hold', id).
-- A removal that finds the record there and not released (restored, then
-- removed again; an unhold that stopped part way) writes it again: not
-- held yet, its files as the photograph now has them, kept for whichever
-- is later, its old keep_until or 90 days from now, preserve as it was.
-- Then the hold is asked for again, so a file that went back to its
-- public bucket is held again; a file still in held is found there and
-- passed over. A released record is left as it is, and asks for nothing.
-- A path that is an address (the house seed's https: photographs, a file:
-- placeholder) is not ours to move and is kept as none. The push runs
-- after the transaction commits (pg_net), so a removal undone in the same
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
-- An account deleted never reaches held. delete_my_account (0018), as a
-- backstop to the app, deletes every stored file whose first folder is the
-- member's id, and did so in every bucket. A held file is kept under its
-- photograph's id, which the member chose when posting, so it could be the
-- member's own id, and deleting the account would delete the copy kept for
-- the record (for NCMEC, a year). The function is restated here as 0018
-- made it, but for two things: an empty search_path (every name in it is
-- qualified), and its direct delete kept to the three buckets a member owns
-- (avatars, media and thumbnails, the three src/api/account.ts empties).
-- The same call, granted as before, to members only: 1.1 and older see no
-- change.
--
-- A photograph restored (an admin clears removed_at, after a counter-
-- notice) gets its files back while version 5 is deployed:
--   select public.push_event('unhold', '<post id>');
-- moves them back to where they were and deletes its held_files row, so a
-- later removal holds them afresh. An unhold that stops part way leaves
-- the row, and a later removal holds again whatever went back. The release
-- leaves alone the record of a photograph that is live again.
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
-- the bucket and the table if missing; the two functions replaced; the
-- trigger dropped and made again; the two jobs replaced by name.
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
-- dropped, and the rows are the record. Leave delete_my_account as this
-- file makes it: it deletes less than 0018's did, never more, and the held
-- files stay with the bucket. To put a post's files back, clear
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
  on conflict (post_id) do update
     set held_at = null, author_id = excluded.author_id, media_type = excluded.media_type,
         media_path = excluded.media_path, thumb_path = excluded.thumb_path,
         keep_until = greatest(public.held_files.keep_until, excluded.keep_until)
   where public.held_files.released_at is null;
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

-- ---------------------------------------------------------------------------
-- 5. an account deleted never reaches held (0018's function, restated)
-- ---------------------------------------------------------------------------
create or replace function public.delete_my_account()
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  if exists (select 1 from public.profiles where id = v_user and role = 'admin')
     and (select count(*) from public.profiles where role = 'admin') <= 1 then
    raise exception 'You are the only admin. Make another member an admin before deleting this account.';
  end if;

  -- Release the references that would otherwise keep the row alive.
  update public.applications set decided_by = null where decided_by = v_user;
  update public.invites set used_by = null where used_by = v_user;
  update public.posts set removed_by = null where removed_by = v_user;
  update public.comments set removed_by = null where removed_by = v_user;
  update public.reports set resolved_by = null where resolved_by = v_user;
  -- Moderation actions taken *by* this member (as an admin) are kept, on
  -- the record, but the actor can no longer be a foreign key.
  delete from public.moderation_actions where admin_id = v_user
    and not exists (select 1 from public.profiles where id = target_profile_id and id <> v_user);
  update public.moderation_actions set admin_id = target_profile_id where admin_id = v_user;

  -- Files, where direct deletion is permitted; the app has already asked
  -- the Storage API to remove them. Only the member's own buckets: never
  -- held, whose folders are photographs' ids.
  begin
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.objects where bucket_id in ('avatars', 'media', 'thumbnails') and (storage.foldername(name))[1] = v_user::text;
  exception when others then
    null;
  end;

  delete from auth.users where id = v_user;
end;
$$;

revoke execute on function public.delete_my_account() from public, anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;
