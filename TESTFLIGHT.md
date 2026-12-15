# VINTAGE → TestFlight

The repo side is done and verified. What remains needs credentials that only
exist on your machine: an Expo account, and Apple Developer / App Store
Connect access. Nothing below asks you to paste a secret anywhere.

| | |
| --- | --- |
| Bundle ID | `com.vintage.social` |
| Display name (home screen) | `Vintage` |
| App Store Connect listing | `Vintage Social` |
| Version | `1.4.0` (`app.json`; 1.1.0 is build 64; 1.2.0 is never submitted) |
| Build number | managed by EAS (`appVersionSource: remote`, `autoIncrement: true`) |
| Production profile | `distribution: store`, `environment: production`, `EXPO_PUBLIC_DEMO_MODE=0` |
| EAS project | `7d93bd28-2dec-4e7f-8f05-dc2f8c2ecd5f` (owner `chaikatz`) |

---

## Before the first build: two things that will otherwise bite

**1. ~~Link the project to EAS.~~** Done — `app.json` now carries
`extra.eas.projectId 7d93bd28-2dec-4e7f-8f05-dc2f8c2ecd5f` under owner
`chaikatz`.

**2. Set the production Supabase variables in EAS.** This is the one that
turns into a crash rather than a warning. The production profile sets
`EXPO_PUBLIC_DEMO_MODE=0`, and `src/lib/env.ts` throws at startup when demo
mode is off and there is no backend configured — so a build without these
installs fine and dies the moment you open it.

```bash
eas env:list production          # check first

eas env:set production --name EXPO_PUBLIC_SUPABASE_URL \
  --value "https://scfwowqsqrnzpknzurmm.supabase.co" --visibility plaintext

eas env:set production --name EXPO_PUBLIC_SUPABASE_ANON_KEY \
  --value "<anon key: Supabase → Vintage-Production → Project Settings → API>" \
  --visibility sensitive
```

(`eas env:create` still works but is deprecated in favour of `env:set`.)

That URL is production, deliberately — **not** the staging project
(`omvezsrkjizxdfeogccw`). Your local `.env` has no bearing on this: it is
gitignored, EAS uploads only what git tracks, and `.env.staging` — which is
tracked — is never auto-loaded, because Expo only reads `.env`,
`.env.local` and `.env.production`.

---

## Build and submit

```bash
eas login
eas build --platform ios --profile production
```

EAS will ask to create the iOS distribution certificate and provisioning
profile; let it. Then:

```bash
eas submit --platform ios --latest
```

It will ask for your Apple ID, the App Store Connect app ID for
`Vintage Social`, and your team ID. To skip the prompts on later runs, put
them in `eas.json` under `submit.production.ios` — Apple IDs and team IDs
are not secrets, so they are fine to commit; app-specific passwords are not,
and belong in `EXPO_APPLE_APP_SPECIFIC_PASSWORD` instead.

Processing in App Store Connect takes roughly 5–15 minutes after upload.
`ITSAppUsesNonExemptEncryption` is already `false`, so you will not be asked
the export-compliance question on every build.

---

## Installing it on your iPhone

1. App Store → install **TestFlight** (Apple's own app), sign in with the
   Apple ID on your developer account.
2. App Store Connect → **Vintage Social** → **TestFlight** → the build →
   under *Internal Testing*, add yourself as a tester. Internal testing
   needs no Beta App Review.
3. On the phone, open **TestFlight** → **Vintage** → **Install**.

The home-screen icon will read **Vintage**.

---

## Before submitting for App Store review

Everything review needs, in order, is in [`APP_STORE_LAUNCH.md`](APP_STORE_LAUNCH.md)
(5 November 2026, updated 6 November). The four gaps this section used to
list are closed for members: account deletion (Settings → Delete account),
blocking (a member's "…" → Block member), the Privacy Policy (in the app and
at https://vintagesocial.app/privacy), and the privacy label (section 3 of
that file, the same list as the app's privacy manifest). The Face ID purpose
string is no longer Expo's template; it says the app does not use Face ID.

The two review blockers found at the door are fixed on branch `r13-door`:
an account that is still waiting, was not accepted or is suspended deletes
itself from its waiting screen (Delete my account, two confirmations), and
the invitation says "By accepting you agree to the Terms of Use and Privacy
Policy". Before you build, check the branch you build has both ("Before you
build" at the top of section 2 of that file); steps 4 and 5 of its section 6
try them on the phone.

The database changes of the sweep (step 4 of section 2 there: every
migration from 0023 up, then verify script 12, then the `push` function's
redeploy, two files) are worth applying before anyone new joins, not only
before review. Releases 1.2 and 1.3 (0044 to 0054, and the `push`
function's 1.3 code) are the exception: 1.2 is not released on its own,
so on production they go in the order of "From 1.1 to 1.3" in that file
(just before its section 1), with the website between them, never in
number order.
Of the sweep's: 0038 stops any member making themselves an accepted
follower of a private account (and so seeing its photographs), and lets
a private member's Accept and Decline work. Both hold for the build
already in TestFlight too, because the database decides them. 0038 needs
nothing the others make, so it may be applied first, by itself, to close
that today (step 4, item 3).
