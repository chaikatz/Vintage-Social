-- VINTAGE · production · invitations per member (release 1.3)
-- Fifty for every member. Each member let in from now on is given 50, and every approved member who is not a
-- house account and has fewer is raised to 50. Nobody is taken down: a member an admin gave more keeps more.
-- Left as they are: a member whose allowance an admin last took down (house rule II), listed in the second table
-- for you to decide in Admin → Members; suspended members (raise one in Members if reinstated); house accounts.
-- The number is private: the app shows it to admins only, never to members (1.3 shows no number at all).
-- Nobody is told: no Activity note is filed.
-- Run after 0050 (APP_STORE_LAUNCH.md step 4, "Release 1.3"), in the SQL editor. Safe to run again: the
-- first run keeps each raised member's previous allowance in app_settings('invite_quota_before_50'); a later
-- run adds anyone it raises (normally nobody) and never changes what is kept.
-- Undo (one run):
--   update public.profiles p set invite_quota = (b.value ->> p.id::text)::integer
--     from public.app_settings b where b.key = 'invite_quota_before_50' and b.value ? p.id::text;
--   insert into public.app_settings (key, value, updated_at) values ('default_invite_quota', to_jsonb(10), now())
--   on conflict (key) do update set value = excluded.value, updated_at = now();
--   delete from public.app_settings where key = 'invite_quota_before_50';

-- Who is raised: approved, not a house account, below 50, and not a member whose latest allowance change by an
-- admin took it down (admin_set_invite_quota notes 'Invitations set to N (was M).', 0016; the same test as
-- 0050's Launch list). The same condition in 1 and 3.

-- 1. For the undo: each member about to be raised, with what they have now. Kept from the first run.
insert into public.app_settings (key, value, updated_at)
values ('invite_quota_before_50',
        (select coalesce(jsonb_object_agg(p.id::text, p.invite_quota), '{}'::jsonb)
           from public.profiles p
          where p.status = 'approved' and not p.is_house and p.invite_quota < 50
            and not coalesce((
              select (m.v[1])::integer < (m.v[2])::integer
                from (select regexp_match(ma.note, '^Invitations set to ([0-9]+) \(was ([0-9]+)\)\.$') as v
                        from public.moderation_actions ma
                       where ma.target_profile_id = p.id and ma.note like 'Invitations set to %'
                       order by ma.created_at desc
                       limit 1) m), false)),
        now())
on conflict (key) do update set value = excluded.value || public.app_settings.value;

-- 2. Each member let in from now on is given 50.
insert into public.app_settings (key, value, updated_at) values ('default_invite_quota', to_jsonb(50), now())
on conflict (key) do update set value = excluded.value, updated_at = now();

-- 3. Every member below 50 is raised to 50, but those left as they are (above).
update public.profiles p set invite_quota = 50
 where p.status = 'approved' and not p.is_house and p.invite_quota < 50
   and not coalesce((
     select (m.v[1])::integer < (m.v[2])::integer
       from (select regexp_match(ma.note, '^Invitations set to ([0-9]+) \(was ([0-9]+)\)\.$') as v
               from public.moderation_actions ma
              where ma.target_profile_id = p.id and ma.note like 'Invitations set to %'
              order by ma.created_at desc
              limit 1) m), false);

-- 4. To read: the setting.
select key, value, updated_at from public.app_settings where key = 'default_invite_quota';

-- 5. To read: approved members left below 50, each with an admin's latest change to their allowance. Decide
-- each in Admin → Members.
select p.username, p.invite_quota,
       (select ma.note from public.moderation_actions ma
         where ma.target_profile_id = p.id and ma.note like 'Invitations set to %'
         order by ma.created_at desc limit 1) as last_change
  from public.profiles p
 where p.status = 'approved' and not p.is_house and p.invite_quota < 50
 order by p.username;
