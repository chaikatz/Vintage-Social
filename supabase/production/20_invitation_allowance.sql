-- VINTAGE · production · invitations per new member (release 1.3)
-- Five for each member let in while circle one joins (then three, from Admin → Invitations per member,
-- on the day circle one is full). Members already inside keep what they have: nobody is taken down.
-- The second table is to read: members with more than five left. Change one in Admin → Members if you choose.
-- Run after 0050 (APP_STORE_LAUNCH.md step 4, "Release 1.3", item 4), in the SQL editor.
-- Safe to run again. Undo: the same insert with 10, production's value before this.
insert into public.app_settings (key, value, updated_at) values ('default_invite_quota', to_jsonb(5), now())
on conflict (key) do update set value = excluded.value, updated_at = now();
select key, value, updated_at from public.app_settings where key = 'default_invite_quota';
select p.username, p.invite_quota,
       (select count(*) from public.profiles x where x.invited_by = p.id) as taken_up
  from public.profiles p
 where p.status = 'approved' and not p.is_house
   and p.invite_quota - (select count(*) from public.profiles x where x.invited_by = p.id) > 5
 order by 2 desc, 1;
