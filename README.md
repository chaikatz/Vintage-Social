# VINTAGE

A private, members-only social network for tasteful, low-pressure photo
sharing. iOS-first, built with React Native + Expo and Supabase.

Photography is the center of the product. The feed is strictly
chronological and contains only accounts you follow. There are no Reels,
no Stories, no carousels, no suggested posts, no creator dashboards and no
visible AI features — on purpose.

## Try it on your iPhone (2 minutes)

The fastest way to hold VINTAGE in your hand. No Apple Developer account,
no build, no cost.

1. Install **Expo Go** from the App Store on your iPhone.
2. On your computer, in this folder:

   ```bash
   npm install
   npm run phone
   ```

   Run `npm install` again after every `git pull`. A pull updates
   `package.json`, but installing what it asks for is a separate step, and
   Metro refuses to start when the two disagree:

   ```bash
   git pull && npm install && npm run phone
   ```

3. Point your iPhone's Camera at the QR code in the terminal and tap the
   banner. VINTAGE opens in Expo Go.

Sign in with any email and password — use one containing `admin`
(e.g. `admin@vintage.club`) to get the admin dashboard. It runs against
the bundled demo world: 13 fictional members, 31 photographs, working
feed, likes, comments, follows, posting and moderation.

`npm run phone` serves over your local network, so keep the phone and the
computer on the same Wi-Fi. If they can't be — a locked-down network, a
remote machine — `npm run phone:tunnel` routes through ngrok instead. The
tunnel is slower and needs outbound access to ngrok, which some networks
and sandboxes block outright.

This is the real native app — the GL filter pipeline, haptics, iOS scroll
physics, the system photo picker. Go to the **+** tab, pick a photo from
your camera roll and swipe the filter tray: that's the actual shader, not
the browser approximation.

### If something goes wrong

**"Project is incompatible with this version of Expo Go"** — the project's
SDK and the Expo Go app must match exactly. This project is on **SDK 54**.
Check the SDK your Expo Go supports (shown in the app) and tell whoever
maintains this repo; the project has to move to meet it, since Expo Go
runs only one SDK version at a time.

**`command not found: npm`** — Node isn't installed. Get the LTS installer
from nodejs.org, run it, then reopen Terminal.

**`"<package>" is added as a dependency in your project's package.json but
it doesn't seem to be installed`** — a pull brought in a new library. Run
`npm install`, then start again.

**The QR code won't connect** — check the phone and the computer are on the
same Wi-Fi. If they can't be, use `npm run phone:tunnel`; if *that* fails
with "ngrok tunnel took too long to connect," the network is blocking
ngrok and there is no way around it from that machine.

**Nothing loads / stale screen** — press `r` in the terminal to reload, or
force-close Expo Go and scan again.

**Starting over** — press `Ctrl + C` in the terminal to stop the server,
then `npm run phone` again.

## Stack

| Layer | Choice |
| --- | --- |
| App | Expo SDK 54 · React Native 0.81 · TypeScript (strict) · iOS-first, browser-reviewable |
| Navigation | expo-router (file-based: gate → tabs); the five tabs sit in a swipeable pager (`src/navigation/SwipeTabs.ts`) |
| Data | Supabase — Postgres, Auth, Storage, RLS |
| Client data | @tanstack/react-query |
| Filters | Custom GL pipeline (`src/filters/`) — color matrix + film artifacts |
| Tests | vitest (pure logic: filter math, validation, formatting) |

## Repository layout

```
app/                    expo-router routes
  (gate)/               landing · apply · invite · sign-in · pending
                        forgot-password · new-password (1.3)
  (tabs)/               home · search · create · activity · profile
  admin/                dashboard · applications · reports · members · growth · launch
  compose.tsx           filter · location · caption · publish
  house-rules.tsx       the three house rules (Settings)
  gallery.tsx           one member's photographs, full size and scrollable
  messages/             the inbox and a one-to-one thread
  share.tsx             send a photograph to members you follow
  requests.tsx          follow requests waiting on a private account
  post/[id].tsx         a single photograph + its comments
  user/[username].tsx   member profiles
src/
  api/                  supabase queries & rpc wrappers (demo-mode aware)
  demo/                 in-memory demo backend + bundled demo photographs
  components/           reusable UI (PostCard, PhotoGrid, Avatar, …)
  filters/              the VINTAGE filter engine (see below)
  hooks/                shared post actions (liking, the "…" menu)
  navigation/           the swipeable bottom tab bar
  providers/            session/membership context
  theme/                design tokens (warm paper, hairline borders; black for Dark)
  types/db.ts           database types (mirrors supabase/migrations)
  utils/                validation, time formatting, EXIF capture dates
supabase/
  migrations/           0001 schema · 0002 RPCs · 0003 RLS · 0004 storage
                        0005 capture date + location
                        0006 direct messages + private accounts
  seed.sql              fictional members, posts, follows, likes, comments
  config.toml           local dev config (email confirmations off)
```

## Browser review (web preview)

iOS is the source of truth; the web build exists so the current UI can be
reviewed in a browser. When no Supabase credentials are configured (or
`EXPO_PUBLIC_DEMO_MODE=1` is set), the app runs in **demo mode** against an
in-memory data layer with the same fictional membership as `seed.sql` —
zero backend required.

### Local web preview

```bash
npm install
npx expo start --web
```

That's it — with no `.env` present it boots straight into demo mode.
On the landing screen: any email/password signs in as a member
(elena.marchetti); an email containing `admin` (e.g. `admin@vintage.club`)
opens the admin dashboard. The application and invite flows, feed, likes,
comments, follows, search, activity, posting, reporting and moderation all
work against the demo store. State resets on refresh (the signed-in demo
user survives via sessionStorage).

To preview the web app against a real Supabase backend instead, fill in
`.env` — demo mode switches off automatically.

### Deploying to Vercel

`vercel.json` is committed, so no manual settings are needed:

```bash
npx vercel        # preview deploy
npx vercel --prod # production
```

Or connect the repo in the Vercel dashboard — the config is picked up
automatically. If you ever configure it by hand, the settings are:

- **Framework preset:** Other
- **Install command:** `npm install`
- **Build command:** `npx expo export --platform web`
- **Output directory:** `dist`
- **Rewrite:** `/(.*)` → `/index.html` (SPA fallback)

Deploy with no environment variables for the demo-mode review site, or set
`EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` in Vercel to
point the web build at a real backend.

### What's mocked or degraded on web

Native functionality is untouched — these fallbacks apply only to web
builds, and most only to demo mode:

- **Data & auth (demo mode):** in-memory store instead of Supabase; any
  credentials sign in; invite codes only need the right shape; nothing
  persists across refresh.
- **Filters:** the GL shader pipeline is replaced by a CSS approximation
  (`src/filters/cssFilter.ts`) for previews and the publish-time bake —
  close, not pixel-identical; grain is omitted on web. The bundled demo
  photographs ship unfiltered, so their `filter_id` is applied at display
  time; anything published through the app is already baked.
- **Publish bake:** on web the "baked" image comes from a canvas render of
  the CSS approximation, not the GL snapshot.
- **Camera:** hidden on web (library picking works, including for the
  compose flow).
- **The Post tab:** its roll reads the demo library (about thirty bundled
  photographs, the newest some hundred days old; no camera tile, and the
  clip's limit is written under the line, since the demo's roll holds no
  clips to wear their lengths and the browser has no trimmer to offer).
  Recent slides to the Memory Room's door under a mouse or a
  finger in the same pager, by the same rule, as on the phone (`PostPager`,
  `src/post/slide.ts`); in the browser only, a mouse dragged across it
  picks up no picture and selects no words, and the click that ends a
  slide is not taken as a tap. `/memories`' library section stays off on
  web.
- **Video thumbnails:** not generated on web; the grid falls back to the
  raw media.
- **Dialogs:** native action sheets become `window.confirm`/`prompt`.
- **Haptics:** no-op.

## Running on a real iPhone (EAS development build)

The repo is configured for EAS development builds (`eas.json`, profile
`development`), so the actual VINTAGE app — with the GL filter pipeline and
all native modules — runs on-device without Expo Go. The build installs a
development client; JS is served live from your machine.

One-time founder setup, command by command:

```bash
# 1. Log into Expo/EAS (creates a free account if you don't have one)
npx eas-cli login

# 2. Link this project to your Expo account (writes the projectId into app.json)
npx eas-cli init

# 3. Register your iPhone (opens a link/QR — open it ON the phone,
#    install the provisioning profile it offers)
npx eas-cli device:create

# 4. Build the development app (EAS asks to log into your Apple Developer
#    account the first time and generates certificates for you — say yes)
npx eas-cli build --platform ios --profile development

# 5. Install: when the build finishes, scan the QR code the CLI prints
#    (or open the build link from expo.dev) on your iPhone and tap Install.

# 6. Run it: start the dev server, then open the VINTAGE app on the phone —
#    it connects to this server (same Wi-Fi network)
npx expo start --dev-client
```

After the first build you only ever repeat step 6 for day-to-day work;
rebuild (step 4) only when native dependencies or app config change.

Notes:

- **Apple Developer account** — a paid membership
  (developer.apple.com/programs) is required for on-device builds. EAS
  manages certificates and provisioning profiles on its servers; nothing
  is stored in this repo.
- **Bundle identifier** — `com.vintage.social` is valid and
  fine for development. Before production, confirm it's the identifier
  you want (it becomes permanent once an app ships to the App Store) —
  change it in `app.json` under `ios.bundleIdentifier` *before* your
  first build if not, since EAS registers it with Apple.
- **Backend on device** — the dev client loads JS from your machine, so
  your local `.env` decides: absent → demo mode; filled in → your
  Supabase project. No environment variables need to be configured in
  EAS for development builds.
- **No secrets in the repo** — `.gitignore` excludes `.env`,
  `credentials.json` and signing artifacts; keep it that way.
- `eas.json` also defines `development-simulator` (Xcode simulator
  build), `preview` (installable release-mode build for testers) and
  `production` (App Store build, `autoIncrement`). Nothing submits to
  Apple unless you run `eas submit` yourself.

## Getting started (iOS + Supabase)

### 1. Backend (Supabase)

Local development (requires Docker):

```bash
npx supabase start          # boots Postgres, Auth, Storage, Studio
npx supabase db reset       # applies migrations + seed.sql
npx supabase status         # prints the URL and anon key you need next
```

Or create a hosted project at supabase.com and run the migrations there
(`npx supabase db push` after `npx supabase link`), then run `seed.sql`
via the SQL editor if you want the demo content.

### 2. App

```bash
cp .env.example .env        # fill in EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY
npm install
npm run ios                 # or: npm start
```

> Simulator note: if the app runs in the iOS simulator against local
> Supabase, `http://127.0.0.1:54321` works as-is. On a physical device,
> use your machine's LAN IP in `EXPO_PUBLIC_SUPABASE_URL`.

### 3. Demo accounts

Every seeded account uses password **`vintage-demo`**:

| Account | Role |
| --- | --- |
| `admin@vintage.club` | Admin — approvals, reports, moderation |
| `elena@vintage.club` | Member (Milan) |
| `tomas@vintage.club`, `june@…`, `arthur@…`, `clara@…`, `otis@…`, `margot@…`, `sam@…`, `ines@…`, `niko@…` | Members |

