# Invitations

From release 1.3 each invitation is for one person (migration 0053, the
owner's decision B). A member makes an invitation for someone they know
and sends it to them; it lets one person in, and is spent when they join,
so an invitation that travels further than meant lets in one person, not
fifty. Each invitation is for someone you know, sent to them: the house rules (from 1.3, in Settings and the Terms of Use) say "Invite people you know. Never post your link."

An invitation is a link whose ending is its code, twelve letters and
digits in three fours:

```
https://vintagesocial.app/i/k7mq-x2pd-9hrt
```

Before 1.3 each member had one durable link (`/i/chai`), shared with
whoever they chose and spent only when someone joined through it. Those
links keep working for a while, within the member's invitations, and builds
1.1 and 1.2 still make and show them: see "The shared links, from before
1.3" below.

## Where a link goes

The links are on `vintagesocial.app`, the club's own domain, served by
Vercel. A one-person invitation's link and an old shared link go the same
way: a code is read wherever a link's ending is (the web page, the app's
link routes, Paste and the Invitation field, on every build), so nothing
on this path changed for 1.3. A tap opens one of two things.

- **The app, when it is installed (1.2 and later).** This is a universal
  link: `app.json` asks for `applinks:vintagesocial.app` in
  `ios.associatedDomains` (and `webcredentials:vintagesocial.app`, so iOS
  offers to fill in and save the password), and the site answers with the
  Apple association file at `/.well-known/apple-app-site-association`
  (`api/aasa.ts`), naming the app, `/i/*` and, from 1.3, `/new-password`. The app's route
  `app/i/[slug].tsx` takes the code to the invitation card, filled in.
  The association file answers 404 until `APPLE_TEAM_ID` is set on Vercel,
  on purpose, so Apple never caches a broken association; until then, and
  on builds before 1.2, a tap opens the web page. Share links (`/s/*`)
  always stay on the web.
- **The web page, without the app** (`api/invite.ts`). It names the
  inviter and has **Copy invitation**. Once the install URL is set (below),
  **Get started** copies the invitation and then opens the App Store, and
  the note says to choose “I have an invitation” and paste it into
  Invitation, or enter the code: true of 1.1 and 1.2 alike. “I already have
  VINTAGE” opens `vintage://invite/<code>`. An invitation that is used,
  cancelled or lapsed, a link past the day the shared links closed, and a
  code nobody has all say "This invitation is no longer open." and offer
  Apply for membership instead.

On the iPhone, from 1.2, the invitation card has **Paste** under Invitation
while the field is empty and something has been copied (asked with
`hasStringAsync`, which reads nothing): the system's own Paste control on iOS 16 and later,
which asks nothing, and a printed Paste on iOS 15. The clipboard is read only
when it is tapped, and only the invitation in it is kept. On the web it is not
drawn at all (`src/components/gate/PasteInvitation.tsx`).

## Joining

From 1.3 the app takes up an invitation with `redeem_invitation` (0053);
builds 1.1 and 1.2 use `redeem_invite_link` (`0016_invitations_and_places.sql`,
redefined by `0044_invitations_make_a_pair.sql`, `0051` and `0053`). Both
run one core, `private.take_up_invitation`, which takes a one-person code
or an old shared link's ending. It approves the new member, issues their
number, spends the invitation, and makes the two follow each other (from
0044). If the inviter's account is private, the new member's follow is a
request the inviter answers. The inviter's Activity names who joined
(“… joined VINTAGE on your invitation.”); across a block no follow is filed
and the note names nobody (“Someone joined VINTAGE on your invitation.”).
Who invited whom is kept as before, in `profiles.invited_by`, and the
invitation keeps who used it and when. The app shows “Invited you” and
“Joined with your invitation” only on the two members' views of each
other, and the inviter's Invitations lists who joined with theirs. From
1.2 the card asks the new member to confirm they are 18 or over before the
account is made (and the waiting room asks before it takes up an
invitation for an account already made). A rejected or suspended account
takes up no invitation (0051).

What a code can come to, and what each build is told:

