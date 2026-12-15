# VINTAGE 1.0 · App Store launch checklist

Prepared **5 November 2026**. This is the one current checklist. It replaces
the 7 October release-candidate report that used to be in this file, and
`LAUNCH_READINESS.md` (written before the backend existed).

Everything under "Where things stand" was read from the repository, from
production (read-only) and from the public web on 5 November, and
corrected on 6 November after an independent review (the house accounts,
the Privacy Policy's deletion sentences, the migration list). The posts,
the house photographs and the review account's follows were read again on
8 November, after the Unsplash photographs were removed. Nothing here
was run on an iPhone or a simulator: none can run where this was prepared.
What only you can do is in section 2, in the order to do it. The two
review blockers found on 5 November (an account that is not a member's
could not be deleted in the app, and the invitation did not say the
Terms are agreed to) are fixed in the sweep's second round, on branch
`r13-door`. **Before you build, check the branch you build has both: see
"Before you build" at the top of section 2.**

Passwords, keys and the review account's password are **not** in this file
or anywhere in the repository, and must never be.

**1.3 goes to Apple next, and 1.2 is not released on its own** (14
December 2026). The order for that is "From 1.1 to 1.3", just before
section 1. It replaces "For 1.2" and "For 1.3" below.

**Done on 8 November** (so skip these where the steps below ask for them):

- Step 4: migrations 0023 to 0038 are applied on **production** and on
  **staging** (run in the SQL Editor as one all-or-nothing script). On
  production every policy, column, constraint, index, trigger and
  function grant was compared with the tested build and matches; the
  only function that differs is `create_invite`, whose wording predates
  0010 and which none of these files touches. Explore's plan, follower
  counts and the house thumbnails were checked on production. The `push`
  function was **version 2 on production** (both files, JWT check on) and
  answering; staging still runs version 1. Version 3, which goes with
  0040, replaced it on 9 November (below).
- Step 1: `EXPO_PUBLIC_SUPPORT_EMAIL` is `support@vintagesocial.app` on
  expo.dev (Production), and `public/support.html` carries that address.
  Make sure that mailbox receives mail.
- Age: the Privacy Policy now says members must be **18 or over**
  (dated 8 November), so choose **18+** in App Store Connect (section 4).
- House photographs: on **production** the 679 Unsplash photographs are
  removed, with their 8,346 likes (3 of them by members), 3,131 comments
  (none by members) and 11,478 activity rows, and the 112 house profile
  pictures that were Unsplash photographs are cleared
  (`supabase/production/13_remove_unsplash_house_photos.sql`, run in the
  SQL Editor). The 229 from Wikimedia Commons stay. The review account now
  also follows the 49 house accounts with photographs that it did not
  follow, so its Home shows all 229. A copy of everything removed is kept
  in the schema `removed_20261108`; section 7 records the decision, says
  why it can no longer simply be put back, and how to drop the copy.
- House accounts: the 97 house accounts left with no photographs are
  removed from **production** too, with their 1,607 follows (8 of them
  the review account's and 24 your own account's), 1,796 likes and 682
  comments (all on house photographs), 4,086 activity rows, 1 moderation
  record, and 2 conversations of yours with two of them from September,
  whose messages were not copied
  (`supabase/production/14_remove_empty_house_accounts.sql`, run in the
  SQL Editor). 53 house accounts are left, each with photographs, and the
  review account follows all 53. The copy is in `removed_20261108` too;
  section 7 records it.

**Done on 9 November** (the final review's database fixes):

- Step 4: `0039_writes_only_what_the_app_writes.sql` and
  `0040_blocks_messages_and_files.sql` are applied on **production**, run
  in the SQL Editor as one all-or-nothing script. Afterwards every policy
  (93), column and table grant, trigger, bucket and all 67 of the app's
  functions (their code, and who may call them) were compared with the
  tested build: identical. The push hook has its secret (made by the
  database; the API gives it to nobody).
- Step 4, item 5: the `push` function is **version 3 on production**
  (both files, JWT check on), byte for byte the repository's. A call
  from outside with the anon key, with or without a made-up secret, is
  answered 401 "Not allowed".

**Done on 8 December** (off the legacy keys, which stop working at the
end of 2026):

- Step 4, item 5: the `push` function is **version 4 on production**,
  JWT check **off**, both files byte for byte the repository's. Its log
  says "the database key is the project's secret key". A call from
  outside with no secret, or a made-up one, is answered 401 "Not
  allowed" by the function itself; a call with the hook's secret and no
  key at all is answered 200.
- `0043_push_without_the_legacy_key.sql` is applied on **production**,
  after version 4: `push_event` sends the hook's secret and no key, and
  its own call for the all-zero id is answered 200 ("already sent or
  unknown"). Nobody but the database may call it, as before.
- vintagesocial.app is redeployed from `claude/release-1.1` with the
  publishable key: Vercel's `EXPO_PUBLIC_SUPABASE_ANON_KEY` (Production
  and Preview) now holds `sb_publishable_…` as Config, since Vercel will
  not keep a value the browser sees as a Secret. The web app's script
  carries the publishable key and no legacy or secret key, and every page
  answers as before (an invitation finds its inviter; an unknown code or
  share link says it is no longer there).
- What still uses a legacy key (the API's logs, 24 hours to 8 December):
  two phones on **build 49**, nothing else.

**Still to do:**

- A notice end to end: comment on one of your photographs from a second
  account; it must arrive (the database's calls carry the secret alone,
  which version 4 asks for).
- Before 31 December, once nothing uses them: turn the legacy keys off
  (Supabase → Vintage-Production → Project Settings → API Keys → Legacy
  API keys → Disable). It can be turned back on. Before that: phones
  still on builds up to 60 carry the legacy anon key and stop working
  when it is off (on 8 December, two phones on build 49 were the only
  ones left) (expire those builds in TestFlight and ask anyone on
  one to update), and your Mac's `.env.production` should hold the
  publishable key. After it, send a notice end to end again.
- A new build. The app's fixes from the final review (joining by
  invitation, notice taps, Places, the Memory Room's zoom and iCloud
  waits, failed pictures tried again, and the rest) reach phones only
  with it. Until a phone has it, the build already installed lists each
  message notice in Activity as "sent you a message." (the new build
  leaves them out; they are for the lock screen).
- Staging, if you want it to match: the same two files, and version 3
  (staging still runs version 1).
- Step 4: `0041_member_number_shown_by_choice.sql` and
  `0042_likes_read_by_the_liker_and_the_author.sql` on production, in that
  order (or both at once, as one all-or-nothing script with the comment
  lines left out, as 0039 and 0040 were), then verify script 12 (70
  rows). Build 53 works before 0041 too: it shows every member's number
  hidden and says it couldn't save the switch. 0042 changes nothing a
  screen shows: from round 26 the app shows a photograph's count, and who
  liked it, to its author only, and 0042 makes the database answer the
  same (a like is read only by the member who made it and the
  photograph's author). Builds before round 26 show the count under
  everyone's photographs, which 0042 leaves as it is (it is a column of
  the photograph).

**For 1.1: Where suggests places (written 4 December).** The 1.1 build
asks for location for the first time, and only from “Use my current
location” under Where, while the app is in use. It also reads where the
photograph being posted was taken, when it records that, and sends that
point to Apple Maps when Where is opened, to suggest the places near it.
The photograph's point is read on the phone as soon as the post editor
opens, so Where's hint can say the photograph records it; nothing is sent
until Where is opened. Only the place a member chooses is kept. Before
1.1 is submitted:

- Put the new Privacy Policy live (step 3). It is dated December 9, 2026
  and has a Places paragraph. Apple reads it at review, so it must be
  live before you submit. Deploy it only after 1.0 (build 62) has passed
  review: until then a reviewer of build 62 could read about “Use my
  current location”, which build 62 does not have. (Live since
  8 December. The 1.2 text replaces it in step 4's "Release 1.2",
  item 5.)
- The Terms of Use carry the same date, because the two documents share
  one (`LEGAL_UPDATED`). Their words have not changed.
- The policy now says that a film posted from a web browser goes up as it
  was recorded, with whatever its file records, which can include where
  it was made. Only the iPhone app develops every film with no metadata.
- Paste the review notes in section 4 again: they now say when location
  is asked for, and how to reach Where.
- App Privacy in App Store Connect: no change. Precise Location stays App
  Functionality, linked, not used for tracking; App Store Connect has no
  description to write for it. The table in section 3 is the record of
  what it means.
- What's New (optional): "Where can now suggest a place: near where your
  photograph was taken, or, if you tap Use my current location, near you.
  Nothing is added unless you choose it."
- On the 1.1 build, the Where checks at the end of section 6 (21 to 26).
- The Swift in `modules/vintage-places` (the nearby search and the
  photograph's point) was written where no Xcode runs: the first EAS
  build is the first time it is compiled.

The Where sheet says once, the first time it opens, that it can now
suggest places and that the point is sent to Apple Maps to find them,
with the way to the Privacy Policy: the policy promises that a change
that matters is said in the app. On that first opening the photograph's
point is sent only after the note is put away.

**For 1.2: the invite loop, removal requests and the first weeks
(written 8 December).** Superseded by "From 1.1 to 1.3", just before
section 1: 1.2 is not released on its own. Kept for the record. Release
1.2 is app version 1.2.0, migrations 0044 to 0049 and version 5 of the
`push` function. None of it is applied anywhere yet. Before 1.2 is
submitted:

- Step 4, "Release 1.2": the server pieces and the website, in the order
  given there. The 1.2 Privacy Policy and Terms go live on the web with
  the website (its item 5), before 0044 and 0045. What only the 1.2 app
  does is worded "from version 1.2", so the text is true for 1.1 too.
- `APPLE_TEAM_ID` on Vercel, then redeploy, before 1.2 reaches phones:
  1.2 associates the domain, so `/i/<code>` opens the app, and the
  association file answers 404 until it is set (section 1, "The web").
  A redeploy before "Release 1.2" item 5 is made from
  `claude/release-1.1`, never from the merged 1.2 branch.
- Step 8's build is made from the merged 1.2 branch, whose `app.json`
  says `1.2.0` (neither branch step 8 names has 1.2 in it); in step 9 the
  version is `1.2.0`.
- Paste the review notes in section 4 again. They now say what a new
  account sees, the "I am 18 or over" box, Paste, when notifications are
  asked for, the removal form, and that a print is shared from a photograph
  you posted (from 1.2 only the member who posted a photograph can share it
  outside VINTAGE).
- App Privacy: no new data type. Product Interaction (Analytics, linked,
  not used for tracking) now also covers the date a member first opens
  the app each day (section 3). Answer the age rating again (section 4):
  parental controls and age assurance **No**, Age Suitability URL empty,
  and keep 18+.
- The review account has at least 2 invitations left
  (`15_house_reach_check.sql` row 16).
- `SAFETY_OPERATIONS.md` holds the 48-hour removal procedure, NCMEC and
  the DMCA. Fill in its `OWNER: ` lines before the removal form is live,
  and have counsel read what it marks "confirm with counsel".
- On the 1.2 build, the checks at the end of section 6 (27 to 37).

**For 1.3: the door, and the admins' launch tools (written 9
December).** Superseded by "From 1.1 to 1.3", just before section 1,
which merges this list with "For 1.2". Kept for the record. Release 1.3
is app version 1.3.0, built on 1.2, with migrations 0050 to 0054, push
function version 6, production scripts 19 to 23, and the email that
resets a password (Forgot your password? on Sign in). None of it is
applied anywhere yet, and it comes after every item of "Release 1.2".
Before 1.3 is submitted:

- Step 4, "Release 1.3", in the order given there. The 1.3 Privacy
  Policy and Terms go live on the web first (its item 1). What only the
  1.3 app does is worded "from version 1.3".
- Step 8's build is made from the merged 1.3 branch, whose `app.json`
  says `1.3.0`; in step 9 the version is `1.3.0`.
- Paste the review notes in section 4 again: the review account now has
  three photographs of its own (`19_reviewer_posts.sql`, "Release 1.3"
  item 8), so "a photograph you posted" is one it has.
- App Privacy: no change (section 3).
- The review account has at least 2 invitations left
  (`15_house_reach_check.sql` row 16, which from 1.3 also counts the
  invitations it made that nobody has used yet). `REVIEW-CODE` lets
  people in only while it has some left; step 10 says how to free places
  without raising its 5.
- Email for new passwords, step 4's "Release 1.3" item 2, so that
  Forgot your password? reaches any address, the reviewer's too.
- On the 1.3 build, the checks at the end of section 6 (38 to 45).

---

## From 1.1 to 1.3 (1.2 is not released on its own)

Written 14 December 2026. 1.2 will not go to the App Store on its own:
1.3 (app version `1.3.0`) goes next, and it carries all of 1.2. Every
server change keeps the live 1.1 app (build 64) working, and the app has
no over-the-air updates, so members on 1.1 stay on it until they install
1.3. App Review tests against production, so the server and website work
of both releases is done on production, in the order below, before 1.3
is submitted. This section replaces "For 1.2" and "For 1.3" at the top
of this file, and decides when each item of step 4's "Release 1.2" and
"Release 1.3" runs; those items still say how.

**Owner's OK required** is on every production step: every SQL step on
production, the scripts that only read included; every settings change
on production; each website deploy; each EAS build; the submission; and
pushing to a release branch.

**The website's branch.** `claude/release-1.1` until the combined deploy
(B6 below), `claude/release-1.3` after it. Never `claude/release-1.2`.

**The push function.** The 1.3 code replaces the 1.2 code, which
production never runs. Check it by its code, not its version number:
the dashboard counts deploys, so after B2 it shows version 5 (production
has version 4, the 1.1 code), although this file calls the 1.3 code
version 6.

### Before 1.3 is submitted

"For 1.2" and "For 1.3" in one list.

- In App Store Connect, do not create a 1.2.0 version. The next one is
  1.3.0 (stage D).
- Production on Pro or above, with Smart CDN on, before B6 ("Release
  1.2" item 5 says why).
- `APPLE_TEAM_ID` on Vercel, and `VINTAGE_INSTALL_URL` set (step 10),
  then redeploy from `claude/release-1.1`, before B6. The association
  file then answers 200 (section 1, "The web"). Check the App ID has the
  Associated Domains capability: 1.3 is the first build that asks for
  it, and EAS turns it on only if it manages the credentials.
- `SAFETY_OPERATIONS.md`: fill in its `OWNER: ` lines, and send what it
  marks "confirm with counsel" to counsel, before the removal form is
  live (B6).
- Resend: sign up and add the domain's records now ("Release 1.3" item
  2, steps 1 and 2). Verification takes time, and without it Forgot your
  password? sends the reviewer nothing.
- The invitation allowance: decide whether to put the default for new
  members (`default_invite_quota`) back to 10 until 1.3 is released.
  Production's was raised to 50 on 10 December, outside the scripts, so
  each member let in meanwhile is given 50, and until script 23 (F1) a
  1.1 shared link of theirs that leaks can let in that many. On build 64
  it is Profile → shield → Invitations per member. A production change:
  Owner's OK required. Script 20 (E5) sets 50 again.
- Stage B, all of it.
- Step 8's build from `claude/release-1.3`, at or after the legal-date
  commit (B1). Its `app.json` says `1.3.0`; in step 9 the version is
  `1.3.0`.
- On that build, section 6's checks 1 to 20 and 27 to 45 (27 to 37 were
  1.2's, 38 to 45 are 1.3's; 21 to 26 are for 1.1 only).
- The review account: its password set and verified (step 6), and at
  least 2 invitations left (`15_house_reach_check.sql` row 16).
- Section 4: What's New for 1.3.0, the description (invitations "one
  person each"), and the 1.3 review notes, under 4,000 characters with
  REVIEW-CODE filled in.
- Screenshot 8 retaken on the 1.3 TestFlight build (section 5).
- The age rating, as App Review accepted it for build 64 (section 4):
  parental controls and age assurance **No**, Age Suitability URL empty,
  and keep 18+.
- App Privacy: no change in App Store Connect (section 3), and the same
  Privacy Policy URL.

### Stage A · to Tuesday 15 December: preparation

No production database change in this stage.

- **A1.** The owner's items in the list above, as far as they go before
  stage B.
- **A2.** Claude: the code and document fixes, then the typecheck and
  unit tests. Owner's OK required to push.
- **A3.** On staging (`omvezsrkjizxdfeogccw`): "Release 1.2" items 1 to 4
  and 6 to 8, then "Release 1.3" items 2 to 10, as their staging notes
  say. Skip the website: there is only one, and it talks to production.
  Owner's OK required.

### Stage B · production day, in one sitting (Tuesday 15 or Wednesday 16 December)

One sitting, because the new website text describes what the server
does only once 0044 to 0054 have run (notices of new photographs at most
once an hour, for one), and the website must be live before 0044 and
0045 change what members see.

1. **B1. The legal-date commit.** `LEGAL_UPDATED` set to the day the
   website goes live, with the two dates the tests hold to it, then
   `npm run build:legal`, committed alone ("Release 1.3" item 1). The
   App Store build is made from this commit or later. Owner's OK
   required to push.
2. **B2. The push function, the 1.3 code**, from `claude/release-1.3`,
   with the JWT check off ("Release 1.3" item 3). Owner's OK required.
   "Release 1.2" item 1 is skipped: the 1.3 code answers everything the
   1.2 code does. Check the deployed `index.ts` opens with "One
   function, nine doors" and has the `purge` and `post_digest` cases.
   Send one comment notice end to end. It comes before 0047, 0051 and
   0052: without it, a photograph removed meanwhile stays at its public
   address until a retry job catches up (about ten minutes).
3. **B3. SQL: `15_house_reach_check.sql`** (release-1.3's copy; it only
   reads). Owner's OK required. Every row reads ok. If row 11 reads fewer
   than every house account, sign in as `app_review` and first follow,
   in the app, the missing ones that are not private (the file's header
   lists them). If one is private, do not tap Follow: no house account
   can accept the request, and row 6 then fails. Stop and ask instead:
   only an SQL insert of an accepted follow, with the owner's OK, as the
   loop in `10_reviewer_account.sql` does, can add it. Row 16 reads yes.
4. **B4. SQL: 0046** ("Release 1.2" item 3). Owner's OK required.
5. **B5. SQL: `16_removal_request_key.sql`**, with the website's key, and
   `REMOVAL_REQUEST_KEY` and `REMOVAL_CLIENT_SECRET` on Vercel, marked
   Sensitive ("Release 1.2" item 4). Owner's OK required.
6. **B6. The website**: `npx vercel --prod` from `claude/release-1.3`, at
   the legal-date commit. This one deploy is "Release 1.2" item 5 and
   "Release 1.3" item 1 together. Owner's OK required. Before it: Pro and
   Smart CDN, the `OWNER: ` lines, B4 and B5. Then check: `/privacy` has
   "Opening the app.", "Circles." and the Resend sentence; `/terms` has
   "House rules"; `/support` opens the support page; `/takedown` takes a
   test request ("Release 1.2" item 5); the association file lists
   `/i/*` and `/new-password`.
7. **B7. SQL: 0044, 0045, 0047, 0048 and 0049**, one at a time, in that
   order, then the job check ("Release 1.2" item 6). Owner's OK required
   for each.
8. **B8. SQL: `17_release_1_2_verify.sql`** (release-1.3's copy): 26
   rows, every `ok` true ("Release 1.2" item 7). Owner's OK required.
9. **B9. SQL: `18_hold_already_removed.sql`**, then the CDN check
   ("Release 1.2" item 8). Owner's OK required.
10. **B10. SQL: 0050; 0051** and its job check; **0052** and its job
    check; **0053, then 0054** at once ("Release 1.3" items 4 to 7).
    Owner's OK required for each.
11. **B11. SQL: `19_reviewer_posts.sql`**, after looking at the three
    Wikimedia Commons pages it names ("Release 1.3" item 8). Owner's OK
    required.
12. **B12. SQL: `21_release_1_3_verify.sql`**: 32 rows, every `ok` true
    ("Release 1.3" item 10). Row 14 already reads 50: production's
    default was raised on 10 December, outside the scripts. If the owner
    put it back to 10 ("Before 1.3 is submitted"), row 14 reads 10 and
    is not ok: that is expected until E5. Owner's OK required.
13. **B13. SQL: `15_house_reach_check.sql` again**: row 16 reads yes.
    Owner's OK required.
14. **B14. Supabase's email settings**, once Resend has verified the
    domain ("Release 1.3" item 2, steps 3 to 7). Owner's OK required.
    The Resend key goes straight from Resend into Supabase, never into a
    chat or a file. The rate limit to 100, the URL Configuration and the
    Reset password template. **Confirm email stays off.** Then send a
    reset email to an outside address, from a computer.

Not in stage B: `presence_since`, and scripts 20, 22 and 23.

### Stage C · Wednesday 16 December: build and test

- **C1.** Step 8: the EAS production build from `claude/release-1.3`, at
  or after the legal-date commit, to TestFlight. Owner's OK required.
- **C2.** On a phone, section 6's checks 1 to 20 and 27 to 45, 29 (a link
  opens the app), 44 (the policy card) and 45 (a forgotten password)
  among them.
- **C3. SQL: step 6's password, then `15_house_reach_check.sql`**: the
  owner sets the review account's password with the SQL that step 6
  prints, and verifies it: every line reads PASS. Script 15 row 16 still
  reads yes. Owner's OK required.
- **C4.** The owner retakes screenshot 8 on the TestFlight build.

### Stage D · Thursday 17 December: submit (owner's OK required)

- **D1.** In App Store Connect, create version 1.3.0.
- **D2.** What's New, the description and the new screenshot 8.
- **D3.** The age rating as App Review accepted it: Parental Controls
  No, Age Assurance No, Age Suitability URL empty, 18+.
- **D4.** App Privacy and the Privacy Policy URL unchanged.
- **D5.** App Review Information (step 9): sign-in required, with the
  review account; its password typed into App Store Connect only;
  contact details; the 1.3 notes with REVIEW-CODE filled in.
- **D6.** Pick the build, choose manual release, and submit.
- **D7.** During review: Reports at least once a day (step 10), and
  script 15 row 16 kept at yes.

If Apple rejects 1.3, nothing needs undoing: the server still works for
1.1. Fix, rebuild and submit again, or ask for an expedited review.

### Stage E · the day 1.3 is approved and released

- **E1.** App Store Connect: Release This Version. Owner's OK required.
- **E2. SQL: set `presence_since`** ("Release 1.2" item 9). Owner's OK
  required. Not before this day: 1.1 never notes when someone opens the
  app, so setting it earlier makes activation read too low.
- **E3.** Ask members to update, and announce the day the shared links
  will close.
- **E4.** From now on, website deploys come only from
  `claude/release-1.3`.
- **E5. SQL: `20_invitation_allowance.sql`** ("Release 1.3" item 9).
  Owner's OK required. Release day is the earliest it can run; shortly
  before script 23 is better, because each raised allowance widens what
  a leaked 1.1 link can let in.

### Stage F · January, to the first circle

- **F1. SQL: `23_shared_links_until.sql`** ("Release 1.3" item 12), on
  the day announced, once most members are on 1.3, and before circle one
  opens. Owner's OK required. Its header's undo opens the links again.
- **F2.** Circle one opens: in the 1.3 app, Admin → Launch → Add a
  circle, "Circle one", and mark members as they join ("Release 1.3"
  item 11).
- **F3. SQL: `22_close_founding.sql`** ("Release 1.3" item 13), only on
  the day circle two opens. Owner's OK required. It changes the welcome
  text on every build.

Separately, before 31 December: turn off the legacy API keys, once no
phone on a build up to 60 is still in use ("Still to do" at the top of
this file). Owner's OK required.

**What waits for 1.3 on the App Store.** `presence_since`: release day.
Script 20: release day at the earliest. Script 23: once most members
have 1.3, on a day announced beforehand, before circle one. Script 22:
the day circle two opens.

**Always.** Never turn Confirm email on. If 0045 is ever skipped or
rolled back, change the Terms and the review notes the same day
("Release 1.2", "The text live since item 5").

**Ways back.** Each file's header has its own, and step 4's Rollbacks
list them. With 1.2 skipped, two read differently:

- The push function: from the 1.3 code, the way back is still the 1.2
  code, `7fd2fd0` ("Release 1.3", Rollbacks, "Push version 6"), although
  production never ran it: it answers `hold`, `release` and `unhold`,
  which 0047 needs. Back to the 1.1 code (`08077c1`) only after "Release
  1.2"'s "Push version 5" way back too (0047's trigger dropped and its
  jobs stopped first).
