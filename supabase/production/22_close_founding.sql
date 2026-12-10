-- VINTAGE · production · close founding (release 1.3, on the day circle two opens)
--
-- What. Founding means you were in the first room. From 0050 the cut-off
-- is a setting, app_settings('founding_member_limit'), read by
-- founding_member_limit(): a new member numbered at or below it is
-- welcomed as "founding member no.", above it as "member no.". This sets
-- it at the last number given, so that everyone let in from now on is a
-- member, not a founding member. Everyone already told they are a
-- founding member stays one: the cut-off only ever comes down to the
-- last number given, never below it, and nothing about anyone already
-- inside changes. Numbers stay hidden unless a member chooses to show
-- them (0041); nothing says "founding" on a profile or a print.
--
-- When. Not with the other 1.3 steps: on the day circle two opens, in its
-- place in APP_STORE_LAUNCH.md step 4, "Release 1.3" (item 13), in the SQL
-- editor. It stops, changing nothing, if 0050 has not been applied. Safe
-- to run again: once closed, it says so and changes nothing.
--
-- Undo (the same day; anyone let in meanwhile was told "member no.", and
-- stays so):
--   update public.app_settings set value = to_jsonb(10000), updated_at = now() where key = 'founding_member_limit';

do $close$
declare
  v_last  integer;
  v_limit integer;
begin
  if not exists (select 1 from public.app_settings where key = 'founding_member_limit') then
    raise exception 'Apply 0050_one_circle_at_a_time.sql first.';
  end if;
  select coalesce(max(p.member_no), 0) into v_last from public.profiles p;
  v_limit := public.founding_member_limit();
  if v_limit <= v_last then
    raise notice 'Founding is already closed, at no. %. Nothing changed.', lpad(v_limit::text, 5, '0');
    return;
  end if;
  update public.app_settings set value = to_jsonb(v_last), updated_at = now() where key = 'founding_member_limit';
  raise notice 'Founding closed at no. %: everyone let in from now on is a member, not a founding member.', lpad(v_last::text, 5, '0');
end
$close$;

select key, value, updated_at from public.app_settings where key = 'founding_member_limit';
