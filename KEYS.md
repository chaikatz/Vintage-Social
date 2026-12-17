# The members' keys: Wallet and Reception

Every accepted member holds a key. Keys are digital: there is no
physical key and nothing is handed over in person. Since build 78 (0058)
the club gives each member theirs itself, the moment they are accepted:
their own member number is its Nº, and Activity tells them: "You’ve
received your Vintage Key." A member finds it as **YOUR KEY**, right
above the invitation card on Invitations; on the key screen they can add
a card for it to Apple Wallet. The card shows the Nº and their name, and
a QR code. An admin opens **Reception** at an evening and reads that QR
with the iPhone's camera to admit them. **Admin → Keys** lists every
key, marks one lost or revoked, and issues a key by hand: to a member
whose key was lost or revoked (the club never gives a member a second
key on its own), or to an account with no member number, such as the App
Review account.

Builds 76 and 77 brought the keys in: an admin issued them by hand, to
the first hundred at once or one at a time. Build 78 has no bulk issue
and no key line on the profile.

This file is the owner's runbook for the server side: Apple's pass
certificate, the secrets, the order things go live in, a smoke test, the
way back, App Review, the certificate's renewal, and build 78's card and
0058 (sections 10 and 11). No secret value is written here or anywhere
in the repository; secrets go to Supabase only, by name.

What the parts are:

- **0057** (`supabase/migrations/0057_the_first_hundred_keys.sql`): the
  keys, the evenings, the admissions and Wallet's registrations, and the
  functions that read and change them. Each key has a random code for its
  card's QR (`door_code`: `VK1` and 64 hex characters), never the member
  number. The code leaves the database only inside the member's own signed
  card.
- **0058** (`supabase/migrations/0058_every_member_a_key.sql`): every
  accepted member given their key by the club, their own member number
  its Nº, the moment they are let in, and every member approved when it
  runs given theirs at once (section 11). A Nº is any whole number from 1.
  Admin → Keys refuses a Nº that is another member's number.
- **`wallet-pass`** (`supabase/functions/wallet-pass`): makes and signs the
  member's card, for their own live key only. The app calls it.
- **`wallet`** (`supabase/functions/wallet`): Apple's web service for the
  cards. Every card names it, so a later build can update or void a card
  already in Wallet. In build 76 it keeps the registrations and serves a
  card's latest version; it sends no pushes yet.

Until every one of the five secrets below is set, both functions answer
"not ready", and the app shows no Wallet button and nothing broken. Keys,
the key screen and Reception work without Wallet: Reception's "By name"
admits a member by hand.

## 1. Apple: the Pass Type ID and its certificate

In the Apple Developer account (Certificates, Identifiers & Profiles), as
the Account Holder or an Admin:

1. **Identifiers → + → Pass Type IDs.** Description "VINTAGE key",
   identifier for example `pass.com.vintage.social.key`. This is
   `WALLET_PASS_TYPE_ID`. It cannot be changed later without every card
   being added again.
2. **The Team ID** is in Membership details (ten characters). This is
   `WALLET_TEAM_ID`.
3. **The certificate.** On a Mac, Keychain Access → Certificate Assistant →
   Request a Certificate From a Certificate Authority, saved to disk (a
   CSR). In the Pass Type ID, Create Certificate, upload the CSR, download
   `pass.cer`, and open it so it joins the login keychain with its private
   key.
4. Export the certificate **with its private key** from Keychain Access
   (login → My Certificates → the Pass Type ID certificate → Export) as
   `pass.p12`, with a password of its own. Make the password plain ASCII:
   letters, digits and ordinary punctuation, with no accented letters,
   emoji or other symbols. It must not be blank: a blank secret counts as
   missing, so a `.p12` exported without a password leaves Wallet "not
   ready"; export it again with a password. Export the certificate named
   "Pass Type ID: pass.com.vintage.social.key", not an "Apple Development"
   or "Apple Distribution" one: the functions sign only with a certificate
   Apple's WWDR intermediate issued for `WALLET_PASS_TYPE_ID` and
   `WALLET_TEAM_ID`, in date, and answer "not ready" for any other.