| Answer | 1.3 (`redeem_invitation`) | 1.1 and 1.2 (`redeem_invite_link`) |
| --- | --- | --- |
| joined, already a member, own | the same | the same |
| no such invitation | unknown: "That invitation isn’t one we know." | unknown |
| the member has no invitations left | closed: "… the member who sent it has no invitations left." | closed |
| someone already joined with it | used: "Each one lets in one person" | closed ("no longer open") |
| lapsed: nobody used it within 30 days | expired | closed |
| cancelled, by its member or by the admins taking an allowance down | cancelled: "That invitation has been cancelled. Ask the member who sent it for another." | unknown ("… may have been replaced by the member who sent it") |
| an old shared link past its closing day, or closed by its member (0054) | ended | unknown |

1.1 and 1.2 show any answer they do not know as unknown, and their
sentences are fixed in those builds, so `redeem_invite_link` maps the four
new answers onto the five they have. 1.3 asks `redeem_invitation` first,
and only on a server without 0053 falls back to `redeem_invite_link`.

## Unused invitations

**Send an invitation** on Invitations (and "Not a member yet? Send your
invitation." on the tag sheet) makes one on the server (`create_invitation`)
and hands its link to the share sheet. A sheet put away without sending
cancels it. Until someone joins with it, it is listed under **Not used
yet**, with the day it was made and the day it lapses, to copy again or to
cancel (`my_invitations`, `cancel_invitation`). It lapses 30 days after it
was made. An unused invitation holds its place in the allowance; cancelled
or lapsed, the place is free again. Nothing about the person it is for is
kept: no name, no email, no note, only the code, who made it, when, when it
lapses, and who used it.

## How many

The allowance is the admins' setting, not the app's: the server gives each
member `app_settings.default_invite_quota` invitations as they are let in
(read by `default_invite_quota()`, set in Admin → Invitations per member,
0016), and no number is written into the app. What a member holds against
it is the members who joined on their invitations, their unused
one-person invitations, and any unused code from the first builds
(`private.invitations_held`, 0053 and 0054): one allowance, whichever way
someone comes in. From release 1.3 production
gives every member 50 (`APP_STORE_LAUNCH.md` step 4, "Release 1.3"), but
the App Review account, which keeps its 5. The number is for admins: the
1.3 app shows a member none (builds 1.1 and 1.2 still show theirs, and
Give more tells the member how many more). Until the shared links close
(below), a member's shared link from before 1.3 lets in as many as their
allowance, now 50: an admin takes down any member whose link is posted
where anyone can find it (house rule II) before production's step.
An admin gives one member more from Admin → Members → Invites, or from
Admin → Launch → Give more beside a member who has taken up every
invitation they had (`admin_set_invite_quota`, 0016); the member's
Activity says how many more. Nothing refills an allowance by itself. A
member whose invitations an admin took down (house rule II: a link posted
where anyone can find it) is not on Launch's list, so one tap never gives
them back; that stays a choice made in Members. Taking an allowance down
below what a member holds cancels their newest unused invitations, so what
they hold fits.

## The shared links, from before 1.3

A member's shared link keeps letting people in, within their invitations,
until the end of the day (UTC) the owner sets with
`supabase/production/23_shared_links_until.sql` (`APP_STORE_LAUNCH.md` step
4, "Release 1.3"): once most members have 1.3, and never before 1.3 is on
the App Store. With no day set they stay open. After it:

- a shared link lets no one in, by any build (`ended` to 1.3, `unknown` to
  1.1 and 1.2), and its page says "This invitation is no longer open.";
- builds 1.1 and 1.2 are told their member has no invitations left
  (`ensure_invite_link` hands them an allowance equal to what is used), so
  they stop offering a link that lets no one in;
- one-person invitations are not touched.

The App Review account's link (the review notes' `REVIEW-CODE`) is kept
open for good, because App Review joins with it, and may join more than
once: from 0054 by its username (`private.shared_link_kept`), and script
23 lists it in `app_settings('shared_links_kept')` too. 1.3's Invitations
shows that account no old link, and `close_shared_link` refuses it ("This
link is kept open."). Kept open means never closed, not without limit:
it lets people in only within that account's own 5, where each account
that joined and each one-person invitation it sent that nobody has used
yet holds one (APP_STORE_LAUNCH.md step 10 says how to free places).

The 1.3 app never offers a shared link. While a member's still lets people
in, Invitations shows it under **Your old link**, with the day it closes,
and **Close it** (`close_shared_link`) closes it at once, for good, on
every build; everyone who joined on it stays theirs. From 0054 the link
is marked closed (`invite_links.closed_at`), never deleted: its member's
1.1 or 1.2 build is shown the same link with no invitations left, not a
new one, and cannot rename or replace it ("Your old link is closed."),
and nobody else can take its name. With no invitations left to send, the
card says the old link lets no one in, which is true: a shared link
admits only while the member's allowance has room.

## The pieces

| Where | What |
| --- | --- |
| `supabase/migrations/0053_one_invitation_one_person.sql` | one-person invitations: the table, making, listing, cancelling, joining (`redeem_invitation`), the shared links' closing day, one allowance |
| `supabase/migrations/0054_a_closed_link_stays_closed.sql` | a closed link stays closed, the App Review account's kept, one person one invitation (the joiner's row held), the old codes in the one allowance |
| `supabase/production/23_shared_links_until.sql` | the day the shared links close, and the App Review account's kept open (the owner's, run on its own day) |
| `src/api/invitations.ts` | `fetchMyInvitations`, `makeInvitation`, `cancelInvitation`, `closeSharedLink`, and who joined |
| `app/invites.tsx` | a member's invitations: Send an invitation, Not used yet (copy, cancel), who joined, the old link (1.3) |
| `src/components/TagPicker.tsx` | an invitation made for someone not in the club yet, from the tag sheet |
| `supabase/migrations/0012_invite_links.sql` | the shared links: the table, the slug rules, and the four functions 1.1 and 1.2 still call |
| `app/(gate)/invite.tsx` | the joining side, which names the inviter before you fill anything in, over the owner's faint ballroom drawing (`InvitationDrawing on="page"`, `assets/brand/invitation-ballroom-page*.jpg`) |
| `app/invite/[slug].tsx` | the `vintage://invite/<slug>` deep link |
| `app/i/[slug].tsx` | the universal link, `https://vintagesocial.app/i/<slug>` opened in the app (1.2) |
| `src/components/gate/PasteInvitation.tsx` | Paste beside Invitation, iPhone only (1.2) |
| `supabase/migrations/0044_invitations_make_a_pair.sql` | `redeem_invite_link` with the pair's follows and the named note |
| `api/invite.ts` | the web page a stranger lands on, with real link-preview tags, Copy invitation and Get started |
| `public/invite-card.png` | the 1200×630 card that shows in iMessage — cream, the name in the corner, the V, "By invitation" |
| `api/aasa.ts` | the Apple association file: `/i/*`, `/new-password` (1.3) and webcredentials, 404 until `APPLE_TEAM_ID` is set |
| `app/admin/launch.tsx` | the admins' Launch: members who have taken up every invitation, with Give more (1.3) |

