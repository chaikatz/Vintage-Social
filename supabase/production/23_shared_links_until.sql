-- VINTAGE · production · the day the shared invitation links close (release 1.3)
-- Links members shared before 1.3 (vintagesocial.app/i/<name>) let people in, within their invitations, until the
-- end of the day you write below (UTC). After it they let no one in, and builds 1.1 and 1.2 show their member no
-- invitations left; members on 1.3 make an invitation for each person. The App Review account's link is kept open
-- for good: App Review joins with it (the review notes' REVIEW-CODE).
-- Choose the day once most members have 1.3, and never before 1.3 is on the App Store. Write it in place of
-- PASTE_DATE_HERE as YYYY-MM-DD. Run after 0053 (APP_STORE_LAUNCH.md step 4, "Release 1.3"), on its own day.
-- Safe to run again: the last day written stands.
-- Undo (opens every shared link again): delete from public.app_settings where key in ('shared_links_until', 'shared_links_kept');
--
-- It stops, writing nothing, if the day is not written as a day, or if
-- 0053_one_invitation_one_person.sql has not been applied. The last table
-- reads the day, how many members still have a shared link (not closed
-- by its member, 0054), and whether the App Review account's is kept open
-- (no such account: none to keep; from 0054 it is kept by its username
-- too, this list or not).

do $until$
declare
  v_day  text := 'PASTE_DATE_HERE';
  v_date date;
begin
  if v_day !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Write the day in place of PASTE_DATE_HERE.';
  end if;
  begin
    v_date := v_day::date;
  exception when others then
    raise exception 'Write the day in place of PASTE_DATE_HERE.';
  end;
  if to_char(v_date, 'YYYY-MM-DD') <> v_day then
    raise exception 'Write the day in place of PASTE_DATE_HERE.';
  end if;
  if to_regprocedure('public.redeem_invitation(text)') is null then
    raise exception 'Apply 0053_one_invitation_one_person.sql first.';
  end if;

  insert into public.app_settings (key, value, updated_at)
  values ('shared_links_until', to_jsonb(v_day || 'T23:59:59Z'), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  insert into public.app_settings (key, value, updated_at)
  values ('shared_links_kept',
          coalesce((select jsonb_agg(p.id::text order by p.id) from public.profiles p
                     where p.username = 'app_review' and not p.is_house), '[]'::jsonb),
          now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end
$until$;

select (select a.value #>> '{}' from public.app_settings a where a.key = 'shared_links_until') as shared_links_close_at,
       (select count(*) from public.invite_links l where to_jsonb(l) ->> 'closed_at' is null) as members_with_a_shared_link,
       coalesce((select case when exists (select 1 from public.app_settings a
                                           where a.key = 'shared_links_kept' and a.value ? r.id::text)
                             then 'yes' else 'no' end
                   from public.profiles r where r.username = 'app_review' and not r.is_house), 'no such account')
         as review_account_link_kept;
