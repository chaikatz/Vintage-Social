-- VINTAGE · 0046 · removal requests reach the admins
--
-- What. Anyone, member or not, may ask for something on VINTAGE to be
-- taken down: an intimate image shared without consent, a copyrighted
-- work, or anything else. The website's form (/takedown) sends the
-- request to public.file_removal_request, with the website's key; the
-- request is kept in public.removal_requests (admins read it), and one
-- report is filed for it in the reports queue the admins already work
-- (target_type 'removal'), which the push function announces as any
-- report ("A report is waiting.", 0032). An intimate image is on a
-- 48-hour clock from receipt (reports.remove_by), and so is a member's
-- own report with that reason. The admins are reminded, one report an
-- hour: of one still open and due within a day, at most every six hours
-- each, and of one filed quietly (below), or one whose push was never
-- claimed, once it is an hour old, so one that no phone was told of waits
-- an hour or two, not a day. Requests
-- marked possibly automated come last.
--
-- Why. The App Store and the law ask that people outside the club can
-- reach us about what is on it, and that intimate images shared without
-- consent come down within 48 hours. Build 64's queue already renders a
-- report of any target type (app/admin/reports.tsx): it prints the type
-- and the details whole, offers View and Remove when post_id is set, and
-- Dismiss always.
--
-- Quiet first, refused only past a ceiling. A request sent with the
-- form's hidden field filled in (p_suspect), the sixth from one
-- connection in an hour or the twenty-first in a day, or one arriving
-- after ten removal reports in the last hour that are not marked possibly
-- automated (an intimate one excepted: its 48 hours have started, and no
-- flood from others may keep it quiet), is filed in full without a push
-- (its report is filed already claimed, pushed_at set in the same
-- transaction as created_at, so the two are equal). Past the ceiling,
-- the thirty-first from one connection in a day, or any request once five
-- hundred have arrived in a day from everyone together, is refused with
-- 'busy' (53400) and nothing is written, so a flood cannot fill the
-- database. The website reads that answer as the database out of reach
-- and hands the person their whole request as an email to the support
-- address, so the way to reach us stays open. The connection is known
-- only by p_client, an HMAC the website makes with a secret the database
-- never sees; nothing else about the sender's device or address is kept.
-- The same request (email, kind, locations and description) within a day
-- is answered with the first one's reference and files nothing new,
-- ceiling or not. Nothing the function answers says whether anything was
-- found.
--
-- What it resolves, lightly: the first location line that holds a share
-- link (/s/ and its 32-character token; a revoked link counts) or a
-- photograph's page (/post/ and its id) sets the report's post_id, so
-- View and Remove work. No names, no storage addresses.
--
-- Records are kept a year: once a day the requests received more than
-- 366 days ago are deleted, and the details of their reports say so; the
-- connection codes go once they are two days old, so none is kept more
-- than three days.
--
-- Settings: the website key's SHA-256 is the owner's to write, in
-- app_settings('removal_request_key'), by
-- supabase/production/16_removal_request_key.sql. Until then the function
-- answers every call 'Not the website', and the website offers its email
-- address instead.
--
-- Security. Every function runs as its owner with an empty search_path.
-- file_removal_request may be run by anyone (the website calls it with
-- the publishable key, as anon); the reminder, the purge and the clock's
-- trigger function by nobody. The two tables are closed to every role
-- but their owner, bar the admins' read of removal_requests. The three new
-- report columns are granted to nobody: a member's report is filed with
-- the columns 0039 grants, and a member may not file a 'removal' report
-- (a restrictive insert policy).
--
-- lock_timeout, as in 0023. No begin or commit of its own. Idempotent:
-- tables, columns and indexes if missing; the check, functions, trigger
-- and policies dropped or replaced and made again; the cron jobs replaced
-- by name.
--
-- The rollbacks unschedule each job by a select from cron.job, which
-- does nothing once the job is gone, so either can be run again.
--
-- Rollback, functional (keeps every record; the owner may run it):
--   select cron.unschedule(jobid) from cron.job where jobname = 'vintage-removal-reminders';
--   drop function if exists public.file_removal_request(text, text, text, text, text, text, text, text, text, text, boolean, boolean, text, text, boolean);
--   drop function if exists public.remind_removal_requests();
--   drop trigger if exists reports_take_the_clock on public.reports;
--   drop function if exists private.report_takes_the_clock();
--   drop policy if exists "reports: removals only from the form" on public.reports;
-- The website then answers with its email address, because the function
-- is missing. The year's purge stays (purge_old_removal_records and its
-- job, vintage-removal-purge): the records kept are still deleted when
-- the Privacy Policy says.
--
-- Rollback, full (deletes every removal request and its report; only with
-- the owner's explicit approval). First run the whole functional rollback
-- above (run already, it does nothing again): left in place, the form and
-- the reminder would go on writing what this deletes, and the clock's
-- trigger would make every new report fail once the columns are dropped,
-- a block's included. Then, while any app from 1.2 on is in use, the
-- records only, because 1.2's Reports reads removal_requests and
-- remove_by for every tab (with either gone it reads each tab as 1.1 did
-- and shows nothing due, and asks for them again every ten minutes):
--   delete from public.reports where target_type = 'removal';
--   update public.reports set remove_by = null, reminded_at = null where remove_by is not null or reminded_at is not null;
--   delete from public.removal_requests;
--   delete from public.removal_request_throttle;
--   delete from public.app_settings where key = 'removal_request_key';
-- The three report columns, the two tables and the 'removal' check stay.
-- Only once no app whose Reports reads removal_requests is in use, the
-- purge and the schema:
--   select cron.unschedule(jobid) from cron.job where jobname = 'vintage-removal-purge';
--   drop function if exists public.purge_old_removal_records();
--   alter table public.reports drop column if exists removal_request_id;
--   alter table public.reports drop column if exists remove_by;
--   alter table public.reports drop column if exists reminded_at;
--   alter table public.reports drop constraint if exists reports_target_type_check;
--   alter table public.reports add constraint reports_target_type_check
--     check (target_type in ('post','comment','profile'));
--   drop table if exists public.removal_request_throttle;
--   drop table if exists public.removal_requests;

set local lock_timeout = '5s';

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 1. the target type
-- ---------------------------------------------------------------------------
do $target$
declare
  c record;
begin
  for c in
    select k.conname from pg_constraint k
     where k.conrelid = 'public.reports'::regclass and k.contype = 'c'
       and pg_get_constraintdef(k.oid) like '%target_type%'
  loop
    execute format('alter table public.reports drop constraint %I', c.conname);
  end loop;
end
$target$;
alter table public.reports add constraint reports_target_type_check
  check (target_type in ('post','comment','profile','removal'));

-- ---------------------------------------------------------------------------
-- 2. the requests
-- ---------------------------------------------------------------------------
create table if not exists public.removal_requests (
  id                uuid primary key default gen_random_uuid(),
  reference         text generated always as ('R-' || upper(left(replace(id::text,'-',''), 8))) stored,
  kind              text not null check (kind in ('intimate','copyright','other')),
  received_at       timestamptz not null default now(),
  remove_by         timestamptz,
  email             text not null check (char_length(email) between 3 and 254),
  name              text not null check (char_length(name) between 2 and 120),
  acting_for        text not null check (acting_for in ('self','authorized')),
  relationship      text check (relationship is null or char_length(relationship) <= 120),
  locations         text not null check (char_length(locations) between 1 and 2000),
  description       text not null check (char_length(description) between 20 and 4000),
  work              text check (work is null or char_length(work) <= 1000),
  good_faith        boolean not null check (good_faith),
  accurate          boolean not null default false,
  signature         text not null check (char_length(signature) between 2 and 120),
  statement_version text not null check (char_length(statement_version) between 1 and 20),
  suspect           boolean not null default false,
  dedupe_key        text not null
);
create index if not exists removal_requests_dedupe_idx on public.removal_requests (dedupe_key, received_at);
create index if not exists removal_requests_received_idx on public.removal_requests (received_at);

alter table public.removal_requests enable row level security;
revoke all on public.removal_requests from public, anon, authenticated;
grant select on public.removal_requests to authenticated;

drop policy if exists "removal_requests: admins read" on public.removal_requests;
create policy "removal_requests: admins read" on public.removal_requests
  for select using ((select public.is_admin((select auth.uid()))));

-- ---------------------------------------------------------------------------
-- 3. the throttle: one row per request from a known connection, two days
-- ---------------------------------------------------------------------------
create table if not exists public.removal_request_throttle (
  client_hash text not null,
  at          timestamptz not null default now()
);
create index if not exists removal_request_throttle_client_idx on public.removal_request_throttle (client_hash, at);

alter table public.removal_request_throttle enable row level security;
revoke all on public.removal_request_throttle from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. reports name their request and carry a deadline (no grants on these)
-- ---------------------------------------------------------------------------
alter table public.reports
  add column if not exists removal_request_id uuid references public.removal_requests (id) on delete set null;
create index if not exists reports_removal_request_idx on public.reports (removal_request_id);
alter table public.reports add column if not exists remove_by timestamptz;
alter table public.reports add column if not exists reminded_at timestamptz;
create index if not exists reports_due_idx on public.reports (remove_by) where status = 'open' and remove_by is not null;

-- ---------------------------------------------------------------------------
-- 5. the clock: an intimate image, 48 hours from the report
-- ---------------------------------------------------------------------------
create or replace function private.report_takes_the_clock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.remove_by is null and new.reason = 'Intimate image shared without consent' then new.remove_by := now() + interval '48 hours'; end if; return new;
end
$$;
revoke execute on function private.report_takes_the_clock() from public, anon, authenticated;

drop trigger if exists reports_take_the_clock on public.reports;
create trigger reports_take_the_clock before insert on public.reports for each row execute function private.report_takes_the_clock();

-- ---------------------------------------------------------------------------
-- 6. removals only from the form
-- ---------------------------------------------------------------------------
drop policy if exists "reports: removals only from the form" on public.reports;
create policy "reports: removals only from the form" on public.reports as restrictive for insert with check (target_type <> 'removal');

-- ---------------------------------------------------------------------------
-- 7. the website's form
-- ---------------------------------------------------------------------------
create or replace function public.file_removal_request(p_key text, p_client text, p_kind text, p_email text, p_name text, p_acting_for text, p_relationship text, p_locations text, p_description text, p_work text, p_good_faith boolean, p_accurate boolean, p_signature text, p_statement_version text, p_suspect boolean)
  returns table(reference text, remove_by timestamptz, outcome text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_kind      text;
  v_email     text;
  v_name      text;
  v_acting    text;
  v_rel       text;
  v_loc       text;
  v_desc      text;
  v_work      text;
  v_sig       text;
  v_ver       text;
  v_suspect   boolean := coalesce(p_suspect, false);
  v_client    text;
  v_dedupe    text;
  v_quiet     boolean;
  v_id        uuid;
  v_ref       text;
  v_received  timestamptz;
  v_remove_by timestamptz;
  v_line      text;
  v_found     text;
  v_post      uuid;
  v_who       text;
  v_details   text;
begin
  -- 1. The website's key, as shared_post_media asks for its own (0019).
  if not (coalesce(p_key, '') <> '' and exists (
      select 1 from public.app_settings a
       where a.key = 'removal_request_key'
         and a.value ->> 'sha256' = encode(sha256(convert_to(p_key, 'UTF8')), 'hex'))) then
    raise exception 'Not the website' using errcode = '42501';
  end if;

  -- 2. Every field cleaned and checked. Control characters go (newlines
  -- stay in the locations and the description); an empty relationship or
  -- work is none.
  v_kind   := lower(btrim(regexp_replace(coalesce(p_kind, ''), '[\x01-\x1f\x7f-\x9f]', '', 'g')));
  v_email  := btrim(regexp_replace(coalesce(p_email, ''), '[\x01-\x1f\x7f-\x9f]', '', 'g'));
  v_name   := btrim(regexp_replace(coalesce(p_name, ''), '[\x01-\x1f\x7f-\x9f]', '', 'g'));
  v_acting := lower(btrim(regexp_replace(coalesce(p_acting_for, ''), '[\x01-\x1f\x7f-\x9f]', '', 'g')));
  v_rel    := nullif(btrim(regexp_replace(coalesce(p_relationship, ''), '[\x01-\x1f\x7f-\x9f]', '', 'g')), '');
  v_loc    := btrim(regexp_replace(coalesce(p_locations, ''), '[\x01-\x09\x0b-\x1f\x7f-\x9f]', '', 'g'), E' \n');
  v_desc   := btrim(regexp_replace(coalesce(p_description, ''), '[\x01-\x09\x0b-\x1f\x7f-\x9f]', '', 'g'), E' \n');
  v_work   := nullif(btrim(regexp_replace(coalesce(p_work, ''), '[\x01-\x1f\x7f-\x9f]', '', 'g')), '');
  v_sig    := btrim(regexp_replace(coalesce(p_signature, ''), '[\x01-\x1f\x7f-\x9f]', '', 'g'));
  v_ver    := btrim(regexp_replace(coalesce(p_statement_version, ''), '[\x01-\x1f\x7f-\x9f]', '', 'g'));

  if v_kind not in ('intimate', 'copyright', 'other') then
    raise exception 'invalid:kind' using errcode = '22023';
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'invalid:email' using errcode = '22023';
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'invalid:name' using errcode = '22023';
  end if;
  if v_acting not in ('self', 'authorized') then
    raise exception 'invalid:acting_for' using errcode = '22023';
  end if;
  if (v_acting = 'authorized' and v_rel is null) or char_length(coalesce(v_rel, '')) > 120 then
    raise exception 'invalid:relationship' using errcode = '22023';
  end if;
  if char_length(v_loc) not between 1 and 2000
     or (select count(*) from regexp_split_to_table(v_loc, E'\n') l where btrim(l) <> '') > 10 then
    raise exception 'invalid:locations' using errcode = '22023';
  end if;
  if char_length(v_desc) not between 20 and 4000 then
    raise exception 'invalid:description' using errcode = '22023';
  end if;
  if not coalesce(p_good_faith, false) then
    raise exception 'invalid:good_faith' using errcode = '22023';
  end if;
  if (v_kind = 'copyright' and v_work is null) or char_length(coalesce(v_work, '')) > 1000 then
    raise exception 'invalid:work' using errcode = '22023';
  end if;
  if v_kind = 'copyright' and not coalesce(p_accurate, false) then
    raise exception 'invalid:accurate' using errcode = '22023';
  end if;
  if char_length(v_sig) not between 2 and 120
     or lower(regexp_replace(v_sig, '[[:space:]]+', ' ', 'g')) <> lower(regexp_replace(v_name, '[[:space:]]+', ' ', 'g')) then
    raise exception 'invalid:signature' using errcode = '22023';
  end if;
  if char_length(v_ver) not between 1 and 20 then
    raise exception 'invalid:statement_version' using errcode = '22023';
  end if;

  -- 3. The connection code: an HMAC the website made with a secret the
  -- database never sees. Nothing else about the visitor is kept.
  v_client := case when p_client ~ '^[a-f0-9]{64}$' then p_client else '' end;

  -- 4. One at a time.
  perform pg_advisory_xact_lock(hashtext('vintage.removal_request'));

  -- 5. The same request within a day: its reference again, nothing new.
  v_dedupe := md5(lower(v_email) || '|' || v_kind || '|' || v_loc || '|' || v_desc);
  select r.reference, r.remove_by into v_ref, v_remove_by
    from public.removal_requests r
   where r.dedupe_key = v_dedupe and r.received_at > now() - interval '24 hours'
   order by r.received_at desc
   limit 1;
  if v_ref is not null then
    reference := v_ref;
    remove_by := v_remove_by;
    outcome := 'already_received';
    return next;
    return;
  end if;

  -- 6. Past the ceiling, refused, and nothing written: thirty a day from
  -- one connection, five hundred a day from everyone. 'busy' is a 503 to
  -- the website, which hands the person their request as an email.
  if (v_client <> '' and (select count(*) from public.removal_request_throttle t where t.client_hash = v_client and t.at > now() - interval '1 day') >= 30)
     or (select count(*) from public.removal_requests q where q.received_at > now() - interval '1 day') >= 500 then
    raise exception 'busy' using errcode = '53400';
  end if;
  -- Under it, quiet: suspect, over one connection's limits, or, for any
  -- kind but an intimate image, after ten removal reports in the hour that
  -- are not marked possibly automated (a suspect request pushes nobody, so
  -- suspect ones cannot mute the rest; and others, however many, never
  -- mute an intimate one, whose 48 hours have started).
  v_quiet := v_suspect
    or (v_client <> '' and (
          (select count(*) from public.removal_request_throttle t where t.client_hash = v_client and t.at > now() - interval '1 hour') >= 5
       or (select count(*) from public.removal_request_throttle t where t.client_hash = v_client and t.at > now() - interval '1 day') >= 20))
    or (v_kind <> 'intimate' and (select count(*) from public.reports r left join public.removal_requests q on q.id = r.removal_request_id
         where r.target_type = 'removal' and r.created_at > now() - interval '1 hour' and not coalesce(q.suspect, false)) >= 10);
  if v_client <> '' then
    insert into public.removal_request_throttle (client_hash) values (v_client);
  end if;

  -- 7. The request.
  insert into public.removal_requests as q
    (kind, remove_by, email, name, acting_for, relationship, locations, description, work,
     good_faith, accurate, signature, statement_version, suspect, dedupe_key)
  values
    (v_kind, case when v_kind = 'intimate' then now() + interval '48 hours' end, v_email, v_name, v_acting, v_rel, v_loc, v_desc, v_work,
     true, coalesce(p_accurate, false), v_sig, v_ver, v_suspect, v_dedupe)
  returning q.id, q.reference, q.received_at, q.remove_by into v_id, v_ref, v_received, v_remove_by;

  -- 8. Light resolution, first match wins: a share link (revoked or not),
  -- or a photograph's page.
  foreach v_line in array regexp_split_to_array(v_loc, E'\n') loop
    v_found := substring(v_line from '/s/([a-f0-9]{32})(?![a-f0-9])');
    if v_found is not null then
      select s.post_id into v_post from public.post_shares s where s.token = v_found;
      exit when v_post is not null;
    end if;
    v_found := substring(v_line from '/post/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(?![0-9a-fA-F])');
    if v_found is not null then
      select p.id into v_post from public.posts p where p.id = v_found::uuid;
      exit when v_post is not null;
    end if;
  end loop;

  -- 9. One report, written for the queue as build 64 prints it.
  v_who := case
    when v_kind = 'intimate' and v_acting = 'self' then 'the person shown'
    when v_kind = 'intimate' then 'acting for the person shown (' || v_rel || ')'
    when v_kind = 'copyright' and v_acting = 'self' then 'the owner of the work'
    when v_kind = 'copyright' then 'acting for the owner (' || v_rel || ')'
    when v_acting = 'self' then 'asking for themselves'
    else 'acting for someone (' || v_rel || ')' end;
  v_details :=
    'Removal request ' || v_ref || ', from outside the club. '
    || case when v_remove_by is not null
         then 'Remove by ' || to_char(v_remove_by at time zone 'UTC', 'Dy DD Mon HH24:MI') || ' UTC (48 hours from receipt).'
         else 'Act as soon as you can.' end
    || case when v_suspect then ' Sent with the form''s hidden field filled in: possibly automated.' else '' end
    || E'\n' || 'From ' || v_name || ' ' || v_email || ', ' || v_who || '.'
    || E'\n' || 'Where: ' || v_loc
    || E'\n' || 'What: ' || v_desc
    || case when v_kind = 'copyright' then E'\n' || 'Work: ' || v_work else '' end
    || E'\n' || 'Statements given (' || v_ver || '); signed "' || v_sig || '", '
    || to_char(v_received at time zone 'UTC', 'Dy DD Mon YYYY HH24:MI') || ' UTC.';

  insert into public.reports (reporter_id, target_type, post_id, removal_request_id, remove_by, pushed_at, reason, details)
  values (null, 'removal', v_post, v_id, v_remove_by,
          case when v_quiet then now() else null end,
          case v_kind when 'intimate' then 'Intimate image shared without consent'
                      when 'copyright' then 'Copyright notice'
                      else 'Removal request' end,
          v_details);

  -- 10. The reference, and never whether anything matched.
  reference := v_ref;
  remove_by := v_remove_by;
  outcome := 'received';
  return next;
end
$$;
revoke execute on function public.file_removal_request(text, text, text, text, text, text, text, text, text, text, boolean, boolean, text, text, boolean) from public, anon, authenticated;
grant execute on function public.file_removal_request(text, text, text, text, text, text, text, text, text, text, boolean, boolean, text, text, boolean) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. reminders: one report on the clock an hour, pushed again
-- ---------------------------------------------------------------------------
-- An open one due within a day, at most every six hours each; or one
-- filed quietly (pushed_at set as it was filed, so equal to created_at)
-- and never reminded of, once it is an hour old: the first push anyone
-- gets for it. Those marked possibly automated last; before them, one
-- never reminded of before one reminded of again; then the soonest due.
create or replace function public.remind_removal_requests()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select r.id into v_id from public.reports r
    left join public.removal_requests q on q.id = r.removal_request_id
   where r.status = 'open' and r.remove_by is not null
     and (r.remove_by < now() + interval '24 hours'
          or (r.reminded_at is null and (r.pushed_at is null or r.pushed_at = r.created_at) and r.created_at < now() - interval '1 hour'))
     and (r.reminded_at is null or r.reminded_at < now() - interval '6 hours')
   order by coalesce(q.suspect, false), (r.reminded_at is null) desc, r.remove_by
   limit 1 for update of r skip locked;
  if v_id is null then return 0; end if;
  update public.reports set pushed_at = null, reminded_at = now() where id = v_id;
  perform public.push_event('report', v_id);
  return 1;
end
$$;
revoke execute on function public.remind_removal_requests() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9. the year's purge
-- ---------------------------------------------------------------------------
create or replace function public.purge_old_removal_records()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.reports r
     set details = 'Removal request ' || q.reference || ' (its record was deleted after a year).'
    from public.removal_requests q
   where r.removal_request_id = q.id and q.received_at < now() - interval '366 days';
  delete from public.removal_requests q where q.received_at < now() - interval '366 days';
  delete from public.removal_request_throttle t where t.at < now() - interval '2 days';
end
$$;
revoke execute on function public.purge_old_removal_records() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 10. the clock's jobs (each replaced by name when run again)
-- ---------------------------------------------------------------------------
select cron.schedule('vintage-removal-reminders', '7 * * * *', $$select public.remind_removal_requests()$$);
select cron.schedule('vintage-removal-purge', '23 4 * * *', $$select public.purge_old_removal_records()$$);
