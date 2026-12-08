-- VINTAGE · production · hold the files of photographs removed before 0047 (release 1.2, required)
--
-- Migration 0047 holds a photograph's files privately when the admins
-- remove it from then on. Photographs removed before it keep their files
-- in the public buckets until this is run. It runs once on every release
-- of 1.2, after 0047 (APP_STORE_LAUNCH.md step 4, "Release 1.2", item 8),
-- and, like every production step, only with the owner's approval: the
-- published Privacy Policy says a removed photograph's file is moved where
-- no member can reach it and later deleted, and without this file the
-- photographs removed before 0047 would keep their files at their public
-- addresses for good. It moves every already-removed photograph's files
-- (of ours; an address such as the house seed's https: photographs is not
-- ours to move, and is recorded as none) into the private bucket, held,
-- for 90 days from now.
--
-- Run after 0047, with push function version 5 deployed, in the SQL
-- editor. Safe to run again: a photograph already recorded is left as it
-- is, and the second statement asks again only for holds not yet done,
-- so it doubles as a retry for a hold that failed. Read-only for
-- everything but public.held_files; the moves are the push function's.
--
-- Check afterwards (a minute later):
--   select count(*) filter (where held_at is not null) as held,
--          count(*) filter (where held_at is null and (media_path is not null or thumb_path is not null)) as waiting
--     from public.held_files where released_at is null;

insert into public.held_files (post_id, author_id, media_type, media_path, thumb_path)
select p.id, p.author_id, p.media_type,
       case when p.media_path ~* '^[a-z]+:' then null else p.media_path end,
       case when p.thumb_path ~* '^[a-z]+:' then null else p.thumb_path end
  from public.posts p
 where p.removed_at is not null
on conflict (post_id) do nothing;

select public.push_event('hold', post_id) from public.held_files
 where held_at is null and released_at is null
   and (media_path is not null or thumb_path is not null);