Apple's intermediate, "Worldwide Developer Relations - G4", is built into
the functions (wallet-pass/logic.ts, checked against Apple's root and its
SHA-256 fingerprint), so it is not a secret to set.

Keep `pass.p12` (and any PEMs made from it) off shared drives and out of the
repository (`.gitignore` refuses `*.pem`, `*.p12` and `*.pkpass`). Anyone
who holds them can make cards in the club's name. If they are ever stolen,
write to product-security@apple.com and revoke the certificate in the
developer account. Revoking it breaks every card already in Wallet, so
every member adds theirs again after the new certificate is set.

## 2. The .p12, as text

A secret is text, so the `.p12` goes in as base64. In a terminal, from the
folder that holds it:

```sh
base64 -i pass.p12 | tr -d '\n' | pbcopy
```

That copies it, ready to paste. Nothing is printed and nothing is written
to disk.

## 3. The secrets

Five are required; with any one missing or blank, there is no Wallet
button. One is optional. On staging first, then production, with the
project's ref.

`WALLET_AUTH_SECRET` is made once for each project, the first time this
is run for it, and never again. Supabase cannot show a secret's value
once it is set, so keep it first: make it with `openssl rand -hex 32`,
and save what that prints in the password manager next to `pass.p12`,
named for the project (staging or production). Then set it from there.
Whenever this section is run again for a project (a renewal, turning
Wallet back on), paste the saved value: never make a new one.

The simplest way is the dashboard (Edge Functions → Secrets), one name at
a time, pasting each value. With the CLI instead, the values are typed at
prompts, so they stay out of the shell's history:

```sh
read -rs -p "The .p12's password: " P12_PASS; echo; export P12_PASS
read -rs -p "This project's WALLET_AUTH_SECRET, from the password manager: " AUTH_SECRET; echo; export AUTH_SECRET
npx supabase secrets set --project-ref <ref> WALLET_PASS_TYPE_ID=pass.com.vintage.social.key
npx supabase secrets set --project-ref <ref> WALLET_TEAM_ID=<team id>
npx supabase secrets set --project-ref <ref> WALLET_SIGNER_P12_BASE64="$(base64 -i pass.p12 | tr -d '\n')"
npx supabase secrets set --project-ref <ref> WALLET_SIGNER_P12_PASSWORD="$P12_PASS"
npx supabase secrets set --project-ref <ref> WALLET_AUTH_SECRET="$AUTH_SECRET"
# Optional: the back of the card's contact line (vintagesocial.app when not set)
npx supabase secrets set --project-ref <ref> WALLET_CONTACT=vintagesocial.app
unset P12_PASS AUTH_SECRET
```

| Name | What it is |
|---|---|
| `WALLET_PASS_TYPE_ID` | The Pass Type ID (step 1) |
| `WALLET_TEAM_ID` | The Team ID (step 1) |
| `WALLET_SIGNER_P12_BASE64` | `pass.p12`, the certificate with its private key, as base64 (section 2) |
| `WALLET_SIGNER_P12_PASSWORD` | The password `pass.p12` was exported with: plain ASCII (letters, digits, ordinary punctuation), and not blank. A blank secret counts as missing; if `pass.p12` was exported without a password, export it again with one (section 1, step 4) |
| `WALLET_AUTH_SECRET` | A random secret, made once and kept in the password manager: each card's token for Wallet's web service is worked out from it. **Never change it, unset it or make it again** once cards exist, not even to roll back: every card already in Wallet would fail the check for good, could never be updated or voided, and every member would have to add theirs again. |
| `WALLET_CONTACT` (optional) | The contact line on the back of the card |
| `WALLET_WWDR_CERT_PEM` (optional) | Only if Apple ever replaces the G4 intermediate before the functions are updated |