- Script 20's undo puts the default allowance back to 10, but it was
  already 50 before script 20 ran, unless the owner put it back to 10
  ("Before 1.3 is submitted"). Set it back to 50 after the undo if that
  is wanted.

---

## After 1.3 · Changing a username (0056)

Not part of 1.3. `0056_a_new_username_the_old_one_kept.sql` and a build
that offers Change username (Settings → Username, under Change
photograph) wait for a later release. Owner's OK required on every step,
as in "From 1.1 to 1.3". 0055 is not needed, before or after.

What it does (the defaults chosen for the owner's "we need to allow
users to change their usernames"): an approved member, never a house
account and never the App Review account, changes their own username
through one function, by the sign-up rule (3 to 24 lowercase letters,
numbers, dots or underscores; no dot first or last), at most once every
14 days. Names that differ only by capitals or spaces round them are one
name; a name another member has, a name held for another member, a
reserved word (the invitation links' list, and `app_review`, each
compared with every dot and underscore taken out, wherever they stand:
`_admin`, `admin_`, `vintage__social`, `app_review_` and `a.pp_review`
are reserved too) and a house account's or an admin's name with a dot
moved, added or taken out are refused. The name left is held for its
member for 14 days: nobody can take it (not by changing, not at
sign-up, not by the Apply or Join forms' check), links and @mentions
of it still open their profile in an up-to-date app, and they can go
back to it, whatever the rule says of it (a sign-up name with a dot
last, `dotty.`, included). After that anyone can take it. An existing
invitation link keeps its name.

**`OWNER:` two decisions, made knowingly.** Neither blocks this release;
each is the owner's to change.

- **Names that look official.** Only the reserved words themselves are
  refused (bare, as above), not a name that contains one. These are all
  accepted today: `vintage.admins` (the name
  `supabase/tests/18_writes_0039.sql` tries as its impersonation),
  `vintage_admin`, `vintage.official`, `official.vintage`,
  `administrator`, `moderator`, `admins`, `vintage.team`. To refuse any
  of them, they join the reserved list (`public.reserved_invite_slugs`,
  0012, which invitation links share, and `RESERVED_INVITE_WORDS` in
  `src/utils/usernameChange.ts`, held equal by
  `tests/usernames-0056.test.ts`), or a rule for "contains" is added to
  `private.username_refusal`; say which.
- **Sign-up has no reserved list.** Only a change of username is held to
  it. `handle_new_user` and `username_available` are as 0001 and 0002
  made them, but for the hold, so a newcomer can still sign up as
  `vintage`, `admin`, `app.review` or `app_review_` where nobody has the
  name yet (`app_review` itself, were the review account gone), and one
  who joins by invitation is approved at once. That is older than 0056,
  not made by it; closing it is a follow-up (the same list, in both, with
  the Apply and Join forms told why).

**Known limits, accepted.**

- A link to a name left is followed only by a build that asks
  `username_now` (the first that offers Change username, and later). On
  1.1 to 1.3 it opens "Member not found", the 14 days or not; the page
  and the confirming question say "in an up-to-date app" for that
  reason.
- An @mention keeps the name as it was typed: after the 14 days it leads
  to whoever has the name then.
- The admins' removal lookup (Choose a photograph) names the member who
  has a name now and the member who left it last, and asks which when
  they differ ("Two members"); anyone who had it before them is found by
  the SQL in `SAFETY_OPERATIONS.md`, "A member by a username they had".

**A release gate: the Privacy Policy first.** 0056 keeps, with each
account, the usernames it has left and when, holds a name left for its
member for 14 days, and lets the admins see a member's former usernames
(for a removal request that names someone by an old one). The Privacy
Policy's "Account details." paragraph says "the name and username you
choose", and nothing of this yet; App Review (Guideline 5.1.1) needs a
policy that says what the app keeps. So, in this order, and nothing
before the step above it is done:

1. `OWNER:` the new words for "Account details.", the owner's or
   counsel's; Claude does not write them. What they have to cover: the
   usernames an account has left are kept with it, and deleted with it;
   a username left is held for its member for 14 days, and links to it
   open their profile meanwhile; the admins can see a member's former
   usernames.
2. The words in `src/legal/documents.ts`, `LEGAL_UPDATED` set to the day
   they go live, `npm run build:legal` (which writes
   `public/privacy.html`), committed alone, with the words of the card
   that tells members the policy changed (`NEWS` in
   `src/components/PolicyNews.tsx`; `tests/policy-news.test.ts` reads
   both); then `npx vercel --prod` from the release branch, and
   `/privacy` checked for the new words.
3. `0056_a_new_username_the_old_one_kept.sql` in the SQL Editor, on
   staging first, then production. Until it runs, such a build shows no
   Username row. Then, read-only, each of these reads as written:
   `select has_function_privilege('anon', 'public.change_username(text)', 'execute');`
   reads `false`;
   `select has_function_privilege('anon', 'public.username_available(text)', 'execute');`
   reads `true` (the Apply and Join forms still ask it);
   `select count(*) from private.username_changes;` reads 0.
4. Only then is a build that offers Change username submitted.

`tests/usernames-policy-gate.test.ts` fails if this gate, or 0056's
Order, is taken out while the policy still says nothing of former
usernames.

**The App Review account keeps its name.** `app_review` is what
`private.shared_link_kept` (0054) and scripts 10, 13, 15, 17, 19, 20,
21 and 23 find it by, so 0056 refuses to change it ("This account’s
username is kept.") and refuses the name to everyone else, with its
dots and underscores moved, added or taken out (`app.review`,
`appreview`, `app_review_`, `_app_review`, `a.pp_review`). Settings shows it the row with that line
and no way in. When such a build is submitted, add to the review notes,
and take as many characters out elsewhere so they stay within 4,000:
"Settings → Username changes a username, at most once every 14 days; the
review account's own is fixed, so try it on the account you make with
REVIEW-CODE."

**On TestFlight, with such a build** (two accounts, A and B):

1. A: Settings → Username shows A's name and "Change it once every 14
   days." Type capitals: they come out lowercase. Type `ab` and stop:
   "Usernames need at least 3 characters." (not while typing); `.ab`,
   `a b`: the rule's words under the field at once, Save dimmed. With
   VoiceOver on, each is said as it appears. `_admin` → Save: "That
   username is reserved."
2. A: a new name → Save → "Change your username?", which names the new
   name → Change. Back in Settings the row, the Profile tab's title and
   Home's rows read the new name; the line reads "You can change it
   again on" a day 14 days on. Username again: no field and no Save
   until that day, only the line, and "Go back to <old name>".
3. B: Search for A's old name: nobody; open a link to it
   (`vintage://user/<old name>`): A's profile, under the new name. B's
   Join or Apply check (signed out) says the old name is taken.
4. B: Settings → Username → A's old name: "That username is taken."
5. A: Username → "Go back to <old name>" → Go back: A has the old name
   again, nothing is kept, and the next change still waits for the same
   day. B can now take the name A left.
6. The review account: the row says "This account’s username is kept.",
   with no way in.

**Older builds.** 1.1 to 1.3 call nothing new. Their Apply and Join
forms say a held name is taken; a link to a name left opens "Member not
found" on them (Known limits, above).

**Way back.** `supabase/tests/0056_rollback.sql`, pasted whole. Names
already changed stay changed; the holds and the history go, so a name
left is free to anyone at once and old names open nobody. The same day,
take the former usernames back out of the Privacy Policy's "Account
details." paragraph, as step 2 put them in.

---

## 1. Where things stand

### The app

| | |
| --- | --- |
| What you test on TestFlight | branch `claude/editorial-feed-preview`: `claude/product-polish` plus the removable "Editorial" feed (offered in Settings as "Editorial"; "(Preview)" was taken off on 9 November) |
| `claude/product-polish` | `ae28ca6`: classic dark mode (a black page, white type), the Memory Room printed on the app's own page with the signature line under each photograph and CONTENTS as a tab, the invitation card's shadow |
| Launch sweep | branches `r12-room`, `r12-stability`, `r12-media`, `r12-flows`, `r12-backend`, `r12-store` merge into `claude/product-polish`, then into the preview branch. A second round fixes what the first handed on; its door part (the two review blockers, the admin pages, unknown addresses) is branch `r13-door` |
| App version | `1.0.0` for the first submission; `1.1.0` is build 64; the merged 1.2 branch's `app.json` says `1.2.0`, never submitted (1.2 is not released on its own), and the 1.3 branch's `1.3.0`, the next one |
| Build number | kept by EAS (`appVersionSource: remote`, `autoIncrement: true`); each production build adds one |
| Bundle ID | `com.vintage.social` |
| Name on the home screen | `Vintage` |
| App Store Connect record | `Vintage Social` |
| EAS | project `7d93bd28-2dec-4e7f-8f05-dc2f8c2ecd5f`, owner `chaikatz`, profile `production` (`EXPO_PUBLIC_DEMO_MODE=0`) |
| Devices | iPhone only (`supportsTablet: false`), portrait, iOS 15.1 and later |
| Sign-in | email and password only. No Google, Facebook or other third-party sign-in, so Sign in with Apple is not required (Guideline 4.8) |
| Export compliance | `ITSAppUsesNonExemptEncryption` is `false`: answer "No" if asked |
| Icon | `assets/icon.png`: the V and its rule on cream, 1024 × 1024, no transparency (checked: RGB, no alpha channel). This is the real mark, not Expo's template |
| Launch screen | colour only: white in Light, black in Dark (`ios.splash`). No image, which is allowed |

### Production (Supabase `scfwowqsqrnzpknzurmm`), read on 5 November

- **Accounts (re-read 6 November; the members and house accounts again
  on 8 November).** 6 approved members who are people, your own account
  and the review account among them. 53 **house accounts**: the club's
  own accounts, flagged `is_house`, all approved. They cannot sign in and
  never take a membership number. Since 8 November they show 229
  photographs, all from Wikimedia Commons and listed in `seed/CREDITS.md`
  (the 679 Unsplash photographs it also lists were removed that day:
  section 7), and each of the 53 has some. The seed made 150; the 97 left
  with no photographs were removed on 8 November (section 7). 5 more people have
  an account but are not members: 4 whose application was rejected and 1
  with no application at all (their profile still reads `applied`; the
  flows area's repair makes the waiting screen say what is true for each).
- 470 posts (read 8 November): **229 from house accounts, 241 from
  members**. 132 posts have a point on the map. On 5 November, before the
  Unsplash photographs were removed, there were 1,139 posts: 908 from
  house accounts and 231 from members.
- Reports: 2 in all, both dismissed, **0 open**. Applications: 2 approved,
  4 rejected, 0 waiting. Blocks: 0.
- Migrations: everything up to and including **0022** is on production.
  0021 and 0022 were checked by what they made: the message check moved
  to `check_message_not_empty()` and the old `messages_check` constraint is
  gone (0021); the `era_edits` table exists (0022). The dashboard's
  migration list shows only the files that went through the CLI; files run
  in the SQL editor (0009, 0010, 0012, 0019–0022) are not listed there, and
  that is harmless.
- **Applied on 8 November:** the launch sweep's backend work adds new
  migrations numbered from **0023 up** (0023 to 0038) and changes the
  `push` function. Both are now on production (see "Done on 8 November"
  at the top); step 4 is kept for a fresh project.
- **Private accounts (read 6 November); 0038 is applied since
  8 November.** 7 accounts are private, all of them house accounts; they
  had 95 accepted follows between them, made by 79 accounts, all house
  accounts, and 0 follows were waiting as requests (the review account's
  follows of 8 November came after this reading). Read again on
  8 November, after the house accounts with no photographs were removed:
  4 accounts are private, all of them house accounts, with 18 accepted
  follows and 0 requests waiting. Before 0038 the
  database took a follow's status from the app, so any member could make
  themselves an accepted follower of a private account and see its
  photographs, and a private member's Accept and Decline changed nothing.
  0038 fixes both for every build, the one in TestFlight included.
- Edge function `push`: active, **version 2** since 8 November (version 1
  when read on 5 November). Daily job `vintage-memories`
  at 15:00 UTC: active. Live push tokens: 5.
- Security advisor: the `SECURITY DEFINER` warnings are the app's RPC
  surface and are by design. **Leaked-password protection is off** (step 7).
- The review account `appreview@vintagesocial.app`: approved, email
  confirmed, not banned, 5 invitations left (its own allowance, from
  `10_reviewer_account.sql`, not the default; check it has at least 2
  left before submitting 1.2: `15_house_reach_check.sql` row 16),
  invitation link
  `applereview` (replaced on 3 December by a random code, because this
  file is public; `node scripts/reviewer-password.mjs verify` prints the
  current one). It follows 53 accounts (read 8 November), **all of them
  house accounts**, and every house account there is: 4 of the 12 it was
  made with (the other 8 had no photographs left, and were removed with
  the rest on 8 November), and the 49 house accounts with photographs
  that it did not follow, added on 8 November. So the reviewer's Home is
  the 229 house photographs. The review notes
  (section 4) say so. Last sign-in 7 October. Its password cannot be
  checked from here (step 6).

### The web (vintagesocial.app), read on 5 November

| Address | Answer |
| --- | --- |
| `https://vintagesocial.app/` | 200, the landing page. `http://` redirects (308) to `https://` |
| `/privacy`, `/terms` | 200, **but the 22 October text** ("Last updated October 22, 2026", and it still says "Darkroom"). The repository's text is dated 8 November. Fixed by redeploying the web (step 3) |
| `/support.html` | 200, **but it is not a support page yet**: any address the web does not know is answered with the app's web shell (title "Vintage", no contact details). It becomes the support page only after step 1 (the file is committed) and step 3 (the web is redeployed). Do not enter the Support URL in App Store Connect (step 9) before then |
| `/i/applereview` | 200, the invitation page (since 3 December 404, "This invitation is no longer open.": the review invitation has a new, random code, and no link has this ending) |
| `/.well-known/apple-app-site-association` | 404 until `APPLE_TEAM_ID` is set; then 200, application/json, `/i/*` and webcredentials (from 1.3's website, `/new-password` too). Set it on Vercel (with `APPLE_BUNDLE_ID` only if the bundle is not `com.vintage.social`) and redeploy before 1.3 reaches phones: 1.3's `associatedDomains` asks for this file (1.2's did too, but 1.2 is not released on its own) |
| `/support`, `/takedown` | from the website deployed from `claude/release-1.3` (B6 of "From 1.1 to 1.3", which is step 4's "Release 1.2" item 5 and "Release 1.3" item 1 together): `/support` is the support page, `/takedown` the form anyone can use to ask for a removal. Before it, both answer with the app's web page |

The live web build has no `EXPO_PUBLIC_SUPPORT_EMAIL`. Whether the EAS
production environment has it cannot be seen from here. Without it the
Support row in the app's Settings is hidden, and the Privacy Policy's "the
support address shown in Settings" points at nothing.

### What this pass changed for review

- **Permission sentences** (what iOS shows when it asks on the app's behalf)
  now say what the app does:
  - Add to Photos: "When you choose Save Image or Save Video in the share
    sheet, VINTAGE adds that print to your library. It adds nothing else."
    It used to say the app "does not save anything to your library", but
    the share sheet's Save Image does exactly that, and iOS shows this
    sentence when a member first taps it.
  - Face ID and the old "always" location key were still Expo's template
    words ("Allow $(PRODUCT_NAME) to …"). Neither is ever asked for; both
    now say so in the app's words.
  - Microphone: the camera takes photographs only and nothing records
    sound, so it now says "VINTAGE does not record sound…".
  - Photo library, camera, location (never asked): unchanged.
  - For 1.1: Location (While Using) is now asked for only from “Use my
    current location” in Where, and all three location sentences say so.
    Photo library: adds that it can suggest places near where the
    photograph being posted was taken, found with Apple Maps.
- **Privacy manifest** (`PrivacyInfo.xcprivacy`, from `app.json` →
  `ios.privacyManifests`): no tracking; the required-reason APIs with
  Apple's codes (UserDefaults CA92.1, file timestamps C617.1, system boot
  time 35F9.1, disk space E174.1); and the data collected, the same list
  as the privacy label in section 3.
- **Terms of Use** now say there is no tolerance for objectionable content
  or abuse of other members, and that a member agrees to them when they
  apply or accept an invitation (Guideline 1.2).
- **Privacy Policy** now also names: the point on the map a typed place is
  looked up to (with Apple's map service); the share notes admins see; the
  phone's make and model kept with the push token; the application's
  "where your photographs live"; and that a print is added to Photos only
  from the share sheet. Dated 5 November 2026.
- **Corrected on 6 November** (the facts were wrong before):
  - An application is kept with the account as the record of the decision
    and deleted with it. (It used to say applications are kept only while
    waiting; nothing ever deletes one.)
  - Deleting an account deletes that member's share links; the notes
    about their shares stay with no account attached. The reports they
    filed stay too, with no account attached, so that they can still be
    acted on: migration 0031 keeps them (until it is applied, step 4, the
    database deletes them with the reporter).
  - A share link shows that one photograph, its place, date and username
    to anyone who has the link, even from a private account, until it is
    turned off or the photograph deleted.
  - Someone whose application is waiting or was not accepted, or whose
    membership is suspended, cannot reach Settings. Their waiting screen
    now has **Delete my account** (two confirmations, as in Settings), and
    the Privacy Policy, the Terms and the support page name it, with
    writing in to the support address kept as a second way. Both
    documents are dated **November 25, 2026**.
  - The Terms say the house accounts are the club's own, show
    public-domain and licensed photographs, and are not members.
- **Support page:** `npm run build:legal` can now write
  `public/support.html` (Guideline 1.5: the Support URL must give a way to
  reach a person), once you give it an address.
- **The door, second round (`r13-door`, 6 November):**
  - The waiting screen has **Delete my account** (Guideline 5.1.1(v)),
    and the invitation says "By accepting you agree to the Terms of Use
    and Privacy Policy" (Guideline 1.2). These were the two review
    blockers.
  - The admin pages (Applications, Members, Reports) send a member who
    is not an admin home when opened by a link; only the dashboard used
    to (Guideline 2.1).
  - An address the app does not know goes home, where it used to open
    Expo's "Unmatched Route" page with a Sitemap of every route, the
    admin pages among them (Guideline 2.1).
  - The waiting screen and the landing page scroll when the largest text
    sizes make them taller than the screen; Sign out, Delete my account,
    Sign in and Privacy · Terms were below the bottom edge.
  - An applicant whose account was made but whose application did not
    reach us goes to the waiting screen, where every retry on the form
    used to say "That username is taken".
  - `seed/CREDITS.md` says above its table what the table says: 679
    Unsplash Licence, 143 public domain, 70 CC0, 16 "no restrictions".

---

## 2. What only you can do, in order

### Before you build: check the two review fixes are in the branch

Both were review blockers on 5 November and are fixed on branch
`r13-door`, which merges into `claude/product-polish` and then into the
preview branch you build. Before step 8, check the branch you build has
both; if either is missing, the merge has not happened yet: ask Claude,
and do not submit until it has.

- **Deleting an account that is not a member's (Guideline 5.1.1(v)).**
  An account whose application is waiting or was not accepted, or whose
  membership is suspended, sees only the waiting screen and cannot reach
  Settings, and the review notes send the reviewer to "Apply for
  membership", which makes exactly this kind of account. Check:
  `app/(gate)/pending.tsx` has a **Delete my account** button under Sign
  out (search the file for `deleteMyAccount`). Step 4 of section 6 tries it
  on the phone.
- **The invitation says what is agreed to (Guideline 1.2).** The review
  notes ask Apple to join with the review account's invitation code. Check:
  `app/(gate)/invite.tsx` contains "By accepting you agree to the". Step 5
  of section 6 looks for it on the phone.

`npm test` checks both as well (`tests/review-blockers.test.ts`).

Also check the message thread's **"…"** menu is in the branch: the
review notes and the support page say a thread's "…" shows the other
member's profile and lets you report or block them. It is added on branch
`r16-client`. Check: `app/messages/[id].tsx` contains "Report member"
and "Block member"; on the phone, open any thread and tap "…" at the top.

Then do these in this order. Steps 1 and 2 must happen **before** the
build, because the app reads those values when it is built.

### Step 1 · A support address, in the app and on the web

Apple asks for a way to reach a person, both on the Support URL and in
the app. Choose an address you will read (for example a
`support@` address on your own domain).

1. Put it in the app's build settings. On expo.dev: sign in → project
   **vintage** → **Environment variables** → **Add variable** →
   Name `EXPO_PUBLIC_SUPPORT_EMAIL`, Value your address, Environment
   **Production**, Visibility **Plain text** → Save.
   Or in Terminal, in the project folder:
   `npx eas-cli@latest env:set production --name EXPO_PUBLIC_SUPPORT_EMAIL --value you@yourdomain --visibility plaintext`
2. Make the support page. In Terminal, in the project folder:
   ```bash
   SUPPORT_EMAIL=you@yourdomain npm run build:legal
   git add public/support.html && git commit -m "Support page" && git push
   ```
   (It refuses anything that is not an email address. Or ask Claude to do
   it with your address.) Until this file is committed and the web is
   redeployed (step 3), `/support.html` answers with the app's web page
   and no address, so enter the Support URL in App Store Connect only
   after step 3.
3. Optional: add the same `EXPO_PUBLIC_SUPPORT_EMAIL` in Vercel → project →
   **Settings** → **Environment Variables** (Production), so Settings on the
   web shows it too.

### Step 2 · Check the other build settings

On expo.dev → project **vintage** → **Environment variables**, filter
**Production**. It must have:

| Name | Value |
| --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | `https://scfwowqsqrnzpknzurmm.supabase.co` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | the production **publishable** key, `sb_publishable_…` (Supabase → Vintage-Production → Project Settings → API Keys), not the legacy anon key (`eyJ…`), which stops working at the end of 2026. Vercel's Production setting of the same name holds the same key |
| `EXPO_PUBLIC_INVITE_BASE` | `https://vintagesocial.app` |
| `EXPO_PUBLIC_SUPPORT_EMAIL` | your address, from step 1 |

Without `EXPO_PUBLIC_INVITE_BASE`, Privacy and Terms in Settings open the
app's own copy instead of the web page. That is fine for review; the words
are the same.

### Step 3 · Put the current web pages live

After the launch-sweep branches are merged and pushed, redeploy the web
from the project folder:

```bash
npx vercel --prod
```

1.2 is not released on its own, so this is one deploy, from
`claude/release-1.3` at the legal-date commit: B6 of "From 1.1 to 1.3"
(before section 1), which is step 4's "Release 1.2" item 5 and "Release
1.3" item 1 together. It comes after 0046 and script 16 on production,
before 0044, and never earlier. Never deploy from `claude/release-1.2`.

Then open, in Safari:

- `https://vintagesocial.app/privacy` → "Last updated December 15, 2026"
  (the 1.2 and 1.3 lines below go live together, in the one deploy), it
  names "Delete my account" for an application that is waiting, and
  (from the 1.2 text) it has "Opening the app." and a section "If you
  are not a member", and (from the 1.3 text) "Circles." and "Your first
  week.".
- `https://vintagesocial.app/terms` → "no tolerance for objectionable
  content", and (from the 1.2 text) "Intimate images shared without
  consent" and "Copyright", and (from the 1.3 text) "House rules".
- `https://vintagesocial.app/support.html` → "Support", your address as
  a link, and the Delete your account section, which names both Settings →
  Delete account and Delete my account on the waiting screen. If it shows the app's
  landing page instead, `public/support.html` was not committed (step 1).
  From the 1.2 website, `/support` opens the same page, and it has "Ask
  us to remove something", whose form link opens `/takedown`.

**Release 1.4: the text for Share your year.** The 1.4 branch already
has 1.4's words (the Privacy Policy's "Your year, shared." paragraph,
Save Images, the Terms' "as the prints and films you ask for", house
rule III's meaning in Settings, and the PRIVACY POLICY card's news), but
`LEGAL_UPDATED` still holds 1.3's date, December 15, 2026, as a
placeholder. Before 1.4 is released, in one commit on the 1.4 branch:
set `LEGAL_UPDATED` to the day 1.4's text goes live, change the two
dates this file holds to it (the "Last updated" line above and the
Privacy and Terms check in section 6), and run `npm run build:legal`.
Then redeploy the web from that commit and open
`https://vintagesocial.app/privacy` → "Your year, shared." and
`https://vintagesocial.app/terms` → "as the prints and films you ask
for". The card's 1.3 news keeps 1.3's own date, December 15, 2026
(`UPDATED_1_3` in `src/components/PolicyNews.tsx`): it is the date a
1.3 phone marks the card seen under, so it must be the date release 1.3
ships with. If 1.3's date moves, merge release-1.3 into the 1.4 branch
and move `UPDATED_1_3` with it; while `LEGAL_UPDATED` is still 1.3's
date, `tests/policy-news.test.ts` fails until the two are equal. If 1.3
and 1.4 reach members together, change nothing else there: while the two
dates are the same it says 1.3's news, then 1.4's.

Share your year first ships to TestFlight in 1.3.1, with `LEGAL_UPDATED` and the web left as they are: setting the legal date and redeploying the website, as above, is an owner step before any App Store release that includes it.

### Step 4 · Database changes from the sweep (only after you approve them)

The backend work in this sweep is in the merged branch and is **not**
applied anywhere, staging or production. Read its notes first: the
comment at the top of each file says what it changes, what members would
notice, and how to undo it. If you approve, in the merged branch:

1. Look in `supabase/migrations`. Every file whose number is **0023 or
   higher** is new, and all of them are needed (the table under item 4
   lists them). Do not stop at the ones named here; take the list from
   the folder.
2. Supabase → **Vintage-Production** (`scfwowqsqrnzpknzurmm`) → **SQL
   Editor** → **New query**.
3. Paste the whole of the lowest-numbered new file → **Run**. Wait for
   "Success". Then the next number, and so on: **every file from 0023 up,
   one at a time, in number order**, to the last one in the folder. If
   one fails, stop there and ask Claude; do not skip it.
   One exception is allowed: `0038_follows_respect_private_accounts.sql`
   may be run **first, by itself**, to close the private-account hole
   today (it needs nothing 0023–0037 make; the policy harness applies it
   straight after 0022 and then 0023–0037, and every check passes). Then
   the rest from 0023 up in number order as above, 0038 again in its
   turn (it is safe to run twice).
   On production, which has had 0023–0040 since 9 November, the new
   files start at `0041_member_number_shown_by_choice.sql`: run it and
   every later file, in number order, **except
   `0043_push_without_the_legacy_key.sql`**, which waits for item 5: it
   is run only after version 4 of the `push` function is live with the
   JWT check off (run before it, every notification is turned away until
   then). 0041 adds one column, false for
   every member (a member's number is then hidden until they choose to
   show it); its way back is the two lines at the end of its header.
   0042 adds one restrictive read policy on likes (a like is read by the
   member who made it and the photograph's author, nobody else); its way
   back is the one line at the end of its header. Neither needs the other.
   Run both before build 59 (or any build from round 26) goes to external
   TestFlight testers or to App Review: the app says "Only you can see who
   liked your photograph." and the Privacy Policy that who liked a
   photograph is shown only to its author, and until 0042 runs that is
   true of the screens but not of the database, which still answers any
   member who asks it directly.
   If 0039 is ever run again, run 0041 again after it: 0039 takes back
   the switch's column.
   Release 1.2's files, `0044` to `0049`, are not part of this run on
   production: they go in the order of "Release 1.2" at the end of this
   step, with the push function and the website between them. On a fresh
   project, with version 5 of the `push` function deployed first, they
   run in number order with the rest.
4. Then run each verify script in `supabase/production` numbered **12 or
   higher** → **Run**, once, after the last file (some rows count what
   later files add, so part-way through they read false). The `13_` and
   `14_` files there are not verify scripts: see item 6.
   Nor are `15_house_reach_check.sql` (a check that changes nothing, run
   before 0045), `16_removal_request_key.sql` (it stores the website's
   key) and `18_hold_already_removed.sql` (it holds what was removed
   before 0047): "Release 1.2" below
   says when each runs. Its verify script is
   `17_release_1_2_verify.sql`, 26 rows.
   Verify script 12 today: `12_policies_read_once_verify.sql`, which checks 0023 to 0042 in 70 rows.
   Every row's `ok` must read true. Each file's own rows, so a false one
   points at its file:

   | File | What it does | Rows |
   | --- | --- | --- |
   | 0023 | Policies read the caller once; an index under every foreign key | 1–13, 20–23 |
   | 0024 | Block checks answer only for the member asking | 14 |
   | 0025 | Home's feed in one request, paged by a cursor | 15–17, 24 |
   | 0026 | A photograph's followers read in order | 18 |
   | 0027 | Expo's push receipts kept for the `push` function | 19 |
   | 0028 | Comments, likes and tags read only with their photograph | 25 |
   | 0029 | A waitlist or rejection reaches the profile; an approval never lifts a suspension | 26–28 |
   | 0030 | A photograph or comment is removed once, and its author told once | 29 |
   | 0031 | A report outlives the member who filed it | 30 |
   | 0032 | A new report reaches the admins' phones (needs item 5) | 31 |
   | 0033 | A photograph a member reports leaves their own view | 32 |
   | 0034 | The house photographs' grid squares at a grid's size: Wikimedia's at 960 pixels wide, Picsum's with a 540-pixel short side | 33–35 |
   | 0035 | A member's own photograph files readable to them whatever their membership, so Delete my account removes them | 36 |
   | 0036 | A phone's push token belongs to whoever signed in on it last | 37 |
   | 0037 | Unread messages counted in the database | 38–39 |
   | 0038 | Follows that respect private accounts: a follow of a private account is always a request, the account accepts or declines it, an answered request leaves Activity, an account made public lets its requests in, and only the two members see a request | 40–48 |
   | 0039 | Members write only what the app writes: each table's columns as the app sends them and no others (an author can no longer undo an admin's removal, or date, count or repoint a photograph; nobody rewrites their counts or name in the club, moves a conversation or a tag, or dates what they file), a photograph's files and every portrait from the member's own folder, never a URL or another member's file, nothing for signed-out visitors, and the old invitation functions refuse a suspended account and count links and codes as one allowance | 49–60 |
   | 0040 | A block holds for comments and likes and their notices, and files a report so the admins are told; a new message reaches the other member's phone; the avatars bucket takes JPEG and PNG pictures up to 2 MB; the database's calls to the `push` function carry its secret (needs item 5) | 61–68 |
   | 0041 | A member's number is shown only if they choose: a switch in Settings, "Show my member number", off for everyone until they turn it on; the profile always says MEMBER | 69 |
   | 0042 | A like is read only by the member who made it and the photograph's author: who liked a photograph is the author's to know (one restrictive read policy on likes; the counts, liking and unliking are as they were) | 4, 6, 70 |

5. Redeploy the `push` function, which changed in the sweep. It is now
   **two files**, `index.ts` and `logic.ts` (`index.ts` imports
   `logic.ts`), so deploy it from the repository with:
   `npx supabase functions deploy push --project-ref scfwowqsqrnzpknzurmm --no-verify-jwt`
   which uploads both, with the platform's JWT check off (0043, below). If you use the dashboard instead (Supabase →
   **Edge Functions** → `push` → Code): replace `index.ts` with the
   repository's `supabase/functions/push/index.ts`, add a second file
   named `logic.ts` with the contents of `supabase/functions/push/logic.ts`,
   then deploy. With `index.ts` alone the deploy fails ("module not found
   ./logic.ts") and version 1 stays live. Afterwards, **Edge Functions** →
   `push` must show **version 2 or higher, with both files**.
   0032 (reports reach the admins) needs this redeploy to send anything:
   until then the deployed function answers its calls with "Unknown kind".
   **From 0040, the function answers only the database** (version 3): a
   call without the push hook's secret is refused, so the anon key in the
   app no longer lets anyone set off On this day early or announce a
   photograph again. 0040 makes the secret in the database and keeps it
   there (in `app_settings.push_hook`, given to the hook whenever it is
   written without one); version 3 reads it there with its service key.
   Nobody makes or copies it, the app's API gives it to nobody (admins
   included), and nothing is set on the function.
   Deploy version 3 only after 0040 is applied: before it, the hook has no
   secret and every call is refused until 0040 runs. Version 2 ignores the
   secret, so nothing stops between the two. Then comment on one of your
   photographs from a second account: the notice must arrive.
   **From 0043, no legacy key** (version 4): Supabase's legacy anon and
   service_role keys stop working at the end of 2026. Version 4 reads the
   database with the project's secret key (`SUPABASE_SECRET_KEYS`, which
   Supabase gives every function; the legacy service key only if the
   project has none) and runs with the platform's JWT check **off**
   (`--no-verify-jwt`, and `[functions.push] verify_jwt = false` in
   `supabase/config.toml`): that check understands only the legacy keys,
   and the hook's secret is what keeps everyone else out. 0043 makes the
   database ask with the secret alone. Deploy version 4 **first**, then
   run 0043: version 4 takes the database's calls with or without the
   old key, and with 0043 run first the platform turns every call away
   until version 4 is live. If you use the dashboard, turn off **Verify
   JWT** in the function's details too. Before running 0043, check three
   things: **Edge Functions** → `push` shows version 4 with JWT
   verification off; its log says, once when it starts, "the database
   key is the project's secret key" (not "no secret key, so the legacy
   service key"); and a call with the secret and no key at all, as 0043
   will send it, is answered 200 (a `net._http_response` row whose
   content says "already sent or unknown" for the all-zero id). Then run
   0043, and the same call through `push_event` must be answered 200 too.
   The way back is in 0043's header: version 3 redeployed with
   `--no-verify-jwt` takes 0043's calls as they are; once the legacy keys
   are turned off there is no way back to version 3, which reads the
   database with the legacy service key. Staging follows the same order.
6. On a project whose house accounts are seeded after the migrations (a
   fresh project; production's are already there), run
   `0034_seed_thumbnails_at_a_standard_width.sql` again after
   `supabase/production/08_house_accounts.sql`. Then, to match
   production, run `supabase/production/13_remove_unsplash_house_photos.sql`
   (after `10_reviewer_account.sql` too): the seed still has the 679
   Unsplash photographs that production removed on 8 November (section 7).
   Then run `supabase/production/14_remove_empty_house_accounts.sql`, which
   removes the 97 house accounts 13_remove leaves with no photographs, as
   production did the same day. Never run
   `13_restore_unsplash_house_photos.sql` as a step: it only undoes
   13_remove.

#### Release 1.2

**1.2 is not released on its own.** On production, "From 1.1 to 1.3"
(before section 1) decides when each item below runs, with those of
"Release 1.3": item 1 is skipped (the push function's 1.3 code replaces
it), item 5 is one deploy with "Release 1.3" item 1, from
`claude/release-1.3`, and item 9 waits for the day 1.3 is released. The
items still say how.

Only after you approve it: nothing of 1.2 is applied anywhere yet. Read
each file's header first; it says what the file changes, what members
notice, and how to undo it (the ways back are below as well). Do it on
staging (`omvezsrkjizxdfeogccw`) first, in this order and not in number
order, then on production, in the order of "From 1.1 to 1.3". Each item
waits until the one before it has answered as it should. The commands below name production; on
staging put `omvezsrkjizxdfeogccw` in their place.

There is one website, and it talks to production. So the staging pass
leaves Vercel alone: in item 4 it runs `16_removal_request_key.sql` on
staging with a key made for staging only and adds nothing on Vercel, and
it skips item 5 (on staging, item 6 follows item 4). Item 4's Vercel
half and item 5 happen on the production pass only. Until production's
item 5 is done, every other `npx vercel --prod` (for `APPLE_TEAM_ID`
under "For 1.2", step 5's share key, step 10's install address) is run
from a checkout of `claude/release-1.1`, never from the merged 1.2
branch, which would put the 1.2 text and `/takedown` live too early.

1. **Push version 5.** From the merged branch, in the project folder:
   `npx supabase functions deploy push --project-ref scfwowqsqrnzpknzurmm --no-verify-jwt`
   which uploads both files with the JWT check off, as for version 4.
   **Edge Functions** → `push` must show version 5, JWT verification
   off. It answers everything version 4 does, and three new doors,
   `hold`, `release` and `unhold`, which move a removed photograph's
   files; nothing calls them before 0047. Then comment on one of your
   photographs from a second account: the notice must arrive.
2. **`supabase/production/15_house_reach_check.sql`**, in the SQL Editor.
   It reads and changes nothing. Every row's `ok` must read true (rows
   whose expected value is `info` are there to read). If a row that must
   read 0 does not, stop and ask Claude: 0045 would hide something a
   member is part of. Row 16 is the review account's invitations: if it
   reads `no`, give it more in **Admin → Members** first.
3. **`0046_removal_requests_reach_the_admins.sql`**, in the SQL Editor.
   Nothing calls it until the website in item 5, and until item 4 has
   stored the website's key it answers every call "Not the website".
4. **`supabase/production/16_removal_request_key.sql`**, after 0046, with
   the website's key, made on your Mac as the share key is (step 5, its
   item 1): Vercel → project → **Settings** → **Environment Variables**
   → add `REMOVAL_REQUEST_KEY` with it (Production and Preview,
   **Sensitive**: only the server reads it); in the SQL Editor open
   `16_removal_request_key.sql`, put the same key in place of
   `PASTE_KEY_HERE`, **Run**, and do not save the file with the key in
   it. Then make a second, different value in the same way and add it
   on Vercel as `REMOVAL_CLIENT_SECRET`, also Sensitive. That one stays
   on Vercel only, never in the database: the form makes the connection
   code with it, and nobody with the database can turn that code back
   into an address. Neither needs a redeploy now: the website that reads
   them goes live in item 5.
5. **The website, with the 1.2 Privacy Policy and Terms.** Production
   only. This is the day the 1.2 text goes live, so `LEGAL_UPDATED` in
   `src/legal/documents.ts` must be today's date. If it is not, change
   it, and the two dates in this file the tests hold to it (step 3, and
   item 2 of section 6), run `npm run build:legal`, and commit that
   alone. Before the deploy, check production's storage CDN, because the
   policy says a removed photograph's file is moved where no member can
   reach it, and `SAFETY_OPERATIONS.md` section 2 removes an intimate
   image within 48 hours: Supabase → **Settings** → **Billing** names
   the plan, and on Pro or above **Storage** → **Settings** shows Smart
   CDN on. With Smart CDN, a removed photograph's old public address
   stops answering within about a minute of its hold (item 8 checks it).
   Without it (the Free plan), a copy the CDN already keeps can go on
   answering there for up to a year, because photographs are uploaded to
   be kept that long (`max-age=31536000`): far past those 48 hours, and
   no sentence in the policy would change that. So production must be on
   Pro or above, with Smart CDN on, before this item. If it is not, move
   it to Pro first, or stop here and ask Claude. Then `npx vercel --prod`
   from `claude/release-1.3` (one deploy with "Release 1.3" item 1, B6
   of "From 1.1 to 1.3"; never from `claude/release-1.2`), and check
   step 3's pages, and:
   - `https://vintagesocial.app/takedown` shows "Ask us to remove
     something". Send one request from your own email, about a place
     that is not on VINTAGE: the page says "Received. Your reference is
     R-…", the admins' phones are told "A report is waiting.", and
     Profile → shield → Reports has it. Then mark it handled (1.2:
     **Mark handled**; build 64: **Dismiss**).
   - Your invitation page (`/i/<your code>`) has **Copy invitation**
     while you have invitations left (a spent link offers Apply for
     membership instead).
6. **0044, 0045, 0047, 0048 and 0049**, each by itself in the SQL
   Editor, in that order. Run 0045 only if item 2 still reads ok; if it
   does not, skip 0045, stop and ask Claude, and that day make the
   change that "The text live since item 5" (the end of Rollbacks) gives
   for a skipped 0045. After 0045, an account that follows no house
   account finds none in Explore or Search, and the review account still
   sees all of them. Applying 0047 also starts two jobs in the database:
   every day at 05:37 UTC, push version 5 deletes the held files whose
   90 days are over and that are not preserved (`vintage-held-release`),
   with no step of yours, so approving 0047 approves that deletion; and
   every ten minutes a hold that did not finish is asked for again
   (`vintage-hold-retry`). 0047 also makes `delete_my_account` again,
   unchanged for the app, so that deleting an account never deletes a
   held file. After
   0047, `select jobname, schedule from cron.job where jobname in ('vintage-held-release', 'vintage-hold-retry');`
   reads both.
7. **`supabase/production/17_release_1_2_verify.sql`**: 26 rows, every
   `ok` true. Verify script 12 still checks 0023 to 0042 in 70 rows, as
   in item 4; its rows 4 and 6 leave out 1.2's nine policies, which 17
   counts.
8. **`supabase/production/18_hold_already_removed.sql`**, every time:
   it moves the files of photographs removed before 0047 into the
   private bucket, as every removal does from 0047 on. The Privacy
   Policy live since item 5 says a removed photograph's file is moved
   where no member can reach it and later deleted; without 18, those
   removed earlier keep their files at their public addresses for good.
   It is safe to run again, and it retries a hold that failed.
   Then check, on production, that a removed photograph's old address
   stops answering: post a test photograph from your own account, and
   read its public address in the SQL Editor:
   `select 'https://scfwowqsqrnzpknzurmm.supabase.co/storage/v1/object/public/media/' || media_path from public.posts where author_id = (select id from public.profiles where username = '<your username>') order by created_at desc limit 1;`
   On your Mac, run `curl -s -o /dev/null -D - '<that address>'` until
   an answer shows `cf-cache-status: HIT`. Remove the photograph as an
   admin, wait two minutes, and run the same `curl` again: it must answer
   400 or 404, never 200 or HIT. If it still answers, the policy live
   since item 5 says more than is true, and a removal cannot keep the 48
   hours of `SAFETY_OPERATIONS.md` section 2: that day, check the plan
   and Smart CDN again as item 5 says, and ask Claude.
9. **On release day** (the day 1.3 is released on the App Store: 1.2 is
   not released on its own), in the SQL Editor:
   `update public.app_settings set value = to_jsonb(((now() at time zone 'utc')::date)::text), updated_at = now() where key = 'presence_since';`
   Growth counts activation for members who join from that day on; until
   it is set, Growth says activation "Starts on release day."

**Rollbacks.** Each migration's header has its way back, and the lines
below say the same; if one ever differs from its header, the header is
right. Run SQL in the SQL Editor. Each job is stopped with a select from
`cron.job`, which does nothing once the job is gone, so a way back can
be run twice.

- **Push version 5:** production goes from version 4 straight to the
  1.3 code (1.2 is not released on its own). To go from the 1.3 code back
  to version 4, first do steps 1 and 2 of "Release 1.3"'s "Push version
  6" way back (below), then these:
  1. Drop 0047's trigger first, and stop its two jobs (below): version
     4 answers `hold` and `release` with "Unknown kind", so a photograph
     removed afterwards would keep its files public.
  2. On your Mac, in the project folder: `git worktree add ../push-v4 08077c1`
  3. From `../push-v4`: `npx supabase functions deploy push --project-ref scfwowqsqrnzpknzurmm --no-verify-jwt`
- **0044:** run `0016_invitations_and_places.sql` lines 130 to 207 again
  (`redeem_invite_link` as 0016 made it), then its grants (lines 222 to
  232: the whole `revoke` statement and the four grants). Follows
  already filed stay; either member can unfollow.
- **0045:** drop the seven policies, the two functions and the table:

  ```sql
  drop policy if exists "posts: house accounts to their followers" on public.posts;
  drop policy if exists "comments: house accounts to their followers" on public.comments;
  drop policy if exists "follows: house accounts to their followers" on public.follows;
  drop policy if exists "follows: no house account you cannot see" on public.follows;
  drop policy if exists "era_edits: house accounts to their followers" on public.era_edits;
  drop policy if exists "post_tags: house accounts to their followers" on public.post_tags;
  drop policy if exists "profiles: house accounts to their followers" on public.profiles;
  drop function if exists private.house_hidden_from_me();
  drop function if exists private.house_hidden(uuid);
  drop table if exists private.house_viewers;
  ```

- **0046**, two ways:
  - Functional, keeping every record (the form then answers with its
    email fallback, because the function is missing). The year's purge
    stays, so the records are still deleted when the Privacy Policy says:

    ```sql
    select cron.unschedule(jobid) from cron.job where jobname = 'vintage-removal-reminders';
    drop function if exists public.file_removal_request(text, text, text, text, text, text, text, text, text, text, boolean, boolean, text, text, boolean);
    drop function if exists public.remind_removal_requests();
    drop trigger if exists reports_take_the_clock on public.reports;
    drop function if exists private.report_takes_the_clock();
    drop policy if exists "reports: removals only from the form" on public.reports;
    ```

  - Full, deleting the records: **only with your explicit approval**.
    First run the whole Functional rollback above (run already, it does
    nothing again): left in place, the form and the reminder would go on
    writing what this deletes, and the clock's trigger would make every
    new report fail once the columns are dropped, a block's included.
    Then, while any 1.2 build is in use, delete the records only, because
    1.2's Reports reads `removal_requests` and `remove_by` for every tab
    (with either gone it reads each tab as 1.1 did and shows nothing due,
    and asks for them again every ten minutes):
    `delete from public.reports where target_type = 'removal';`, then

    ```sql
    update public.reports set remove_by = null, reminded_at = null where remove_by is not null or reminded_at is not null;
    delete from public.removal_requests;
    delete from public.removal_request_throttle;
    delete from public.app_settings where key = 'removal_request_key';
    ```

    The three report columns, the two tables and the `removal` check
    stay. Only once no build whose Reports reads `removal_requests` is in
    use: stop and drop the purge
    (`select cron.unschedule(jobid) from cron.job where jobname = 'vintage-removal-purge';`
    and `drop function if exists public.purge_old_removal_records();`),
    drop the three report columns (`removal_request_id`, `remove_by`,
    `reminded_at`), put the old check back (`post`, `comment`,
    `profile`), and drop `removal_requests` and
    `removal_request_throttle`, as 0046's header writes them.
- **0047:** before push version 4 is ever redeployed:

  ```sql
  select cron.unschedule(jobid) from cron.job where jobname = 'vintage-held-release';
  select cron.unschedule(jobid) from cron.job where jobname = 'vintage-hold-retry';
  drop trigger if exists posts_removed_files_held on public.posts;
  drop function if exists private.hold_removed_post();
  ```

  Keep the `held` bucket and `held_files`: a bucket with files in it
  cannot be dropped, and the rows are the record. Leave
  `delete_my_account` as 0047 made it: it deletes less than before, never
  more. To put one post's files
  back while version 5 is deployed, clear its `removed_at` and run
  `select public.push_event('unhold', '<post id>');`
  (`SAFETY_OPERATIONS.md`, section 4). With the release job stopped,
  nothing deletes held files when their 90 days are over, which the
  Privacy Policy promises: while version 5 is deployed, run
  `select public.push_event('release', null);` each day; once version 4
  is back, delete them by hand (Storage → `held`).
- **0048:** `drop function if exists public.attest_adult(text);`. The
  table is dropped only with your approval. 1.2 treats the missing
  function as nothing to do.
- **0049:**

  ```sql
  select cron.unschedule(jobid) from cron.job where jobname = 'vintage-member-days-purge';
  drop function if exists public.note_presence();
  drop function if exists public.admin_growth();
  drop table if exists public.member_days;
  delete from public.app_settings where key in ('presence_since', 'growth_excluded');
  ```

  1.2 then notes nothing, and Growth says it needs migration 0049.

**The text live since item 5.** The Privacy Policy and Terms go live in
item 5, before most of what they describe. Each of these ways back, and
skipping 0045 in item 6, makes part of that text untrue, so change it
the same day: edit `src/legal/documents.ts`, run `npm run build:legal`,
commit, and run `npx vercel --prod` from `claude/release-1.3` (never
from `claude/release-1.2`, which would take the 1.3 text and
`/new-password` off the site). A quoted sentence is taken out whole.

- **Push version 5 or 0047:** treat either as short-lived. While one is
  back, a photograph the admins remove keeps its files at their public
  addresses, against the Privacy Policy's paragraph that starts "A
  photograph the admins remove leaves the club at once", and nothing
  deletes held files by itself. Put both back as soon as you can (the
  push function's 1.3 code, as in "Release 1.3" item 3 and B2 of "From
  1.1 to 1.3", not version 5, which answers `purge` and `post_digest`
  with "Unknown kind" once 0051 and 0052 are in; then 0047 again), then
  run `18_hold_already_removed.sql`, which holds every photograph
  removed in the gap. Until then, release what is due by hand. List it with
  `select h.post_id from public.held_files h where h.held_at is not null and h.released_at is null and not h.preserve and h.keep_until < now() and not exists (select 1 from public.posts p where p.id = h.post_id and p.removed_at is null);`
  then delete each one's `<post id>` folder in Storage → `held`, and
  clear its record as version 5 would:
  `update public.held_files set released_at = now(), author_id = null, media_path = null, thumb_path = null where post_id = '<post id>';`
  If both cannot be back the same day, stop and ask Claude to reword
  that paragraph for what is then true, and put it live that day.
- **0045, rolled back or skipped:** take out of the Terms "Only members
  who already follow them see them.", and out of the review notes (and
  in App Store Connect, if 1.3 is still to be reviewed) "only accounts
  that follow them see them,".
- **0044:** take out of the Privacy Policy's "Who invited you" "You and
  the member who invited you follow each other, unless that member’s
  account is private, when your follow is a request they answer. Either
  of you can unfollow.", and out of the Terms' "Invitations" "When
  someone joins on your invitation, you and they follow each other,
  unless your account is private, when their follow is a request you
  answer. Either of you can unfollow."; in the review notes, "That
  account is approved at once; it and the review account follow each
  other." becomes "That account is approved at once."
- **0048:** new members' confirmations are no longer kept. In the
  Privacy Policy's "Children", end the second sentence at "before you
  join." and add after it "For those who joined before <the day of the
  way back>, we keep that they did, when, and on which of them, with
  their account."; take that sentence out once the table is dropped.
- **0049:** take out the Privacy Policy's paragraph that starts "Opening
  the app.".

Never run anything against `omvezsrkjizxdfeogccw` (staging) by mistake for
production, or the other way round: the project name is at the top left of
the dashboard.

#### Release 1.3

Only after you approve it: nothing of 1.3 is applied anywhere yet. On
staging it comes after every item of "Release 1.2" above. On production,
"From 1.1 to 1.3" (before section 1) decides when each item below runs,
together with "Release 1.2"'s; the items still say how.

1.3 adds five migrations,
`0050_one_circle_at_a_time.sql`, `0051_a_no_holds_and_admins_delete.sql`,
`0052_one_notice_of_new_photographs_an_hour.sql`,
`0053_one_invitation_one_person.sql` and
`0054_a_closed_link_stays_closed.sql`, version 6 of the `push` function,
five scripts in `supabase/production/`, 19 to 23, and the dashboard
settings for the email that resets a password (item 2). Read each file's header first; it says
what the file changes, what members notice, and how to undo it (the ways
back are below as well). Do it on staging (`omvezsrkjizxdfeogccw`) first,
in this order, then on production, in the order of "From 1.1 to 1.3".
Item 1 is production only, as "Release 1.2" item 5 is: on staging, item 2
follows the last item of "Release 1.2".
Until item 1, which is also "Release 1.2" item 5 (one deploy, since 1.2
is not released on its own), every `npx vercel --prod` is run from
`claude/release-1.1`, never from `claude/release-1.2`, and never from the
1.3 branch, which would put the 1.3 text live too early.

1. **The website, with the 1.3 Privacy Policy and Terms.** Production
   only. This is the day the 1.3 text goes live, so `LEGAL_UPDATED` in
   `src/legal/documents.ts` must be today's date. If it is not, change
   it, and the two dates in this file the tests hold to it (step 3, and
   item 2 of section 6), run `npm run build:legal`, and commit that
   alone. The Privacy Policy's sentence on the email delivery provider
   names it first (item 2, step 1's `OWNER:` line). Then
   `npx vercel --prod` from the merged 1.3 branch, and check
   step 3's pages: `/terms` has "House rules"; `/privacy` has "Circles."
   and "Your first week."; `/.well-known/apple-app-site-association`
   names `/new-password` as well as `/i/*`.
2. **Email for new passwords.** Before 1.3 goes to App Review: the
   reviewer may try Forgot your password? on Sign in, and Supabase's
   built-in email sends only to the team's own addresses ("Email address
   not authorized" for anyone else). Nothing in the database changes. On
   staging, steps 4 to 6 are enough: its built-in email reaches your own
   address, which is all a test there needs.
   1. `OWNER:` Resend (resend.com), chosen 10 December 2026: free up to
      3,000 emails a month and 100 a day, far more than password emails
      need. Its name is in the Privacy Policy's sentence "Emails that let
      you choose a new password are sent through Resend, our email
      delivery provider" (`src/legal/documents.ts`, built into
      `public/privacy.html` by `npm run build:legal`), which goes live
      with item 1.
   2. In Resend, signed up with the owner's own email: **Domains** → Add
      Domain → `vintagesocial.app`. Resend lists its records (an MX and a
      TXT on `send`, a DKIM TXT on `resend._domainkey`); add each at the
      domain's DNS host, which is GoDaddy (nameservers
      `ns25.domaincontrol.com` and `ns26.domaincontrol.com`; Vercel only
      points the site there), exactly as Resend shows them. Change
      nothing else: the domain's own email (Microsoft 365 through GoDaddy,
      for support@) keeps its MX, its SPF `v=spf1 include:secureserver.net
      -all` and its DMARC record (`p=quarantine`), as they were on 10
      December 2026. Add no second SPF or DMARC record: Resend's sit on
      `send` and `resend._domainkey`, and its DKIM signature for
      `vintagesocial.app` is what passes DMARC. Then Verify in Resend.
      Click and open tracking stay off: click tracking rewrites the link.
   3. In Resend, **API Keys** → Create: name `supabase-smtp`, permission
      Sending access, domain `vintagesocial.app` only. It is shown once:
      paste it straight into the next step and your password manager,
      never into this repository or a chat. Supabase →
      **Authentication** → **SMTP Settings**: enable custom SMTP; host
      `smtp.resend.com`, port `465`, username `resend`, password that
      key; sender `no-reply@vintagesocial.app`, name `VINTAGE`. Then
      **Authentication** → **Rate Limits**: emails per hour from 30 to
      100. Resend's free plan stops at 100 a day; if resets ever need
      more, its paid plan is $20 a month.
   4. **Authentication** → **URL Configuration**: Site URL
      `https://vintagesocial.app`; Redirect URLs
      `https://vintagesocial.app/new-password` and
      `vintage://new-password` (as `supabase/production/README.md`,
      "Auth settings", says).
   5. **Authentication** → **Email Templates** → **Reset password**.
      Subject `Choose a new password for VINTAGE`. Body:

      ```html
      <p>Someone asked to choose a new password for the VINTAGE account with this email.</p>
      <p><a href="https://vintagesocial.app/new-password?token_hash={{ .TokenHash }}&type=recovery">Choose a new password</a></p>
      <p>If the link opens VINTAGE without asking for a new password, update VINTAGE from the App Store, or press and hold the link and choose Open in Safari.</p>
      <p>The link works once, within the hour. If you didn’t ask, leave this email: your password stays as it is.</p>
      <p>VINTAGE · Members only</p>
      ```

      The link carries the token's hash, never `{{ .ConfirmationURL }}`:
      opening it spends nothing, so a mail scanner that opens every link
      cannot use it up. The token is checked only when the person saves
      the new password. The second paragraph is for an iPhone with 1.2,
      which the association file also sends `/new-password` to: 1.2 has
      no such page and opens at Home (`api/aasa.ts`).
   6. **Authentication** → **Providers** → **Email**: **Confirm email
      stays off** (`LAUNCH_READINESS.md` B4: with it on, sign-up
      breaks). Email OTP Expiration stays 3600 (the link's hour).
   7. Check, from a computer: `https://vintagesocial.app/sign-in` →
      Forgot your password? with your own address. The email arrives
      from `no-reply@vintagesocial.app` and passes SPF and DKIM (the
      mail app's "show original"); its link opens "Choose a new
      password" on the website; Save it says "Your password is changed.
      Sign in with it in VINTAGE."; the same link again says "That link
      has expired or has already been used." On the phone, section 6's
      check 45.
3. **Push version 6.** From the merged 1.3 branch, in the project folder:
   `npx supabase functions deploy push --project-ref scfwowqsqrnzpknzurmm --no-verify-jwt`
   which uploads both files with the JWT check off, as for version 5.
   **Edge Functions** → `push` must show a new version, JWT verification
   off. On production that is version 5, not 6: the dashboard counts
   deploys, and 1.2's code was never deployed there. Check the code, not
   the number: the deployed `index.ts` opens with "One function, nine
   doors" and has the `purge` and `post_digest` cases. It answers
   everything version 5 does, and two new doors: `purge`,
   which removes the files of an account an admin deletes and then has
   the database delete the account (before 0051 it finds no deletion and
   removes nothing), and `post_digest`, which sends the combined notices
   of new photographs (before 0052 there are none). Until 0052 it tells
   every follower of every photograph at once, as version 5 does. Then
   comment on one of your photographs from a second account: the notice
   must arrive.
4. **`0050_one_circle_at_a_time.sql`**, in the SQL Editor. Founding is
   unchanged: `select public.founding_member_limit();` as the owner reads
   10000. Nothing calls 0050 before the 1.3 app reaches an admin; until
   then 1.3's Admin → Launch says it needs migration 0050, and everything
   else works.
5. **`0051_a_no_holds_and_admins_delete.sql`**, in the SQL Editor, after
   item 3. From now on an account the admins rejected cannot take up an
   invitation on any build ("This account can’t take up an invitation."),
   as a suspended one cannot. Nothing calls `admin_delete_account` before
   the 1.3 app reaches an admin; until then 1.3's Delete says it needs
   migration 0051. Its job asks for a deletion not finished every ten
   minutes: `select jobname, schedule from cron.job where jobname = 'vintage-deletion-retry';`
   reads one row.
6. **`0052_one_notice_of_new_photographs_an_hour.sql`**, in the SQL
   Editor, after item 3. From now on a member is told of the first new
   photograph at once, as before, and of the rest at most once an hour,
   in one notice ("mara posted 4 photographs."), on every build: the
   notices are the server's. Its job asks the push function every ten
   minutes, only when someone is due:
   `select jobname, schedule from cron.job where jobname = 'vintage-post-digest';`
   reads one row. To see it: from a second account you follow, post two
   photographs a minute apart. The first notice arrives at once; the
   second, "<their username> posted a photograph.", an hour after the
   first, or up to ten minutes later (the job looks every ten minutes).
7. **`0053_one_invitation_one_person.sql`**, in the SQL Editor, after
   items 3 and 5. From now on an invitation is made for one person (1.3's
   Invitations, and the tag sheet), lets one person in, and lapses after
   30 days unused; a member's allowance counts the members let in and the
   invitations not used yet. Builds 1.1 and 1.2 show nothing new and join
   as before, with an old shared link or with a one-person invitation's
   link or code; the shared links stay open until item 12. Nothing calls
   the new functions before the 1.3 app reaches a member; until then
   1.3's Invitations says "Invitations aren’t ready on the server yet.
   Try again later." and its joining asks `redeem_invite_link`, as 1.2
   does. `select count(*) from public.invitations;` reads 0. Then, at
   once, **`0054_a_closed_link_stays_closed.sql`**, in the SQL Editor:
   an old link a member closes in 1.3 stays closed on every build (1.1
   and 1.2 are shown the same link with none left, and cannot rename
   it); the App Review account's link cannot be closed, and 1.3 shows it
   no old link; one account taking up two invitations at once spends
   one; the unused codes of the first builds count in the allowance; a
   notice of new photographs counts every photograph owed, whatever
   order the push function was asked in; and Delete refuses a member who
   is not suspended first ("A member is suspended first, in Members.").
   `select count(*) from public.invite_links where closed_at is not null;`
   reads 0.
8. **`supabase/production/19_reviewer_posts.sql`.** First open the three
   Wikimedia Commons pages its header names, and look at each picture and
   its licence. It gives the review account three photographs of its own,
   copied from house photographs already on production, each with its
   place and its point, and stops, changing nothing, if the review
   account or a source photograph is missing, or a source's file or
   thumbnail is not at Wikimedia. The review account's Profile then shows
   three photographs, on its Map and under Places too, and one of them
   shares as a print (paper plane → Share outside VINTAGE). Members see
   them as any member's photographs.
9. **`supabase/production/20_invitation_allowance.sql`.** Every member is
   given 50 invitations: new members from now on, and every approved
   member who is not a house account and has fewer is raised to 50. Read
   its second table: members an admin took down (house rule II) are left
   as they are; decide each in Admin → Members. The App Review account
   keeps its 5. No note is filed, but members still on build 64 (1.1) or
   1.2 see their new number on Invitations until they update; the 1.3
   app shows none. Until item 12 closes them, a member's shared link from
   before 1.3 lets in as many as their allowance, now 50: take down any
   member whose link is posted where anyone can find it (house rule II)
   before running this.
10. **`supabase/production/21_release_1_3_verify.sql`**: 32 rows, every
    `ok` true. It reads and changes nothing.
11. **In the 1.3 app**, once it reaches you: Admin → Launch → Add a
    circle, "Circle one", with how many people it holds. Mark members by
    username as they join. Keep the names of people who are not yet
    members on your own laptop, never on the server: Launch marks members
    only, and keeps nothing of a name it did not find.
12. **The day the shared links close:**
    `supabase/production/23_shared_links_until.sql`, on a day you choose,
    on its own: once most members have 1.3, and never before 1.3 is on
    the App Store. Write the day in place of PASTE_DATE_HERE (YYYY-MM-DD).
    At the end of that day (UTC) the links members shared before 1.3 let
    no one in, and builds 1.1 and 1.2 show their member no invitations
    left; one-person invitations are not touched, and the App Review
    account's link stays open for good (the review notes' REVIEW-CODE).
    Its last table reads the day, how many members still have a shared
    link, and yes for the review account. OWNER: tell members the day
    beforehand, as the Terms say ("until a day the club announces").
13. **The day circle two opens:** `supabase/production/22_close_founding.sql`,
    then add "Circle two" in Launch. It closes founding at the last member
    number given: everyone told they are a founding member stays one, and
    everyone let in after is told "member no.". It is run on that later
    day, in its place in this order, never with the others.

**Rollbacks.** Each file's header has its way back, and the lines below
say the same; if one ever differs from its header, the header is right.

- **The order:** undo in the reverse of the order applied: 0054 before
  0053, 0053 before 0051 (0051's file puts back 0044's
  `redeem_invite_link` and 0039's `join_with_invite`, which would also
  undo 0053's), and 0052 before push version 6. 0053's and 0051's files
  stop at their first statement, changing nothing, if 0054 or 0053 is
  still there.
- **Push version 6:**
  1. Stop 0051's job first
     (`select cron.unschedule(jobid) from cron.job where jobname = 'vintage-deletion-retry';`): version 5
     answers `purge` with "Unknown kind", so a deletion asked for
     afterwards would wait. Finish any deletion still waiting by hand
     (`select profile_id from public.account_deletions where done_at is null;`,
     then step 10's steps for each, then set its `done_at`).
  2. Run 0052's way back (below) too: version 5 answers `post_digest`
     with "Unknown kind", so a notice owed would never come.
  3. On your Mac, in the project folder: `git worktree add ../push-v5 7fd2fd0`
  4. From `../push-v5`: `npx supabase functions deploy push --project-ref scfwowqsqrnzpknzurmm --no-verify-jwt`

  `7fd2fd0` is 1.2's code. Production never ran it (1.2 is not released
  on its own), but it is still the way back: it answers `hold`, `release`
  and `unhold`, which 0047 needs, and version 4 does not. The dashboard
  then shows the next number, not 5.
- **Email (item 2):** **Authentication** → **Email Templates** →
  **Reset password** back to its default, and no Redirect URLs. 1.3's
  Forgot your password? then sends Supabase's own link, which opens the
  website's front page and changes nothing. The custom SMTP can stay.
- **0050:** its header's SQL. It drops `admin_launch` and the three
  circle functions, then `circle_members` and `circles` (the marks go
  with them), puts `founding_member_limit()` back to a fixed 10000 and
  deletes its setting. If founding was closed (item 13), this opens it
  again. 1.3's Launch then says it needs migration 0050.
- **0051:** once `select count(*) from public.account_deletions where done_at is null;`
  reads 0, paste `supabase/tests/0051_rollback.sql` whole into the SQL
  Editor. It stops the job, drops `admin_delete_account`,
  `finish_account_deletion` and `account_deletions` (the record of the
  deletions done goes with it), and puts the three ways in back as 0044
  and 0039 made them: a rejected account can take up an invitation
  again. 1.3's Delete then says it needs migration 0051.
- **0054:** paste `supabase/tests/0054_rollback.sql` whole into the SQL
  Editor, before any other way back of 1.3's. It puts back the twelve
  functions 0054 restated as 0051, 0052, 0053, 0012 and 0013 made them,
  then drops `private.shared_link_kept`, the links members closed (as
  0053 closed them), `invite_links.closed_at` and
  `private.post_notices_owed`. A link a member closed then comes back on
  their 1.1 or 1.2 build, the App Review account's link can be closed
  again, and an approved member can be deleted without being suspended
  first.
- **0052:** after 0054's, its header's four lines. They stop the job, drop
  `post_notice_claim`, `post_notice_digest` and `private.post_notices`:
  push version 6 then tells every follower of every photograph at once
  again, as version 5 did, and the notices owed are dropped.
- **0053:** paste `supabase/tests/0053_rollback.sql` whole into the SQL
  Editor. It drops the five functions members call for one-person
  invitations, puts back the functions 0053 restated as the files before
  it made them, then drops the helpers and `public.invitations` (the
  record of which were made and used goes with it; who joined on whose
  invitation stays in `profiles.invited_by`). One-person invitations made
  meanwhile stop working: whoever holds one is told it isn't one we
  know. Every shared link lets people in again. 1.3's Invitations then
  says invitations aren't ready on the server.
- **19:** its header's delete of the three photographs.
- **20:** its header's undo: everyone raised goes back to what they had,
  and the default to 10. Unused invitations beyond what each member then
  has are cancelled; members let in since keep 50 (set them in Admin →
  Members if wanted).
- **23:** its header's undo, which opens every shared link again, the
  same day if you can: 1.1 and 1.2 then show their members their
  invitations again.
- **22:** its header's update, only the same day, knowing that anyone let
  in meanwhile was told "member no.".

**The text live since item 1.** The Privacy Policy and Terms go live in
item 1, before most of what they describe. A way back that makes part of
it untrue is followed the same day by the change below: edit
`src/legal/documents.ts`, run `npm run build:legal`, commit, and run
`npx vercel --prod` from `claude/release-1.3`.

- **Email (item 2):** nothing: the sentence on the email delivery
  provider stays true while it sends nothing.
- **0050:** take out the Privacy Policy's paragraphs that start
  "Circles." and "Your first week.". The 1.3 card's words ("What is
  new.") stay in the build, so treat this way back as short-lived.
- **Push version 6 or 0051:** take out the Privacy Policy's paragraph
  that starts "If the admins delete an account". Accounts are deleted
  by hand meanwhile (step 10).
- **Push version 6 or 0052:** take out of the Privacy Policy's "Device
  token." paragraph everything from "Since release 1.3, whichever version
  of the app you use, notices of new photographs come at most once an
  hour" to its end. The 1.3 Settings line ("At most one notice an hour.")
  stays in the build, so treat this way back as short-lived.
- **0054:** take out of the Privacy Policy's "Device token." paragraph
  ", with the new photographs it is to count until it is sent", and out
  of its "Who invited you." paragraph "If you close the link you shared
  before version 1.3, we keep when you closed it, so that it stays
  closed. " (its way back deletes those links, as 0053 closed them).
- **0053:** in the Terms' "Invitations", put back "Members may invite
  others with their invitation link. An invitation is spent when someone
  joins through it." in place of everything from "Members invite others
  one person at a time" to "until a day the club announces."; and take
  out of the Privacy Policy's "Who invited you." paragraph everything
  from "From version 1.3 each invitation is for one person" to its end.
  1.3's Invitations then says invitations aren't ready on the server, so
  treat this way back as short-lived.
- **19:** nothing in the policy changes ("and of the account Apple’s
  reviewers use" then loads nothing). In the review notes (and in App
  Store Connect, if 1.3 is still to be reviewed), take out "; the review
  account has three of its own, from Wikimedia Commons too", ending the
  sentence at "by Places.".

#### Release 1.4

Only after you approve it: nothing of 1.4 is deployed anywhere yet. On
staging and on production it comes after every item of "Release 1.3".

1.4 adds no migration. On the server it changes one thing: version 7 of
the `push` function, whose comment notice reads as one line, with no
title, as the owner put it: "chai commented “cool”" (version 6 put the
commenter's name as the title and the comment alone under it). The
comment is put on one line and cut at a hundred characters with "…",
never inside an emoji; one removed before its notice went says "chai
commented on your photograph." as before. Who is told, and when, is as
version 6 has it: Comments off in Settings → Notifications still sends
nothing, and a comment across a block still files no Activity row to
send. The notice is the server's, so it reads this way on every version
of the app; the Activity row says the same words from the 1.4 build on.
Nothing new leaves anyone's phone: the comment's words went to Expo and
Apple in its notice before 1.4 too, so the Privacy Policy does not
change. The function's header (version 7) says the same. Do it on
staging (`omvezsrkjizxdfeogccw`) first, then on production.

1. **Push version 7.** From the merged 1.4 branch, in the project folder:
   `npx supabase functions deploy push --project-ref scfwowqsqrnzpknzurmm --no-verify-jwt`
   (on staging, `omvezsrkjizxdfeogccw` in its place), which uploads the
   folder's two files, `supabase/functions/push/index.ts` and
   `supabase/functions/push/logic.ts`, with the JWT check off, as for
   versions 5 and 6; nothing else is part of it. **Edge Functions** →
   `push` must show a new version, JWT verification off. Check the code,
   not the number: the deployed `index.ts` has "Version 7 (release 1.4)"
   in its header and `commentNoticeBody` in its `comment` case, and
   `logic.ts` has `commentNoticeBody` and `wholeCut`. Then, from a second
   account, comment "cool" on one of your photographs: the notice must
   arrive, reading "… commented “cool”" with no name over it (section 6's
   check 64).

**Rollback.** **Push version 7:** on your Mac, in the project folder:
`git worktree add ../push-v6 4d03c9a`, then from `../push-v6`:
`npx supabase functions deploy push --project-ref scfwowqsqrnzpknzurmm --no-verify-jwt`.
`4d03c9a` is version 6, 1.3's code. Nothing in the database changed with
version 7, so nothing else is undone, and nothing in the Privacy Policy
or the Terms changes either way. A comment's notice then has the
commenter's name as its title and the comment alone under it again; the
1.4 build's Activity rows still quote the comment, as before.

### Step 5 · Check the share link's photograph

On your iPhone: open any of your photographs → the paper plane (Send to)
→ **Share outside VINTAGE** → make a link → open the link in Safari. The
page **and the photograph** should show.

If the page shows but the photograph does not, the key on Vercel and the
one in the database do not match. Fix it once:

1. On your Mac: `openssl rand -hex 32` and copy the output.
2. Vercel → project → **Settings** → **Environment Variables** →
   `SHARE_MEDIA_KEY` → replace the value with it (Production and Preview).
   No quotes, no extra line.
3. Supabase → Vintage-Production → **SQL Editor** → open
   `supabase/production/11_share_media_key.sql`, put the same key in place
   of `PASTE_KEY_HERE`, **Run**. It prints one row with `hash_length 64`.
   Do not save the file with the key in it.
4. `npx vercel --prod`, then try the link again. Before step 4's
   "Release 1.2" item 5, deploy from `claude/release-1.1`.

### Step 6 · The review account's password

Set a password you know, and check it works, on your Mac in the project
folder:

```bash
npm i --no-save bcryptjs
node scripts/reviewer-password.mjs hash     # type the new password twice; prints SQL holding only its hash
```

Paste the printed SQL into Supabase → Vintage-Production → **SQL Editor**
→ **Run** (it changes that one account's password; its old sessions end).
Then:

```bash
node scripts/reviewer-password.mjs verify   # signs in as the reviewer, checks profile, invitations and feed, signs out
```

Every line should say PASS. Keep the password for App Store Connect
(step 9). Never commit it or paste it into a chat.

### Step 7 · Leaked-password protection

Supabase → Vintage-Production → **Authentication** → **Attack Protection**
(in older dashboards: Policies → Password security) → turn on **Prevent use
of leaked passwords** → Save. Recommended by Supabase's advisor; not a
review blocker. If the switch is greyed out, it needs the Pro plan.

### Step 8 · Build and send to Apple

Decide which branch you are launching:

- `claude/editorial-feed-preview` is what you have been testing, with the
  Editorial feed in it. Settings calls it "Editorial", not "Editorial
  (Preview)", since 9 November: Apple turns away apps that look like a
  trial (Guideline 2.2), so nothing a reviewer sees says "preview";
- `claude/product-polish` is the same app without that experiment.

Then, on your Mac:

```bash
cd ~/Documents/Vintage-Social
git fetch && git checkout <the branch you chose> && git pull
npm install
npx eas-cli@latest build --platform ios --profile production
npx eas-cli@latest submit --platform ios --latest
```

The build is a full native build (needed: the sweep changes `app.json` and
native modules, so an over-the-air update is not enough). The build number
goes up by itself. App Store Connect takes about 5–15 minutes to process
it. Install it from TestFlight and go through section 6 before you submit
it for review.

### Step 9 · App Store Connect

Open appstoreconnect.apple.com → **Apps** → **Vintage Social**.

1. **App Information** (left column, under General):
   - Subtitle: `Your best photos aren't new.`
   - Category: Primary **Photo & Video**, Secondary **Social Networking**.
   - Content Rights: **Yes, it contains third-party content**: members'
     photographs, and the house accounts' photographs, which are **not
     yours**. They are other photographers' work: the 229 on production
     since 8 November are all from Wikimedia Commons, 143 public domain,
     70 CC0 and 16 marked "no restrictions" (`seed/CREDITS.md` lists every
     one; its table also lists the 679 Unsplash photographs the seed has,
     which production no longer shows: section 7). Members grant what the
     app needs in the Terms. This answer waited on the house-accounts
     question in section 7, decided on 8 November; with only these 229
     left, answer "Yes, I have the necessary rights" (a lawyer's view is
     still worth having on the 16 marked "no restrictions", which carry an
     institution's statement rather than a licence).
   - **Age Rating** → Edit → answer as in section 4.
2. **App Privacy** (left column):
   - Privacy Policy URL: `https://vintagesocial.app/privacy`
   - Data collection → **Get Started** → "Yes, we collect data" → tick
     exactly the types in section 3 → for each: the purpose shown,
     **linked to the user: Yes**, **used for tracking: No** → **Publish**.
3. **Pricing and Availability**: Free. Countries as you like.
4. **iOS App → 1.0 Prepare for Submission**:
   - Screenshots: section 5.
   - Promotional text, Description, Keywords: section 4.
   - Support URL: `https://vintagesocial.app/support.html` (only once
     step 3 shows your address on it)
   - Marketing URL: `https://vintagesocial.app`
   - Version: `1.0.0` (now `1.3.0`, as `app.json` says; never create a `1.2.0`, since 1.2 is not released on its own). Copyright: `© 2026` and the owner's legal name.
   - **Build**: pick the build from step 8.
   - **App Review Information**: Sign-in required **on**. User name
     `appreview@vintagesocial.app`, password from step 6. Your name, phone
     and email as the contact. Notes: paste the text in section 4.
   - **Version Release**: "Manually release this version", so you choose
     the day.
5. **Add for Review** → **Submit to App Review**. If asked about
   encryption: No. About advertising identifier (IDFA): No.

### Step 10 · While in review, and after

- Check **Profile → shield → Reports** at least once a day. The Terms
  promise action within 24 hours, and Apple reads that promise. Once
  migration 0032 is applied and the `push` function redeployed (step 4),
  each admin's phone with notifications on is told "A report is waiting."
  when one is filed; until then nothing tells you, and an admin with
  notifications off is never told.
- If someone writes to the support address asking you to delete their
  account (the Privacy Policy promises this, for members and for
  applications that are waiting or were not accepted, and for suspended
  memberships): first reply suggesting they sign in and use **Delete my
  account** on the screen the app opens on (a member: Settings → Delete
  account), which removes their files and their account itself (for a
  suspended member, once 0035 is applied, step 4). If they cannot, or
  would rather you did it: from 1.3 an admin deletes an account in the
  app: Admin → Members → (the account) → Delete, or Delete account on an
  application; the account must not be an admin or a house account, and
  a member is suspended first. Its files and the account go within a few
  minutes (push version 6, after 0051). The steps below remain for an
  admin's account, or when the app cannot be used: do it by hand,
  **whatever the account's status**, in this order:
  1. Check the message comes from the account's own email. Supabase →
     Vintage-Production → **Authentication** → **Users** → search the
     email, and copy their **user ID** (shown in the list).
  2. **Storage**: in **each of the three buckets, `avatars`, `media` and
     `thumbnails`**, open the folder named with that user ID, select
     everything in it and delete; repeat until the folder is empty (a
     long folder shows a page at a time). Skip a bucket only if it has no
     such folder. Use the Storage screen, not SQL: deleting rows of
     `storage.objects` in SQL leaves the files themselves in place, and
     they are public by address.
  3. Only then the user's row → **…** menu → **Delete user**. The profile,
     application, posts, comments, likes, follows and messages go with
     it; their files do not, which is why step 2 comes first.
     If Delete user fails with a foreign key error, the account is still
     named where Delete my account would have cleared it first: an admin's
     decisions on applications, reports resolved, photographs or comments
     removed and moderation actions taken, or an invitation code used
     (production on 6 November: 6 applications and 2 reports name the one
     admin; no code was used). Run these lines once in **SQL Editor**, with
     the user ID in place of `USER_ID` everywhere, then Delete user again:

     ```sql
     update public.applications set decided_by = null where decided_by = 'USER_ID';
     update public.invites set used_by = null where used_by = 'USER_ID';
     update public.posts set removed_by = null where removed_by = 'USER_ID';
     update public.comments set removed_by = null where removed_by = 'USER_ID';
     update public.reports set resolved_by = null where resolved_by = 'USER_ID';
     delete from public.moderation_actions where admin_id = 'USER_ID'
       and not exists (select 1 from public.profiles where id = target_profile_id and id <> 'USER_ID');
     update public.moderation_actions set admin_id = target_profile_id where admin_id = 'USER_ID';
     ```

     These are the lines Delete my account runs (`delete_my_account()`,
     0018); the history stays, without the name. Never do this for the
     club's only admin: the club would have no one to let anyone in.
  4. Reply when it is done.
- Apple's reviewer may join with the review account's invitation code. Each join
  spends one of the review account's invitations (5, from
  `10_reviewer_account.sql`; release 1.3's script 20 leaves it at 5) and gives the new account a real
  membership number, which is never reissued. The 5 are the review
  account's own allowance, set by
  `supabase/production/10_reviewer_account.sql`, not the default a new
  member is given (`default_invite_quota`, 10 on production until
  release 1.3's script 20 makes it 50). From 0044 the new account and
  the review account also follow each other. Check it has at least 2
  left before submitting 1.2 and before submitting 1.3
  (`15_house_reach_check.sql` row 16). Top the invitations up in
  **Admin → Members** if they run low. In 1.3 the review account can send
  one-person invitations like any member, and each one nobody has used
  yet holds one of its 5 until it is cancelled or lapses (30 days), just
  as each account that joined holds one; row 16 counts both. From 0054
  the review account's link cannot be closed, and 1.3's Invitations
  shows it no old link, so a reviewer cannot close `REVIEW-CODE`, but it
  lets people in only while the review account has invitations left. If
  `REVIEW-CODE` stops letting anyone in during review, they have run
  out: read row 16. To free places without raising the 5, sign in as the
  review account and cancel what is under Not used yet (Invitations →
  Cancel), or delete throwaway accounts that joined with it (Delete
  account, signed in as each); only if that is not enough, give it more
  in **Admin → Members**.
- After approval: **Release This Version** in App Store Connect.
- Once 1.1 is live on the App Store, and not before: Vercel → project →
  **Settings** → **Environment Variables** → set `VINTAGE_INSTALL_URL`
  to the App Store address, `https://apps.apple.com/app/id6808026151` →
  `npx vercel --prod` (from `claude/release-1.1` until the combined
  deploy, B6 of "From 1.1 to 1.3", and from `claude/release-1.3` after
  it; never from `claude/release-1.2`). Never a TestFlight or vercel.app
  address. Until then the invitation page says the app is in private testing, which is
  right for TestFlight and wrong once it is public. With it set, the 1.3
  website's invitation page (1.2's words, deployed from
  `claude/release-1.3`) also shows Safari's App Store banner on an
  open invitation, and its Get started copies the invitation before it
  opens the App Store.
- A lawyer reading the Privacy Policy and Terms is still advised: the facts
  in them are accurate to the app as built; the legal framing has not been
  checked by a lawyer.

---

## 3. App Privacy label (App Store Connect → App Privacy)

The same list is in the privacy manifest (`app.json` →
`ios.privacyManifests`) and in the Privacy Policy;
`tests/store-privacy.test.ts` fails if they drift apart.

Every type below: **linked to the user: Yes · used for tracking: No**.

| Category → type | Purpose | What it is in VINTAGE |
| --- | --- | --- |
| Contact Info → **Name** | App Functionality | the name a member chooses |
| Contact Info → **Email Address** | App Functionality | the sign-in address |
| Contact Info → **Other User Contact Info** | App Functionality | an application's "where your photographs live" (a handle or site), optional |
| User Content → **Photos or Videos** | App Functionality | photographs and films posted; the portrait |
| User Content → **Emails or Text Messages** | App Functionality | messages between members |
| User Content → **Other User Content** | App Functionality | captions, comments, bio, application answers, likes, follows, tags |
| Location → **Precise Location** | App Functionality | the point on the map of the place a member chooses for a post: typed, or picked from places suggested near where the photograph was taken or near the phone. The phone's position is read only when the member taps "Use my current location", only while the app is in use, and is not kept |
| Location → **Coarse Location** | App Functionality | the city a member types on their profile or application |
| Identifiers → **User ID** | App Functionality | the account and username |
| Identifiers → **Device ID** | App Functionality | the push token, with the phone's make and model, if notifications are allowed |
| Usage Data → **Product Interaction** | Analytics | the share notes: that a member began a share or made a link, and when the page is opened; and the date a member first opens the app each day, used only to count active members (from 1.2; admins see totals only, none under five) |

**Not collected:** Health & Fitness, Financial Info, Contacts, Browsing
History, Search History (search history stays on the phone), Purchases,
Sensitive Info, Diagnostics (no crash or analytics SDK), Other Data. The
photo library is **not** collected: the Memory Room and the Post tab read it
on the phone and only a photograph the member posts is uploaded. From 1.2,
On this day from this iPhone (off unless the member turns it on) also
counts photographs on the phone by their dates and sends nothing (from
1.4 it also reads, on the phone, where a few of them were taken, to name
the country in a reminder, and still sends nothing). Paste
beside Invitation reads the clipboard only when tapped, and keeps only the
invitation. The "I am 18 or over" box (1.2) keeps only that it was ticked,
when, and at which door (applying, an invitation, or the waiting room),
with the account: no age and no date of birth, so it adds no type.

**Tracking: No.** No advertising, no data brokers, no IDFA.

The removal request form is on the website, not in the app, so it is not on this label; the Privacy Policy covers it.

Release 1.3 changes nothing on this label. Which circle a member belongs
to is a note an admin makes, not something collected from the phone, and
a new member's first-week numbers are worked out from follows and posts,
already listed above (Other User Content, Photos or Videos). Who an
applicant names under "Who do you know inside?" is an application answer,
as "Who sent you" was. When a member was last sent a notice of new
photographs, and which new photographs the next is to count (0052,
0054), are kept for sending notifications, from follows and posts already
listed, until that notice is sent.

Release 1.4 changes nothing on this label either: Movie and Year in Film
are worked out on the phone from the photographs and eras already read,
and keep nothing. Sharing your year makes the pictures on the phone for
the share sheet and notes nothing.

Service providers (not "third parties" for the label): Supabase (database,
sign-in, storage), Expo and Apple (push delivery), Apple (map search:
typed places, and places near a point), Vercel (web pages), and Resend, the email
delivery provider (emails that let a member choose a new password, from
1.3; the address is already on the label as Email Address, so the
provider changes nothing on it).

---

## 4. App Store Connect text

**Name:** `Vintage Social` (the existing record). The home screen says
`Vintage`.

**Subtitle (≤ 30):** `Your best photos aren't new.`

**Promotional text (optional):** `Membership by invitation.`

**What's New in 1.3.0 (paste):**

> Invitations are now for one person each: make one for someone you
> know and send it to them; one nobody uses lapses after 30 days.
> Invitation links open VINTAGE, and Paste fills in one you copied. Sign
> in now has Forgot your password?, which emails a link to choose a new
> one. The house rules are in Settings. Notices of new photographs come
> at most once an hour. On this day can remind you of photographs on
> this iPhone, if you turn it on. Only the member who posted a
> photograph can share it outside VINTAGE. VINTAGE is for people 18 and
> over; joining asks you to tick “I am 18 or over”.

It covers 1.2 as well, since 1.2 is not released on its own.

**What's New in 1.4.0 (draft, for 1.4's submission):**

> Movie: your photographs as a film, chapter by chapter. In December and
> January, Year in Film: a few cards about your year, which you can share
> outside VINTAGE as pictures of your own photographs, each as a print.
> Places stay off unless you add them.

Never in 1.4's words, here, in the app or on its pictures: "Wrapped"
(Spotify's; Guideline 5.2.1), "by invitation only", "exclusive", an
exclamation mark, or an Instagram glyph in a screenshot. No invitations
for sharing (3.2.2), and no push about it (4.5.4).

**Description:** for 1.3.0, paste this one: its next-to-last
paragraph says invitations are "one person each", which build 64's
description did not.

> VINTAGE is a private photo club. Membership is by invitation, or by an
> application read by a person.
>
> Post a photograph or a short film with the look of a roll of film — a
> small set of quiet filters, an optional date stamp taken from when the
> shutter actually fired, and the place it was made. Your photographs hang
> on a Timeline by the day they were taken, gather into Eras, sit on a Map
> by where, and are filed by the Places they were made, so a profile reads
> as a life in pictures rather than a grid of thumbnails.
>
> The Memory Room brings back photographs already on your phone, a few at
> a time — this day in other years, a roll from anywhere, the edit of a
> year — so the one worth sharing finds you. It reads your library on the
> phone; no photograph leaves it unless you post it.
>
> Follow the members you care about; your Home is only what they post,
> newest first. Like, comment, tag the friends who were there, and send a
> photograph in a message. When you want to, share a print outside VINTAGE
> with a link that shows that one photograph and nothing else.
>
> Every member receives a permanent membership number, and invitations
> to give to people they know, one person each.
>
> No advertising. Nothing is sold. Your photographs stay yours.

**Keywords (≤ 100 characters):**
`photography,film,vintage,club,invitation,photos,members,timeline,analog,archive`

**Age rating.** In 2025 Apple replaced the 12+ and 17+ ratings with 13+,
16+ and 18+ (the full set is now 4+, 9+, 13+, 16+, 18+). Answer the
questionnaire honestly: user-generated content **Yes**; messaging and chat
**Yes**; advertising **No**; unrestricted web access **No**; parental
controls **No**; every content category (violence, sexual content,
profanity, drugs, gambling, horror, medical) **None**, because the Terms
forbid it and reports remove it. Age assurance **No** as well, in 1.2
and every later version. Build 64 was rejected on 9 December 2026
(Guideline 2.3.6, Accurate Metadata): App Review read the age rating as
claiming in-app controls, found neither parental controls nor age
assurance, and asked for **No** to both. The "I am 18 or over" box (from
1.2) is ticked by the person themselves and checks nothing (no document,
no estimate, no one else asked), so it is not age assurance. Leave **Age
Suitability URL** empty: it is for apps that have those controls. The
Privacy Policy says members must be **18
or over** (since 8 November), and the 1.2 Terms say so too. Where App
Store Connect offers to set a higher rating than the one it calculated,
choose **18+**, so the store and the documents say the same age. Never
set it lower than Apple calculates.

**App Review notes (paste):** REVIEW-CODE stands for the review account's invitation code: never
write it here, since this file is public (`node scripts/reviewer-password.mjs verify`
prints it). App Store Connect takes 4,000 characters for the notes. The version sent with
build 62 on 3 December was shortened by hand to 3,963. The text below is the one for 1.4,
which also says what a new account sees, the 18 or over box (a self-declaration that checks
nothing, which is why the age rating answers Age Assurance No, as App Review accepted for
build 64), Paste, when notifications are asked for, the removal form, and that a print is shared from a photograph you posted (from
1.2 only its member can share it outside, and the review account has three of its own once
`19_reviewer_posts.sql` has run, in step 4's "Release 1.3"), and that each invitation is
for one person (REVIEW-CODE itself cannot be closed, from 0054, and lets people in while the
review account has invitations left: step 10), and, from 1.4, Movie and Share your year,
which brings up the same add-to-Photos prompt (Save Images). To make room for 1.4's words,
these came out of 1.3's text: "newest first" after Home, "the Terms of Use say so" after
the house accounts' likes, the line that no photograph leaves the library unless posted
(the Privacy Policy and the label say it), "Profile →" before Settings → Support and the
support page's address (App Store Connect's Support URL gives it), "(gear, top right)",
and "that" before "accepting agrees": it is 3,982 characters
with REVIEW-CODE as written, so it fits with a code of up to 29 characters. The review code
`10_reviewer_account.sql` draws (`random_invite_slug()`, 0012) is 12 characters, so the
notes as pasted are 3,983; a code renamed in the app can be up to 64, so check its length
if it was (the 1.1 text, 3,926 characters, is this file as it was at `08077c1`; the 1.2
text, 3,949 characters, is release 1.2's APP_STORE_LAUNCH.md at `2409cfa`; the 1.3 text,
3,988 characters, is release 1.3's at `09ee041`). Measured as `tests/docs-1-2.test.ts` measures it: the quoted
paragraphs, each paragraph's lines joined by one space, paragraphs joined by a blank line.
Share your year can be reached only in December and January, so attach a screen recording
of it (Profile → Movie → Your 2026 in film → last card → Share your year → Share all, to the
share sheet) under App Review Information → Attachment: if review falls after 31 January,
App Review cannot reach it (Guidelines 2.1 and 2.3.1(a)).
(the sentences about Delete my account and
the invitation's agreement line are true of a build made from a branch
that has `r13-door` merged in; "Before you build" in section 2 says how
to check)

> VINTAGE is a private club for photographs, joined by a member's
> invitation or by an application a person approves. The account above
> is a member: on the first screen tap "Sign in".
>
> Home shows the photographs of the accounts you follow.
> The accounts the review account follows are the club's own house
> accounts: they are not people, they cannot sign in, only accounts that
> follow them see them, and they show photographs from Wikimedia Commons
> that are public domain, CC0 or marked "no restrictions". They also
> follow, like and comment on one another's photographs: those likes and
> comments were made by script when the accounts were made, not written
> by people. The Post tab shows your newest
> photographs; tap one, then POST (it asks for photo access only when
> you tap “Continue”). Profile shows your
> photographs by date, as a Timeline, as Eras, on a Map, by Places and as a Movie;
> the review account has three of its own, from Wikimedia Commons too.
>
> Safety (Guideline 1.2). Filtering: only people let in can post,
> comment or message, by a member's invitation (each for one person,
> and tied to the member who sent it) or by an application a person
> approves; members
> accept the Terms of Use (no tolerance for objectionable content or
> abuse) when they apply or accept an invitation. VINTAGE is for people
> aged 18 and over: the Terms say so, the age rating is 18+, and both
> ways in have an “I am 18 or over” box, a self-declaration that checks
> nothing. A photograph a member reports
> leaves that member's Home, Search and grids at once, for good. Reports
> go to an in-app queue, where admins remove content and warn or suspend
> members; every report is read by a person and acted on within 24
> hours. Every photograph and profile has a "…" menu with Report; to
> report a comment, press and hold it. A message thread's "…" menu shows
> the other member's profile and lets you report or block them. A
> profile's "…" menu also has Block member, which hides each member's
> content from the other and files a report about the blocked member in
> the admins' queue; Settings → Blocked members unblocks. Support:
> Settings → Support. Anyone, member or not, can ask
> for a removal at https://vintagesocial.app/takedown, and a person
> reads it.
>
> Account deletion: Profile → Settings → Delete
> account, then two confirmations; the account and everything it posted
> are removed. Try it on a second account (below). An applicant
> not yet let in is deleted from
> the waiting screen: Delete my account, then two confirmations.
>
> To test joining: Settings → Sign out → "I have an invitation" → enter
> REVIEW-CODE (kept open for review), a name, a new username, any new email and a password →
> tick “I am 18 or over” → "Accept the invitation" (the line beneath
> says accepting agrees to the Terms of Use and Privacy Policy).
> That account is approved at once; it and the review
> account follow each other. Paste beside Invitation reads the clipboard
> only when tapped. "Apply for membership" is the other path (it too
> asks for 18 or over): the application waits for a person.
>
> Permissions: photo library (the Post tab, the Memory Room, and On this
> day reminders if turned on in Settings, worked out on the phone),
> camera (taking a photograph), location while using the app (only on
> tapping “Use my current location” under Where, after POST; optional),
> notifications (asked only when you tap a button or switch that needs
> them, such as Continue on a card or Tell me when I’m in; optional). The
> add-to-Photos prompt appears only on Save Image(s) or Save Video for a
> photograph you posted (paper plane → Share outside VINTAGE → Share the
> print or film) or your year (Profile → Movie → Your 2026 in film → last
> card → Share your year; December and January only, with three posts
> that year, as the review account has).
> Location is never used in the background or kept; only the chosen
> place is saved with the post (hence Precise Location on the label).
> No purchases, subscriptions, advertising or tracking. iPhone
> only, portrait.
---

## 5. Screenshots

App Store Connect needs one set for the largest iPhone display (6.9-inch:
1320 × 2868 or 1290 × 2796, portrait); smaller iPhones are scaled from it.
Take them on your own account, on the real screen, nothing staged. One
short headline above each, nothing else drawn on them.

| # | Screen | Headline |
| --- | --- | --- |
| 1 | Home, two photographs with date stamps and place · date lines | `Your best photos aren't new.` |
| 2 | The Memory Room, a photograph on the page with its signature line | `Rediscover what you already have.` |
| 3 | Your profile, Timeline, three or four entries | `A life in pictures.` |
| 4 | Your profile, Map | `Everywhere you've been.` |
| 5 | A photograph opened, with two or three comments and a tag | `Friends, quietly.` |
| 6 | The editor, a photograph with the filter tray | `Give it the look of film.` |
| 7 | Share outside → the print, in Dark (black) | `Share a print.` |
| 8 | Invitations: the card and Send an invitation (no number is shown, from 1.3) | `Membership by invitation.` |

If you want six, drop 6 and 8. For 1.3, retake 8 on the 1.3 TestFlight
build and replace the old one: build 64's Invitations shows how many
are left, and 1.3's shows no number.

---

## 6. On your iPhone, on the final TestFlight build (45 minutes)

Have a second account (or a second phone) for steps 9–13, 16 and 18.

**First open**
1. Delete the app, install from TestFlight, open. The landing page shows
   the V and three ways in, and Privacy · Terms at the foot. No flash of
   the wrong colour, in Light and in Dark.
2. Privacy, then Terms: both open, dated December 15, 2026, and come back.

**Joining**
3. Apply for membership with a throwaway email (from 1.2, tick "I am 18
   or over." too). It lands on Application received. Check status says
   it is still waiting. Sign out.
4. On your own phone: Profile → shield → Applications → Approve (this
   gives the throwaway account a permanent membership number). On the
   applicant: within 30 seconds (or on Check status) it goes in.

   Then sign out, apply once more with a second throwaway email, and on
   Application received tap **Delete my account**. "Delete your account?"
   → Delete account → "Are you sure?" → first tap **Keep my account**: you
   stay on Application received. Tap Delete my account again and answer
   Delete account, then Yes, delete my account → back at the landing page. Signing in with that email now fails
   (Guideline 5.1.1(v)). Nothing is approved, so no number is spent.
5. Sign out. I have an invitation: the card opens with "A member has put
   your name forward", never with "That invitation isn’t open"
   (this is the screen the review notes send Apple to). Type an
   invitation: once you stop typing, it names who sent it. Then a new
   email (and, from 1.2, tick "I am 18 or over."). Under
   Accept the invitation the screen says "By accepting you agree to the
   Terms of Use and Privacy Policy"; tap Terms of Use, it opens, come back
   (Guideline 1.2) → Accept the invitation. Straight into Home, with the
   next member number (from 0044, following the inviter and followed
   back, unless the inviter's account is private: check 31). This spends one of the inviter's invitations and a
   permanent membership number, which is never reissued, whichever
   invitation you use. Delete this account afterwards in step 20 if you
   like; its number stays spent.

**Every day**
6. Sign in with your own account. Home scrolls and pulls to refresh;
   photographs come in sharp; nothing stutters.
7. Post tab → Continue → allow access (if VINTAGE was allowed before, the
   roll is already there and iOS does not ask). The page is "Recent ·
   Memory Room" at the top, the newest photograph large with its date
   stamp, LIBRARY and POST → under it (no VIDEO: from 1.4 videos are in
   LIBRARY and the roll), the roll under that, its clips among the
   photographs, each with its length in the corner. Tap a
   photograph, then POST → editor (the stamp is on) → Share to VINTAGE;
   it appears at the top of Home. Back on the Post tab, the frame shows
   the newest photograph not yet posted, not the one just posted. Then
   tap Memory Room → Enter (its first-visit page; access was already
   given on the Post tab, so it does not ask again; on a phone where the
   room is opened first, the page says Continue and iOS asks there); turn
   a few pages; open CONTENTS (On this day and Set aside are there); POST
   one → editor → Share to VINTAGE. Back (chevron or left edge): the Post
   tab is on Recent. Slide Recent slowly to the left past half: the room
   opens again. A slow slide let go short of half, a quick short flick
   (a thumb's width), a scroll of the roll or a diagonal drag does not:
   the page stays, or slides back to Recent.
8. Post a photograph from Library, and a short film twice: once by
   tapping a clip in the roll (its length in the corner) and then POST →,
   once picked from Library. The editor opens each as a video. Back on
   the Post tab after the roll's clip has posted, the frame moves on to
   the newest not yet posted, as it does after a photograph (until the
   app is quit: a clip is remembered in memory only). A clip over a
   minute, from either, says "Too long" with Cancel and Trim: Cancel
   opens nothing; Trim opens the iPhone's trimmer on your videos, and the
   clip chosen there again and cut to the minute opens in the editor.
   With "Too long" up for a clip of the roll, go to Photos and back, then
   tap Trim: the trimmer still opens, and its clip still reaches the
   editor (so too if you leave for a moment while the trimmer is open).
   A slow-motion clip whose slowed playback runs past a minute is
   refused with "Too long" from the roll, whatever length its corner
   shows, and Trim cuts it to the minute. A long clip kept only in
   iCloud, picked from Library, may wait while it comes down before
   "Too long" is said: that wait is the download, not a fault.
   Trim a long clip in Photos instead, come back and tap it in the roll:
   it opens (the roll's corner may still show the old length). Pick a
   clip kept only in iCloud (Settings → Photos → Optimize iPhone Storage)
   from Library, and a slow-motion clip from Library and from the roll:
   each opens, and the slow-motion one plays slowed as in Photos (this
   needs a native build with this round's image-picker patch). If the
   roll's slow-motion clip will not open, it says "Try again in a moment,
   or choose it in Library", not iCloud, and Library then opens it. Both
   play and show when opened.
9. From the second account: like and comment on it. Activity shows both;
   a notification arrives if allowed. Under it, your own account reads
   "1 like" (before, "No likes yet"), and a tap lists the second account;
   the second account sees its heart filled and no count at all (a build
   from round 26 on).
10. Send it to the second account (paper plane → a member). Reply from
    the thread.
11. On your own account, on that photograph: Paper plane → Share outside
    VINTAGE → Share the print → **Save Image**. iOS asks once, with "When
    you choose Save Image or Save Video in the share sheet, VINTAGE adds
    that print to your library…" (from 1.4, "When you choose Save Image,
    Save Images or Save Video in the share sheet, VINTAGE adds the prints
    or film you are sharing to your library…"). Allow; it is in Photos. Copy the link
    instead and open it in Safari: the page and the photograph show.
12. Profile → Posted, Taken, Timeline, Eras, Map, Places all open (from
    1.4: Posted, Timeline, Eras, Map, Places, Movie; check 46). On a
    day you posted from in an earlier year, ON THIS DAY stands above them
    ("1 year ago today…"); a tap opens On this day (a build from round 27
    on; on other days the line is not there).
13. Settings → Appearance → Dark: the page is black, type white. Back to
    Automatic.

**Safety**
14. On the second account's profile: … → Block member. Their photographs
    leave Home and Search. Settings → Blocked members → Unblock.
15. On any photograph: … → Report → a reason → sent. Press and hold a
    comment → Report comment. Both appear in Profile → shield → Reports.
    In the thread with the second account (step 10), "…" at the top has
    View profile, Report member and Block member.
16. Private accounts (once 0038 is applied, step 4): on the second account,
    Settings → Private account on. From your own account, open its profile
    (if you already follow it, unfollow first: a follow made before stays a
    follow) → Follow: the button reads Requested, and its photographs stay
    hidden. On the second account: Activity says you asked to follow;
    Settings → 1 request waiting → Accept. The request leaves Activity, and
    your account now sees its photographs. Then Private account off again.
17. Settings shows **Support** with your address (step 1). Tap it: Mail
    opens addressed to you.

**Addresses and text size**
18. On the second account (not an admin), type `vintage://admin/members`
    into Safari's address bar and open it in VINTAGE: it goes to Home,
    with no Suspend or Warn buttons. Then `vintage://no-such-page`: Home
    again, never a page titled "Unmatched Route" or a list of routes.
19. Settings (the phone's) → Accessibility → Display & Text Size → Larger
    Text → turn on Larger Accessibility Sizes and drag the slider all the
    way. Sign out: the landing scrolls to Sign in and Privacy · Terms.
    Apply with a throwaway email: Application received scrolls to Sign
    out and Delete my account (delete it there). Set the text size back.

**Leaving**
20. On the throwaway account: Settings → Delete account → two
    confirmations → back at the landing page. Signing in with that email
    now fails.

**Where (1.1 only)**
21. Install 1.1 fresh. Launch, browse, open a photograph to post and open
    Where: iOS asks for nothing. The sheet says once that Where can now
    suggest places, found with Apple Maps; "The Privacy Policy says more"
    opens the policy. On a photograph that records where it was taken,
    "Where this was taken" appears only after OK. Open Where again: the
    note is gone.
22. Post tab: a photograph taken somewhere with location on → POST. Under
    Where the hint says it records where it was taken. Open Where: under
    "Where this was taken", named places near it, the town last, none
    chosen. Choose a restaurant and share: the post shows its name, and
    on Profile → Map the pin is at the restaurant. Do the same from the
    Memory Room, On this day and That night; afterwards the On this day
    and That night photographs are not marked posted in the Memory Room.
23. Tap “Use my current location”: iOS asks, with "VINTAGE uses your
    location only when you tap…". Allow While Using: "Near you" lists
    places, the town last. Don't Allow: the note says location is off,
    and Settings opens VINTAGE's page. With Precise Location off, the town
    alone, with the approximate note. With Location Services off for the
    phone, its own note. Typing works in every case.
24. Settings → VINTAGE → Location offers Never, Ask Next Time and While
    Using, never Always. After Where is closed, the location arrow leaves
    the status bar and does not come back while browsing.
25. A screenshot, a camera photograph and a clip: no hint and no "Where
    this was taken"; “Use my current location” and typing work. LIBRARY
    with the picker's Options → Location on, then off: suggestions, then
    none. In Airplane mode on a geotagged photograph: "Places couldn’t be
    found just now" within a few seconds, and typed words still save.
26. Typing as before: "bar pi" offers Bar Pitti; the words row and Remove
    the place work. Type "Pari", tap Done without choosing, and open
    Where again: "Pari" is still there. Choose a suggestion, open Where
    again (the field is empty) and press Return: the place keeps its
    address under its name. After the Where row's X, Where opens with an
    empty field. With VoiceOver on, “Use my current location” says it is
    finding, then what it found. Download a posted photograph
    and clip and look in Preview's Inspector: no location.

**Release 1.2 (on the 1.3 build too, since 1.2 is not released on its own; after step 4's "Release 1.2")**
27. Both doors ask for 18 or over. Apply for membership, and I have an
    invitation, each have the box "I am 18 or over." above their last
    button; left unticked, tapping the button shows "Please confirm you
    are 18 or over." under the box, and no account is made. In the
    waiting room, taking up an invitation first asks "Before you join"
    (Cancel, or I am 18 or over).
28. Paste. Copy an invitation link in Notes, then in VINTAGE → I have an
    invitation: while Invitation is empty, a Paste button sits under it.
    On iOS 16 and later a tap fills the field with no "Allow Paste"
    question from iOS, and the card names who sent it. Copy ordinary
    words instead: "That isn’t an invitation link or code."
29. `/i/<code>` opens the app (once `APPLE_TEAM_ID` is set, section 1,
    "The web"). With 1.2 installed and signed out, tap an invitation link
    in Messages or Notes: VINTAGE opens on the invitation card with the
    code in it, not Safari. Signed in as a member, with a photograph open,
    the same tap opens VINTAGE on that photograph, with no card and
    nothing closed. The same link opened in Safari shows the page, with Copy
    invitation; once `VINTAGE_INSTALL_URL` is set (step 10) it also has
    Get started, and says to paste it into Invitation. Until then it says
    VINTAGE is in private testing.
30. The waiting room's Tell me when I’m in. Apply with a throwaway email
    on a phone where VINTAGE has never asked about notifications: under
    Check status, Tell me when I’m in. Tap it: iOS asks at once. Allow:
    "We’ll send one notice when a member lets you in." Approve it from
    your own phone: the notice arrives.
31. The pair. Join with your own invitation on a throwaway account: you
    and it follow each other, its welcome ends "You and <your username>
    follow each other.", and your Activity says "<its username> joined
    VINTAGE on your invitation. You follow each other now.", which opens
    its page. Then turn on Private account on the second account, and
    join with its invitation on another throwaway account: the second
    phone gets one notice, "… joined VINTAGE on your invitation and
    asked to follow you.", which opens Requests, and no second one for
    the request.
32. Notifications. Install 1.2 fresh and sign in: iOS asks nothing on
    entry. An account let in before the Privacy Policy's date first finds
    a PRIVACY POLICY card on Home, "What is new.", with Read it and
    Close. Once that is put away, and once the account has posted (at
    once, for one that already has), Home shows a NOTICES card, "Hear when
    someone likes it.", with one button, Continue, and no other way out;
    Continue → iOS asks. On a phone not yet asked, Settings has Turn on
    notifications, which asks the same way.
33. On this day from this iPhone, in Settings: off by default. Turn it
    on (notifications allowed, full access to the library): on the next
    day in the coming two weeks with at least 3 photographs on the phone
    from that date in earlier years, a notice "On this day" arrives at
    10:00 saying how many and from which years, with no photograph; a tap
    opens the Memory Room on On this day. (From 1.4, when at least two of
    one year's photographs of that day, and more than half of those that
    record a place, were taken in a country other than the one the phone's region
    is set to, it says where instead: "7 years ago today, you were in
    Japan. 14 photographs from this day." One photograph from abroad, on
    a day whose others record no place, names nothing, and the notice
    says the count and the years as before; so does one photograph from
    Japan in 2019 and another from Japan in 2021, since the two must be
    from the same year.) (A day one of your posted
    photographs was taken on is left to the server's own memory, at 15:00
    UTC, while Settings' On this day notifications are on. To see a
    reminder name the place you chose for one of your own posts, in your
    words, turn those notifications off first: then that day is this
    phone's, and the post's place is named before any country.) With limited
    access the switch stays on and says "Needs full access to your photo
    library." On a phone VINTAGE has never asked for the library (a fresh
    install that has not opened the Memory Room or the Post tab), it says
    "Open the Memory Room to allow access to your photographs." instead,
    and the link opens the Memory Room, whose Continue asks. Sign
    out: the reminders set are gone, and none arrives.
34. House accounts. The throwaway accounts from 31 find none in
    Explore, Search or Home. The review account (`app_review`) still has
    all 53 in Home. If it follows fewer (`15_house_reach_check.sql` row
    11 reads 50, say), sign in as `app_review` and follow, in the app,
    the missing ones that are not private, as row 11 says. Do not tap
    Follow on a private one: no house account can accept the request.
    Stop and ask instead, as the file's header says. Then delete the
    throwaway accounts (as in step 20).
35. Growth. On your own account (an admin): Profile → shield → Growth
    opens. Counts under five read "fewer than 5", and activation "Starts
    on release day." until step 4's "Release 1.2" item 9 has run.
36. Removal requests. In Safari, `https://vintagesocial.app/takedown`:
    an intimate-image request naming a share link to one of your own
    photographs, from your own email. The admins' phones are told "A
    report is waiting." On build 64 the Reports card reads "removal",
    prints the details, and offers View and Remove content (the link
    matched) and Dismiss. From 1.2 it is "REMOVAL REQUEST · R-…", with the
    time left counting down ("Remove by … · 47 hours left"), in the Due
    section at the top of Reports. Remove the photograph: you are told it
    was removed, never who asked. Then Mark handled.
37. Share outside is the photographer's alone. On the second account,
    open your photograph from step 8 → paper plane: the sheet lists the
    members to send it to, with no Share outside VINTAGE row and nothing
    in its place. On your own account (an admin), the same on a
    photograph someone else posted. Your own photograph still has the
    row (step 11).

**Release 1.3 (1.3 only, after step 4's "Release 1.3")**
38. The door. Apply for membership: the field after City reads "Who do
    you know inside?", with "Their usernames, if you know them." under
    it. Under "By applying you agree to the Terms of Use and Privacy
    Policy." are the house rules: HOUSE RULES, then "I. What’s posted
    here stays here.", "II. Invite people you know. Never post your
    link." and "III. Only your own photographs leave, as prints." I have
    an invitation: the same three under "By accepting you agree to the
    Terms of Use and Privacy Policy.", above "Members only · Est. 2026".
    None of the three is a link; the two documents still are.
39. Settings → House rules, just above Privacy Policy: the three rules,
    each with a line on what it means, and Read the Terms of Use, which
    opens the Terms; their "House rules" section has the same three.
40. Invitations, while you have some left, reads "Each invitation lets
    one person in. Make one for someone you know, and send it to them.
    One nobody uses lapses after 30 days.", and shows no number. Send an
    invitation, then put the share sheet away: nothing is under Not used
    yet. Send one to yourself in Notes: it is under Not used yet, with the
    day it was made and the day it lapses. Join with it on a throwaway
    account: it leaves Not used yet, and the account is under Joined with
    your invitation. Its link, opened signed out on a second phone or
    after signing out: the card says "That invitation isn’t open. Check
    it against what you were sent: each invitation lets in one person,
    and the member who sent it may have cancelled it." Entered from a
    waiting applicant's screen it says "That invitation has been used.
    Each one lets in one person: ask the member who sent it for
    another." Make one more and Cancel it ("Cancel this invitation?"):
    its link's page says "This invitation is no longer open."
41. Not yet. Apply with a throwaway email, and Waitlist it from your own
    phone: the applicant's screen reads "Not yet" and "VINTAGE opens one
    circle at a time, and yours isn’t open yet.", with Already know a
    member?, Check status and Tell me when I’m in, as before. Apply with
    a second throwaway email and Reject it: Reject first asks "Reject
    this application?", and the applicant's screen still reads "Not this
    time".
42. Applications. Apply with a third throwaway email, writing your own
    username under "Who do you know inside?": its card says "says they
    know" with what you wrote, and "Known to @<your username>", and it
    stays where it was in the list. A pending application shows how long
    it has waited ("Came today", then "Waiting N days").
43. Admin → Launch: Circles, which says founding is open, then Out of
    invitations, Applications and New members. Approve the third
    throwaway account, join with its invitation on a fourth, and set the
    third's invitations to 1 in Admin → Members: it is not under Out of
    invitations, which leaves out anyone whose invitations an admin took
    down. Set them to 0, then to 1 again: now it is, "1 of 1 taken up".
    Give 50 more: its Activity says "The admins have given you 50 more
    invitations." Then delete the throwaway accounts (as in step 20).
44. An account let in before the Privacy Policy's date finds the
    PRIVACY POLICY card on Home again, "What is new.". 1.2 is not
    released on its own, so it starts with 1.2's news, "VINTAGE now
    notes the date you open the app", then 1.3's: circles, a new
    member's first week, invitations for one person, notices of new
    photographs once an hour, the record of an account the admins
    delete, the email that resets a password, and the house rules. An
    account let in after December 14, 2026 (1.2's old date) and before
    the policy's date reads all of it too. Read it opens the policy.
45. A forgotten password (after step 4's "Release 1.3" item 2). Sign
    out, then Sign in → "Forgot your password?" (under Password) → "A
    new password": your own address → Send the link: "If an account uses
    that email, a link to choose a new password is on its way. It works
    once, within the hour." In Mail on this iPhone, tap Choose a new
    password: VINTAGE opens on "Choose a new password". Type a new one
    twice and Save it: "Your password is changed", and you are in. Tap
    the same link again and Save another: "That link has expired or has
    already been used. Ask for a new one: Sign in, then Forgot your
    password?" Sign in with the new password.

**Release 1.4 (1.4 only)**
46. Profile: the views read Posted · Timeline · Eras · Map · Places ·
    Movie, and Taken is gone. Eras → a print still opens the gallery in
    the order the photographs were taken. Search: on Explore there is no
    arrow at the top left, only "Search"; tap the field, or type a name,
    and the chevron appears; tap it: the field empties, the keyboard
    goes down, Explore is back and the chevron with it is gone.
47. Movie, on your own profile: the cover, your newest photograph with
    one word written on it in white at its foot on the left,
    "Documentary", in plain type (no italic, no capitals), and a small
    play mark at the right (post a film last and it still has the one
    play mark, not a second small one); no grey bar or shade behind the
    word, which still reads on a light photograph; nothing under the
    photograph but, in December and January, "Your 2026 in film" (check
    54). Then your eras oldest first, as strips of film: each name in the
    serif, under it the months and the count in typewriter capitals
    ("JUN 2019 · 3 SCENES"), a thin rule over each, the photographs
    between two rows of sprocket holes, the ones posted this week edged
    in amber; photographs in no era under their year's own heading,
    marked "INTERLUDE". No name but "Documentary" anywhere, no line of
    years and counts under the cover, no "Re-cut with every post".
48. Tap the cover: 3, 2, 1, "VINTAGE presents", your name and
    "Documentary, " and the years in italic, "Chapter 1" (or
    "Interlude" and the year alone, when your oldest photographs are in
    no era), then each photograph moving slowly, its place and date
    above in spaced typewriter capitals ("LISBON · JUNE 2019") and its
    caption below in italic, the photograph as you posted it (its
    filter, and the amber stamp only where the post has one), the story
    bars across the top, one a chapter, filling as it plays, on a clean
    dark screen: no grain or haze over anything; the time and the
    battery still show at the top. Tap
    the right side: the next; the left: back; the middle: "Paused",
    again to go on; hold: it waits while you hold. Swipe down closes; so
    does the ×. At the end, "To be continued." and Watch again. No sound
    at any point. Play again and, on the last photograph, tap the right
    side quickly; then tap Watch again: the countdown runs at once, with
    no tap to start it. Close it, from the middle of the film and from
    the end: the profile is as it was, the tab bar at the foot of the
    screen, with no band of empty page above or below it; scroll Movie to
    its end: the last row sits just above the tab bar. Do the same with
    Year in Film (check 54).
49. A film in the movie plays without sound, and the movie moves on
    after a few seconds. In Airplane Mode its first frame shows and the
    movie still moves on.
50. Post a photograph taken in the same place and the same year as one
    of your eras (with its place and the date it was taken, as the
    era's own photographs have): on Movie it is in that chapter's row,
    and the count is one more. A photograph with no date taken, or the
    only one of its place and year, is under that year's own heading
    instead. Delete it: it is gone from the strip and the movie.
51. From the second account's profile → Movie: only its own photographs,
    not the ones it was tagged in. Report one: it leaves Movie at once.
    Block the account: its Movie is gone with the rest. A private account
    you don't follow shows no Movie.
52. Reduce Motion on: Play: no pan or zoom, the scenes fade in, the
    countdown has no sweeping hand.
53. VoiceOver on: Play. The movie does not move on by itself; swipe up
    and down to go scene to scene, each read as "Scene 3 of 12.
    Photograph, …"; the × reads "Close the movie". Then VoiceOver off,
    and Settings → Accessibility → Display & Text Size → Larger Text at
    the largest: in the movie a scene's place and caption stay on the
    screen, clear of the bars and the × (the photograph gets smaller),
    and the cards between scenes fit, a long title set smaller. In Year
    in Film the words read whole: where they run long, drag them to
    scroll; a tap on them still goes on (right) or back (left).
54. In December or January, with three or more posts in that year:
    Movie → "Your 2026 in film" (one plain line under the cover, with a
    chevron; in January it names the year just ended). Up to five cards;
    tap right and left; the last closes. Check the counts against your
    own posts in the year the banner names, photographs and films
    counted apart.
55. Settings → Appearance → Dark: Movie is in the black print (the
    year's line and the chapters white and grey on black, the sprocket
    holes white); the word Documentary is white on the photograph in
    either print; the player is the same dark room either way.
56. On an account with hundreds of photographs, Play and tap through 30
    scenes quickly: each photograph is there at once or within a moment,
    and nothing stutters.
57. Share your year, in December or January, with three or more posts in
    the year the banner names: Movie → "Your 2026 in film", tap
    to the last card: under the card, a bordered "SHARE YOUR YEAR". Tap
    it: the cards close, and "Share your year" opens over the profile.
    The member page of the second account has no such button.
58. The preview: the pictures about two thirds of the screen wide, "1 of
    7" under them; the title says the year, "in film." and your
    @username with MEMBER (your number only if Settings shows it). With
    Places off, no place on any picture or print label, the oldest says
    only its month and year, and a chapter named after a place shows its
    months. Turn Places on: a Places picture, and the places on the
    prints; off again, gone. On "1 of 7", pull the pictures far to the
    right, past the first, and let go: it springs back to "1 of 7", the
    pictures still there (never a spinner). The same past the last.
59. Leave out on a picture: it dims and says "Left out", and Share all
    counts one fewer; Put back. Change on the count's picture: a grid of
    that year's own photographs, photographs before films; pick one.
    Paper Light and Dark; Date stamps off takes every amber stamp away,
    on shows it only where the post has one.
60. Share all: the button says "Printing 1 of 7…" and on, then the share
    sheet. While it prints, Paper, Places, Date stamps, Leave out and
    Change are dimmed and do nothing, and a swipe down does not close the
    screen; once the sheet has gone, all of them work again and a swipe
    down closes it. Save 7 Images: iOS asks once to add to Photos, with
    "When you choose Save Image, Save Images or Save Video in the share
    sheet…"; Allow. In Photos: the pictures in order, none blank, each
    1080 × 1920 (Info), with no place in their details. Do it on a 3× and
    a 2× phone.
61. Share this one → Instagram, then Share all → Instagram: write down
    what Instagram offers each time (Story, Feed, or only the first
    picture); the line under the buttons is settled from it. Cancel
    inside Instagram: you come back, and Share works again at once.
62. VoiceOver on: on the last card, "Share your year, button", reachable
    by swiping; on the screen each picture reads "Picture 3 of 7. …", and
    swiping up or down offers Leave out and Change. Then Larger Text at
    the largest: the screen's words grow, the pictures stay as they are.
63. Time Share all for the most pictures your year makes, on the oldest
    phone to hand: note the seconds here.
64. A comment's notice (after step 4's "Release 1.4"). With this iPhone
    locked, from the second account comment "cool" on one of your
    photographs: the notice has the app's name over it and no username
    as a title, and reads "… commented “cool”", the second account's
    username first, the words in curly quotes, no full stop. Activity:
    the row reads the same. Comment again, several lines and more than a
    hundred characters: the notice and the row show it on one line, cut
    with "…" inside the quotes. Then Japan's flag fifty-five times and
    nothing else: the notice ends on whole flags, never a boxed letter,
    before the "…". Settings → Notifications → Comments off, comment
    again: no notice (the row still comes); on again. On your admin account, press and hold the second account's
    comment → Remove comment (admin), then pull Activity down: its row
    says "… commented on your photograph." and no longer quotes it.

---

## 7. The house accounts: what was decided on 8 November

**What they are.** 150 accounts (53 since 8 November) made by script
(`supabase/production/08_house_accounts.sql`), under invented names,
showing photographs taken by other photographers. Nothing in the app
labels them, and none of them can sign in. The script gave them 908
photographs: 679 Unsplash photographs (fetched through Lorem Picsum) and
229 from Wikimedia Commons. It also made them follow, like and comment on
one another's photographs, the comments from a fixed list ("Where is
this?", "My favourite of yours.").

**What was decided.** Of the three ways forward this section set out
(keep them as they were; keep only the 229 public-domain, CC0 and "no
restrictions" photographs and remove the 679 Unsplash ones; remove the
house accounts altogether), you took the second, on 8 November. The
reason was the Unsplash Licence: it lets anyone use the photographs free,
commercially and without credit, but it also says it does not include the
right to compile photos from Unsplash to replicate a similar or competing
service, and a photo club whose Home was mostly Unsplash photographs,
posted by invented accounts, was close to what that sentence describes.
(That summary of the licence was from knowledge, not from reading the
page.)

**What was done on production**
(`supabase/production/13_remove_unsplash_house_photos.sql`, run in the SQL
Editor on 8 November, and read back afterwards):

- The 679 Unsplash photographs are removed, and with them 8,346 likes
  (3 of them by members), 3,131 comments (none by members) and 11,478
  activity rows.
- The 112 house profile pictures that were Unsplash photographs are
  cleared. The other 38 house profile pictures stay.
- The review account follows the 49 house accounts with photographs that
  it did not follow before. It followed 61 accounts then, all of them
  house accounts, and its Home showed all 229 house photographs (96
  before).
- A copy of everything removed is in the schema `removed_20261108`, which
  the app cannot reach. `supabase/production/13_restore_unsplash_house_photos.sql`
  puts all of it back exactly, and exists only for that; but since the
  removal below it cannot run on its own: 590 of the 679 photographs
  belonged to the 97 accounts removed next, so it stops at the first of
  them and changes nothing (tried on a local copy). Once you are sure you
  will not want them back, run `drop schema removed_20261108 cascade;` in
  the SQL Editor; after that nothing can be put back.

**And the 97 house accounts left with no photographs**, which you asked to
have removed the same day
(`supabase/production/14_remove_empty_house_accounts.sql`, run in the SQL
Editor on 8 November, and read back afterwards):

- The 97 accounts are removed, and with them 1,607 follows (1,575 between
  house accounts, 8 by the review account and 24 by your own account),
  1,796 likes and 682 comments (all by those accounts, on house
  photographs; none on a member's), 4,086 activity rows (none addressed to
  a member) and 1 moderation record (your suspension of the one house
  account that was suspended).
- 2 conversations went with them: yours with two of those accounts, from
  4 and 6 September. Their messages were **not** copied; the copy has the
  two conversation rows only.
- 53 house accounts are left, all approved, each with photographs. The
  review account follows all 53, and its Home still shows all 229.
- A copy of the rest is in `removed_20261108` too (the tables named
  `accounts_*`). There is no restore script for this one, and none has
  been tested. `drop schema removed_20261108 cascade;` drops this copy
  with the other.

**Production now** (read on 8 November). 470 posts: 229 from house
accounts and 241 from members. The 229 are public domain (143), CC0 (70)
or marked "no restrictions" (16), all from Wikimedia Commons, and carry no
condition like the Unsplash one. There are 203 follows, 999 likes and
369 comments, all between house accounts and made by script; the 229
photographs in the review account's Home carry all 999 of those
likes and all 369 of those comments. Before the removal (read on 5
and 6 November) there were 1,139 posts (908 from house accounts), 11,138 likes and 4,182 comments
between house accounts, and the review account followed 12 house
accounts, whose 96 photographs carried 1,183 of those likes and 450 of
those comments.

**What the Terms and the review notes say.** The Terms say plainly that
some accounts are the club's own house accounts, show public-domain and
licensed photographs, follow, like and comment on one another's
photographs by script, and are not members. The review notes say the
same, and name the photographs more closely: from Wikimedia Commons, and
public domain, CC0 or marked "no restrictions". Both are true of
production after the removal. The Content Rights answer (step 9) does not
say the photographs are yours.

**What is still yours to decide** (a lawyer's view is worth having):

- **The scripted likes and comments.** The 999 likes and 369 comments
  between house accounts on the 229 photographs still exist, and the
  Terms and the review notes still disclose them. To keep the photographs
  but remove the scripted likes and comments (those made by a house
  account on another house account's photograph), ask Claude for a
  reviewed SQL file; the like and comment counts recount themselves.
- **Removing the house accounts altogether** is still possible: the
  one-line rollback is in `supabase/production/README.md` under "House
  accounts". First have the review account follow two or three real
  members, or its Home is empty, and take the house-accounts sentences
  out of the review notes and the Terms (ask Claude; the Terms change is
  one paragraph in `src/legal/documents.ts`, then `npm run build:legal`).
  Drop `removed_20261108` as well: once the house accounts are gone, what
  it holds cannot be put back.

---

## 8. Known and accepted for 1.0

- The review account has no membership number (it was made by script, not
  approved through the sequence), so its profile shows no MEMBER line.
  Giving it one would spend a number in the permanent sequence.
- Invitation links open the web page, which opens the app with
  `vintage://` when it is installed. From 1.2, once `APPLE_TEAM_ID` is
  set on Vercel, `/i/<code>` opens the app directly (universal links),
  and the web page stays for anyone without it.
- `.env.staging` is committed with the **staging** project's publishable
  key, by design. No production value is in the repository.
- Media and thumbnail storage is public-by-address (long random paths), as
  it has always been; the share page adds no exposure. From 0047 and push
  version 5, a photograph the admins remove has its files moved to a
  private bucket (`held`) that no member can reach; they are kept 90 days,
  or a year when held for the law, then deleted by a daily job
  (`SAFETY_OPERATIONS.md`, section 5).
- Anonymous reads of `posts` and `profiles` error instead of returning
  nothing; nothing anonymous reads them, and no row is exposed.
- The two Always location purpose sentences stay in the app although it
  asks only while in use: the linked location code is checked by Apple at
  upload for a sentence for each. They carry the same sentence as While
  Using, and background location stays off (isIosBackgroundLocationEnabled
  false; no location in UIBackgroundModes).
- There is no automatic content filter. The review notes say how content
  is filtered: by admission (invitation or an application a person
  reads), then by people (reports, admin removal, blocking). A photograph a
  member reports leaves their own screens the moment the report is sent;
  it stays out of everything they read afterwards only once migration
  0033 is applied (step 4). Until then it comes back the next time those
  screens are read, until an admin acts.
- A report outlives the member who filed it only once migration 0031 is
  applied (step 4); until then, deleting an account deletes the reports
  that member filed, even one still open. The Privacy Policy already says
  they are kept without the account attached (a test holds the policy to
  the migrations), so apply 0031 with the rest before you submit.
