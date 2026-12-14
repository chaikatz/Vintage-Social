-- VINTAGE · production · how far the house accounts reach members (release 1.2)
--
-- Run before 0045; every row must read ok. 0045 shows the house accounts
-- only to the members who follow them (and to the admins and the App
-- Review account). Its policies hide the house accounts' own profiles,
-- photographs, comments, follows, era names and tags; they do not reach
-- what a house account left on a member's side: a like or comment on a
-- member's photograph, a follow of a member, a notice, a tag, a
-- conversation. Each of those rows must read 0 before 0045 is applied,
-- or the members concerned would be left with traces of an account they
-- can no longer see. Rows marked info are for the record: what 0045
-- changes for members who follow house accounts, link to their
-- photographs, block them, or report them, and how Explore changes.
--
-- Row 9 leaves out the admins and the App Review account: 0045 shows them
-- the house accounts, so a conversation of theirs with one stays as it is.
-- (On production on 14 December 2026 all five such conversations were
-- theirs: four the admin's, one the review account's.)
--
-- Row 11 must read every house account (53 on production). If it reads
-- fewer (50 on 14 December 2026: the review account stopped following
-- three after 8 November), this lists the missing ones:
--   select h.username, h.is_private from public.profiles h where h.is_house and not exists (select 1 from public.follows f join public.profiles r on r.id = f.follower_id where r.username = 'app_review' and not r.is_house and f.followee_id = h.id and f.status = 'accepted') order by h.username;
-- Sign in as app_review in the app and follow the missing ones that are
-- not private. If one is private, do not tap Follow: it files a request
-- that nobody can accept (a house account cannot sign in), and row 6 then
-- fails (tap Requested to take it back). Stop and ask instead: only an SQL
-- insert of an accepted follow, with the owner's OK, as the loop in
-- 10_reviewer_account.sql does, can add it.
-- Do not use 10_reviewer_account.sql for it: it refuses an account that
-- already exists. Then run this again.
--
-- Read-only, one SELECT: paste it into the SQL editor and run it. Row 16
-- asks that the App Review account has at least two invitations left, for
-- App Review to test joining: its allowance less the members who joined
-- on its invitations and, once 0053 is there (release 1.3), its unused
-- one-person invitations, which hold their places (read through
-- query_to_xml, so the one SELECT runs before 0053 as well).

with house as (select id, is_private from public.profiles where is_house),
members as (select id from public.profiles where not is_house),
review as (select id, invite_quota from public.profiles where username = 'app_review' and not is_house),
-- whom 0045 shows every house account: the admins, and app_review (private.house_viewers)
exempt as (select m.id from members m where public.is_admin(m.id) or m.id in (select id from review)),
checks as (
  select 1 as n, 'house accounts' as what, (select count(*) from house)::text as found, 'info' as expected
  union all select 2, 'of them private', (select count(*) from house where is_private)::text, 'info'
  union all select 3, 'likes by house accounts on members'' photographs', (select count(*) from public.likes l join public.posts p on p.id = l.post_id where l.user_id in (select id from house) and p.author_id in (select id from members))::text, '0'
  union all select 4, 'comments by house accounts on members'' photographs', (select count(*) from public.comments c join public.posts p on p.id = c.post_id where c.author_id in (select id from house) and p.author_id in (select id from members))::text, '0'
  union all select 5, 'house accounts following members, any status', (select count(*) from public.follows f where f.follower_id in (select id from house) and f.followee_id in (select id from members))::text, '0'
  union all select 6, 'members'' requests waiting on house accounts', (select count(*) from public.follows f where f.follower_id in (select id from members) and f.followee_id in (select id from house) and f.status = 'pending')::text, '0'
  union all select 7, 'notices to members whose actor is a house account', (select count(*) from public.activity a where a.recipient_id in (select id from members) and a.actor_id in (select id from house))::text, '0'
  union all select 8, 'tags joining a house account and a member', (select count(*) from public.post_tags t join public.posts p on p.id = t.post_id where (t.user_id in (select id from house) or t.tagged_by in (select id from house) or p.author_id in (select id from house)) and (t.user_id in (select id from members) or t.tagged_by in (select id from members) or p.author_id in (select id from members)))::text, '0'
  union all select 9, 'conversations between a house account and a member other than an admin or app_review (0045 shows those two every house account)', (select count(*) from public.conversations c where (c.user_a in (select id from house) and c.user_b in (select id from members) and c.user_b not in (select id from exempt)) or (c.user_b in (select id from house) and c.user_a in (select id from members) and c.user_a not in (select id from exempt)))::text, '0'
  union all select 10, 'members other than app_review following house accounts (they keep seeing them)', (select count(*) from public.follows f where f.status = 'accepted' and f.followee_id in (select id from house) and f.follower_id in (select id from members) and f.follower_id not in (select id from review))::text, 'info'
  union all select 11, 'house accounts app_review follows (if fewer, as 50: sign in as app_review, follow in the app the missing ones that are not private, and run this again. Never tap Follow on a private one: see the header)', (select count(*) from public.follows f where f.status = 'accepted' and f.follower_id in (select id from review) and f.followee_id in (select id from house))::text, (select count(*) from house)::text
  union all select 12, 'blocks between members and house accounts (the blocker keeps the profile, to unblock)', (select count(*) from public.blocks b where (b.blocker_id in (select id from members) and b.blocked_id in (select id from house)) or (b.blocked_id in (select id from members) and b.blocker_id in (select id from house)))::text, 'info'
  union all select 13, 'members'' live share links to house photographs (the web page keeps working)', (select count(*) from public.post_shares s join public.posts p on p.id = s.post_id where p.author_id in (select id from house) and s.owner_id in (select id from members) and s.revoked_at is null)::text, 'info'
  union all select 14, 'house photographs among the newest 60 live ones (Explore loses them for non-followers)', (select count(*) from (select author_id from public.posts where removed_at is null order by created_at desc limit 60) x where x.author_id in (select id from house))::text, 'info'
  union all select 15, 'open reports about house accounts or their photographs', (select count(*) from public.reports r left join public.posts p on p.id = r.post_id where r.status = 'open' and (r.profile_id in (select id from house) or p.author_id in (select id from house)))::text, 'info'
  union all select 16, 'app_review has at least 2 invitations left', coalesce((select case when r.invite_quota - (select count(*) from public.profiles x where x.invited_by = r.id) - (case when to_regclass('public.invitations') is null then 0 else (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.invitations i where i.created_by = %L and i.used_at is null and i.cancelled_at is null and i.expires_at > now()', r.id), false, true, '')))[1]::text::integer end) >= 2 then 'yes' else 'no' end from review r), 'no account'), 'yes'
)
select n, what, found, expected, (expected = 'info' or found = expected) as ok from checks order by n;