A project that already keeps the signer as PEMs can set
`WALLET_SIGNER_CERT_PEM`, `WALLET_SIGNER_KEY_PEM` (encrypted, as
`openssl pkey -aes256` writes it) and `WALLET_SIGNER_KEY_PASSWORD`
instead of the `.p12` pair; they are used only when neither `.p12` secret
is set.

The functions read them by name and never log a value. When one is
missing, the function's log says which name, and only the name. Keep
`pass.p12` and its password somewhere safe for renewal, with each
project's `WALLET_AUTH_SECRET` beside them.

## 4. The order

1. **The Privacy Policy and the App Store privacy label** say what 0057
   keeps: keys (Nº, holder, dates), admissions to evenings (who, which
   evening, when, which admin), and Wallet's device ids and push tokens.
   0057's header says so too. This is the owner's wording, and comes
   first.
2. **0057 on staging**, then on production, in the SQL Editor, as one
   script. Its RLS test is `supabase/tests/37_keys_0057.sql`.
3. **Deploy `wallet`**, then **`wallet-pass`**, both with the platform's
   JWT check off (each checks its caller itself):

   ```sh
   npx supabase functions deploy wallet --project-ref <ref> --no-verify-jwt
   npx supabase functions deploy wallet-pass --project-ref <ref> --no-verify-jwt
   ```

   Deploy them with the CLI, not the dashboard's editor: `wallet` uses
   `wallet-pass`'s files from the folder next to it, and the CLI bundles
   them.
4. **The secrets** (section 3). Until all five are set, the app shows no
   Wallet button; nothing else waits for them.
5. **Build 76.** Before the EAS build, on a real install (not a linked
   `node_modules`), run `npx expo install --check`: build 76 adds
   `expo-camera` for Reception, and its version must be the one SDK 54
   expects. Then the EAS build and TestFlight, as usual.

A build-76 app running before 0057 shows no key line; Keys and Reception
say they need 0057; the Wallet button never shows. Builds 75 and earlier
call nothing new.

## 5. Smoke test (staging, TestFlight)

1. **A member let in.** On staging, after 0058 (section 11), approve a
   test applicant, or take up a test invitation. In Activity they are
   told "You’ve received your Vintage Key.", and on Invitations
   **YOUR KEY** sits right above the invitation card. Tap it: their gold
   key, their member number as its Nº.
2. **Admin → Keys** lists the new key under its Nº, with the member and
   "Since" today. Find the member under **Issue a key by hand**: their
   row says "holds Nº 014", with no Issue button.
3. As the member, open the key. **Add to Apple Wallet**, then Add on
   Apple's sheet. The key screen says **In Wallet**. In Wallet, the card
   shows the whole key, the Nº, the name and the QR; its back shows
   "Keyholder since", the house line and the contact.
4. As an admin, **Admin → Reception**, New evening (today), then hold the
   card's QR in the frame: the member's portrait, first name, and "In at
   21:14".
5. Read the same card again: **"Already in since 21:14"**, in amber.
6. As the member, **Report lost** on the key screen. Read the card again
   at Reception: **"Reported lost on …"**. YOUR KEY is gone from
   Invitations, and approving or reinstating them gives them no new key.
7. **Issued again by hand.** Admin → Keys, find the member: "Nº 014
   lost", and **Issue Nº 014…**. Tap it and type another member's number
   first: **"Nº 015 is another member’s number."** Tap it again, keep
   their own number, Issue: they are told again, and YOUR KEY is back.
8. **The review account.** Find it: with no member number, the prompt
   asks for a Nº far above the members' own and shows the highest. Type
   one just above it: the confirmation says the member later given that
   number would receive no key of their own. Cancel (section 7).
9. In the function logs, `wallet-pass` and `wallet` say which database key
   they use, and nothing else about a member.

## 6. The way back

