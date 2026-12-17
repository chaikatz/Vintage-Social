-- 0059 (supabase/migrations/0059_one_year_ago_today.sql): one year ago
-- today, as PostgreSQL runs it.
--
-- feed_memories gives each member exactly the posts of their own home feed
-- (feed_page, 0025, under every policy on posts and follows), never a house
-- account's (their sample posts are dated back), that went up
-- on today's date in an earlier year, in the zone they name, newest first,
-- six at most; and nobody else anything. Checked against the feed itself:
-- the member's feed_page, filtered by the date the way a person reads one
-- (the month and the day, written out, in that zone; 29 February on the
-- 28th of a year with no 29th), in the same order and to the same six.
-- The posts that must not be there (a removed one, one the member reported,
-- a private member's they only asked to follow, the member's who blocked
-- them, a member's they do not follow, today's, the day after's) are the
-- newest of their day, so the six would hold them were they let in. The
-- day's are read a year at a time, newest first, back to the oldest post of
-- the reader's own feed, until six are found: g1's six end part way into a
-- day three years ago, and g8, who follows nobody, has only their own to go
-- back by. A zone PostgreSQL does
-- not know, an empty one and none are UTC. The days asked for each year
-- (private.memory_days) are checked on fixed dates: 28 February with and
-- without a 29th, 29 February, the turn of the year, a hundred years at
-- most. A signed-out visitor cannot ask. It runs as the caller, members
-- only. 0059's way back (supabase/tests/0059_rollback.sql) leaves no
-- function behind, which the app reads as no memories (42883); 0059
-- applied again, twice, answers as before.
--
-- Today is now(), the transaction's own moment, in the migration and in
-- every check alike. The posts are placed a whole number of years before
-- today (on 29 February, the 28th of a year with no 29th, which is not a
-- memory that day: the checks against the feed say so, and the posts four
-- and eight years before stay memories, as do the zones' four years
-- before), so the file passes on any day.
--
-- Runs in one transaction and rolls back.

begin;

create temp table m59_start as select coalesce(max(seq), 0) as seq from tests.results;

-- A statement as a member (null: a signed-out visitor): the ids it gives,
-- in order, '-' for none; DENIED when refused; otherwise the error's code.
create or replace function tests.m59_ids(p_uid uuid, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v text;
begin
  if p_uid is null then
    execute 'set local role anon';
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  else
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  end if;
  begin
    execute 'select coalesce(string_agg(id::text, '','' order by ord), ''-'') from (select q.id, row_number() over () as ord from ('
      || p_sql || ') q) r' into v;
  exception
    when insufficient_privilege then v := 'DENIED';
    when others then v := 'ERROR:' || sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end
$fn$;

-- The feed's own posts from today's date in an earlier year, in a zone,
-- read the way a person reads a date: the member's feed_page, each post's
-- month and day written out in that zone and compared with today's (and on
-- the 28th of February of a year with no 29th, the 29th's too), newest
-- first, six at most.
create or replace function tests.m59_oracle(p_tz text)
returns text
language sql
as $fn$
  select format($q$
    select f.id from public.feed_page(100) f
     where not exists (select 1 from public.profiles pr where pr.id = f.author_id and pr.is_house)
       and extract(year from (f.created_at at time zone %1$L)) < extract(year from (now() at time zone %1$L))
       and (to_char(f.created_at at time zone %1$L, 'MM-DD') = to_char(now() at time zone %1$L, 'MM-DD')
            or (to_char(now() at time zone %1$L, 'MM-DD') = '02-28'
                and to_char(f.created_at at time zone %1$L, 'MM-DD') = '02-29'
                and extract(day from (date_trunc('year', now() at time zone %1$L) + interval '2 months' - interval '1 day')) = 28))
     order by f.created_at desc, f.id desc
     limit 6$q$, p_tz)
$fn$;

-- A moment `p_years` whole years before today (and `p_days` after that
-- day), at `p_time` on the clock of zone `p_tz`.
create or replace function tests.m59_at(p_years int, p_days int, p_time time, p_tz text)
returns timestamptz
language sql
stable
as $fn$
  select ((((now() at time zone p_tz)::date - make_interval(years => p_years))::date + p_days) + p_time) at time zone p_tz
$fn$;

-- Nine members. g1 reads: they follow g2 (public), g3 (private, accepted),
-- ask to follow g4 (private, pending), follow g5 (who has since blocked
-- them) and g6 (suspended). g7 has only applied. g8 nobody follows, and
-- follows nobody. g2 follows g1. And a world apart for the zones: z1
-- follows z2.
insert into auth.users (id, email, raw_user_meta_data)
select ('e5900000-0000-4000-8000-00000000000' || n)::uuid, 'memory' || n || '@memories.test',
       jsonb_build_object('username', 'memory.member' || n)
from generate_series(1, 9) n
union all
select ('e5900000-0000-4000-8000-0000000000' || z)::uuid, 'zone' || z || '@memories.test',
       jsonb_build_object('username', 'memory.zone' || z)
from (values ('21'), ('22')) v(z);
update public.profiles set status = 'approved', approved_at = now()
 where id::text like 'e5900000-0000-4000-8000-0000000000__' and id::text !~ '0[67]$';
update public.profiles set status = 'suspended' where id = 'e5900000-0000-4000-8000-000000000006';
-- g9 is a house account, its sample post dated back a year: never a memory.
update public.profiles set is_house = true where id = 'e5900000-0000-4000-8000-000000000009';
update public.profiles set is_private = true
 where id in ('e5900000-0000-4000-8000-000000000003', 'e5900000-0000-4000-8000-000000000004');

insert into public.follows (follower_id, followee_id, status) values
  ('e5900000-0000-4000-8000-000000000001', 'e5900000-0000-4000-8000-000000000002', 'accepted'),
  ('e5900000-0000-4000-8000-000000000001', 'e5900000-0000-4000-8000-000000000003', 'accepted'),
  ('e5900000-0000-4000-8000-000000000001', 'e5900000-0000-4000-8000-000000000004', 'pending'),
  ('e5900000-0000-4000-8000-000000000001', 'e5900000-0000-4000-8000-000000000005', 'accepted'),
  ('e5900000-0000-4000-8000-000000000001', 'e5900000-0000-4000-8000-000000000006', 'accepted'),
  ('e5900000-0000-4000-8000-000000000001', 'e5900000-0000-4000-8000-000000000009', 'accepted'),
  ('e5900000-0000-4000-8000-000000000002', 'e5900000-0000-4000-8000-000000000001', 'accepted'),
  ('e5900000-0000-4000-8000-000000000021', 'e5900000-0000-4000-8000-000000000022', 'accepted');

-- The posts, each named, at noon UTC unless said.
create temp table m59_posts (name text primary key, author uuid, at timestamptz, id uuid default gen_random_uuid());
insert into m59_posts (name, author, at)
select 'g2 ' || k || 'y', 'e5900000-0000-4000-8000-000000000002', tests.m59_at(k, 0, '12:00', 'UTC')
from generate_series(1, 8) k;
insert into m59_posts (name, author, at) values
  -- A second post three years ago today, later in the day: g1's sixth, read before the other of that day.
  ('g2 3y later',      'e5900000-0000-4000-8000-000000000002', tests.m59_at(3, 0, '13:00', 'UTC')),
  -- Not memories: the day before, the day after (newer than every memory, so the six would hold it), today.
  -- (On 28 February of a year with no 29th, the day after a leap year's 28th is its 29th, and a memory:
  -- the checks against the feed say which.)
  ('g2 1y yesterday',  'e5900000-0000-4000-8000-000000000002', tests.m59_at(1, -1, '12:00', 'UTC')),
  ('g2 1y tomorrow',   'e5900000-0000-4000-8000-000000000002', tests.m59_at(1, 1, '12:00', 'UTC')),
  ('g2 today',         'e5900000-0000-4000-8000-000000000002', tests.m59_at(0, 0, '00:00', 'UTC')),
  -- Memories nobody may be shown: each the newest of its day.
  ('g2 1y removed',    'e5900000-0000-4000-8000-000000000002', tests.m59_at(1, 0, '23:50', 'UTC')),
  ('g2 1y reported',   'e5900000-0000-4000-8000-000000000002', tests.m59_at(1, 0, '23:51', 'UTC')),
  ('g4 1y pending',    'e5900000-0000-4000-8000-000000000004', tests.m59_at(1, 0, '23:52', 'UTC')),
  ('g5 1y blocked',    'e5900000-0000-4000-8000-000000000005', tests.m59_at(1, 0, '23:53', 'UTC')),
  ('g8 1y unfollowed', 'e5900000-0000-4000-8000-000000000008', tests.m59_at(1, 0, '23:54', 'UTC')),
  ('g1 1y removed own','e5900000-0000-4000-8000-000000000001', tests.m59_at(1, 0, '23:55', 'UTC')),
  ('g9 1y house',      'e5900000-0000-4000-8000-000000000009', tests.m59_at(1, 0, '23:56', 'UTC')),
  -- Memories: a private member followed, the reader's own, a suspended member's (as the feed has them).
  ('g3 1y private',    'e5900000-0000-4000-8000-000000000003', tests.m59_at(1, 0, '09:00', 'UTC')),
  ('g1 2y own',        'e5900000-0000-4000-8000-000000000001', tests.m59_at(2, 0, '23:59', 'UTC')),
  ('g6 1y suspended',  'e5900000-0000-4000-8000-000000000006', tests.m59_at(1, 0, '08:00', 'UTC')),
  ('g7 1y applied',    'e5900000-0000-4000-8000-000000000007', tests.m59_at(1, 0, '12:00', 'UTC')),
  -- The zones' world: half past midnight in Kiritimati (UTC+14), half past eleven at night in Pago Pago
  -- (UTC-11), four years ago today, a leap year's 29 February when today is one.
  ('z2 4y kiritimati', 'e5900000-0000-4000-8000-000000000022', tests.m59_at(4, 0, '00:30', 'Pacific/Kiritimati')),
  ('z2 4y pago pago',  'e5900000-0000-4000-8000-000000000022', tests.m59_at(4, 0, '23:30', 'Pacific/Pago_Pago'));
insert into public.posts (id, author_id, media_type, media_path, filter_id, created_at)
select m.id, m.author, 'photo', m.author || '/' || m.id || '.jpg', 'kodachrome', m.at
from m59_posts m;
-- And a busy feed besides, so the day's few are found among many.
insert into public.posts (author_id, media_type, media_path, filter_id, created_at)
select 'e5900000-0000-4000-8000-000000000002', 'photo', 'e5900000-0000-4000-8000-000000000002/busy' || k || '.jpg',
       'kodachrome', now() - k * interval '13 days 5 hours'
from generate_series(1, 60) k;

update public.posts set removed_at = now()
 where id in (select id from m59_posts where name in ('g2 1y removed', 'g1 1y removed own'));
insert into public.reports (reporter_id, target_type, post_id, reason)
select 'e5900000-0000-4000-8000-000000000001', 'post', id, 'Spam or scam' from m59_posts where name = 'g2 1y reported';
insert into public.blocks (blocker_id, blocked_id) values
  ('e5900000-0000-4000-8000-000000000005', 'e5900000-0000-4000-8000-000000000001');

\set g1 'e5900000-0000-4000-8000-000000000001'
\set g2 'e5900000-0000-4000-8000-000000000002'
\set g7 'e5900000-0000-4000-8000-000000000007'
\set g8 'e5900000-0000-4000-8000-000000000008'
\set z1 'e5900000-0000-4000-8000-000000000021'

-- What each reader is given, kept for the checks and for after the way back.
create temp table m59_said (who text, tz text, said text, oracle text, primary key (who, tz));
insert into m59_said (who, tz, said, oracle)
select r.who, z.tz,
       tests.m59_ids(r.uid, format('select id from public.feed_memories(%L)', z.tz)),
       tests.m59_ids(r.uid, tests.m59_oracle(z.tz))
from (values ('g1', :'g1'::uuid), ('g2', :'g2'::uuid), ('g7', :'g7'::uuid), ('g8', :'g8'::uuid), ('z1', :'z1'::uuid)) r(who, uid)
cross join (values ('UTC'), ('Pacific/Kiritimati'), ('Pacific/Pago_Pago'), ('Asia/Kolkata'),
                   ('America/Los_Angeles'), ('Europe/Lisbon')) z(tz);

-- ---------------------------------------------------------------------------
-- 1. exactly the feed's posts of the day, newest first, six at most
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual)
select 'memories for ' || s.who || ' in ' || s.tz || ' are their feed''s posts of the day, newest first, six at most',
       s.oracle, s.said
from m59_said s
order by s.who, s.tz;

insert into tests.results (name, expected, actual)
select 'g1''s memories in UTC are six: the day''s are more than six (on 29 February, the leap years'')',
       least(6, (select count(*) from m59_posts m
                  where m.name in ('g2 1y', 'g2 2y', 'g2 3y', 'g2 3y later', 'g2 4y', 'g2 5y', 'g2 6y', 'g2 7y', 'g2 8y',
                                   'g3 1y private', 'g1 2y own', 'g6 1y suspended')
                    and to_char(m.at at time zone 'UTC', 'MM-DD') = to_char(now() at time zone 'UTC', 'MM-DD')))::text,
       (select count(*) from regexp_split_to_table(nullif(s.said, '-'), ','))::text
from m59_said s where s.who = 'g1' and s.tz = 'UTC';

insert into tests.results (name, expected, actual)
select 'never a memory nobody may be shown, nor today''s: ' || m.name,
       'false',
       (m.id::text = any (string_to_array(s.said, ',')))::text
from m59_posts m, m59_said s
where s.who = 'g1' and s.tz = 'UTC'
  and m.name in ('g2 1y removed', 'g2 1y reported', 'g4 1y pending', 'g5 1y blocked', 'g8 1y unfollowed',
                 'g1 1y removed own', 'g2 today', 'g7 1y applied', 'g9 1y house')
order by m.name;

insert into tests.results (name, expected, actual)
select 'every memory is in the reader''s feed: ' || s.who || ' in ' || s.tz, 'true',
       coalesce(bool_and(x.id = any (string_to_array(tests.m59_ids(
         case s.who when 'g1' then :'g1'::uuid when 'g2' then :'g2'::uuid when 'g7' then :'g7'::uuid when 'g8' then :'g8'::uuid else :'z1'::uuid end,
         'select id from public.feed_page(100)'), ','))), true)::text
from m59_said s
left join lateral regexp_split_to_table(nullif(s.said, '-'), ',') x(id) on true
group by s.who, s.tz
order by s.who, s.tz;

-- The zones: each post is a memory in the zone it was placed by.
insert into tests.results (name, expected, actual)
select 'in ' || z.tz || ', the post of half past ' || z.clock || ' there, four years ago today, is a memory', 'true',
       ((select id::text from m59_posts where name = z.post) = any (string_to_array(s.said, ',')))::text
from (values ('Pacific/Kiritimati', 'midnight', 'z2 4y kiritimati'), ('Pacific/Pago_Pago', 'eleven at night', 'z2 4y pago pago')) z(tz, clock, post)
join m59_said s on s.who = 'z1' and s.tz = z.tz;

-- Read a year at a time, and no further than six: on most days g1's six in
-- UTC end part way into the day three years ago, with the later of its two
-- posts and not the earlier, as the feed has them (on 28 February of a year
-- with no 29th the six are full a year sooner, and on 29 February neither
-- is a memory: the feed says which). g8's own post a year ago is found by
-- going back to g8's own oldest.
insert into tests.results (name, expected, actual)
select 'of the two posts three years ago today, g1''s six in UTC hold the later and the earlier as the feed''s six do',
       (later.id::text = any (string_to_array(s.oracle, ',')))::text || '|' || (earlier.id::text = any (string_to_array(s.oracle, ',')))::text,
       (later.id::text = any (string_to_array(s.said, ',')))::text || '|' || (earlier.id::text = any (string_to_array(s.said, ',')))::text
from m59_said s, m59_posts later, m59_posts earlier
where s.who = 'g1' and s.tz = 'UTC' and later.name = 'g2 3y later' and earlier.name = 'g2 3y';
insert into tests.results (name, expected, actual)
select 'g8, who follows nobody, has their own post of a year ago today, in UTC',
       case when to_char(m.at at time zone 'UTC', 'MM-DD') = to_char(now() at time zone 'UTC', 'MM-DD')
            then m.id::text else '-' end,
       s.said
from m59_said s, m59_posts m
where s.who = 'g8' and s.tz = 'UTC' and m.name = 'g8 1y unfollowed';

-- A zone PostgreSQL does not know, an empty one, a long one and none: UTC.
insert into tests.results (name, expected, actual)
select 'a zone that is ' || v.what || ' is read as UTC', s.said,
       tests.m59_ids(:'z1'::uuid, format('select id from public.feed_memories(%L)', v.tz))
from m59_said s,
     (values ('unknown', 'Not/A_Zone'), ('empty', ''), ('too long', repeat('A', 65))) v(what, tz)
where s.who = 'z1' and s.tz = 'UTC';
insert into tests.results (name, expected, actual)
select 'no zone at all is read as UTC', s.said,
       tests.m59_ids(:'z1'::uuid, 'select id from public.feed_memories(null)')
from m59_said s where s.who = 'z1' and s.tz = 'UTC';

insert into tests.results (name, expected, actual) values
  ('a signed-out visitor cannot ask', 'DENIED',
   tests.m59_ids(null, 'select id from public.feed_memories(''UTC'')')),
  ('a signed-out visitor cannot ask for the days either', 'DENIED',
   tests.m59_ids(null, 'select null::uuid as id from private.memory_days(current_date, 2000)'));

-- ---------------------------------------------------------------------------
-- 2. the days asked for, on fixed dates
-- ---------------------------------------------------------------------------
create or replace function tests.m59_days(p_today date, p_since integer)
returns text
language sql
as $fn$
  select coalesce(string_agg(d.from_day || '>' || d.to_day, ',' order by d.ord), '-')
  from (select m.*, row_number() over () as ord from private.memory_days(p_today, p_since) m) d
$fn$;

insert into tests.results (name, expected, actual) values
  ('an ordinary day: that day in each year since, newest first',
   '2025-12-17>2025-12-18,2024-12-17>2024-12-18',
   tests.m59_days('2026-12-17', 2024)),
  ('the last day of a year: its day reaches into the next',
   '2025-12-31>2026-01-01',
   tests.m59_days('2026-12-31', 2025)),
  ('28 February in a year with no 29th: the 28th, and the 29th of a year that had one',
   '2026-02-28>2026-03-01,2025-02-28>2025-03-01,2024-02-28>2024-03-01,2023-02-28>2023-03-01',
   tests.m59_days('2027-02-28', 2023)),
  ('29 February: only the years that had one',
   '2024-02-29>2024-03-01,2020-02-29>2020-03-01',
   tests.m59_days('2028-02-29', 2019)),
  ('28 February in a year with a 29th: the 28th alone',
   '2027-02-28>2027-03-01,2026-02-28>2026-03-01,2025-02-28>2025-03-01,2024-02-28>2024-02-29',
   tests.m59_days('2028-02-28', 2024)),
  ('1 March: the 1st, never a 29 February',
   '2025-03-01>2025-03-02,2024-03-01>2024-03-02',
   tests.m59_days('2026-03-01', 2024)),
  ('nothing from this year, nor before the oldest year', '-',
   tests.m59_days('2026-06-01', 2026)),
  ('a hundred years at most', '100|2126-06-01',
   (select count(*) || '|' || min(from_day) from private.memory_days('2226-06-01', 1900))),
  ('no day, no days', '-', tests.m59_days(null, 2000)),
  ('no oldest year, no days', '-', tests.m59_days('2026-06-01', null));

-- ---------------------------------------------------------------------------
-- 3. who may call what, and how it runs
-- ---------------------------------------------------------------------------
insert into tests.results (name, expected, actual) values
  ('feed_memories runs as the caller, stable, with an empty search_path, and gives the feed''s own rows',
   'false|s|search_path=""|SETOF posts',
   (select prosecdef::text || '|' || provolatile::text || '|' || array_to_string(proconfig, ',') || '|' || pg_get_function_result(oid)
      from pg_proc where oid = 'public.feed_memories(text)'::regprocedure)),
  ('memory_days runs as the caller, immutable, with an empty search_path',
   'false|i|search_path=""',
   (select prosecdef::text || '|' || provolatile::text || '|' || array_to_string(proconfig, ',')
      from pg_proc where oid = 'private.memory_days(date, integer)'::regprocedure)),
  ('members may call both; signed-out visitors neither', 'true,true,false,false',
   has_function_privilege('authenticated', 'public.feed_memories(text)', 'execute')::text || ',' ||
   has_function_privilege('authenticated', 'private.memory_days(date, integer)', 'execute')::text || ',' ||
   has_function_privilege('anon', 'public.feed_memories(text)', 'execute')::text || ',' ||
   has_function_privilege('anon', 'private.memory_days(date, integer)', 'execute')::text),
  ('one feed_memories, taking the zone', 'p_tz text',
   (select string_agg(pg_get_function_arguments(oid), ' | ') from pg_proc
     where proname = 'feed_memories' and pronamespace = 'public'::regnamespace));

-- ---------------------------------------------------------------------------
-- 4. the way back, and 0059 again
-- ---------------------------------------------------------------------------
\ir 0059_rollback.sql
\ir 0059_rollback.sql

insert into tests.results (name, expected, actual) values
  ('the way back leaves neither function', 'true|true',
   (to_regprocedure('public.feed_memories(text)') is null)::text || '|' ||
   (to_regprocedure('private.memory_days(date, integer)') is null)::text),
  ('and asking then is "no such function", which the app reads as no memories', 'ERROR:42883',
   tests.m59_ids(:'g1'::uuid, 'select id from public.feed_memories(''UTC'')')),
  ('and the feed is as it was', 'true',
   (tests.m59_ids(:'g1'::uuid, 'select id from public.feed_page(100)') <> '-')::text);

\ir ../migrations/0059_one_year_ago_today.sql
\ir ../migrations/0059_one_year_ago_today.sql

insert into tests.results (name, expected, actual)
select '0059 applied again, twice: memories for ' || s.who || ' in ' || s.tz || ' as before',
       s.said, tests.m59_ids(case s.who when 'g1' then :'g1'::uuid when 'g2' then :'g2'::uuid when 'g7' then :'g7'::uuid when 'g8' then :'g8'::uuid else :'z1'::uuid end,
                             format('select id from public.feed_memories(%L)', s.tz))
from m59_said s
order by s.who, s.tz;

insert into tests.results (name, expected, actual) values
  ('and its grants as they were', 'true,true,false,false',
   has_function_privilege('authenticated', 'public.feed_memories(text)', 'execute')::text || ',' ||
   has_function_privilege('authenticated', 'private.memory_days(date, integer)', 'execute')::text || ',' ||
   has_function_privilege('anon', 'public.feed_memories(text)', 'execute')::text || ',' ||
   has_function_privilege('anon', 'private.memory_days(date, integer)', 'execute')::text);

\pset border 2
select r.seq, r.name, r.expected, r.actual,
       case when r.expected = r.actual then 'pass' else 'FAIL' end as status
from tests.results r, m59_start s
where r.seq > s.seq
order by r.seq;

do $verdict$
declare v_failed int;
begin
  select count(*) into v_failed from tests.results r, m59_start s
   where r.seq > s.seq and r.expected is distinct from r.actual;
  if v_failed > 0 then
    raise exception '% 0059 memories checks FAILED', v_failed;
  end if;
  raise notice '0059 memories checks passed';
end
$verdict$;

rollback;
