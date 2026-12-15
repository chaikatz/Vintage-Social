# VINTAGE production backend

The runbook for the live Supabase project. Everything here is written to be
run once, in order, against an empty project, with one exception:
`13_restore_unsplash_house_photos.sql` is not a step. It only undoes
`13_remove_unsplash_house_photos.sql` (see "The Unsplash house photographs,
removed on 8 November" below), and running it in order would put back what
13_remove took away.

Nothing in this directory contains a credential, and nothing in this
directory should ever be edited to contain one.

---

## What is secret, and what is not

| Value | Where it lives | Safe to share? |
| --- | --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | EAS env + local `.env` | Yes — it ships in the app bundle |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | EAS env + local `.env` | It ships in the app bundle, so it is public **by design** — but RLS is the only thing standing behind it, so still don't paste it around |
| `service_role` key | Supabase dashboard only | **No. Never.** It bypasses RLS entirely |
| `SHARE_MEDIA_KEY` | Vercel env (server-only) + its SHA-256 in `app_settings` | **No.** It lets the share-page server learn file paths for live share links, and nothing else. Set with `11_share_media_key.sql` |
| `REMOVAL_REQUEST_KEY` | Vercel env (server-only) + its SHA-256 in `app_settings` | **No.** It lets the website's removal form file a request (migration 0046), and nothing else. Set with `16_removal_request_key.sql` |
| `REMOVAL_CLIENT_SECRET` | Vercel env (server-only) | **No.** The website uses it to make the connection code a removal request carries; the database never sees it |
| Database password | Supabase dashboard only | **No. Never.** |
| The push hook's secret | `app_settings.push_hook`, made there by migration 0040 | **No.** It is how the `push` function (version 3) knows a call is the database's. Nobody makes or copies it; the API gives it to nobody, admins included; only the project's owner sees it, in the dashboard |

The anon key being in the bundle is not a leak: every policy in `0003_rls.sql`
and `0006_messages_and_privacy.sql` assumes an untrusted client holding it.
The `service_role` key assumes the opposite, which is why it never leaves the
dashboard and never appears in this repository, in a build, or in a chat.

---

## Order of operations

Run these against the production project, in this order, and stop at any step
whose output is not what it says to expect.

**1. Audit — confirm the project is empty**

```
supabase/production/01_audit_before.sql
```

Every count must be `0` (except `pgcrypto`, where either answer is fine). A
non-zero anywhere means the project is not clean; stop and find out why
before continuing.

**2. Apply the migrations, in order, one at a time**

```
supabase/migrations/0001_schema.sql
supabase/migrations/0002_functions.sql
supabase/migrations/0003_rls.sql
supabase/migrations/0004_storage.sql
supabase/migrations/0005_post_details.sql
supabase/migrations/0006_messages_and_privacy.sql
supabase/migrations/0007_member_numbers.sql
supabase/migrations/0008_function_grants.sql
```

Order is not negotiable: `0003` writes policies against tables `0001` creates,
and `0007` rewrites two functions `0002` defines and one policy `0003` writes.

**Never run `supabase/seed.sql` here.** It inserts thirteen fictional members
straight into `auth.users`, and they would take founding numbers 1–11.

**3. Verify**

```
supabase/production/03_verify_after.sql
```

The last row is the one that matters:

```
NEXT MEMBER NUMBER WILL BE    1    1 expected
```

If that says anything other than `1`, a number has already been issued.
Do not create the founder's account until it says `1`.

---

## Release 1.2 (migrations 0044-0049)

Release 1.2's scripts run in the order of step 4 of `APP_STORE_LAUNCH.md`,
which carries every migration's rollback too:

- `15_house_reach_check.sql`, before 0045: read-only, one table. Every
  row must read ok. It counts what a house account left on a member's
  side (likes, comments, follows, notices, tags, conversations), which
  0045's policies do not hide; each must be 0. Conversations of the
  admins and of `app_review` are left out: 0045 shows them every house
  account. Row 11 must read every house account; if it reads fewer,
  sign in as `app_review` and follow, in the app, the missing ones that
  are not private (the header lists them). If one is private, do not
  tap Follow: no house account can accept the request, and row 6 then
  fails. Stop and ask instead: only an SQL insert of an accepted follow,
  with the owner's OK, as the loop in `10_reviewer_account.sql` does,
  can add it.
- `16_removal_request_key.sql`, after 0046: stores the SHA-256 of the
  website's `REMOVAL_REQUEST_KEY`, as `11_share_media_key.sql` does for
  the share key. Until it is run, the removal form offers the support
  address instead.
- `17_release_1_2_verify.sql`, after 0044-0049 and 16: read-only, one
  table of 26 rows. Every `ok` must read true. Verify script 12 still
  checks 0023-0042 in its 70 rows.
- `18_hold_already_removed.sql` runs once on every release of 1.2, after
  0047 and 17, with the owner's approval like every step here: the
  published Privacy Policy says a removed photograph's file is moved
  where no member can reach it. It moves the files of photographs removed
  before 0047 into the private bucket `held`, as 0047 does for every
  removal from then on. Run it with push function version 5 deployed; it
  is safe to run again, and doubles as a retry for a hold that failed
  (0047's own job retries every ten minutes too). Applying 0047 also
  starts the daily release that deletes held files once their 90 days
  are over (`SAFETY_OPERATIONS.md`, section 5).

`10_reviewer_account.sql` also puts the App Review account among the
house viewers (0045), who see every house account; its last block does
that alone for the account as it already is.

## Release 1.3 (migrations 0050-0054)

Release 1.3's scripts run in the order of step 4's "Release 1.3" in
`APP_STORE_LAUNCH.md`, after every item of "Release 1.2", which carries
each one's way back too. Push function version 6 is deployed before
0051: its purge door removes the files of an account an admin deletes
(0051's `admin_delete_account`), then has the database delete the
account. 0051 also has every way in refuse a rejected account, as a
suspended one; its way back is `supabase/tests/0051_rollback.sql`, once
no deletion is waiting. Version 6 also comes before 0052, which makes
notices of new photographs at most one an hour: the first at once, the
rest in one combined notice (version 6's post_digest door, asked by
0052's job `vintage-post-digest` every ten minutes while someone is
due); its way back is the four lines in its header, run before version
5 is ever deployed again. 0053, after 0051, makes each invitation for
one person: made by a member, spent by the one person who joins with
it, cancelled by its member while unused, lapsing after 30 days. Builds
1.1 and 1.2 keep their functions and their answers (`redeem_invite_link`
maps the new ones); its way back is `supabase/tests/0053_rollback.sql`.
0054, at once after 0053, keeps a link a member closes closed on every
build (marked, never deleted), keeps the App Review account's link open
and out of 1.3's Invitations, holds the joiner's row so one account
spends one invitation, counts the old codes in the one allowance, counts
every photograph owed in the combined notice, and has Delete refuse a
member not suspended first; its way back is
`supabase/tests/0054_rollback.sql`, run before any other of 1.3's (0053's
and 0051's files stop, changing nothing, if run out of order).
1.3 also adds "Forgot your password?" on Sign in, which changes nothing
in the database: its email needs the dashboard settings under Auth
settings below, made before 1.3 goes to App Review (step 4's "Release
1.3", item 2).

- `19_reviewer_posts.sql`, after 0050: gives the App Review account three
  photographs of its own, copied from house photographs already on
  production (Wikimedia Commons, public domain or CC0; open the three
  pages its header names first). It stops, adding nothing, if there is
  no review account or a source is missing, removed, or not from
  Wikimedia (its file and its thumbnail both). Each copy has its place
  and its point, so the review account's Map and Places hold them. Safe
  to run again.
- `20_invitation_allowance.sql`: every member is given 50 invitations:
  new members from now on, and every approved member who is not a house
  account and has fewer is raised to 50. Read its second table: members
  an admin took down (house rule II) are left as they are; decide each in
  Admin → Members. The App Review account keeps its 5. No note is filed,
  but members still on build 64 (1.1) or 1.2 see their new number on
  Invitations until they update; the 1.3 app shows none. Until 23 closes
  them, a member's shared link from before 1.3 lets in as many as their
  allowance, now 50: take down any member whose link is posted where
  anyone can find it first. Its header's undo puts everyone raised back
  to what they had, cancels the unused invitations beyond that, and puts
  the default back to 10; members let in since keep 50.
- `21_release_1_3_verify.sql`, after 0050, 0051, 0052, 0053, 0054, 19 and 20:
  read-only, one table of 32 rows. Every `ok` must read true. Row 14 reads 50.
  Row 20 counts the deletions an admin asked for over an hour ago that
  push version 6 has not finished; more than 0 means the push function
  is not answering, and those accounts wait suspended. Row 28 reads ok
  with no closing day for the shared links, and once 23 has written one.
  Rows 29 to 32 read 0054.
- `23_shared_links_until.sql` is not run with the others either: on a day
  the owner chooses, once most members have 1.3 and never before 1.3 is
  on the App Store, with the day written in place of PASTE_DATE_HERE. At
  the end of that day (UTC) the links members shared before 1.3 let no
  one in, by any build, and 1.1 and 1.2 show their member no invitations
  left; one-person invitations are not touched, and the App Review
  account's link stays open for good. It stops, writing nothing, without
  a day or before 0053. Its header's undo opens every shared link again.
- `22_close_founding.sql` is not run with the others: it is run in its
  place in that order on a later day, the day circle two opens. It sets
  the founding cut-off (`app_settings.founding_member_limit`, 0050) at the
  last member number given, so everyone let in after is told "member
  no."; everyone already told "founding member" stays one.

Circles hold members only. The names of people who are not yet members
stay on the owner's own laptop, never on the server: Admin → Launch marks
members by username and keeps nothing of a name it did not find.

---

## After 1.3 · usernames (migration 0056)

Not part of 1.3. `0056_a_new_username_the_old_one_kept.sql` lets an
approved member change their own username, at most once every 14 days,
through one function (`change_username`); the name they leave is held
for them for 14 days (nobody else can take it, links to it still open
their profile in an up-to-date app, and they can go back to it). The history is kept in
`private.username_changes`, with the account, and goes with it.

- **Order.** After 0054 (0055 is not needed), and only once the Privacy
  Policy says what is kept: the release gate in `APP_STORE_LAUNCH.md`,
  "After 1.3 · Changing a username (0056)". Staging, then production, in
  the SQL Editor; then the build that offers it.
- **Checks, read-only, after it runs.**
  `select has_function_privilege('anon', 'public.change_username(text)', 'execute');`
  reads `false`;
  `select has_function_privilege('anon', 'public.username_available(text)', 'execute');`
  reads `true`; `select count(*) from private.username_changes;` reads 0.
  Script 12's row 50 (what a member may update on a profile) still reads
  ok: the username is not among those columns, and never is.
- **What it restates.** `username_available` (0002) and `handle_new_user`
  (0001), each with one change: a name held for a member counts as taken,
  so the Apply and Join forms say so and a sign-up asking for it is given
  a suffixed name, as for a name in use. Nothing else that names a member
  changes: an application's `desired_username` is never written to a
  profile, and an approval or an invitation taken up never changes a
  username.
- **The scripts that find an account by its username.** `app_review`, in
  scripts 10, 13, 15, 17, 19, 20, 21 and 23 and in
  `private.shared_link_kept` (0054): 0056 refuses to change that account's
  name, and refuses the name to everyone else, with its dots and
  underscores moved, added or taken out (`app.review`, `appreview`,
  `app_review_`, `a.pp_review`). Sign-up is not held to that (nor to the
  reserved words): a newcomer could sign up as `app_review` only were the
  review account gone, as before 0056. `04_bootstrap_founder.sql` and `staging/01_bootstrap_founder.sql`
  take the founder's username as typed: type the name the account has
  now. `08_house_accounts.sql` makes each house account by its username:
  run again after a member had taken one, that account would be given a
  suffixed name (it is not meant to run again). A house account's name
  cannot change, and a member's cannot become one, or one with a dot
  moved; nor an admin's.
- **Finding a member by a former username** (a removal request, a
  report): `SAFETY_OPERATIONS.md`, "A member by a username they had".
- **Way back.** `supabase/tests/0056_rollback.sql`, pasted whole: names
  already changed stay changed; the holds and the history go.

---

## The RPC surface

`0008` exists because of something the Supabase security advisors caught on
the live project, and it is worth understanding rather than just running.

PostgREST publishes every function in `public` at `/rest/v1/rpc/<name>`, and
PostgreSQL grants `EXECUTE` to `PUBLIC` by default. Between them, every
internal helper was reachable by anyone holding the anon key. Most were
harmless — the trigger functions error if called directly, and every
`admin_*` function raises `Admins only` before doing anything.

One was not. `assign_member_no(uuid)` is `SECURITY DEFINER` with no guard of
its own, because it was only ever meant to be called from inside
`decide_application` and `redeem_invite`. Exposed, it let any caller burn
membership numbers, or hand one to an account nobody had approved.

`0008` revokes execute across the schema and grants back only what the
client calls. Two grants must stay or the app breaks:

- `is_admin` and `is_active_member` are called from inside RLS policies.
  Policy expressions evaluate as the querying role and a function call in
  one needs `EXECUTE` — revoke these and every policy using them fails with
  "permission denied for function".
- `username_available` is called before sign-up, while the caller is anon.
  From 0056 it also answers false for a name held for a member, and keeps
  that grant: 0056's three new functions (`change_username`,
  `my_username`, `username_now`) are for members (`authenticated`) only.

Trigger functions need no grant at all: `EXECUTE` is checked when the
trigger is created, not each time it fires.

The advisors still report the functions that were deliberately kept
reachable. That is expected — each one guards itself, or a policy needs it.

## The founder

`04_bootstrap_founder.sql` turns the application submitted through the app
into member no. 1. Run it once, after submitting, editing only the username
on the marked line.

It creates nothing — the account and profile already exist, made by the
app's sign-up and the `on_auth_user_created` trigger. It promotes the
profile to admin, settles the application so the queue does not still show
the founder pending, sets the founding quota, and issues the number through
`assign_member_no`, the same protected function the two approval paths use.

Its preconditions are checked *before* the number is drawn, and that
ordering is the point. A sequence is deliberately not transactional:
`nextval()` sticks even when the surrounding transaction rolls back,
because two sessions must never receive the same number. A block that drew
a number and then failed an assertion would roll back the profile write and
leave the counter advanced — number 1 gone, a retry issuing 2. So the block
verifies that nothing is numbered and the counter is untouched first, and
the closing assertion is a second line of defence that should never fire.

## Auth settings

In the dashboard, **Authentication → Providers → Email**:

- **Confirm email: OFF.** `submitApplication` and `joinWithInvite` call
  `signUp` and go straight on as the new account. With Confirm email on,
  Supabase returns the new user but no session, so the next step runs
  signed out and is refused: 1.3 says so ("Your account was made, but it
  can’t be used until its email is confirmed …"); 1.2 says only "Your
  application didn’t reach us. Check your connection and try again." on
  Apply and "Check your connection and try again." on the invitation;
  build 64 says "This email already has an account. Sign in instead." on
  Apply. This is a hard requirement, not a preference. Resetting a
  password (1.3) does not need it. Email OTP expiration stays 3600 (the
  reset link's hour).
- Leave every other provider off. VINTAGE has one way in.

**Authentication → URL Configuration**: Site URL `https://vintagesocial.app`;
Redirect URLs `https://vintagesocial.app/new-password` and
`vintage://new-password` (1.3's password reset). No magic links or OAuth.

**Authentication → SMTP Settings and Email Templates**: see
`APP_STORE_LAUNCH.md` step 4, "Release 1.3", item 2. From 1.3 Sign in has
"Forgot your password?", which sends an email; Supabase's built-in email
reaches only the team's own addresses, so a custom SMTP provider (with the
domain's SPF, DKIM and DMARC records) and the Reset password template are
set before 1.3 goes to App Review. The template's second paragraph says:
"If the link opens VINTAGE without asking for a new password, update
VINTAGE from the App Store, or press and hold the link and choose Open in
Safari." An iPhone with 1.2 is sent `/new-password` by the association
file too, and 1.2 has no such page: it opens at Home.

---

## Storage

Migration `0004` creates the three buckets (`avatars`, `media`,
`thumbnails`) and their policies. Nothing to do by hand. The buckets are
public-read with unguessable UUID paths; writes are restricted to a member's
own `{user_id}/` folder, and post media additionally requires active
membership.

---

## Environment variables

Production values live in the **EAS "production" environment**, never in git:

```bash
eas env:create --environment production \
  --name EXPO_PUBLIC_SUPABASE_URL --value "https://<ref>.supabase.co"

eas env:create --environment production \
  --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "<anon key>" --visibility sensitive
```

`eas.json` pins the mode per profile, so this cannot go wrong by accident:

| Profile | `EXPO_PUBLIC_DEMO_MODE` | Backend |
| --- | --- | --- |
| `development` | `1` | demo, in-memory |
| `preview`, `preview-simulator` | `1` | demo, in-memory |
| `production` | `0` | this Supabase project |

Preview builds are pinned to demo **even if** the machine building them has a
real `.env`. Local `npm run phone` has no `.env` at all, so it is demo too.
Only the production profile talks to the live backend.

The web preview (Vercel, and the review artifact) has no Supabase variables
set and therefore stays in demo mode. Leave it that way: it is a public URL.

---

## Fixing publishing (migration 0009)

**Symptom.** An approved member publishes a photograph and gets
`Couldn't publish — new row violates row-level security policy`.

**Cause.** The client uploads with `upsert`, and the storage API turns that
into `insert ... on conflict (bucket_id, name) do update`. PostgreSQL applies
the **SELECT** policy to that statement, because it has to be able to look at
the row it might conflict with. `storage.objects` had no SELECT policy at
all, so the statement was refused — before any conflict could even occur, so
even the first upload of a brand-new key failed. The write policies in
`0004_storage.sql` were correct all along, which is why this looked like a
policy-expression bug rather than a missing policy.

The post insert was never the problem. Only the two storage uploads were.

**Apply it.**

1. Run `supabase/production/05_fix_publish_rls.sql` in the SQL Editor. It is
   the contents of `supabase/migrations/0009_storage_read_own.sql`, and it
   only *adds* two read policies — nothing is revoked, no existing policy is
   relaxed, no data is touched. It is safe to re-run.

2. Run `supabase/production/06_verify_publish.sql`, having replaced the uuid
   at the top with your own (`select id, username from public.profiles;`).
   Everything it does is rolled back, so it creates no post and stores no
   object. It should report:

   ```
   media upload: OK; thumbnail upload: OK; post insert: OK;
   another member's folder: correctly denied;
   ```

   Before the fix, the two uploads say `FAILED` and the post insert says
   `OK` — which is the same split the app shows.

3. Publish a real photograph from the app.

**What the new policies allow.** A signed-in member may read the
`storage.objects` rows for files in their own folder — their own uploads,
nothing else. Not another member's folder, not a listing of a bucket, and
nothing for a signed-out visitor. Media and thumbnail reads additionally
require active membership, so a suspended member cannot overwrite their own
media either. Downloads are unaffected in both directions: the buckets are
public-read and served without consulting this table.

**Regression cover.** `npm run test:rls` applies every migration to a
throwaway PostgreSQL and asserts 25 publish-policy behaviours — who may
publish, who may upload where, and both the plain-insert and upsert shapes.
Removing `0009` from `supabase/migrations/` makes it fail, which is how the
fix was confirmed to be the thing doing the work.

---

## Invitation wording (migration 0010)

Cosmetic, and safe to leave until convenient. The app now says
"Invitations" throughout, but three strings live in the database rather than
the client and still said "nomination" — two errors from `create_invite`,
and the note written into an inviter's Activity feed when their invitation
is taken up, which is the one members actually see.

Run `supabase/production/07_invitation_wording.sql`. It is the definitions
currently in production, character for character, with only those three
strings changed: same signatures, same `SECURITY DEFINER`, same
`search_path`, same logic. `create or replace` keeps the grants made in
0008, and `npm run test:rls` asserts that — `assign_member_no` stays
unreachable, `create_invite` and `redeem_invite` stay callable by members
and not by `anon`.

---

## House accounts (migrations 0011, and 08_house_accounts.sql)

An empty Explore tab is a bad first impression for a club whose whole
appeal is the work in it. VINTAGE ships with a body of photography of its
own: ~150 accounts with ~900 photographs between them, following each
other, liking and occasionally commenting.

That is what the seed (`08_house_accounts.sql`) gives a fresh project. It
is not what production has now: on 8 November production removed the 679
Unsplash photographs and the 112 Unsplash profile pictures with
`13_remove_unsplash_house_photos.sql`, leaving 229 house photographs, all
from Wikimedia Commons, and then the 97 house accounts left with no
photographs with `14_remove_empty_house_accounts.sql`, leaving 53 house
accounts. A fresh project seeded with 08 must run 13_remove after it, and
then 14_remove (see below), to match production.

**They are not people, and the schema says so.** Every one carries
`is_house = true`, and none of them can sign in — the auth rows are created
with no password and no identity, so there is nothing to authenticate
against. From migration 0045 they are seen only by the members who already
follow them, by the admins, and by the App Review account
(`private.house_viewers`); nobody else finds them in Explore or Search, or
can newly follow one. They will never answer a message.

**They never take a membership number.** This is the part that cannot be
undone, so it is enforced in the database rather than in the generator:
migration `0011` makes `assign_member_no` return null for a house account
*before* it calls `nextval`. Sequences are not transactional — a number
drawn and rolled back is still spent — so the guard has to come first.
Your first real invitation is still `FOUNDING MEMBER · NO. 00002`.
`npm run test:rls` asserts exactly this, including that the sequence does
not move.

**The photographs are public domain, CC0 or under the Unsplash Licence.**
`seed/curate.mjs` chooses them: 679 Unsplash photographs through Lorem
Picsum, and 229 from Wikimedia Commons, where it keeps only licences
carrying no attribution condition and no share-alike obligation — the
latter matters because VINTAGE applies a filter to what it shows, which
makes every frame a derivative work. On production the 679 Unsplash ones
were removed on 8 November, because of what the Unsplash Licence says
about compiling its photographs into a similar or competing service:
section 7 of `APP_STORE_LAUNCH.md` records the decision, and "What is
still yours to decide" there lists what is still open. `seed/CREDITS.md` lists every
source file and counts each licence, so provenance is traceable.
Photographs are referenced by their original url rather than copied into
your storage, so this costs you no storage and no egress.

### Applying

1. Run `supabase/migrations/0011_house_accounts.sql` in the SQL Editor.
2. Run `supabase/production/08_house_accounts.sql`. It refuses to run if
   0011 has not been applied, runs in one transaction, and prints a summary
   row at the end. Check `should_be_zero` is `0` and `member_no_seq` is
   still `1`.
3. To match production, run `supabase/production/13_remove_unsplash_house_photos.sql`
   whole, in the SQL Editor (which runs the file as one transaction), after 08 (and after `10_reviewer_account.sql`, so the review account is
   there to follow the house accounts that keep photographs). Run
   `0034_seed_thumbnails_at_a_standard_width.sql` again after 08 as well
   (step 4 of `APP_STORE_LAUNCH.md`, item 6).
4. Then run `supabase/production/14_remove_empty_house_accounts.sql` the
   same way, after 13_remove: it removes the 97 house accounts 13_remove
   leaves with no photographs, as production did on 8 November.

### Regenerating or removing

```bash
npm run seed:curate     # re-query Commons  -> seed/photos.json
npm run seed:build      # rebuild the SQL   -> supabase/production/08_house_accounts.sql
npm run test:rls        # applies the seed to a throwaway database and checks it
```

To remove every house account and everything they posted, in one line:

```sql
delete from auth.users where id in (select id from public.profiles where is_house);
```

Real members are untouched by that — it is scoped to the flag — and the
membership sequence is unaffected either way, because it was never used.
If the schema `removed_20261108` is still there (below), drop it as well:
once the house accounts are gone, what it holds can no longer be put back.

### The Unsplash house photographs, removed on 8 November

Two files, kept as the record of what was done on production:

- `13_remove_unsplash_house_photos.sql` was run on production on
  8 November 2026. It removed the 679 house photographs whose address is
  `https://picsum.photos/...` (Unsplash photographs, through Lorem Picsum),
  and with them 8,346 likes (3 of them by members), 3,131 comments (none
  by members) and 11,478 activity rows; cleared the 112 house profile
  pictures that were picsum addresses (the other 38 stay); and had the
  review account follow the 49 house accounts that still have photographs
  and that it did not already follow (61 follows then, all house accounts).
  Production now has 229 house photographs, all from Wikimedia Commons
  (143 public domain, 70 CC0, 16 marked "no restrictions"); 97 of the 150
  house accounts had none left, and `14_remove_empty_house_accounts.sql`
  removed them the same day (below). The script counts before it
  changes anything (exactly 679 to remove, exactly 229 left) and changes
  nothing if either count is wrong.
- `13_restore_unsplash_house_photos.sql` puts all of it back exactly, from
  the schema `removed_20261108`, where the remove script copied everything
  it removed (anon and authenticated cannot use that schema). It exists
  only to undo the removal and has never been run on production. Do not
  run it as a step. Since 14_remove ran (below), it cannot run on its own:
  590 of the 679 photographs belonged to the accounts 14_remove removed,
  so it stops at the first of them and changes nothing.

### The 97 house accounts with no photographs, removed on 8 November

- `14_remove_empty_house_accounts.sql` was run on production on
  8 November 2026, after 13_remove. It removed the 97 house accounts that
  13_remove had left with no photographs, and with them 1,607 follows
  (1,575 between house accounts, 8 by the review account and 24 by the
  owner's account), 1,796 likes and 682 comments (all on house
  photographs), 4,086 activity rows, 1 moderation record and 2
  conversations between the owner's account and two of those accounts,
  whose messages were not copied. 53 house accounts are left, each with
  photographs, and the review account follows all 53. The script counts
  before it changes anything (exactly 97 to remove, nothing else
  referring to them) and changes nothing unless exactly 53 house accounts
  and 229 house photographs are left.
- A copy of the rest is in `removed_20261108` too (the tables named
  `accounts_*`). There is no restore script for it, and none has been
  tested.

Once you are sure you will not want any of it back, drop the copy in the
SQL Editor (it holds both removals); after that nothing can be put back:

```sql
drop schema removed_20261108 cascade;
```

The seed (`08_house_accounts.sql`, `seed/build.mjs`, `seed/CREDITS.md`) has
not been rebuilt and still gives a fresh project all 908 photographs and
all 150 house accounts, so a fresh project needs 13_remove and then
14_remove after 08 to match production (steps 3 and 4 under "Applying").

### Worth deciding before you invite people

Seeded accounts make the club look inhabited, and they are also a claim
that it is. Members will follow them and comment at them, and nothing will
answer. If that trade stops being worth it once there are real members, the
delete above is the whole rollback.

---

## Trying the house accounts without touching production

There is a second Supabase project for exactly this: see
`supabase/staging/README.md`. It holds the 150 house accounts and their
photographs, and `npm run use:staging` / `npm run use:production` points the
local app at one or the other, printing which every time.

Seed staging first, look at it on a phone, and decide whether you want the
house accounts in production at all. Nothing about staging touches this
project — separate database, separate keys, and the switch only rewrites
your local `.env`.

---

## After the founder exists

Once member no. 1 is created and confirmed, consider turning the Supabase
connector's write access off again. It exists to do this setup; leaving a
write-capable connection to a live members' database open is a standing risk
with no matching benefit.