- **Wallet only:** unset one secret, the Team ID
  (`npx supabase secrets unset --project-ref <ref> WALLET_TEAM_ID`). With
  any one of the five missing, both functions answer "not ready" and the
  Wallet button disappears at once. Leave the other six as they are. Cards
  already added stay in Wallet; their QR still admits at Reception while
  the key is live, since Reception checks each card's code against the
  database. To turn Wallet back on, set `WALLET_TEAM_ID` again, from
  Membership details (section 1, step 2).
- **Never unset or make again `WALLET_AUTH_SECRET`**, even when rolling
  back: every card already in Wallet is checked against it for good, and
  a new one would leave them all unable to be updated or voided (build 77).
- **0058 only:** section 11.
- **Everything:** delete both functions
  (`npx supabase functions delete wallet-pass --project-ref <ref>`, then
  `wallet`), then run 0058's way back (section 11), then
  `supabase/tests/0057_rollback.sql`, in the SQL Editor. Builds 76 to 78
  then show no key, as before 0057. Every key, evening and admission is
  gone with it, so export what should be kept first.

## 7. App Review

The review account has no member number, so the club gives it no key:
the reviewer sees no YOUR KEY on Invitations, no key screen and no
Wallet button, unless an admin issues it a key by hand. That is the
expected state, and the review notes can say so:

> Keys are digital: every member accepted into the club receives one in
> the app (there is no physical key, and nothing is handed over in
> person). A member finds theirs as "YOUR KEY" above the invitation
> card on Invitations, and can add a membership card for it to Apple
> Wallet; admins admit members at the club's evenings by reading that
> card's QR code ("Reception", Admin). The review account holds no key.
> The camera is used for photographs and, for admins, to read a
> member's card at Reception.

Whether to issue the review account a key, so the reviewer can see the
key screen and add the card, is the owner's call. If it is issued one,
the note's "The review account holds no key." becomes "The review
account holds a key: YOUR KEY, above the invitation card on
Invitations." (Wallet then needs the secrets set on production.)

Its Nº: Admin → Keys refuses any member's number, and the prompt asks
for one far above the members' own, showing the highest (for example
9001 while the highest is No. 00312). A Nº just above the highest is the
next members' own: the member later given it would be let in with no
key of their own. The confirmation says so before it is issued, and if
it ever happens, 0058 leaves a warning naming that member (by id) in the
database's log; revoke the review account's key, then issue the member
their own number. Revoking it afterwards frees the Nº.

## 8. Renewing the certificate

Apple's pass certificates expire (check the date in the developer
account; set a reminder a month before). Apple says an expired
certificate leaves cards already in Wallet working, but no card can be
made or updated with it. To renew:
make a new certificate for the **same** Pass Type ID (section 1, step 3),
export it as a new `pass.p12`, and set `WALLET_SIGNER_P12_BASE64` and
`WALLET_SIGNER_P12_PASSWORD` again (sections 2 and 3). Keep
`WALLET_PASS_TYPE_ID`, `WALLET_TEAM_ID` and `WALLET_AUTH_SECRET` as they
are. No deploy is needed. If Apple issues a new WWDR intermediate, set
`WALLET_WWDR_CERT_PEM` too until the functions carry it.

## 9. What build 77 adds

- **Updates and voiding pushed to Wallet** (APNs with the pass
  certificate): a lost or revoked key's card turns void on the phone, and
  a card can change after it was added. Build 76 already keeps each
  card's registrations, so no member adds their card again.
- **Per-evening codes**: the card shows an evening's code, so a
  screenshot of an old card stops working.
- **The key's chip (NFC)**: reading the NTAG 424 DNA chip in each key at
  Reception. The tap's check is already written and tested
  (`supabase/functions/_shared/sun.ts`) and 0057 has the chip's columns;
  the reader needs the NFC capability in the signing profile, which build
  76 does not add.

## 10. Build 78: the Wallet card

The card is build 77's: the same style, colours, fields, QR and back.
Two things change.