## Why the page is server-rendered

A link-preview crawler does not run JavaScript. The app's web build is a
single-page bundle, so anything it draws is invisible to iMessage — which is
why an invitation would otherwise arrive as a grey bubble with a bare URL.
`api/invite.ts` returns real HTML with real `og:` tags, so the invitation
arrives looking like an invitation.

The card is a static PNG rather than something generated per request: it is
identical for every invitation, so there is nothing to compute and nothing to
fail at the moment a crawler asks for it. It is also deliberately impersonal —
the inviter's name is on the page, not baked into the image, because a name in
the shared picture could be forged by anyone who edited the URL before passing
it on.

## What the page gives away

`invite_link_owner(slug)` is the only invitation function `anon` may call, and
it returns exactly two things: the inviter's display name, and whether the
invitation is still open. No member number, no user id, no email, no post
count. A live one-person invitation names its member (200). A shared link
that is still open names its inviter, open or spent (200 either way; a spent
one says they have no invitations left now). A
one-person invitation that is used, cancelled or lapsed, a shared link past
its closing day or closed by its member, a code nobody has, and an invitation whose member is not
approved all get the same 404, "This invitation is no longer open.", and no
name: the page cannot be used to tell a used invitation from one that never
was. A code is twelve characters of a thirty-two letter alphabet, about
sixty bits, so it is not guessable.

## Choosing a suffix (1.1 and 1.2)

From 1.3 nobody chooses one: each invitation has its own code. What
follows is how builds 1.1 and 1.2 let a member change their shared link,
kept for those builds, and for history. A suffix that is an invitation's
code, with or without its hyphens, is taken (0053).