Two applications (`ruby.calloway`, `dex.morrow`) are waiting in the admin
queue, one report is open, and unused invite codes exist (e.g.
`QUET-R2OM`) so every flow can be demonstrated immediately.

### Checks

```bash
npm run typecheck   # tsc --noEmit (strict)
npm test            # vitest — filter math, presets, validation, time
```

## The gate

Everything you see before you are a member — landing, apply, invitation,
sign in, waitlist — is one piece, and it is deliberately unlike the app
behind it. Inside, the chrome recedes so the photographs carry the screen.
Out here there are no photographs of yours yet, so VINTAGE introduces
itself as a printed object instead: dark stock, gold ink, letterspaced
capitals, a copperplate wordmark (Snell Roundhand on iOS, an italic serif
elsewhere). The navigation header is hidden on all of them; each carries its
own back mark.

The landing screen is the same page as vintagesocial.app: the name small in
the corner, the V turning as the centrepiece, and three ways in as words
alone, each signed with the short rule (`src/components/gate/rule.ts` keeps
the rule to the word). The V turns in the app the way it does on the web
because it *is* the web scene: `MarkStage` (`src/components/MarkStage.tsx`)
shows one self-contained page — three.js and the mark, bundled by
`npm run build:mark` from `public/3d/app.js` into
`src/brand/markHtml.generated.ts` — inside a transparent `react-native-webview`
that fetches nothing and takes no touches. Until the scene draws (it says
"ready"), and wherever WebGL is unavailable, a still of the same scene stands
in (`assets/brand/mark-v.png`); the web build of the app keeps to the still
(`MarkStage.web.tsx`). Change `public/3d/mark.js`, `app.js` or the vendored
three.js and run `npm run build:mark`; the output is committed. There are no app screenshots, no feature list and no member count:
the point of VINTAGE is that not everyone is inside, so the front door
should read as a closed one.

`src/components/gate/` holds the three shared pieces — the dark layout, the
ruled field, and the struck/ruled buttons — so the screens cannot
drift apart. `EngravedCard` draws the mitred double rule on the invitation
(a border-radius rounds a corner; this one needs it cut).

From 1.3 the invitation and the application show the three house rules
beneath the line that says what accepting or applying agrees to
(`src/components/gate/HouseRules.tsx`; the words are `HOUSE_RULES` in
`src/legal/documents.ts`): "What’s posted here stays here.", "Invite people
you know. Never post your link." and "Only your own photographs leave, as
prints." Settings has House rules (`app/house-rules.tsx`), each rule with
what it means, and they are part of the Terms of Use.

From 1.3 Sign in has "Forgot your password?" (`app/(gate)/forgot-password.tsx`,
`src/api/password.ts`): the email the account was made with, and Supabase
Auth emails it a link (`resetPasswordForEmail`). The owner's Reset password
template writes the link as
`https://vintagesocial.app/new-password?token_hash=…&type=recovery`, never
Supabase's own confirmation address, so opening it spends nothing (a mail
scanner that opens every link cannot use it up). The association file
(`api/aasa.ts`) names `/new-password`, so on an iPhone with 1.3 the link
opens the app on "Choose a new password" (`app/(gate)/new-password.tsx`);
anywhere else the website's copy of the app opens the same page, which also
offers the app's own `vintage://new-password` link. Only Save it checks the
token (`verifyOtp`, which signs in to that account; another account signed
in on the device is signed out of it first, locally) and sets the password
(`updateUser`); the app then goes in, and the website signs out again and
says to sign in in VINTAGE. 1.2 asks for the same association file and has
no such page: the link opens 1.2 on its home, so a member on 1.2 updates or
opens the link in Safari. It needs dashboard settings the owner makes
(`APP_STORE_LAUNCH.md` step 4, "Release 1.3", item 2): a custom SMTP
provider with the domain's SPF and DKIM, the redirect URLs, and the
template. "Confirm email" stays off (`LAUNCH_READINESS.md` B4); 1.3's
sign-up says so if it ever comes back without a session.

## Membership numbers

Every member is given a number when they are let in, counting from 1, and
keeps it. Numbers are issued by the database (`assign_member_no`) at the
two moments someone can enter — an admin approving an application, and a
nomination being redeemed — and by nothing else. They are never reused,
never edited and never reassigned: suspending an account does not free its
number, and reinstating it does not issue a new one.