- **The whole key.** The picture at the top right of the front is now
  the whole gold key lying flat, rendered from the 3D model: the bow with
  its V on the left, the shaft, the bit on the right. Build 77's showed
  only the round bow, which read as a coin. The picture is 3:2, the
  widest Wallet shows without cropping
  (`supabase/functions/wallet-pass/assets/README.md`).
- **The house line, by Nº.** Every accepted member now holds a key
  numbered as they are (0058), so a Nº can pass 100. On the back,
  Nº 1 to 100 keep "One of the first hundred keys. It is yours alone:
  show this card when you come." Every later Nº reads "Your key to
  VINTAGE. It is yours alone: show this card when you come." Both
  functions make and send a card for any Nº from 1; build 77's answered
  a Nº past 100 with an error.

To put it live, deploy `wallet`, then `wallet-pass`, as in section 4,
step 3 (with the CLI, `--no-verify-jwt`), **before 0058 runs** on that
project: with build 77's functions, a member numbered past 100 could not
add their card. The new functions work with 0057 alone too. The
secrets, the certificate and the web service are as they were: nothing
is set again, and no card already added stops working.

A card already in Wallet keeps build 77's picture: the club sends Wallet
no pushes yet, and `wallet` hands Wallet a newer card only once the key
itself has changed (lost, revoked). To see the whole key, the member
removes the card from Wallet (Remove Pass, in the card's details) and
adds it again from their key screen; its Nº and QR are the same as
before.

Smoke test, on staging after the deploy: add a card for a member
numbered 1 to 100 and one numbered past 100. Each shows the whole key at
the top right, its Nº and the member's name; on the back, the first says
"One of the first hundred keys", the second "Your key to VINTAGE".

## 11. Build 78: a key for every member (0058)

From 0058 the club gives every accepted member their key itself; nobody
issues keys to the first hundred any more.

- **Every member approved when it runs**, with a member number and not
  a house account, who never held a key, is given theirs at once, in
  member number order: their own member number as its Nº, issued by the
  club (no admin's name on it). Members who already hold one (issued by
  hand in build 77), or whose key was lost or revoked, are left as they
  are.
- **Each of them is told, once, as it runs**: "You’ve received your
  Vintage Key." in Activity, and its push. On production that is a
  notice to every member already approved, all at the same moment:
  choose when to run it.
- **From then on**, every member let in (an application approved, a
  link or an invitation taken up) is given theirs the moment they are
  let in, with the same note. A key that cannot be given never stops
  them being let in.
- A member whose key was reported lost or revoked is never given another
  on their own: an admin issues it again, in Admin → Keys (section 5,
  step 7). The App Review account and house accounts are given none.

The order, after section 10's deploy:

1. **Deploy `wallet`, then `wallet-pass`** on that project (section 10),
   before 0058: build 77's functions cannot make a card for a Nº past
   100.
2. **0058 on staging**, in the SQL Editor, as one script. It says
   "0058: n members given their key". A WARNING line, if any, names by
   id a member not given theirs because a live key already holds their
   number; settle each in Admin → Keys (section 7). What it does is
   tested against PostgreSQL by `supabase/tests/38_keys_0058.sql`, and
   0057 with 0058 over it by `supabase/tests/37_keys_0057.sql`
   (`npm run test:rls`).
3. **The smoke test** (section 5) on staging, with build 78 from
   TestFlight.
4. **0058 on production**, the same way, at the moment chosen for every
   member's notice.

Builds 76 and 77 keep working with 0058: a member given their key sees
it as one issued by hand, and Admin → Keys refuses, in its own words, a
Nº that is another member's number.

The way back: `supabase/tests/0058_rollback.sql`, pasted whole into the
SQL Editor (one transaction, safe to run again). While any key is
numbered above 100 it changes nothing and says so, as 0057 allows only
1 to 100. Otherwise it removes the trigger and 0058's two functions, and
puts back 0057's two admin functions and its check. The keys already
given stay, as if issued by hand, with their notes; a member let in from
then on is given none until an admin issues one. To undo 0057 too, run
this first (section 6).
