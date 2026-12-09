# Invitations

One durable link per member, the way a club works: you are given a fixed
number of invitations, your link never changes, and an invitation is spent
when someone actually joins — not when you send it. Each invitation is for
someone you know, sent to them: the house rules (from 1.3, in Settings and
the Terms of Use) say "Invite people you know. Never post your link."

```
https://vintagesocial.app/i/chai
```

## Where a link goes

The links are on `vintagesocial.app`, the club's own domain, served by
Vercel. A tap opens one of two things.

- **The app, when it is installed (1.2 and later).** This is a universal
  link: `app.json` asks for `applinks:vintagesocial.app` in
  `ios.associatedDomains` (and `webcredentials:vintagesocial.app`, so iOS
  offers to fill in and save the password), and the site answers with the
  Apple association file at `/.well-known/apple-app-site-association`
  (`api/aasa.ts`), naming the app and `/i/*`. The app's route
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
  VINTAGE” opens `vintage://invite/<code>`. A link that is spent, or that
  nobody has, says so and offers Apply for membership instead.

On the iPhone, from 1.2, the invitation card has **Paste** under Invitation
while the field is empty and something has been copied (asked with
`hasStringAsync`, which reads nothing): the system's own Paste control on iOS 16 and later,
which asks nothing, and a printed Paste on iOS 15. The clipboard is read only
when it is tapped, and only the invitation in it is kept. On the web it is not
drawn at all (`src/components/gate/PasteInvitation.tsx`).

## Joining

The app has one join path: `redeem_invite_link`
(`0016_invitations_and_places.sql`, redefined by
`0044_invitations_make_a_pair.sql`). It approves the new member, issues
their number, spends one of the inviter's invitations, and, from 0044, makes
the two follow each other. If the inviter's account is private, the new
member's follow is a request the inviter answers. The inviter's Activity
names who joined (“… joined VINTAGE on your invitation.”); across a block no
follow is filed and the note names nobody (“Someone joined VINTAGE on your
invitation.”). The app shows “Invited you” and “Joined with your
invitation” only on the two members' views of each other, and the inviter's
Invitations lists who joined with theirs. From 1.2 the card asks the new
member to confirm they are 18 or over before the account is made (and the
waiting room asks before it takes up an invitation for an account already
made).

## How many

The allowance is the admins' setting, not the app's: the server gives each
member `app_settings.default_invite_quota` invitations as they are let in
(read by `default_invite_quota()`, set in Admin → Invitations per member,
0016), and no number is written into the app. From release 1.3 production
gives every member 50 (`APP_STORE_LAUNCH.md` step 4, "Release 1.3"). The
number is private: only admins see it; the 1.3 app shows a member none.
An admin gives one member more from Admin → Members → Invites, or from
Admin → Launch → Give more beside a member who has taken up every
invitation they had (`admin_set_invite_quota`, 0016); the member's
Activity says how many more. Nothing refills an allowance by itself. A
member whose invitations an admin took down (house rule II: a link posted
where anyone can find it) is not on Launch's list, so one tap never gives
them back; that stays a choice made in Members.

## The pieces

| Where | What |
| --- | --- |
| `supabase/migrations/0012_invite_links.sql` | the table, the slug rules, and the four functions |
| `app/invites.tsx` | a member's own link: copy, send, rename the suffix, replace it |
| `app/(gate)/invite.tsx` | the joining side, which names the inviter before you fill anything in |
| `app/invite/[slug].tsx` | the `vintage://invite/<slug>` deep link |
| `app/i/[slug].tsx` | the universal link, `https://vintagesocial.app/i/<slug>` opened in the app (1.2) |
| `src/components/gate/PasteInvitation.tsx` | Paste beside Invitation, iPhone only (1.2) |
| `supabase/migrations/0044_invitations_make_a_pair.sql` | `redeem_invite_link` with the pair's follows and the named note |
| `api/invite.ts` | the web page a stranger lands on, with real link-preview tags, Copy invitation and Get started |
| `public/invite-card.png` | the 1200×630 card that shows in iMessage — cream, the name in the corner, the V, "By invitation" |
| `api/aasa.ts` | the Apple association file: `/i/*` and webcredentials, 404 until `APPLE_TEAM_ID` is set |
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
link is still open. No member number, no user id, no email, no post count. A
link that exists names its inviter, open or spent (200 either way; a spent
one says every invitation they were given has since been taken up). A suffix
nobody has, and a link whose member is not approved, get the same 404, "This
invitation is no longer open.", and no name.

## Choosing a suffix

Three to sixty-four characters, lowercase letters, numbers and hyphens, not
starting or ending with a hyphen. Three is the floor because it matches what a
username may be — a member called `chai` should get `/i/chai`, not a random
token. A list of reserved words (`admin`, `vintage`, `support`, `join`, …) is
held back.

A short suffix is guessable, and that is the cost of it reading as your own
name: someone who guessed `/i/chai` could take one of your invitations. The
quota is what bounds the damage — nobody can admit more people than they were
given, and you can see who joined on your invitation and replace the link at
any time. A member who would rather not be guessable can set a longer suffix;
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
   application/json, with `/i/*` and webcredentials; 1.2's `app.json`
   already carries the matching `associatedDomains`. Until `APPLE_TEAM_ID`
   is set that route returns 404 on purpose, so Apple never caches a broken
   association.

## Checking it after deploy

```sh
curl -sI https://vintagesocial.app/invite-card.png | head -3          # 200, image/png
curl -s  https://vintagesocial.app/i/<your-slug> | grep -o 'og:image[^>]*'
curl -s -o /dev/null -w '%{http_code}\n' https://vintagesocial.app/i/no-such-link   # 404
curl -s https://vintagesocial.app/.well-known/apple-app-site-association   # 404 until APPLE_TEAM_ID; then /i/* and webcredentials
```

Then paste your own link into iMessage and look at the bubble. That is the
only test that matters.
