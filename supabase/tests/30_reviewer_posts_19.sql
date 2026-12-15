-- 19 (supabase/production/19_reviewer_posts.sql): three photographs of the
-- review account's own, over the house seed as production has it.
--
-- A stand-in review account, approved, as the 15 gate in run.mjs makes one
-- (the stand-in auth.users is narrower than 10's insert). Run without the
-- account, 19 stops and adds nothing, and the same with a source whose
-- thumbnail is not at Wikimedia; with it, twice: three photographs,
-- the review account's, each a copy of its source's file and shape, with
-- the place it shows and its point, for the account's Map and Places;
-- run again, still three. The review account may then share one of them
-- outside VINTAGE (its own photograph), and not the house photograph it
-- was copied from. Runs in one transaction and rolls back.

begin;

create temp table r19_start as select coalesce(max(seq), 0) as seq from tests.results;

-- What a caller is answered: the first column of the first row, or the error's own words.
create or replace function tests.r19_val(p_uid uuid, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v text;
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  begin
    execute p_sql into v;
    v := 'OK:' || coalesce(nullif(v, ''), '-');
  exception
    when others then v := 'ERROR:' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

\set ids '(''0a190000-0000-4000-8000-000000000001'', ''0a190000-0000-4000-8000-000000000002'', ''0a190000-0000-4000-8000-000000000003'')'

insert into tests.results (name, expected, actual) values
  ('the house seed holds the three sources, house photographs from Wikimedia Commons', '3',
   (select count(*)::text from public.posts p join public.profiles a on a.id = p.author_id
     where p.id in ('00000024-0000-4000-8001-000000000002', '0000004b-0000-4000-8001-000000000001', '0000007f-0000-4000-8001-000000000004')
       and a.is_house and p.removed_at is null and p.media_path ~ '^https://(upload|thumb)\.wikimedia\.org/'));

-- Without a review account, 19 stops before adding anything, in its words
-- (each statement of the file in its own savepoint here, so the one after
-- the refusal still runs, and the refusal is psql's last error).
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
\o /dev/null
\ir ../production/19_reviewer_posts.sql
\o
\set ON_ERROR_ROLLBACK off
\set ON_ERROR_STOP 1
insert into tests.results (name, expected, actual) values
  ('with no review account, 19 stops in its words and adds nothing', 'There is no App Review account (10_reviewer_account.sql makes it).|0',
   :'LAST_ERROR_MESSAGE' || '|' || (select count(*)::text from public.posts where id in :ids));

insert into auth.users (id, email, raw_user_meta_data)
values ('0a190000-0000-4000-8000-000000000019', 'app-review@example.test', '{"username": "app_review", "full_name": "App Review"}');
update public.profiles set status = 'approved', invite_quota = 5 where username = 'app_review';

-- A source whose thumbnail is not at Wikimedia: 19 stops, in its words,
-- before adding anything, as it does for the file itself.
create temp table r19_thumb as select thumb_path from public.posts where id = '0000004b-0000-4000-8001-000000000001';
update public.posts set thumb_path = 'https://images.example.test/field.jpg' where id = '0000004b-0000-4000-8001-000000000001';
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
\o /dev/null
\ir ../production/19_reviewer_posts.sql
\o
\set ON_ERROR_ROLLBACK off
\set ON_ERROR_STOP 1
insert into tests.results (name, expected, actual) values
  ('with a source''s thumbnail elsewhere, 19 stops in its words and adds nothing',
   'House photograph 0000004b-0000-4000-8001-000000000001 is not from Wikimedia Commons. Nothing was added.|0',
   :'LAST_ERROR_MESSAGE' || '|' || (select count(*)::text from public.posts where id in :ids));
update public.posts set thumb_path = (select thumb_path from r19_thumb) where id = '0000004b-0000-4000-8001-000000000001';

\o /dev/null
\ir ../production/19_reviewer_posts.sql
\o
insert into tests.results (name, expected, actual) values
  ('three photographs, the review account''s, each its source''s file, shape, film and date taken, its own caption, and the place it shows with its point',
   '3,3,3,true,Joshua Tree 33.8734 -115.901 | Vaduz 47.141 9.5209 | Joshua Tree 33.8734 -115.901',
   (select count(*)::text from public.posts where id in :ids) || ',' ||
   (select count(*)::text from public.posts p join public.profiles a on a.id = p.author_id where p.id in :ids and a.username = 'app_review') || ',' ||
   (select count(*)::text
      from public.posts p
      join (values ('0a190000-0000-4000-8000-000000000001'::uuid, '00000024-0000-4000-8001-000000000002'::uuid),
                   ('0a190000-0000-4000-8000-000000000002'::uuid, '0000004b-0000-4000-8001-000000000001'::uuid),
                   ('0a190000-0000-4000-8000-000000000003'::uuid, '0000007f-0000-4000-8001-000000000004'::uuid)) v(id, source) on v.id = p.id
      join public.posts s on s.id = v.source
     where p.media_type = s.media_type and p.media_path = s.media_path and p.thumb_path is not distinct from s.thumb_path
       and p.width is not distinct from s.width and p.height is not distinct from s.height
       and p.filter_id = s.filter_id and p.taken_at is not distinct from s.taken_at
       and p.location is not null and p.lat is not null and p.lng is not null
       and not p.show_date_stamp and p.removed_at is null
       and p.caption like '%from Wikimedia Commons.') || ',' ||
   (select (string_agg(caption, ' | ' order by created_at desc)
              = 'Joshua Tree. Public domain, from Wikimedia Commons. | Near Vaduz. Public domain, from Wikimedia Commons. | Joshua Tree National Park. Public domain, from Wikimedia Commons.')::text
      from public.posts where id in :ids) || ',' ||
   (select string_agg(location || ' ' || lat::text || ' ' || lng::text, ' | ' order by created_at desc)
      from public.posts where id in :ids));

create temp table r19_first as select id, created_at, caption from public.posts where id in :ids;
\o /dev/null
\ir ../production/19_reviewer_posts.sql
\o
insert into tests.results (name, expected, actual) values
  ('run again, it changes nothing: still three, as they were', '3,3',
   (select count(*)::text from public.posts where id in :ids) || ',' ||
   (select count(*)::text from public.posts p join r19_first f on f.id = p.id and f.created_at = p.created_at and f.caption = p.caption));

insert into tests.results (name, expected, actual) values
  ('the review account shares its own photograph outside VINTAGE, and not the house photograph it was copied from', 'true,ERROR:Only your own photographs can be shared',
   (tests.r19_val((select id from public.profiles where username = 'app_review'),
                  'select public.create_post_share(''0a190000-0000-4000-8000-000000000001'', ''print'', ''paper'')') ~ '^OK:[0-9a-f]{32}$')::text || ',' ||
   tests.r19_val((select id from public.profiles where username = 'app_review'),
                 'select public.create_post_share(''00000024-0000-4000-8001-000000000002'', ''print'', ''paper'')'));

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, r19_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, r19_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 19 reviewer posts checks FAILED', v_failed;
  end if;
  raise notice '19 reviewer posts checks passed';
end
$verdict$;

rollback;
