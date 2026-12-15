-- VINTAGE · production · three photographs of the review account's own (release 1.3)
--
-- What. Gives the App Review account (app_review, made by
-- 10_reviewer_account.sql) three photographs of its own. Each is a copy of
-- a house photograph already on production, from Wikimedia Commons, of a
-- place with no people: the same file, size, film and date taken, under
-- the review account, with a caption that says where it is from and its
-- licence, and the place it shows: its name and its point on the map
-- (Joshua Tree National Park; Vaduz; Joshua Tree National Park again),
-- so the review account's Map and Places have something in them, as the
-- review notes say. Nothing is uploaded; the files stay where they are,
-- at Wikimedia, as every house photograph's does.
--
-- Why. From 1.2 a photograph leaves VINTAGE only as a print, shared by the
-- member who posted it, and the review notes say so: "for a photograph you
-- posted (paper plane → Share outside VINTAGE → Share the print)". The
-- review account had none of its own to try it on.
--
-- Look first. Open each page below, and look at the picture and its
-- licence, before running this:
--   1. Joshua Tree National Park JOTR3615.jpg, public domain
--      (National Park Service Digital Image Archives)
--      https://commons.wikimedia.org/wiki/File:Joshua_Tree_National_Park_JOTR3615.jpg
--      from house photograph 00000024-0000-4000-8001-000000000002
--   2. Field, corn, Liechtenstein, Mountains, Alps, Vaduz, sky, clouds,
--      landscape.jpg, public domain
--      https://commons.wikimedia.org/wiki/File:Field,_corn,_Liechtenstein,_Mountains,_Alps,_Vaduz,_sky,_clouds,_landscape.jpg
--      from house photograph 0000004b-0000-4000-8001-000000000001
--   3. Sunset at Joshua Tree National Park (21123226221).jpg, public domain
--      (NPS/Brad Sutton, Joshua Tree National Park)
--      https://commons.wikimedia.org/wiki/File:Sunset_at_Joshua_Tree_National_Park_(21123226221).jpg
--      from house photograph 0000007f-0000-4000-8001-000000000004
--
-- What members notice. Members see them as any member's photographs: in
-- Explore and on the review account's page, its Map and its Places.
-- Anyone who follows the review account may be sent a notice of one of
-- them; from 0052 not of the other two, which are dated days back (a
-- combined notice counts nothing from more than an hour before it).
--
-- Order. After 0050 (APP_STORE_LAUNCH.md step 4, "Release 1.3", item 8),
-- in the SQL editor. It stops before adding anything, and changes
-- nothing, if there is no review account, or if a source photograph is
-- missing, removed, not a house account's, or not from Wikimedia Commons
-- (its file and its thumbnail both).
-- Safe to run again: a photograph already added is left as it is.
--
-- Undo:
--   delete from public.posts where id in ('0a190000-0000-4000-8000-000000000001', '0a190000-0000-4000-8000-000000000002', '0a190000-0000-4000-8000-000000000003');

do $posts$
declare
  v_me  uuid;
  v_src record;
  v_row record;
begin
  select p.id into v_me from public.profiles p where p.username = 'app_review' and not p.is_house;
  if v_me is null then
    raise exception 'There is no App Review account (10_reviewer_account.sql makes it).';
  end if;

  for v_src in
    select v.source_id from (values
      ('00000024-0000-4000-8001-000000000002'::uuid),
      ('0000004b-0000-4000-8001-000000000001'::uuid),
      ('0000007f-0000-4000-8001-000000000004'::uuid)) v(source_id)
  loop
    select p.removed_at, p.media_path, p.thumb_path, a.is_house into v_row
      from public.posts p join public.profiles a on a.id = p.author_id
     where p.id = v_src.source_id;
    if not found then
      raise exception 'House photograph % is not there. Nothing was added.', v_src.source_id;
    end if;
    if v_row.removed_at is not null then
      raise exception 'House photograph % was removed. Nothing was added.', v_src.source_id;
    end if;
    if not v_row.is_house then
      raise exception 'Photograph % is not a house account''s. Nothing was added.', v_src.source_id;
    end if;
    if v_row.media_path !~ '^https://(upload|thumb)\.wikimedia\.org/'
       or coalesce(v_row.thumb_path, v_row.media_path) !~ '^https://(upload|thumb)\.wikimedia\.org/' then
      raise exception 'House photograph % is not from Wikimedia Commons. Nothing was added.', v_src.source_id;
    end if;
  end loop;

  insert into public.posts (id, author_id, media_type, media_path, thumb_path, width, height, filter_id, show_date_stamp, caption, taken_at, location, lat, lng, created_at)
  select v.id, v_me, s.media_type, s.media_path, s.thumb_path, s.width, s.height, s.filter_id, false, v.caption, s.taken_at, v.place, v.lat, v.lng,
         now() - v.days * interval '1 day'
    from (values
      ('0a190000-0000-4000-8000-000000000001'::uuid, '00000024-0000-4000-8001-000000000002'::uuid, 'Joshua Tree. Public domain, from Wikimedia Commons.', 'Joshua Tree', 33.8734, -115.9010, 3),
      ('0a190000-0000-4000-8000-000000000002'::uuid, '0000004b-0000-4000-8001-000000000001'::uuid, 'Near Vaduz. Public domain, from Wikimedia Commons.', 'Vaduz', 47.1410, 9.5209, 5),
      ('0a190000-0000-4000-8000-000000000003'::uuid, '0000007f-0000-4000-8001-000000000004'::uuid, 'Joshua Tree National Park. Public domain, from Wikimedia Commons.', 'Joshua Tree', 33.8734, -115.9010, 8)
    ) v(id, source_id, caption, place, lat, lng, days)
    join public.posts s on s.id = v.source_id
  on conflict (id) do nothing;
end
$posts$;

select p.id, a.username, p.caption, p.location, p.lat, p.lng, p.created_at, p.media_path
  from public.posts p join public.profiles a on a.id = p.author_id
 where p.id in ('0a190000-0000-4000-8000-000000000001', '0a190000-0000-4000-8000-000000000002', '0a190000-0000-4000-8000-000000000003')
 order by p.created_at desc;