Three to sixty-four characters, lowercase letters, numbers and hyphens, not
starting or ending with a hyphen. Three is the floor because it matches what a
username may be — a member called `chai` should get `/i/chai`, not a random
token. A list of reserved words (`admin`, `vintage`, `support`, `join`, …) is
held back. From 0056 the same list also holds back a username a member
changes to (`change_username`), compared with every dot and underscore taken
out, wherever they stand (`_admin`, `vintage__social`). Not one chosen at
sign-up: `handle_new_user` and `username_available` have no reserved list,
so a newcomer can still sign up as `vintage` or `admin` where nobody has it
yet, and one who joins by invitation is approved at once. That gap is older
than 0056; closing it is a follow-up for the owner (`APP_STORE_LAUNCH.md`,
"After 1.3 · Changing a username (0056)").

A member who changes their username (0056) keeps their link as it is: the
suffix was made from the username once, when the link was, and nothing
changes it after. The invitation page names the member as they are now
(`invite_link_owner` reads the profile each time), so `/i/chai` says the
name of the member who has it, whatever their username has become. Their
one-person invitations (1.3) are codes, and never named after them.

A short suffix is guessable, and that is the cost of it reading as your own
name: someone who guessed `/i/chai` could take one of your invitations. The
quota is what bounds the damage — nobody can admit more people than they were
given, and you can see who joined on your invitation and replace the link at
any time (but not one closed in 1.3: "Your old link is closed."). A member who would rather not be guessable can set a longer suffix;
the token issued when a name is unavailable is twelve characters of a
thirty-two letter alphabet, about sixty bits, and is not guessable at all.

## Deploying

1. **Apply the migration.** Paste `supabase/migrations/0012_invite_links.sql`
   into the Supabase SQL editor, then run `supabase/production/09_invite_links.sql`
   to check it took. Do this *before* the next build ships, or the app will
   call functions that are not there yet.

2. **Deploy to Vercel** and set two environment variables, the same values the
   app already uses:

   - `EXPO_PUBLIC_SUPABASE_URL`
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY`

   Both are publishable keys — the page reads through RLS as `anon`, exactly
   as a signed-out visitor does. The service-role key is never used here and
   must not be set.

3. **Point the app at the host** by setting `EXPO_PUBLIC_INVITE_BASE` to
   `https://vintagesocial.app` in the EAS production environment. Without it
   the app falls back to `vintage://invite/<slug>`, which works but cannot be
   sent to someone who does not have the app yet.

4. **The install URL, once 1.1 is live on the App Store:** set
   `VINTAGE_INSTALL_URL` on Vercel to the App Store address,
   `https://apps.apple.com/app/id6808026151`, and redeploy. The page then
   offers “Get started” and Safari's App Store banner to someone without the
   app. It is only ever the App Store address: the page is for people who
   are not testers, so never a TestFlight link and never a vercel.app
   address. Until it is set the page says the app is in private testing.

5. **Universal links:** set `APPLE_TEAM_ID` on Vercel (and `APPLE_BUNDLE_ID`
   only if the bundle is not `com.vintage.social`), and redeploy, before 1.2
   reaches phones. The association file then answers 200, as
   application/json, with `/i/*`, `/new-password` (from 1.3) and webcredentials; 1.2's `app.json`
   already carries the matching `associatedDomains`. Until `APPLE_TEAM_ID`
   is set that route returns 404 on purpose, so Apple never caches a broken
   association.

## Checking it after deploy

```sh
curl -sI https://vintagesocial.app/invite-card.png | head -3          # 200, image/png
curl -s  https://vintagesocial.app/i/<your-slug> | grep -o 'og:image[^>]*'
curl -s -o /dev/null -w '%{http_code}\n' https://vintagesocial.app/i/no-such-link   # 404
curl -s -o /dev/null -w '%{http_code}\n' https://vintagesocial.app/i/<a-used-code>   # 404, as an unknown one
curl -s https://vintagesocial.app/.well-known/apple-app-site-association   # 404 until APPLE_TEAM_ID; then /i/*, /new-password (1.3) and webcredentials
```

Then make an invitation in 1.3, paste its link into iMessage and look at
the bubble. That is the only test that matters.