Founding means you were in the first room. The cut-off is on the number,
and is a setting since 0050 (`app_settings.founding_member_limit`, read by
`founding_member_limit()`): 10,000 until the owner closes it with
`supabase/production/22_close_founding.sql` on the day circle two opens,
which sets it at the last number given, so nobody told they are founding
stops being so. Profiles say `MEMBER`, and show the number
(`MEMBER · NO. 00027`) only for a member who
turns on "Show my member number" in Settings (0041). "Founding member"
appears only in the welcome note a new member receives ("Welcome to
VINTAGE. You are founding member no. 00027.").

The column is system-controlled. The `profiles: update own` policy pins
`member_no` and `invited_by` to their stored values alongside `role`,
`status` and `invite_quota`, so a member cannot set their own number by
writing to their profile.

`invited_by` records who nominated them, permanently, at the moment of
joining — even if that member later leaves. From 1.2 the app shows it only
to those two members: on their views of each other ("Invited you", "Joined
with your invitation"), and in the inviter's Invitations, which lists who
joined with theirs. Admins' Growth names up to five members whose
invitations brought in the most new members in the last 30 days, with
how many, never whom. Any member's app could still read it through the API
(`src/api/profiles.ts` reads `select("*")`), so it is never called private:
the Privacy Policy calls it part of the membership record.

## Membership model

New users never land in the app directly:

1. **Apply** — name, desired username, profile photo, social handle, city,
   an optional "Who do you know inside?", and "Why do you want to join
   VINTAGE?". The account is created in `applied` status; the app shows a
   pending screen only.
2. **Admin review** — the dashboard (Profile → shield icon) lets admins
   approve, waitlist or reject. Approval grants the default allowance of
   invitations: `app_settings.default_invite_quota` (read through
   `default_invite_quota()`, set on the dashboard; 0016 seeds it at 5, and
   production holds 10 until release 1.3's step sets 50 for every member
   (`supabase/production/20_invitation_allowance.sql`)).
3. **Invitations** — from 1.3 each invitation is for one person (0053;
   see `INVITES.md`): a member makes one for someone they know, and sends
   its link, `https://vintagesocial.app/i/<code>`, whose code is twelve
   letters and digits in three fours. It lets one person in and is spent
   when they join, so a leaked invitation lets in one person; one nobody
   uses lapses after 30 days, and the member may cancel any not used yet.
   Someone who joins with it is approved at once by `redeem_invitation`
   (1.3; `redeem_invite_link` for 1.1 and 1.2, which maps the new answers
   to the five those builds know). What a member holds against their
   allowance is the members who joined on their invitations and their
   unused ones (and, from 0054, any unused code of the first builds). The
   shared link each member had before 1.3 (`/i/<ending>`, 3–64
   characters) keeps letting people in, within those invitations, until a
   day the owner sets (`supabase/production/23_shared_links_until.sql`;
   the App Review account's stays open), or until its member closes it in
   1.3's Invitations, which from 0054 closes it on every build. From 0044 the inviter and the new member follow
   each other; if the inviter's account is private, the new member's
   follow is a request the inviter answers. Across a block no follow is
   filed, and the inviter's note names nobody ("Someone joined VINTAGE on
   your invitation."); otherwise the inviter's Activity names who joined.

From 1.3 a waitlisted applicant's screen says "Not yet. VINTAGE opens one
circle at a time, and yours isn’t open yet." Reject, whose screen says "Not
this time", is only for an impersonation or spam, and from 0051 a rejected
account cannot take up a member's invitation either, as a suspended one
cannot. Someone under 18 is not rejected but deleted (Moderation, below). For
each application the admins see "Known to @a and @b" for the names in
"Who do you know inside?" that are members' usernames; a person still
decides, and being known never moves an application up the list.

From 1.2 both doors (Apply, and the invitation) ask the person to confirm
they are 18 or over, and the waiting room asks again before an invitation
is taken up there; the server keeps that they did, when, and at which
door (`age_attestations`, 0048), with the account. It is not enforced for
older builds, which cannot ask.

**Usernames** (after 1.3, migration 0056). A username is chosen at
sign-up (3 to 24 lowercase letters, numbers, dots or underscores; a name
in use is given a suffix). From 0056 an approved member may change their
own in Settings → Username, at most once every 14 days, by the same rule
and with no dot first or last; names that differ only by capitals or
spaces are one name. The name they leave is held for them for 14 days:
nobody else can take it (not by changing, at sign-up, or by the Apply
and Join forms' check), links and @mentions of it still open their
profile in an up-to-date app (`username_now`; 1.1 to 1.3 say "Member
not found"), and they can go back to it, whatever the rule says of it,
which ends the hold and does not start the 14 days again. Reserved: the
invitation links' words (`reserved_invite_slugs`, 0012) and the App
Review account's name, which never changes (the owner's scripts find
that account by it), each compared with every dot and underscore taken
out, wherever they stand (`_admin`, `vintage__social`, `app_review_`);
a name that only contains one (`vintage.admins`) is not, the owner's
choice. A house account's or an admin's name, or one with a dot moved,
is taken; house accounts keep theirs. Sign-up has no reserved list (a
follow-up, older than 0056). Only
`change_username` changes a username: members are granted no update of
the column. Each change is kept privately with the account
(`private.username_changes`), deleted with it, and an admin can follow
any former username to the member (`SAFETY_OPERATIONS.md`). An existing
invitation link keeps its name. Captions and comments keep an @name as
it was typed: after the 14 days it leads to whoever has the name then.

Statuses: `applied → waitlisted/approved/rejected`, plus `suspended`.
Everything is enforced server-side: RLS only exposes social data to
`approved` members, and all privileged transitions run through
`security definer` RPCs (`decide_application`, `redeem_invitation`,
`redeem_invite_link`, `admin_set_suspension`, …).

## The filter engine

Every post carries exactly one of 14 proprietary filters, defined as pure
data in `src/filters/presets.ts`:

| id | Name | Look |
| --- | --- | --- |
| `archive-bw` | Archive | Silver-print black & white, deep grain |
| `seventy` | Seventy | Faded warm 1970s shoebox print |
| `alpine` | Alpine | Cool alpine film, blue shadows |
| `riviera` | Riviera | Sun-bleached Mediterranean |
| `ninety-eight` | ’98 | Grainy late-90s city night film |
| `instant` | Instant | Polaroid-like soft exposure |
| `chrome-64` | Chrome 64 | Muted Kodachrome-style slide film |
| `neutral-aged` | Plain | Neutral aged film, barely there |
| `ember` | Ember | Last indoor light, shadows going orange |
| `bleach` | Bleach | Colour pulled out, contrast pushed hard |
| `cassette` | Cassette | Off-tracking VHS green |
| `peach` | Peach | Soft pink highlights, kind to faces |
| `midnight` | Midnight | Pushed film after dark, cold and grainy |
| `postcard` | Postcard | Holiday colour, printed a little too bright |

Architecture:

- `types.ts` — a `FilterSpec` is adjustments (brightness/contrast/
  saturation/temperature/tint) + film artifacts (fade lift + paper color,
  vignette, grain) + flags (monochrome, date-stamp default).
- `colorMatrix.ts` — pure, unit-tested math composing a single 4×5 color
  matrix per filter.
- `shader.ts` + `FilteredImage.tsx` — one GLSL program renders every
  filter (matrix → fade → vignette → grain) for live previews **and** the
  publish-time bake (`snapshot()`), so previews and results are identical.
  Photos are baked on every platform, including demo mode — the filter
  ends up in the pixels, never only in the metadata.
- The amber point-and-shoot date stamp is available on **every** filter;
  `dateStampDefault` only decides whether the toggle starts on. It renders
  bottom-right at display time (`DateStamp.tsx`) so it stays crisp and
  re-stylable.

Tuning a filter later = editing numbers in `presets.ts`. Published photos
keep the look they were baked with; posts store the `filter_id` for
attribution and future re-processing.

## The Memory Room

A member knows it as the Memory Room. The code still calls it the
Darkroom — the route, the modules, the files it keeps on the phone, the
dark paper's stored value — and only what a member reads or hears was
renamed; `tests/darkroom-name.test.ts` holds that line.

The member's own camera roll, one photograph at a time, from further back
than anyone scrolls. It is `app/darkroom.tsx`, a screen pushed on the root
stack — not a tab, because the tab pager owns every sideways pan, and not a
modal, because the editor has to open above it and come back to it. It is
printed on the app's own page, light or dark as the appearance is, and
each photograph carries the print's signature line under it, the caption
hung beneath. Back is the left edge or the chevron;
anywhere else a swipe turns the page. The way in is the Post tab's
second page: MEMORY ROOM in its header, tapped, or Recent slid to the
left, deliberately (see The Post tab, below); the room fades in over the
door's page, in the room's own paper. On this day and Set aside are
chapters in its own Contents. `app/memories.tsx` (reached from its
notification, and from ON THIS DAY on your own profile on a day you
posted from in an earlier year, `OnThisDayLine`) opens the room's On
this day from its library rows, at every photograph of the day or at one
year's. It exists on iOS and in the web demo only.

There are four ways in, chosen in Contents (the chapter name, or the
CONTENTS tab in the running head, which says what is inside until it is
first opened), and the stretches of the library Contents lists besides.
*On this day* is this date in earlier years: every photograph of the day
but its screenshots, which the reminders leave out too, pictures saved
from elsewhere among them, year by year, newest year first, each year's in
the order taken, with each year and its count listed under the line in
Contents. When the camera's photographs of the day make fewer than three
moments it widens to the week and then the season for a few more (at most
four moments a year from around it, chosen by the room's usual rules),
keeping every one it shows of the day itself. Only the reading's own bound
caps it: each year's day is read in at most 40 pages of 150, so up to
6,000 photographs of it (`DAY_PAGES`, `DAY_FIRST`), however many of them
share one exact moment, as an import from a computer stamps them.
Photographs that come in for the day while the room is open (from iCloud,
another device, a Shared Library) are read into it, and into what Contents
says of it, whatever chapter is open and even while the day is being read;
a chapter kept from earlier in the day takes in what came since. The day
is the phone's calendar day where it is now: Photos gives the instant a
photograph was taken, not the time zone it was taken in.
*Surprise me* deals rolls of 24 from anywhere older than 90 days, weighted
towards older and fuller years, and passes over what was looked at in the
last three weeks, posted in the last year, or set aside. *By year* is an
edit of the year, about 2.5 × √N photographs spread across its months,
from any month to December. *Set aside* is the shelf, up to 500. Under
LATELY, *This week*, *Last weekend* and *This month*; under OCCASIONS,
newest first with a small cover and a count, days on end with many
photographs (busy days of five or more, no more than one quiet day apart,
twelve photographs or more, a fortnight at most), named plainly by their
dates. Both are found on the phone from the library's dates, read newest
first a bounded page at a time as Contents asks (EARLIER OCCASIONS reads
further back), kept for the visit, and taken up by a later visit only
within ten minutes and while the recent stretch still counts the same, so
photographs taken with the room closed are in *This week* the next time
it opens; a stretch is listed once, under LATELY when it is one of those.
They open every photograph of the stretch in the order taken
(`src/darkroom/occasions.ts`). Entry
without a chapter resumes a place under twelve hours old, otherwise opens
On this day when the day has three moments and was not finished today,
otherwise Surprise me. Each chapter ends on an end page that hands on to
another; there is no counter. The rules are pure and seeded, in
`src/darkroom/` (`eligibility.ts`, `discovery.ts`, `labels.ts`).

Privacy is the design. Library access is asked for only from a tap on an
explanation: CONTINUE on the room's first-visit page, or CONTINUE under
"Your photographs, right here." on the Post tab (Apple asks that the one
button before its own prompt say Continue or Next). The Post tab reads
the library only while it is in front and access was given: one bounded
page of the newest photographs at a time (60, then 120, 1,200 at most),
through the room's two-at-a-time gate. It keeps no listener on the
library, except after SHARE MORE,
until the tab is left. It draws every photograph at its view's size and
keeps it in that view alone, never in the shared cache or on disk; ten
seconds after the tab is left, and at once when the app goes to the
background, it lets go of every one out of sight, keeping only those on
the screen, and of all of them on a memory warning. `app/memories.tsx`
never asks, and the ordinary picker (`src/utils/pickForCompose.ts`)
needs no permission and cuts the picked file's EXIF down to its date
fields the moment it arrives — on an iPhone, after reading the point it
records into memory for the Where sheet's suggestions (see Places
below), and passing on nothing else of it. The room asks the library only bounded
questions — counts, pages of at most 150 (a page of one millisecond, for
frames that share one instant, up to 6,000), time windows — and never reads
location, EXIF, moments or albums. It makes no network request of its
own; previews of iCloud photographs come through iOS at screen size, and
a photograph kept in iCloud comes down only after DOWNLOAD AND POST.
Images are cached in memory only. What it keeps on the phone: what was
looked at and posted (`darkroom-history.json` in the cache folder, two
months and a year), the shelf (`darkroom-set-aside.json`: id, date,
size), the place (`darkroom-place.json`, twelve hours) and that the
first-visit page was passed and Contents opened. Sign-out deletes all of
it; Settings' "Forget what the Memory Room has shown me" deletes all but
the shelf. The privacy policy (`src/legal/documents.ts`, `npm run
build:legal`) says exactly this.

Release 1.2 adds three more things the policy names, each worded "from
version 1.2" there, because the policy goes on the web before the app is
released:

- **Paste beside Invitation** (iPhone only). The clipboard is read only
  when it is tapped: on iOS 16 and later through the system Paste control,
  which asks nothing; on iOS 15 from a printed Paste. Only the invitation
  in it is kept. Whether there is text to paste is checked with
  `hasStringAsync`, which on iOS never reads it; on the web the control is
  not drawn at all, because the browser's check reads the contents
  (`src/components/gate/PasteInvitation.tsx`).
- **On this day from this iPhone**, a switch in Settings, off by default.
  With it on, notifications allowed and full access to the library, the
  phone counts photographs by capture date for the next 14 days and
  schedules local reminders that give a count and the years and show no
  photograph (`src/memories/`). It counts them leaving out screenshots,
  as the privacy policy says and as On this day leaves them out, so a
  reminder names the photographs of the day the room's chapter shows, as
  the library held them when it counted.
  Nothing about the library is sent. It
  skips the days the server's own memory of a posted photograph would
  notify (while the member hears memories), and the reminders are
  cancelled when switched off or on sign-out. The counts it made, with
  their years, are kept for each member in the cache folder
  (`day-notices.json`, `src/memories/dayCounts.ts`) so a day is counted
  once; switching it off deletes that member's, and any sign-out deletes
  them all.
  From 1.4 a reminder may name where the member was on the day in one of
  its years: "7 years ago today, you were in Japan. 14 photographs from
  this day." (`src/memories/dayPlace.ts`). Year by year, the most
  photographs first: the place the member chose for their own posts of
  that day (the posts the app holds, or, on a cold launch, read once
  from VINTAGE as their profile reads them), then the country the
  library's photographs of it were taken in, from the point Photos keeps
  for at most six of them in each of at most three years (`photoPoint`
  in `modules/vintage-places`; a binary without it reads no photograph)
  and a map of the world's countries that comes with the app
  (`src/memories/countryShapes.ts`, Natural Earth's 1:50m countries,
  public domain, written by `scripts/build-countries.mjs`, every outline
  within a kilometre and a half of Natural Earth's). A year's country is
  one at least two of its photographs, and more than half of those with
  a point, were taken in: one alone may be a friend's, AirDropped with
  the friend's date and point. It names nothing within three kilometres
  of a border, nor in Palestine, all of Western Sahara, the Siachen
  Glacier, Kosovo, Northern Cyprus, Somaliland or Crimea, which the map
  holds with no name. Nor does it name the neighbour in a place too
  small for the 1:50m map, which leaves it to one: Gibraltar, Ceuta,
  Melilla, Llívia, Campione d'Italia, Point Roberts and Madha name
  nothing (Campione's box is at its middle, so the middle of Lugano,
  across the lake and under three kilometres from it, is still
  Switzerland). Islands the 1:50m map leaves out that lie nearer a
  neighbour's coast than their own country's, such as Baengnyeong,
  Saibai and Hvaler's eastern islands, are added to it, named for their
  own country, or, where that would name a neighbour's island wrongly,
  for none (Campobello, Carriacou), which takes the names of a few
  islands beside them too; and Borkum, which the 1:50m map draws as
  Dutch, is drawn as German. The script lists them all, and the few left
  to the neighbour, where no visitor lands. Everywhere else it follows
  Natural Earth's 1:50m lines, contested places included, as the owner
  chose on 15 December 2026: Srinagar is named India, Gilgit Pakistan, Aksai Chin
  China, Taipei Taiwan, Stanley the Falkland Islands, and the Golan
  Heights Israel, as each is held, but Sukhumi is named Georgia,
  Tiraspol Moldova, and Donetsk, Luhansk, Mariupol and Melitopol, which
  Russia holds, Ukraine (Natural Earth moves only Crimea). It never
  names where the member usually is: the phone's region, the country
  most of their newest fifty posts' places are in, and, when those do
  not settle it, a few photographs from across the last four years of
  the library. No service is asked about the library; the place is kept
  with the day's counts and deleted with them. The Privacy Policy's
  words for it, and the PRIVACY POLICY card's sentence, are a draft for
  the owner to approve.
- **Presence.** The first time each UTC day the app is opened, the date
  (not the time) is noted against the account (`member_days`, 0049). It
  is used only for the admins' Growth totals, and any total under five is
  withheld; each row is deleted after 366 days, and all of them with the
  account.

POST, the word right under each photograph, hands it to the ordinary
editor (`app/compose.tsx`) with its capture date; there is no second
posting path, and nothing is posted until the editor's Share to VINTAGE.
(The code still calls this develop — `Develop.tsx`, `useDevelop`, the
`darkroom-develop` test id — as it still calls the room the Darkroom.)
While the photograph is read off the phone, or brought down from iCloud,
the word says OPENING…. The photograph is
made by a small local module, `modules/vintage-library`: a 2048 px upright
rendition through PhotoKit, local first, with progress and a STOP, no
metadata, and never a Live Photo's video or the full-size original. The
release binary must include it. A dev client without it falls back to the
photo library's own file and the image manipulator
(`src/darkroom/localFile.ts`, `develop.ts`). `modules/vintage-pager` keeps
the room's page turns to one finger, so a pinch zooms the print instead of
turning it.

A tap on the photograph turns the page as a swipe does: its right half
on, its left half back, by the pager's own scroll
(`src/components/darkroom/turn.ts` decides). Not while the print is
zoomed in, while a develop state is showing, or under VoiceOver, which
turns the page with its own swipes up and down; quick taps turn one page
at a time. The running head, the captions, POST and the glide strip are
always on the page: nothing hides them. POST is whole on every
photograph's page, however the room came to it — a swipe, a tap, a glide,
a frame, back from the end page, a chapter changed, a batch dealt — and
goes only on a word page, the end page and the waiting card (fading with
the finger as the page goes on to them, and coming back with it as the
page is swiped back off them) and under a title card. Its
opacity is one Animated graph for as long as the room is open, never
swapped for another value: build 58 handed it a zero on the end page,
which made React Native drop the scroll value's native node while the
pager's scroll stayed bound to the old one, and the word stayed at nothing
on every photograph after (`src/components/darkroom/wordFade.ts`;
`tests/darkroom-word.test.ts` shows it with Animated's own code).

Under POST, at the foot of every page of every chapter, is the glide
strip: Photos' sliding bar, set as a strip cut from a contact sheet. The
page reads running head, photograph and caption, POST, then the strip,
with a gap between the word and the strip so the word reads as the
photograph's and the strip as the control beneath it; the photograph's
area kept the height it had when POST sat under the strip, so every plate
is the size it was. Every
photograph of the chapter is a small frame, in the chapter's order, with a
blank frame after the last for the end page; a grease-pencil box in the
accent is fixed over the middle, and the frame of the photograph in front
sits in it. Along its top edge, as film is edge-printed, the year in On
this day, the day in a stretch, the month in a year; none in Surprise me or
on the shelf. Sliding across it is how a chapter is played through: the
page follows the frame under the box at the finger's pace — soft at once,
sharp the moment the finger slows on it — and a flick glides on and comes
to rest on one. Letting go turns the room to that photograph as a page turn
would, and POST, SET ASIDE and the caption are its; only the photograph
landed on counts as looked at. A frame tapped goes straight to it. Swipes
and taps on the photograph turn the pages as before, and the strip follows
each turn. In a chapter still being dealt — a roll of Surprise me, a year —
the strip ends on its blank frame, and gliding toward it deals the next
few, as nearing the end of the pages does. It is silent, hidden from
VoiceOver (whose swipes up and down turn the pages, and the strip follows),
and it waits with the pages while a develop or a chapter is under way. It
asks the library nothing: each frame, and the photograph shown while
gliding, is drawn at its view's size and kept by its view alone, never in
the shared cache or on disk, one sharp at a time, and a photograph still in
iCloud is never fetched for a glide. The rules are pure, in
`src/components/darkroom/glide.ts` and `replay.ts`.

To review it in a browser, the web demo reads a small bundled library
(`src/darkroom/demoSource.ts`) with six photographs on today's date in
earlier years, so On this day always opens.
`npm run build:web && npm run test:darkroom` walks it end to end: the
first-visit page, entering, POST under the caption and the strip under
POST, a page turn and the strip following it, taps, a frame tapped, a
glide landing just where its preview stood the photograph and caption,
set aside, a year with its month marks, Surprise me dealing on as the
strip nears its end, the shelf, an end page, POST back on the photograph
every way there is of coming back from it (a frame, a swipe, a glide) and
after a title card, POST into the editor and back, and a 320-point phone,
with a glide landing there too. The unit tests are
`tests/darkroom*.test.ts`.

## The Post tab

`app/(tabs)/create.tsx`, composed from `src/components/post/` with its
rules in `src/post/`, is where a post begins, and it is the member's own
photographs, as the owner's mock draws them (its measurements are the
constants at the top of `src/post/roll.ts`). Two pages, named in the
header the tabs share: RECENT, which is this page, and MEMORY ROOM, the
room's door. Top to bottom:

- **The header.** "Recent" and "Memory Room" side by side in the serif at
  20 points, the page you are on in ink and the other in the quieter ink
  (`colors.inkOther`: on paper #777063, the lightest tone of the mock's
  hue that reads at 4.5:1, since the faint ink and the mock's own are
  under 3:1 there; the faint ink on black). They stand in
  `TabHeader` where the other tabs' titles stand (`PostHeader`), the
  Post title kept there unseen so the header is the same height on every
  tab, in the mock's 56-point band, which reaches 20 points below the
  shared header into the tab's own top. They do not scroll away, and
  their inks cross over as the pager moves. VoiceOver hears "Recent,
  selected" and "Memory Room, button, opens the Memory Room".
- **The photograph.** The selected one, large, on the paper, in a fixed
  4:5 frame 27 points in from either edge (336 × 420 at 390 points),
  at the shape the editor will post it (compose's own 4:5 to 1.91:1
  clamp): a portrait fills the frame, a square or a landscape stands in
  its middle, so nothing under it moves when the selection does. Only on
  a phone too short to show a row of the roll under it (a 320 × 568 SE)
  is the frame made smaller. On it, VINTAGE's date stamp, the posts' own
  `DateStamp` in their corner, reading the photograph's capture date
  (none where it has none, `src/post/stamp.ts`); the editor opened from
  here starts with the stamp on, so the post is as it was shown. It comes
  in as a soft proof and then the full image; offline, one kept only in
  iCloud says IN ICLOUD in its corner after twelve seconds. A tap on it
  opens the editor.
- **The line.** LIBRARY at the left, the iPhone's own picker, which needs
  no permission, in small, widely spaced capitals in the soft ink: it
  offers photographs and videos together, as Photos keeps them (from
  1.4; there used to be a VIDEO beside it, the clip's own picker with the
  system trimmer, and members did not see that a video could be posted).
  No system editor is asked for: a clip over a minute is refused as it is
  picked, "Too long", in VIDEO's old words. On the iPhone the refusal
  offers TRIM beside CANCEL, which opens the iPhone's trimmer, VIDEO's old
  picker (videos only, cut to the minute before it is handed over): the
  member chooses the clip again there and cuts it to length without
  leaving VINTAGE, or trims it in Photos. POST → at the right, in bold capitals in ink, opens the selected
  photograph in the editor. POST, a tap on the photograph, or a second
  tap on the selected cell (400 ms after selecting, so a double tap does
  not post) opens the editor. Under the line, everywhere but the iPhone
  (a browser, Android), "Clips up to 60 seconds."; LIBRARY's VoiceOver
  hint says it on the iPhone.
- **The roll.** Newest first, four to a row, edge to edge, two points
  between; on the iPhone the camera first, a tile of paper ruled in the
  strong line with the camera's small mark; the selected photograph in a
  three-point rust border drawn inside its cell. Tapping a photograph
  selects it; tapped from far down the roll, the page goes back up to it.
  Under full access screenshots are left out, as the room leaves them
  out; under limited access every photograph the member chose shows, and
  the tile after the camera is SHARE MORE. The member's clips stand among
  the photographs where they were taken, as on the iPhone's camera roll
  (`nativeRollSource`, from 1.4; the Memory Room still reads photographs
  only): each wears its length in the bottom-right corner ("0:12"), small
  figures in white lifted by a shadow, and VoiceOver hears "Video, 12
  seconds, …". A clip is selected, shown and posted as a photograph is:
  in the frame it is its first frame, stamped, its length in the
  top-right corner.

**The Memory Room, by the header or a slide.** The page is a two-page
pager (`PostPager`), the app's own on the iPhone and in the browser
alike: the two pages side by side in a row, moved by a responder that
follows `src/post/slide.ts`. Tapping MEMORY ROOM slides to the second
page (a cut under Reduce Motion); so does Recent slid to the left,
deliberately. The page does not move at all until the finger has gone 12
points to the left and at least one and a half times as far sideways as
up or down, with one finger; it then follows the finger, and is let go
to the door only past half the width, or on a clear flick (0.6 points a
millisecond) that has already carried it a fifth of the way; anything
less, a quick short flick included, slides back. The roll's vertical
scroll is the list's own, native, and gives way only to a drag more
sideways than up or down, so scrolling the roll never moves the page.
The slide costs one value set per touch move while it moves, on the
JavaScript thread, and nothing at rest. (It used to be
react-native-pager-view, a UIPageViewController, whose paging turns the
page on any quick flick however short; the tabs' own pager still is.)
When the pager comes to rest on the door's page (the room's paper, its
name, and nothing read), the room is pushed, once, and only with the tab in front
(`createRoomDoor`); once the room covers the tab (the stack's
`transitionEnd`, or 1.2 seconds), the pager goes back to Recent without
animation, so the room's chevron or the left edge lands on Recent. While
the tab is in front the tabs' own pager is held still (`holdTabSwipe`),
so the two never take the same drag: a slide to the left no longer goes
to Activity, and one to the right does nothing (the tabs are a tap
away). On this day and Set aside are in the room's own Contents.

Tapping the Post tab again goes back to Recent and the top and selects
the newest. The selection is kept for five minutes away from the tab,
time in the background counting as time away; a photograph newer than
the newest shown (one just taken in the Camera app, or just shared with
VINTAGE) is selected as it arrives; and once the selected photograph has
been posted, the selection moves to the newest not yet posted.

A photograph from the roll is opened as the library picker's are
(`composeParamsFor`): a 2048 px rendition from Photos, brought down from
iCloud when it must be, not the original or a Live Photo's video, with
the library's identifier, so a post from the roll is remembered as the
room's are (taken off the shelf, the room's place moved on past it).
Leaving the tab or the app stops it, and a copy that still arrives is
deleted. Only if Photos cannot make that rendition is the photograph's
own file read instead, as the picker's last resort (iOS brings the
original down for it, and leaving the tab does not stop that read),
then decoded to the editor's size. A clip from the roll is opened as a
picked clip is (`clipParamsFor`): Photos hands over its file, bringing
it down from iCloud when it must (waited for up to three minutes, or
until the tab is left), and it is copied into the app's caches; the
editor opens it as a video with the size and date the roll read and the
length its file plays (`inspectVideo`), and every rule a picked clip
meets there and in the outbox follows; a slow-motion clip's file plays
slowed, and one whose file runs past the minute is refused as "Too
long" too, its copy deleted. One
over the minute is refused first, "Too long" (with TRIM, as LIBRARY's),
before its file is asked for; but Photos is asked once how long it is
now (`clipSecondsNow`), since the length the roll read further down can
be from before the member trimmed it in Photos. A clip Photos refuses
outright (a slow-motion clip it cannot write out) says to try again or
choose it in LIBRARY, not that it is in iCloud. No library identifier
goes with a clip, so nothing reads where it was made and the Memory Room
hears nothing of it; the roll alone notes, in memory and for the
session only, which clip each copy came from, so that once the outbox
has the post the selection moves on past it as it does past a posted
photograph (`src/darkroom/postedClips.ts`). One way in opens at
a time; every control, and the pager, rests while it does.

Its states, all in the same frame, in the paper ruled in the strong
line: before the tab has been in front, a well and wells; never asked,
"Your photographs, right here." and CONTINUE, which is when iOS asks;
refused, CHOOSE A PHOTOGRAPH (the picker, which needs no access) and
under it the way to Settings (LIBRARY and the camera still work);
reading, a well with a spinner after 400 ms; an empty library, or an
empty selection with SHARE MORE; a library that would not answer, TRY
AGAIN, never shown as empty. Without a library (Android, a browser
outside the demo) there is no room and no pager: the header keeps the
plain "Post", and the page is CHOOSE A PHOTOGRAPH, LIBRARY, the camera
and the clip's limit.

It reads nothing before it is first in front — the pager mounts it
beside Search and Activity — and draws no photograph until then; once in
front, it waits for the tab's own slide (`src/post/settle.ts`, 280 ms:
React Native 0.81 makes InteractionManager a bare setImmediate, so that
waits for nothing). Quick taps on the tab join the read under way rather
than starting another, and a limited selection changed in the Memory
Room is read again in full the next time the tab is in front. Ten
seconds after the tab is left, and at once when the app goes to the
background, every photograph out of sight is let go, its view taken off
the screen with it; the rows on the screen, one either side, and the
frame stay, so the tab is just as it was whenever it is seen again,
swiped back to or come back to. On a memory warning all of them go while
the tab is not in front, and in front the frame's full image over its
proof. The door's page holds no photograph. The rules and numbers are
pure, in `src/post/roll.ts`, `slide.ts`, `stamp.ts` and `panels.ts`;
`tests/post-*.test.ts` and `tests/create-entry.test.ts` hold them, and
`e2e/post-test.mjs` walks the tab in the web demo.

## Media pipeline

- Photos are baked with their filter on-device (GL snapshot), resized to
  ≤1440px JPEG, plus a ≤480px thumbnail for grids — both uploaded to
  Storage under `{user_id}/{post_id}.jpg`.
- The capture date is read from the file's EXIF at pick time and stored as
  `taken_at`. The amber date stamp shows *that*, not when the post was made
  — a stamp reading today's date on a photograph from last summer is simply
  wrong. Files with no usable EXIF date (screenshots, most videos, anything
  re-saved by an editor) fall back to the posting time.
- Videos (≤60s) upload as recorded with a poster-frame thumbnail — the
  poster is made whether or not it is uploaded, because a grid square can't
  play a movie. They live in the normal feed and grid; there is no
  video-specific surface. A clip is chosen where the photographs are, in
  the Post tab's roll and in LIBRARY; one over the minute is refused as it
  is chosen, and on iOS the refusal's TRIM opens the system trimmer, which
  cuts it to length before it is handed over.
- A video's filter is applied live on every play rather than burned into the
  file — burning it in means a server-side transcode VINTAGE doesn't do yet,
  and the original footage is kept intact meanwhile. Photographs are baked,
  so they carry their filter in the pixels.

  **Live filtering cannot use the `filter` style prop on iOS.** React Native
  implements only `brightness` and `opacity` of `filter` there; `saturate`,
  `contrast`, `sepia` and `grayscale` are parsed and then silently dropped
  (`RCTViewComponentView.mm`). Nothing errors — the video simply comes out
  untouched. `src/components/FilterOverlay.tsx` rebuilds the look out of
  `mixBlendMode` layers instead, which iOS does support: a grey plate in
  `saturation` mode to drain colour, `soft-light` for the warm or cool cast,
  `screen` for the fade, and an SVG radial gradient for the vignette.
  Contrast has no honest blend-layer equivalent and is left to the GL bake
  and to web. `FilterOverlay.web.tsx` keeps the CSS path, which is better
  where it works.
- `location` is the name of the place the author typed or chose — a town, a
  street, a bar. It is shown under the username beside the filter name. A
  place chosen from Apple Maps also stores that place's own point
  (`lat`/`lng`/`place_id`), which pins the post on the author's map; the
  photograph's or the phone's own point is never stored (see Places below).
- Storage policies only allow writes inside your own `{user_id}/` folder —
  no member can modify another member's files or rows (see
  `0003_rls.sql` / `0004_storage.sql`).

## Messages

One-to-one only. No groups, no broadcasts, no requests folder: a member you
can see is a member you can write to. A message carries words, a shared
photograph, or both — the send icon on a post opens a list of the members
you follow and drops the photograph into their thread.

Row-level security gives the two people in a conversation the only read
access there is. **No policy lets a third member read a thread, admins
included** — moderation acts on reports, not on private correspondence.

## Private accounts

A member can make their account private (Settings → Private account). From
then on:

- Following them becomes a request they approve by hand, one at a time.
  The follow button reads "Requested" until they do.
- Their photographs are visible to themselves and to accepted followers.
  This is enforced in the `posts` select policy, not just in the UI, so it
  holds for explore, profiles, the feed and any direct query alike.
- Follower counts only count accepted follows.

Declining a request deletes the row rather than recording a rejection — a
request that was turned down can simply be made again.

## Likes

A photograph's likes are its author's to see. Everyone has the heart, the
double tap and their own "liked it"; only the author sees how many, and
who.

- **The count is on your own photographs only**, on every surface that
  shows a photograph's actions: a card on Home and in a member's gallery
  (`src/components/PostCard.tsx`, told who is reading by `viewerId`) and a
  photograph's own page (`app/post/[id].tsx`). Under anyone else's there
  is no line at all — no number, nothing for VoiceOver. The rule is one
  helper, `src/utils/ownLikes.ts` (`seesLikes`, `likesLine`), which the
  Editorial card uses too.
- **"No likes yet"** stands quietly in the count's place on your own
  photograph until the first like, at the count's own height, so the first
  like changes the words and never moves the card.
- **Tap the count for who liked it** (`app/likes.tsx`), newest first, fifty
  at a time as you scroll (`fetchLikersPage`, a keyset on the like's time
  and member), with "Only you can see who liked your photograph." above the
  names. A member on the other side of a block is not listed; a page whose
  every member is hidden is read past, so a page of them never ends the
  list early. Their likes still count, though (a block takes no like
  away), so the list can be shorter than the count, and a photograph liked
  only by members you have since blocked says "No likes yet" here under a
  count of one or more. The screen refuses a photograph that is not yours.
- **The database holds the same line** (0042,
  `supabase/migrations/0042_likes_read_by_the_liker_and_the_author.sql`):
  a member reads a like only when it is their own or the photograph is
  theirs, on top of 0028 (only with its photograph) and the block rules.
  `posts.like_count` is a column of the photograph and is still readable
  with it; the app draws it only for the author.

## Explore

A second surface under Search: every photograph the viewer is allowed to
see, newest first. No ranking, no "for you", no engagement signal of any
kind — the only reason a picture is near the top is that it was taken
recently. Your own posts are left out, because explore is for finding other
people.

The field above it finds members from the first letter (`src/utils/memberSearch.ts`).
One letter brings the usernames that start with it, read as a range of the
username index, so it reads a page of members however large the club grows;
names and the middles of words join from the second letter, when the reads
of them are narrow enough to be worth it. Usernames that start with what was
typed come first, then names with a word that does, then the rest; within each,
who you were just looking at, who you follow and who follows you
(`src/utils/searchRank.ts`). While the next answer comes, the last one stays,
narrowed to what is typed, so the list neither blanks nor shows anyone the
letters no longer find.

## Nominations

A member does not hand out a referral link. They put someone's name
forward, and that person is admitted on their word — no queue, no review —
with the app recording permanently who vouched for them. From 1.3 each
invitation is made for one person and lets one person in (0053); nothing
about that person is kept unless they join. Nothing refills a member's
invitations by itself: an admin gives a member more (Admin → Launch, or
Members → Invites).

The one-shot codes of the first builds are still in a table called
`invites`, kept for its history; the one-person invitations of 1.3 are in
`invitations`. Everything a member sees is framed as nomination.

## Moderation

Reports (post/comment/member) flow into an admin queue. Admins can warn
members (a note appears in their activity), suspend/reinstate accounts and
remove content — every action is a deliberate human decision recorded in
`moderation_actions`. **Nothing bans or removes automatically**, and no AI
judgment is involved anywhere.

From 1.3 admins can also delete an account that is not an admin's or a
house account's: Admin → Members → Delete, shown only for an account that
is not approved (a member is suspended first), or Delete account on an
application that is not approved. It is asked twice, with why: Under 18,
Impersonation or spam, or Something else (`src/utils/deleteAccountAsk.ts`).
From 0054 the server holds to it too: `admin_delete_account` answers an
approved account "A member is suspended first, in Members.", whichever
screen asked. `admin_delete_account` (0051) suspends the account at once and records the
deletion in `account_deletions`: when, why, which admin, the status it had
and its membership number, never its name, email or anything it posted.
Version 6 of the `push` function, through its `purge` door, then removes
the account's files from `media`, `thumbnails` and `avatars` with the
Storage API and has the database delete the account as Delete my account
does (`finish_account_deletion`, the service role's alone); a deletion not
finished is asked for again every ten minutes (`vintage-deletion-retry`).
Version 6's nine doors are listed in `supabase/functions/push/index.ts`;
version 7 (1.4) keeps all nine and changes only a comment's notice (below).

From 1.2 anyone, member or not, can ask for something to be removed at
`/takedown` on the website (intimate images, copyright, other; 0046). Each
request is one report in the same queue, with a 48-hour clock for
intimate images (an in-app report with the reason "Intimate image shared
without consent" gets the same clock). A photograph the admins remove has
its files moved to a private bucket (0047, push version 5). The procedures
are in [`SAFETY_OPERATIONS.md`](SAFETY_OPERATIONS.md).

Launch (1.3). Admin → Launch (`app/admin/launch.tsx`, `admin_launch()`,
0050) shows: the circles an admin names, with the size each is meant to
hold and the members marked as belonging to it (`circles`,
`circle_members`: members only, admins only, nothing about anyone outside
the club); members who have taken up every invitation, the latest first
and nothing else about them (not their followers, follows or posts),
leaving out anyone whose invitations an admin took down, with a one-tap
Give more through `admin_set_invite_quota`; how many applications wait and
for how long (marked from the fifth day, as Applications marks them); and
each member who joined in the last 30 days, with three numbers from their
first seven days, worked out from follows and posts, never from opening
days or anything a member looks at.

## Movie (1.4)

Movie is the sixth way a profile reads, and the last on the toggle:
Posted · Timeline · Eras · Map · Places · Movie. Taken left the toggle in
1.4; the taken order lives on where it is used (the gallery's
`sort=taken`, an era's gallery, the eras' fallback, old links).

The film is called a documentary. The view is its cover (the newest
photograph, with one word written on it in white at its foot on the left,
"Documentary", in the app's plain type, the face of the profile's name
and buttons, and a small play mark in the corner across from it; not the
grid's own small mark for a film beside it; no shade, grey bar or
gradient over the photograph, only a soft shadow under the word's
letters; no line of years or counts under it, and the member's name left
to the page's header, the title card and VoiceOver), on your own page in
December and January one plain line into your year ("Your 2026 in film"
and a chevron), and then the chapters by the year as build 68 drew them:
strips of film, oldest first, each its name in the serif (or, for the
photographs no era holds, the year alone, an Interlude) over its span and
count in the typewriter's capitals ("JUN 2019 · 3 SCENES"), a hairline
over each, its frames between two rows of sprocket holes, this week's
frames edged in amber; a tap on a frame plays from there. That the film
is cut again with every post is said on its last card ("Re-cut every time
you post."). The toggle still calls the view Movie: "Documentary" is
eleven letters to Movie's five, and the six views would no longer fit
side by side on a 390-point iPhone.

The player comes up over the whole screen in the dark room, in the
editorial page's type as build 68 set it: a 3-2-1 leader, a title card
("VINTAGE presents", the name, and "Documentary, 2019 – 2026" in the
serif's italic), a card for each chapter, then each photograph as a scene
with a slow pan, its place and date above in the typewriter's tracked
capitals ("LISBON · JUNE 2019"), its caption below in the serif's italic.
No grain, haze, noise or shade is laid over anything. On a photograph
there is only the post's own amber date stamp, where the post has one
(and a filter not baked into the picture, drawn as the feed draws it);
over the stage, only the word "Paused" on a small solid tag while the
film waits; and above the stage, the story bars (one a chapter, chapters
sharing one past 24) and the close control (×). Tap right for the next, left for the
one before, the middle to pause; hold to wait; swipe down or the × to
leave. "To be continued." and Watch again at the end. Silent, on purpose.

The player, Year in Film and the photo inspector come up over the page
(`presentationStyle="overFullScreen"`, a fade), not full screen. Build 68
presented them full screen: iOS takes the presenter's views out of the
window for a full-screen modal and puts them back on dismiss, and the tab
pager (a `UIPageViewController` whose frames React Native does not own)
kept the displaced frame, so the profile came back with a gap at the foot
of the page. Over full screen, the page underneath is never taken out or
laid out again; each of the three is opaque, so it looks the same
(`tests/modal-presentation.test.ts` fails on any modal presented full
screen). The film and Year in Film also leave the status bar showing, its
words light over the dark: with the status bar set app-wide
(`UIViewControllerBasedStatusBarAppearance` is off), hiding it in the
film hid it for the whole app, the profile under it included. Apart from
that, on the Profile tab Movie's list leaves only its own margin at its
foot (`pageFoot`, in `src/navigation/pageFoot.ts`): the tab bar under it
already clears the home indicator, where build 68 cleared it twice.

It updates itself: `composeReel` (`src/utils/movie.ts`) cuts the film from
the rows the grid already holds, the chapters being the eras as `editEras`
arranges them (the author's names and moves), every time they change. The
photographs no era holds (undated, or alone in their place or season and
year) play in a chapter of their own under the year alone (an Interlude,
one per year, in the code), placed in time among the chapters. Nothing is stored and there is no query of its own, so a report,
a block or a delete leaves Movie as it leaves the grid, a locked page shows
none, and a photograph you were tagged in stays in its author's gallery.
A film plays muted and looping over its poster, on the scene's own clock
(3 to 6 s), so a slow clip can never hold the film up.

Year in Film (your own profile, December and January): up to five cards,
all worked out from the same rows: how many you posted, the chapters you
added to, your places, the oldest photograph you posted that year (the
first taken, with a card only if it went up 45 days or more after it was
taken), and the day you posted most from (the capture day the most of the
year's posts share; how many were taken that day and never posted is not
known, so it is not called the day you photographed most). Photographs
and films are counted apart on every card. "Who you photographed most" is
not there (tags across a member's photographs are read nowhere, and it
would be about other members), and neither is "the day you went back to
most" (how often the Memory Room opens on a day is not recorded, and the
Privacy Policy says what you look at is not noted).

Every movement is React Native's `Animated` on the native driver (each
item's clock is a value of its own, so a bar never starts full); the
scenes draw the feed's 1440 px copy over the grid's copy, kept on disk
only, with the next scenes fetched ahead; Reduce Motion stops the pans
and the leader's hand; at the largest text sizes a scene's photograph gets smaller
so its words stay on the stage, and Year in Film's words scroll (its tap
zones lie under them); VoiceOver hears the film as one adjustable
element, swiped up and down, and it moves on by itself only once asked to
play.
Tests: `tests/movie-reel.test.ts`, `tests/year-in-film.test.ts`,
`tests/movie-screens.test.ts`, `tests/movie-drawn.test.ts`, and
`tests/documentary.test.ts` (the view, the player and Year in Film drawn:
the cover's white word, the strips of film, the player's words and type,
the bars, how they come up and what they leave of the status bar, and the
list's foot).

Share your year (1.4, your own profile, December and January): Year in
Film's last card has one button, "Share your year", which the own profile
hands it on the iPhone app outside the demo. It opens `app/year-share.tsx`
once the cards have closed: a preview of a few still pictures, 1080 × 1920,
of your own photographs from that year, each drawn only as the 1.2 print
(`ExportCard`, through `src/components/share/YearStoryFrame.tsx`): a title
with your username, the count, the chapters and one chapter's photograph,
the places and one place's photograph (only with Places on), the oldest, the
day, and an end card with the carved V, "VINTAGE", "Members only" and
"vintagesocial.app". At most ten, each photograph once. Places are off
unless you turn them on: no place on any label, no places picture, the
oldest by its month alone, and a chapter the app named from a place shown by
its months. Date stamps follow each post's own choice. Leave out, Put back
and Change on each picture; Dark or Light paper. Share all or Share this
one: the posts are read again, each picture is captured alone off screen at
1080 × 1920, and the set goes to the share sheet at once through the native
`shareFiles` (`modules/vintage-video`); the pictures are deleted from the
phone when the sheet closes and again when the screen next opens. The rows
are the profile's own read of your posts, checked again as your own
(`src/utils/yearShare.ts`); no tags, likes, comments or captions are read
for it, there is no link, and nothing about a share is recorded. The web and
the demo show the preview alone. The plan and the geometry are pure
(`src/utils/yearShare.ts`, `src/utils/yearShareLayout.ts`); `shareFiles`
needs a TestFlight build to confirm. Tests: `tests/year-share.test.ts`,
`tests/year-share-screens.test.ts`.

## Requires credentials / external configuration

The launch checklist, with every step only the owner can take, is
[`APP_STORE_LAUNCH.md`](APP_STORE_LAUNCH.md) (5 November 2026). In short,
these need accounts or values that are intentionally not in this repo:

1. **Supabase** — production is `scfwowqsqrnzpknzurmm`, staging
   `omvezsrkjizxdfeogccw`. Builds read `EXPO_PUBLIC_SUPABASE_URL` /
   `EXPO_PUBLIC_SUPABASE_ANON_KEY` from the EAS "production" environment;
   locally from `.env`. Email confirmation is off on production on purpose
   (an applicant writes their application with the session sign-up returns).
   From 1.3 the email that resets a password needs a custom SMTP provider,
   the redirect URLs and the Reset password template
   (`APP_STORE_LAUNCH.md` step 4, "Release 1.3", item 2).
2. **EAS build settings** — also `EXPO_PUBLIC_INVITE_BASE`
   (`https://vintagesocial.app`) and `EXPO_PUBLIC_SUPPORT_EMAIL` (the address
   Settings → Support shows; Apple asks for a way to reach a person).
3. **Apple** — an Apple Developer account for TestFlight and the App Store.
   EAS is configured (`eas.json`); the bundle id is `com.vintage.social`.
   The purpose strings and the privacy manifest are in `app.json`;
   `tests/store-permissions.test.ts` and `tests/store-privacy.test.ts` check
   them against the code and the Privacy Policy.
4. **App icon & launch screen** — `assets/icon.png` is the VINTAGE mark (the
   V and its rule on cream, 1024 × 1024, no transparency). The iOS launch
   screen has no image: white on a phone set to Light, black on one set to
   Dark. `ios.splash` in `app.json` holds the same two colours (`#FFFFFF`,
   and `#000000` for Dark), because once a splash `image` is added Expo
   paints the launch in that colour set instead, and without the dark value
   a cold start in Dark would be white. The launch screen is native: it
   changes only with a full EAS build.
5. **Push notifications** — the `push` edge function and Expo's push service;
   the APNs key is held by EAS.
6. **The web** — Vercel serves the landing page, `/privacy`, `/terms` and
   `/support.html` from `public/` (`npm run build:legal` writes the last
   three from `src/legal/documents.ts`), plus the invitation and share
   pages (`api/`), and from 1.2 the removal form (`/takedown`) and
   `/support`. Server-only values (`SHARE_MEDIA_KEY`,
   `VINTAGE_INSTALL_URL`, and from 1.2 `REMOVAL_REQUEST_KEY` and
   `REMOVAL_CLIENT_SECRET`) live in Vercel's settings, and so do
   `APPLE_TEAM_ID` and `APPLE_BUNDLE_ID`: the association file
   (`/.well-known/apple-app-site-association`) answers 404 until
   `APPLE_TEAM_ID` is set. It opens `/i/*` in the app, and from 1.3
   `/new-password` too.

## Known first-pass limitations

- Video filter rendering: filter is stored, original footage is shown.
  Follow-up: server-side transcode (e.g. an edge function + ffmpeg worker).
- Storage buckets are public-read with unguessable paths; flip to signed
  URLs for fully private media. From 0047 a removed photograph's files
  leave them for the private `held` bucket.
- Seed media uses `picsum.photos` placeholder URLs (the client passes
  absolute URLs through), so the demo needs network access; real uploads
  go to Storage.
- `src/types/db.ts` is hand-maintained to mirror the migrations; once a
  project is linked you can regenerate with `supabase gen types`.


## Setup notes (September 2026 pass)

- **Migration `0016_invitations_and_places.sql`** — applied to staging and production. Adds `app_settings`
  (admin-only read; `default_invite_quota` seeded at 5, 10 on production since, and 50 from release 1.3's
  `supabase/production/20_invitation_allowance.sql`; set on the admin dashboard: the allowance approval
  grants), `redeem_invite_link(p_slug)` (returns a reason:
  `joined` / `already_member` / `unknown` / `own` / `closed`; atomic, retry-safe), the admin RPCs
  `admin_set_invite_quota(profile, n)` and `admin_set_default_invite_quota(n)`, and `posts.place_id`.
  Approved members who held fewer than five invitations were raised to five.
- **Places** come from Apple Maps through the local module `modules/vintage-places` (MKLocalSearch).
  The town each photograph was taken in is looked up as a profile's photographs load (and for a new
  post as it is published) and kept in a small file on the phone, so the Places view opens placed.
- **Nearby suggestions** (1.1, iPhone only): the Where sheet suggests named places, then the town,
  near the point the photograph records (`photoPoint` reads PHAsset's location for a roll, Memory Room,
  On this day or That night photograph; the system picker's EXIF for a LIBRARY pick), or near the
  phone once the member taps "Use my current location" (`src/utils/currentPosition.ts`, the app's only
  location request: While Using, from that tap). Nothing is attached until a place is chosen, and only
  that place's own name, id and point are stored. Web and Android keep a typed place. The files that go
  up from the iPhone carry no location of their own: photographs are drawn into a new bitmap, and every
  film is developed, and every share print exported, with an empty metadata list. A film posted from a
  browser goes up as it was recorded, metadata and all, and the Privacy Policy says so.
- **The tab pager takes one finger** through the local module `modules/vintage-pager`: two fingers are a
  pinch on a photograph or the timeline, never a swipe between tabs. A magnified timeline also holds the
  pager (and, on another member's profile, the stack's back swipe) while it is dragged.
  No API key or environment variable is needed. Web and Android keep a typed place with no point.
- **Invitation links** still use `EXPO_PUBLIC_INVITE_BASE` for the web landing page (`api/invite.ts`);
  without it the app shares `vintage://invite/<code>` and the code itself, which the recipient enters after
  installing (Landing → "I have an invitation", or the waiting screen → "I have an invitation").
- Native modules (`vintage-video`, `vintage-places`, `vintage-pager`, `react-native-maps`, `expo-location`) require a full
  EAS build; they cannot ship over the air.
- **Migration `0017_push.sql`** — applied to staging and production. Adds `push_tokens` and
  `notification_prefs` (both member-own under RLS), `activity.pushed_at` / `posts.notified_at`
  (once-only stamps), the `pg_net` + `pg_cron` extensions, triggers that hand every new activity row
  and every new post to the `push` edge function, and a daily `vintage-memories` job (15:00 UTC).
- **Edge function `supabase/functions/push`** — deployed to both projects. Sends
  likes (at most one per member per half hour), comments (with the words), follows and requests,
  tags, messages, welcome notes, "someone you follow posted", and one "N years ago today" a day,
  each honouring the member's toggles in Settings → Notifications. From version 7 (1.4, not
  deployed yet: `APP_STORE_LAUNCH.md`, step 4's "Release 1.4") a comment's notice is one line
  with no title, who and what they wrote: `chai commented “cool”`, the comment on one line and
  cut at a hundred characters, never inside an emoji (`commentNoticeBody`, `logic.ts`); one
  removed before its notice went says "chai commented on your photograph." as before. Activity's row says the same words (`src/utils/commentNotice.ts`),
  and never quotes a removed comment, an admin's Activity included. From 0052 and version 6, new
  photographs come at most one notice an hour: the first at once, as before; the rest combined
  into one notice once the hour is up ("mara posted 4 photographs.", "mara and ben posted 3
  photographs and a short film."), named by username and never a count of people
  (`postDigestBody`, `logic.ts`). One member's notice opens their page; more than one, Home.
  Dead tokens are retired automatically. The hook it is called through is the `push_hook` row in `app_settings`
  (`{"url": ".../functions/v1/push", "secret": "<push secret>"}`; a `"key"` left from before 0043
  is no longer read), set per project and never committed. The secret is made by the database (0040: a trigger gives the hook
  one whenever it is written without one, keeping the one it had), and a restrictive read policy
  keeps the hook from the API, admins included. The
  database sends it in an `x-push-secret` header and, from 0043, no key at all; the function
  (version 4, deployed with `--no-verify-jwt`, since the platform's JWT check understands only
  the legacy keys that stop working at the end of 2026) reads it from `app_settings` with the
  project's secret key (`SUPABASE_SECRET_KEYS`) and refuses any call without it
  (APP_STORE_LAUNCH.md, step 4, item 5).
- **Migration `0052_one_notice_of_new_photographs_an_hour.sql`** (release 1.3; not applied
  anywhere yet, APP_STORE_LAUNCH.md step 4, "Release 1.3"). `private.post_notices` keeps, for each
  member told of a photograph, when they were last told, up to when, and since when one is owed;
  nothing else, and it goes with the account (0054 adds which photographs are owed, until told). `post_notice_claim` (who of a photograph's followers
  to tell now) and `post_notice_digest` (the combined notices now due) are the service role's
  alone; the push function calls them. The job `vintage-post-digest` asks the push function every
  ten minutes, only when someone is due. Activity is unchanged: a new photograph files no Activity
  row. Proven by `supabase/tests/32_post_notices_0052.sql`; its way back is in its header.
- **Migration `0053_one_invitation_one_person.sql`** (release 1.3; not applied anywhere yet,
  APP_STORE_LAUNCH.md step 4, "Release 1.3"). `public.invitations`: one row per person a member
  invites, with a code, who made it, when, when it lapses (30 days), and who used it or when it was
  cancelled; nothing about the person it is for. RLS on, no policies, nothing for members or
  visitors: members reach it through `create_invitation`, `my_invitations`, `cancel_invitation`,
  `redeem_invitation` and `close_shared_link` (definer, empty search path, members only). One core,
  `private.take_up_invitation`, joins for both `redeem_invitation` and `redeem_invite_link` (1.1 and
  1.2, the new answers mapped to their five), keeping 0044's pair and notes and 0051's refusals. The
  shared links close at the end of the day in `app_settings('shared_links_until')`, set by
  `supabase/production/23_shared_links_until.sql`; the accounts in `shared_links_kept` (App Review)
  never close. Proven by `supabase/tests/33_one_person_0053.sql`; its way back is
  `supabase/tests/0053_rollback.sql`.
- **Migration `0054_a_closed_link_stays_closed.sql`** (release 1.3; not applied anywhere yet,
  APP_STORE_LAUNCH.md step 4, "Release 1.3", item 7). `close_shared_link` marks the link
  (`invite_links.closed_at`) and never deletes it, so a closed link stays closed on every build:
  1.1 and 1.2 are shown the same link with none left, `set_invite_slug` and `rotate_invite_link`
  refuse it, and nobody else can take its name. The App Review account's link is kept open by its
  username too (`private.shared_link_kept`), never shown to close and never closed. The three ways
  in hold the joiner's row while they read its status, so one account spends one invitation however
  many it tries at once. `private.invitations_held` counts the unused codes of the first builds as
  well. `private.post_notices_owed` keeps which photographs each member is owed a notice of, until
  that notice is sent (RLS on, nothing for members), so the combined notice counts every one, in
  whatever order the push function was asked. `admin_delete_account` refuses an approved account.
  Proven by `supabase/tests/34_closed_stays_closed_0054.sql` (two sessions at one moment among
  them); its way back is `supabase/tests/0054_rollback.sql`, run before 0053's and 0051's, whose
  files stop, changing nothing, if run out of order.
- **iOS delivery needs an APNs key in EAS**: run `npx eas-cli credentials --platform ios` on the Mac,
  choose the production build profile → *Push Notifications* → set up a key. Without it tokens are
  filed but Apple delivers nothing. `expo-notifications` is native, so this is a full EAS build.
- **Sharing outside VINTAGE** — the send (paper plane) sheet opens with "Share outside VINTAGE", from
  1.2 on the member's own photograph only: only the member who posted a photograph can share it outside.
  On anyone else's the sheet offers sending it to a member and nothing more, and `app/export.tsx`
  refuses it, for admins too (`src/utils/shareOutside.ts`). A photograph leaves as a *print*: paper
  (light, or the dark print's black), a margin, and a label with the wordmark, place · date, and the
  member's name; a "Story" shape puts the same print on a 9:16 page.
  Stills are captured on the phone (`react-native-view-shot`) at 3× a 540-point card; films are
  branded natively by `modules/vintage-video` (`brand`) — the same paper and label painted around the
  moving picture with Core Animation, sound kept — then handed to the system share sheet
  (`expo-sharing`). VINTAGE posts nothing itself. Both packages are native: full EAS build required.
  From 1.4, Share your year (see Movie (1.4)) sends a year's pictures, each photograph on them as the
  same print, through `modules/vintage-video`'s `shareFiles`, from the member's own profile only.
- **Migration `0020_photos_baked.sql` — applied to STAGING. NOT YET APPLIED TO PRODUCTION.** One
  statement, idempotent: it marks every photograph posted so far as `filter_baked = true`, which they
  all were (the darkroom has always baked a photograph before upload; the column was added for video
  and defaulted to false). It matters now because the darkroom can post a photograph *unbaked* when
  the filter renderer fails on the phone — never ready, context lost in the background — instead of
  refusing the post; such a photograph is `filter_baked = false` and wears its film on screen
  (`needsDisplayFilter`). Until 0020 runs on production, the build that carries this would apply the
  film a second time to every existing photograph. Run it (SQL editor, whole file) before shipping.
- **Migration `0022_era_edits.sql` — NOT YET APPLIED, to staging or production.** Additive and
  idempotent: one table, `era_edits`, a row per member holding their own names for their eras and the
  photographs they moved between them, read by exactly those who may see the member's photographs
  (the posts policies, mirrored) and written by the member alone. Until it runs, Eras are drawn
  automatically as before and the EDIT control on your own Eras is not offered; nothing breaks. Proven
  locally by `supabase/tests/07_era_edits.sql`.
- **Posting never fails because of the darkroom or the network.** Uploads and the post insert retry a
  dropped connection three times (`src/utils/retry.ts`); a retry told the file or row already exists
  counts as success, since the id was chosen on the phone. Once the row is in, nothing that follows —
  tags, cache warming, the profile re-read — can turn into "Couldn't publish".
- **A review of the last several commits, twelve findings fixed.** The post pinch now lives on a plain
  View around the Pressable (a Pressable's own handlers had overridden it, so a pinch read as a press),
  reads the fingers in page coordinates, and an offscreen card can no longer start playing after a
  retry. The timeline holds the tab pager only while its screen is on view, and its flick carries real
  momentum. A clip posted with no film still goes through the bake, which caps its size and brings HDR
  to standard range. Online means connected, not a third party's reachability probe. A thread polls
  only while on view, and the photographs shared in it are read once and kept. Baked films stay H.264,
  since a shared film also plays in browsers. Search counts a fresh follow at once and shows nothing of
  the last term under a new one. The profile re-read never stacks, and "Check status" says when the
  check itself failed. The darkroom's keyboard is compensated once.
- **Further polish.** The invitation card's rule is a hairline. "Members only" is half its former size
  everywhere it appears. The timeline's pinch keeps the point between the fingers under them in both
  directions: sideways by shifting the line, up and down by *lifting* it — what that pushes above the
  line's top is clipped there, under the profile, which never moves; a finger dragged down brings it
  back, and a zoomed line can be dragged freely with a flick. A photograph in the feed or on its page
  zooms under the fingers, follows them, and may grow over its frame while held, springing back on
  release. "Check status" on the waitlist screen re-reads the profile and says what it found (a member
  let in is taken in; anyone still waiting sees the time of the check) instead of replacing the screen
  with itself.
- **A long pass of small things, each verified.** The profile line says `MEMBER · NO. 00027` for every
  number (the word is the same for everyone; the number says how early). The timeline's pinch and, once
  zoomed, a one-finger sideways drag with a flick belong to the line alone: the tab pager is held still
  while the line is on screen (`src/utils/tabSwipe.ts`, read by the tabs' `swipeEnabled`), so a gesture
  never shifts the screen or changes tabs, and the page is never scrolled by a pinch, so the profile
  above does not move. Places opens on the towns the session already knows instead of placing again. The
  view switch is labelled "Profile view:". Baked films are HEVC where the device can encode it, with
  more room before the bitrate is lowered, so a long clip is no longer soft; a clip that will not start
  is asked again when the player says it is ready, given one more try on an error, and shows a play mark
  a beat later — one tap starts it. The invitation card on Invitations is ruled around in ink. "Members
  only", thin, italic and faint, sits under the wordmark on the invitation card, the invitation screen,
  the web invitation page and every exported print (`tagline` in `exportLayout`, drawn on screen and on
  film), and the print's app icon carries a faint shadow so it reads as an icon. Place search merges
  Apple's type-ahead completions with the full search, so "bar pi" already offers Bar Pitti. Pinch a
  photograph in the feed or on its page to look closer; it springs back. The count under your own
  photograph opens who liked it (`app/likes.tsx`), on your own posts only (since round 26 only your own
  posts show a count at all: see "Likes"). Member search puts the people
  you were just looking at first, then who you follow, then who follows you (`src/utils/searchRank.ts`).
- **The darkroom's keyboard goes away with a drag** down the page (`keyboardDismissMode="interactive"`),
  and the caption is kept above it while it is up; the Done bar remains. **A new portrait shows at once
  everywhere**: it is uploaded under a fresh key (`{uid}/avatar-{time}.jpg`) rather than overwritten in
  place, so no cache between the bucket and the screen can hold the old face; the previous file is
  removed best-effort. **The print's credit says MEMBER** for every number (`@chai · MEMBER NO. 00027`);
  the founding designation stayed on the profile then (since 0041 the profile says MEMBER too). **The timeline's pinch never moves the page**: the line
  grows from its top and about the fingers sideways only, so the profile and its counts stay put.
- **No film is a choice.** The tray begins with "None" — the photograph as it was taken — and starts
  there. It is a real stock in `presets.ts` (`NO_FILTER_ID`, neutral adjustments, no artifacts), so the
  shader is an identity and a "none" photograph bakes to itself; a "none" clip skips the bake and is
  posted as recorded, marked baked.
- **The timeline's pinch belongs to the line.** It is claimed only when both fingers are on the rows
  below the profile header; a pinch that began on the header, the counts or the view switch is left to
  the page, where it used to zoom the line and jump the page beneath the profile.
- **A glitch pass over the app** (one read-only sweep, every finding verified in the code before it was
  fixed): signing out from the waitlist screen no longer crashes (a hook declared after an early
  return); a token refresh on a flaky connection no longer bounces an approved member to the waitlist
  (the profile is re-read by member id, kept on a failed read, retried until it lands); a like is
  written into every cached copy of the post once it lands, so counts no longer double after a refetch
  and hearts hold across screens; hearts and comment previews no longer blink when the feed loads a
  page; failed reads say "Couldn't load — try again" (`LoadFailed`) instead of "Member not found", "This
  photograph is gone" or a quiet start; a conversation opens at its newest message and picks up replies
  while open; a long grid's gallery no longer stays blank past the eightieth photograph; comment,
  message, follow, request, un-tag and delete failures are said rather than swallowed; your own counts
  refresh on follow and on pull; sign-out works offline and clears the cache for the next account on
  the phone; sharing to several members never sends twice; a second tap on the Create tab no longer
  opens the darkroom twice; search keeps its results between keystrokes; a video memory shows its
  poster; the viewer opens on the tapped photograph from the first frame; the heart and sound marks
  are legible on the dark print. The query client retries transient failures, refetches on return from
  the background and resumes when the signal returns (`@react-native-community/netinfo`).
- **Photographs are posted at their own shape**, between 4:5 and 1.91:1 like a photo feed, not cropped
  square. The square came from the system photo editor, which on iOS crops to a square whatever
  aspect is asked for; the picker no longer opens it for photographs (the darkroom frames the picture
  itself, cover-fit into the clamped frame) and every photograph is decoded upright through
  `prepareForDarkroom` first. The profile grid still shows square tiles; the feed, the post page, the
  gallery and the timeline show the frame the photograph was posted in.
- **Migration `0019_shares.sql` — applied to staging and production.** It adds `post_shares` (one 32-hex token per shared post, minted by the database from
  a UUID, author-only, revocable), `share_events` (the loop counted: `share_started`, `link_created`,
  `page_opened`, `membership_requested`), and five functions: `create_post_share` / `revoke_post_share`
  (members, own posts only), `live_share_post` (internal: the one rule — live share, live post,
  approved author), `shared_post` (anonymous, by token, the page's metadata: kind, shape, place, date,
  username, has-poster — never a path), `shared_post_media` (the file, only to a caller holding the
  server key) and `record_share_event` (anonymous, only `membership_requested`, only for a live
  token). No existing policy or grant changes. **The file is idempotent**: every statement is
  `if not exists`, `drop … if exists` or `create or replace`, so running the whole file again on a
  database that already carries an earlier version (as staging did) is safe and ends in the same
  state — that is how staging was brought up to date. The anonymous functions appear in the Supabase
  advisor list next to `invite_link_owner` and `username_available` for the same reason: the public
  page calls them before anyone is signed in.
- **Share links** are `https://vintagesocial.app/s/<token>`, served by `api/share.ts` (Vercel) from the
  pure HTML in `src/share/publicPage.ts`: the photograph alone, "FROM <NAME>'S ARCHIVE", date, place,
  two lines about the club, "Request membership" (→ `/s/<token>/request` → `/apply`) and "I have an
  invitation" (→ `/invite`). No profile, likes, comments or other posts are reachable. A revoked share,
  a deleted post, a suspended author or an unknown token all render the same "no longer shared" page
  (404); a database outage renders "cannot be shown just now" (503). Redeploy Vercel after pulling so the
  `/s/:token` rewrites in `vercel.json` are live. The app copies the link to the clipboard only for the
  Story shape, right before the share sheet opens; Instagram accepts the image alone, and the link
  sticker is added by hand from the clipboard (Apple and Instagram offer no way to pre-fill it).
- **The picture behind a share link is served by VINTAGE, not by the store.** The page never carries a
  Supabase Storage address: its `<img>`/`<video>` and `og:image` point at `/s/<token>/media` (and
  `/s/<token>/poster` for a film), served by `api/share-media.ts`. On every request that function asks
  the database (`shared_post_media(token, key)`) whether the token is still live — share not turned
  off, post not removed or deleted, author still approved — and only then fetches the file and streams
  it through with an allow-list of headers (type, length, range; `no-store`) and a generic filename. No
  redirect, no path, no store header reaches a browser. So "Turn off" stops the picture as well as the
  page. The buckets themselves are unchanged and the app's own media loading is untouched.
- **Only our server can learn a file's path.** `shared_post_media` is callable with the anon key (the
  server has nothing else), but answers only when the call carries the server key, whose SHA-256 is
  the `share_media_key` row of `app_settings` (admin-readable only). The key is the **server-only
  Vercel environment variable `SHARE_MEDIA_KEY`** — no `EXPO_PUBLIC_` prefix, so it is in no app or
  web bundle — and travels in one request body from the Vercel function to the database. Someone
  holding a valid share token and the public anon key who calls the database directly gets an empty
  answer; `shared_post` (the page's metadata) carries no path; `posts` is readable by members only.
  Without the key configured the media route answers 503 and never asks the database. Set it once per
  project with `supabase/production/11_share_media_key.sql` (the file explains; only the hash is
  stored; never commit a key). The service-role key stays where it has always been: nowhere near a
  server we run. Two things remain true of any shared picture: a copy already downloaded or
  screenshotted stays downloaded, and in-app members still load media by its direct address as
  before. The rule lives in one SQL function, `live_share_post`, and is proved by
  `supabase/tests/05_shares.sql` (`npm run test:rls`; 55 checks, including a sweep of every function
  anon may execute) and by `tests/shareMedia.test.ts`.
- **The front door is the app's landing screen, with the V where the prints lay.** `vintagesocial.app/`
  serves `public/home.html`: the wordmark small in the top-left corner, the three ways in as words
  alone, each signed with the short rule ("Apply for membership" → `/apply`, "I have an invitation" →
  `/invite`, "Sign in" → `/sign-in`), and the footer (`/privacy`, `/terms`), set in HTML to the same
  tokens, type and measurements as `app/(gate)/landing.tsx` — and where the three prints lay, the
  centrepiece: the 3D VINTAGE mark made on Claude Design, the serif V from the app icon with its rule,
  cut in espresso (in white on the app's black page), turning slowly. The stage is transparent until the scene draws, so the page never
  flashes another colour. `tests/homePage.test.ts` holds it to that. The invitation page (`api/invite.ts`) is set the same way — the name in the corner, the turning V, "chai
  invited you to VINTAGE.", "Open VINTAGE" as words with the rule — and so are the two screens in the app
  that carry an invitation (`app/(gate)/invite.tsx`, `app/invites.tsx`), which turn the same V (`MarkStage`, see
  **The gate**) where the engraved card was. The link-preview card iMessage draws
  (`public/invite-card.png`) is the same page at 1200×630. The scene lives in `public/3d/`: `stage.js` (a trimmed viewer — `minimal` mode, no export
  toolbar, nothing sent to a parent window) and `mark.js` (the model; `fill` sets its size in the
  frame), and `vendor/` (three.js r184 and its orbit controls, served from this site — the front door
  depends on no one else's CDN). The two scripts are referenced with a version query (`?v=4`) so a
  browser holding a week-old copy under the `/3d/` cache header picks up a new one on deploy; bump it
  when either changes. If WebGL is unavailable, the stage shows the same V flat as an SVG, so the mark
  is there even when it cannot turn. On Vercel, `scripts/web-entry.mjs` runs
  after the Expo export: the app's `index.html` becomes `app.html` (served by the catch-all rewrite for
  every app route) and the landing page takes `index.html`. Local tooling (`e2e/serve.mjs`) is untouched.
- **Places** is the fifth way a profile reads (Posted · Taken · Timeline · Map · Places). Photographs are
  filed under the town they were taken in — "New York", then "Bar Pitti · The Met · Central Park" small
  beneath, the country and the years — most photographed place first, the familiar squares under each.
  The town comes from each photograph's point through the phone's own reverse geocoder
  (`src/utils/reverseGeocode.ts`, one lookup per five-kilometre cell, remembered for the session, no
  permission, nothing written back); words with no point file under the words; photographs with no
  place at all sit last under "No place given". The grouping is pure (`src/utils/placeGroups.ts`) and
  tested. In the browser there is no geocoder, so places are the words as written.
- **Share card label** now reads, top to bottom on the right: PLACE (wraps to two lines, never
  truncated) · LONG DATE · `@name · FOUNDING MEMBER NO. 00027` (or `MEMBER NO. 10001`, or `@name`
  alone when no number has been assigned; later the print said MEMBER for every number, and since 0041
  it shows the number only for a member who chose to). Missing fields are omitted, never printed as "undefined".
  The app icon sits small in the card's bottom-left corner, on stills and on branded films alike (on a
  Story page it is raised clear of Instagram's reply bar).
