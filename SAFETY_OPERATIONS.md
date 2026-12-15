# Safety operations

What the admins do when someone asks for something to be removed, when an
image may show a child, and when a copyright notice arrives. It goes with
release 1.2: the removal form at `vintagesocial.app/takedown` (0046), the
48-hour clock and the Due section in Reports, and removed photographs held
privately (0047 and version 5 of the `push` function).

How to read it:

- Nothing here is legal advice, and a lawyer has not read it yet. Every
  sentence about what the law requires is marked **confirm with counsel**.
- A line that starts `OWNER: ` is for the owner to fill in, once. Until
  every one is filled in, the procedure is incomplete. Replace the words
  after `OWNER: ` with the answer and keep the marker, so the next reader
  can see what was decided.
- In SQL, `<id>` and `<username>` stand for the case in hand, and
  `<your username>` for the admin running it. In the templates, words in
  braces, like `{reference}`, are filled in for each reply.
- This file is in the repository. Never write a key, a password, a phone
  number, or a person's request or address into it.

## 1. Who is on duty

- An admin is on duty every day, with a backup who acts when the person
  on duty cannot within the day. Their names and phone numbers are kept
  in the duty roster, outside this repository.
- OWNER: the duty roster, with names and phone numbers, is kept in the founder's password manager, never in this repository.
- At least one admin's iPhone has VINTAGE's notifications on at all
  times: "A report is waiting." is how a request arrives. Check it once a
  week (iPhone Settings → Notifications → Vintage → Allow Notifications),
  and after every new phone or reinstall.
- Someone on duty reads support@vintagesocial.app at least once a day.
  Requests also come by email, and the form sends people there whenever it
  cannot reach the database, or a flood has reached its ceiling (section
  6).
- The clock does not stop for nights, weekends or holidays: 48 hours are
  48 hours from receipt. **Confirm with counsel.**
- Applications are answered within 7 days. Admin → Applications shows
  how long each has waited and marks one from its fifth day; Admin →
  Launch counts them.
- Not yet is the answer for anyone whose circle is not open: Waitlist,
  and their screen says "Not yet. VINTAGE opens one circle at a time, and
  yours isn’t open yet." Reject, which says "Not this time", is only for
  an impersonation or spam. A rejected account cannot take up a member's
  invitation either (0051). Someone under 18 is not rejected but deleted:
  Delete account on their application, or for a member already let in,
  Admin → Members → Suspend, then Delete, reason Under 18, confirmed
  twice. Their account is suspended at once and deleted,
  with everything of theirs, within a few minutes; the Privacy Policy and
  the Terms say an under-18 account is suspended and deleted.

## 2. The 48-hour removal (intimate images shared without consent)

The Take It Down Act (47 U.S.C. §223a), enforced by the Federal Trade
Commission from 19 May 2026, requires a platform to remove an intimate
image published without consent as soon as possible, and no later than
48 hours after it receives a valid request, and to make reasonable efforts
to remove the identical copies it knows of. **Confirm with counsel.**

**Receive.**

- Each request from the form is one report in Profile → shield →
  Reports, and every admin with notifications on is told "A report is
  waiting." (unless it was filed quietly: section 6).
- On 1.2, intimate requests, and in-app reports with the reason
  "Intimate image shared without consent", are in the **Due** section at
  the top of Reports, soonest first, each with "Remove by … · N hours
  left" (red under 12 hours, and "Past due" after the deadline).
- From 24 hours before a deadline, the database sends "A report is
  waiting." again for the next due request, once an hour, and at most
  every 6 hours for the same request, until it is handled. An intimate
  request filed quietly (section 6), or one whose first notice never went
  out, is also sent once it is an hour old.
  Those marked "possibly automated" come after the rest.
- A request that arrives by email runs on the same clock from the moment
  it arrives. Write the time it arrived and its deadline in your first
  reply, and work it from the mailbox. Also point them to the form, which
  gives it a place in Due, but never wait for them to use it.

**Triage within 24 hours.** Open every new request within 24 hours of
receipt (the Terms promise action on reports and removal requests within
24 hours) and read it whole: who, where, what, and the statements.

**Validity.** A valid request has four parts (47 U.S.C.
§223a(a)(1)(B); **confirm with counsel**):

1. a signature, physical or electronic, of the person shown or of
   someone authorized to act for them (the form's typed full name);
2. enough to identify the image and find it (share links, `/post/`
   links, usernames, a description);
3. a brief statement that the person shown believes in good faith that
   the image was published without consent (the form's statement, which
   it will not send unticked);
4. a way to reach them (the email address).

- Never ask for identification, a photograph of the person, or anything
  beyond those four parts.
- The form checks all four before it files a request. A request by email
  may lack one: if so, reply at once with "Need more" (section 7). The 48
  hours start when a valid request is received. **Confirm with counsel.**
  Do not wait for the clock: act as soon as the request is complete.

**Locate and remove.**

- When the request named a share link or a `/post/` link, the card has
  **View** and **Remove the photograph**. Removing tells the member who
  posted it only that it was removed, and why ("One of your posts was
  removed by the admins: Removed after report: Intimate image shared
  without consent"), never who asked. The card then reads "Removed" and
  stays open, so copies can be found.
- Otherwise use **Choose a photograph**: type the member's username (the
  card fills in the first @name, or `/user/` page link, the request
  gives), tap the photograph in
  their grid, and confirm "Remove this photograph?". From 0056 a member
  may change their username, and the name they leave is anyone's after
  14 days, so the name a request gives may be someone else's now. The
  lookup asks for both: who has the name now, and who left it last (for
  an admin, any name ever left). The sheet names the member whose
  photographs it shows ("elena.m’s photographs. They had the username
  elena.marchetti."). When someone has the name now and another member
  had it before, it asks which ("Two members"): take the one who had it
  when the photograph was posted. For anyone who had it before them, or
  "No member has or had that username.", see "A member by a username
  they had", below.
- **A member by a username they had** (0056: a member may change their
  username once every 14 days, and the name they leave is anyone's after
  14 days). Every change is kept with the account, until it is deleted.
  In the SQL Editor, read-only:

  ```sql
  select p.id, p.username, c.old_username, c.changed_at from private.username_changes c join public.profiles p on p.id = c.member_id where c.old_username = '<username>' order by c.changed_at desc;
  ```

  The first row is the member who left that name last; `p.username` is
  the name they have now, to type in Choose a photograph. A name may have
  been left by more than one member over time: take the one who had it
  when the photograph was posted (`changed_at` after the post's date). If
  someone has the name now, they are a different member from the one who
  left it, unless the first row is theirs.
- A removed photograph leaves the club at once, and its files move to the
  private store by themselves (section 5); a move that did not finish is
  asked for again every ten minutes. Nothing more to do with them.
- If nothing on VINTAGE matches, look further (Search, the accounts it
  names, Explore) before you reply with "Not valid" (section 7).

**Copies.** Remove the identical copies you know of: look through that
member's other photographs, every account the request names, and every
share link it gives, and remove each identical copy the same way (the card
counts "Removed: n"). 1.2 has no automatic matching of copies, so this is
done by eye.

**Copies outside VINTAGE.** A member can send their own photographs out
of VINTAGE as prints (Share outside, from 1.2) and, from 1.4, their year
as a few pictures of them (Share your year). VINTAGE keeps no copy of a
print or picture that was sent: that copy is on the service it was sent
to. A Share outside link is different: its page
(`https://vintagesocial.app/s/…`) is VINTAGE's own, and it stops showing
the photograph once the photograph is removed (or its member turns the
link off). Share your year makes no link. When a request is about such
a print, picture or link:

- Remove the photographs it shows in VINTAGE as above. That also takes
  down every Share outside link page for them, at once: open the link to
  check that it reads "This photograph is no longer shared."
- For a copy on Instagram, in a message or on another website, including
  the preview another service already made of a link, tell the person
  who asked that the copy they saw is on that other service, which
  VINTAGE cannot reach, and that the service's own reporting can take it
  down there.

The same goes for a copyright notice about such a copy (section 4).

**Suspect requests.** A card that says "possibly automated" (the form's
hidden field was filled in) was filed without a push. Read it before
acting, as any other. Never leave one unread, and never ignore one for
that line alone: a real person's request can be marked too.

**Record.** When it is done, **Mark handled** (the report is resolved as
"Handled: R-…"). A request that stays incomplete after you asked for more
is closed with **Not a valid request**, which asks first.

**Reply.** From support@vintagesocial.app only, never a personal address:
**Copy address** on the card copies the person's email and nothing else.
Use the templates in section 7. Never tell the member who posted it who
asked, and never tell the person who asked anything about the member
beyond what they already gave.

**Under 18.** If the person shown may be under 18, stop and go to
section 3: the image may then be child sexual abuse material, and the
duties are different.

**For build 64 admins.** An admin still on 1.1 (build 64) sees a removal
request as an ordinary report card. Its headline reads "removal", and its
details print the whole request (the reference, the deadline, who, where,
what and the statements). When a link matched, it offers View and Remove
content, and it always offers Dismiss. Remove content removes the
photograph as on 1.2, but on build 64 it also closes the request at once
(it moves to Resolved, "Content removed"). On build 64, removing a
photograph from any other card about it, such as a member's report, also
closes with it every removal request about the same photograph on the
pages already loaded. After either, open Resolved, find the request by
its R- reference (its details give the person's email address), look for
copies and reply (section 7) as for any other. A closed request has no
buttons, on 1.2 either: remove a copy by reporting it yourself (its "…"
menu → Report) and removing it from that report. Prefer handling removal
requests from 1.2 (TestFlight or the App Store) once you have it.
**Never Dismiss a valid request**: Dismiss closes it and removes nothing.
Build 64 has no Due section and no countdown, so read the "Remove by"
line in the details.

## 3. Child sexual abuse material and NCMEC

A provider that learns of apparent child sexual abuse material must report
it to the National Center for Missing & Exploited Children (NCMEC) through
its CyberTipline as soon as reasonably possible, and keep what it reported
for one year (18 U.S.C. §2258A). **Confirm with counsel.**

- Do not download, copy, forward or screenshot it, not even to show
  another admin or counsel. Look only as far as you must to decide.
- Remove it in the SQL Editor, never with a card's Remove buttons or
  Choose a photograph: those tell its member it was removed after a
  report, and why. This removes it with no note to anyone, and its files
  still move to the private store (section 5):

  ```sql
  update public.posts set removed_at = now(), removed_by = (select id from public.profiles where username = '<your username>') where id = '<id>' and removed_at is null;
  ```

  To find the photograph's id, by the member's username:

  ```sql
  select p.id, p.created_at, p.removed_at from public.posts p join public.profiles a on a.id = p.author_id where a.username = '<username>' order by p.created_at desc;
  ```

  Then close the open reports about it, which also tells no one:

  ```sql
  update public.reports set status = 'resolved', resolution_note = 'Handled', resolved_by = (select id from public.profiles where username = '<your username>'), resolved_at = now() where post_id = '<id>' and status = 'open';
  ```

  A request from the form that did not name the photograph keeps its
  card: close it with **Mark handled**.
- Hold it for a year rather than 90 days, at once:

  ```sql
  update public.held_files set preserve = true, keep_until = now() + interval '1 year' where post_id = '<id>';
  ```

  The year counts from the day the CyberTipline report is submitted (18
  U.S.C. §2258A(h)). If the report goes in on a later day, run the same
  line again that day. **Confirm with counsel.**

  A minute later, check that its files are held:

  ```sql
  select held_at, preserve from public.held_files where post_id = '<id>';
  ```

  It must show a time and `true`. If `held_at` is empty, the database
  asks again every ten minutes; if it is still empty after half an hour,
  tell the owner, who reads why in the `push` function's logs (section 5).

- Save the account's details straight away: a member can delete their
  account at any time (a suspended one from the waiting screen), and
  that deletes its email, profile and photographs (the held copy of one
  the admins removed stays, in the private store). The report needs
  them, and the law asks for what was reported to be kept for a year
  (18 U.S.C. §2258A(h)). **Confirm with counsel.** In the SQL Editor:

  ```sql
  select a.id as account_id, a.username, u.email, a.created_at as joined, p.id as photograph_id, p.created_at as posted from public.posts p join public.profiles a on a.id = p.author_id join auth.users u on u.id = a.id where p.id = '<id>';
  ```

  Put the row in the records (section 4, Records), never in this
  repository or a chat. Only the admins and counsel read it.
- Report it through the CyberTipline's portal for electronic service
  providers, as soon as reasonably possible: the account (username, email,
  account id), when it was posted, the photograph's id, and what was seen.
  What goes with the report, the file included, follows the portal's
  instructions and counsel's advice. **Confirm with counsel.**
- Record the CyberTipline report number with the details you saved
  (section 4, Records). Keep them for a year from the day the report was
  submitted, even if the member deletes the account. **Confirm with
  counsel.**
- Never delete an account in a CyberTipline case until its details are
  saved (above): Delete account on 1.3 removes its email, profile and
  photographs within minutes, as the member's own deletion does. A member
  is suspended first (below): Delete refuses a member who is not ("A
  member is suspended first, in Members.").
- Suspend the account (Profile → shield → Members → Suspend). Never tell
  the member why, or that a report was made. **Confirm with counsel.**
- If anyone is in immediate danger, call the police first.
- OWNER: pending — registration this week (ESP registration status and
  account)
- OWNER: pending — registration this week (contacts: counsel, and
  NCMEC's team for electronic service providers)

## 4. Copyright (DMCA)

A service keeps the DMCA's protection for what its members post only if it
has a designated agent registered with the Copyright Office, removes what a
valid notice identifies promptly, follows the counter-notice process, and
has, and carries out, a policy of ending the accounts of repeat infringers
(17 U.S.C. §512). **Confirm with counsel.**

**Designated agent.**

- Register one in the Copyright Office's online directory of designated
  agents. It costs a fee, and the registration lapses unless it is
  renewed every 3 years. **Confirm with counsel.**
- OWNER: pending — registration this week (agent name, address, phone,
  email, registration date)
- Publish them on the support page: in `scripts/build-legal.mjs`, replace
  the HTML comment that starts `<!-- OWNER: designated agent` with a
  paragraph that starts `<p>Designated agent: ` and gives the agent's
  name, postal address, phone and email (the email as plain words, not a
  link); run `npm run build:legal`; commit; redeploy the web
  (`npx vercel --prod`). The tests accept the comment or that paragraph.

**A notice.** It comes from the form (kind: copyright) or by email. A valid
notice has a signature; the work; what on VINTAGE infringes it and where;
a way to reach the sender; a good-faith statement that the use is not
authorized; and a statement, under penalty of perjury, that the notice is
accurate and the sender is the owner or authorized to act for them
(§512(c)(3)). The form asks for each. **Confirm with counsel.**

- Complete: remove what it identifies (section 2, Locate and remove; there
  is no 48-hour clock, but act within 24 hours, as the Terms say). Then
  tell the member, by email from support@vintagesocial.app with "Copyright
  removed" (section 7). Their email is in Supabase → Authentication →
  Users. The app itself tells them only "One of your posts was removed by
  the admins: Removed after report: Copyright notice".
- Incomplete: reply with "Need more".

**Counter-notice.** A member may answer with a counter-notice: their
signature; what was removed and where it was; a statement under penalty of
perjury that it was removed by mistake or misidentification; their name,
address and phone; and their consent to the jurisdiction of a federal court
(§512(g)(3)). **Confirm with counsel.**

- Send a copy to whoever sent the notice, with "Counter-notice received"
  (section 7), the member's name, address and phone included, as the
  "Copyright removed" template and the Privacy Policy tell the member.
  **Confirm with counsel.**
- Restore the material no sooner than 10 and no later than 14 business
  days after the counter-notice arrived, unless the sender has told you
  they filed a court action. **Confirm with counsel.** To restore, in the
  SQL Editor:

  ```sql
  update public.posts set removed_at = null, removed_by = null where id = '<id>';
  select public.push_event('unhold', '<id>');
  ```

  Push version 5 moves the files back from the private store. It refuses,
  and moves nothing, for a photograph marked to be preserved (section 5):
  a preserved file stays held whatever happens to the post. Check that
  the photograph shows again in its member's grid, and, a minute later,
  that its held record is gone:

  ```sql
  select count(*) from public.held_files where post_id = '<id>';
  ```

  It must be 0. If it is not, run the `unhold` line again: a file already
  moved back is skipped, and then the record goes. Until it goes, a file
  of the photograph may still be in the private store, and the photograph
  may show without it. If the photograph is removed again, its files are
  held again either way.

**Repeat infringers.**

- OWNER: 3 valid notices end a membership.
- Count valid notices per member in the records below. At that number,
  suspend the account (Profile → shield → Members → Suspend), tell the
  member by email, and, if the owner decides, delete it from Admin →
  Members (1.3: Delete, reason Something else), or as
  `APP_STORE_LAUNCH.md` step 10 describes. **Confirm with counsel.**

**Records.** For each notice and counter-notice: its reference (R-…), when
it arrived, what was removed and when, what was sent to whom and when, and
when anything was restored; and each CyberTipline report number, with the
account's details section 3 saves.

- OWNER: the records are kept in the founder's password manager, never in
  this repository.
- The Privacy Policy promises that a removal request is deleted a year
  after it is received (the database does this for its own copy), so keep
  your copies, the mailbox's included, no longer than that. Report
  numbers, dates and what was done may be kept without the person's
  details. A CyberTipline report is the exception: the account's details
  saved with it (section 3) are kept, even if the account is deleted,
  for a year from the day the report was submitted, and then deleted
  (the Privacy Policy says: for as long as the law requires). If counsel
  says something must be kept longer, change the Privacy Policy first.
  **Confirm with counsel.**

## 5. Held files

- When the admins remove a photograph, its files move to the private
  `held` bucket, and no member can reach them. Push version 5 also asks
  the CDN in front of storage to forget its copy at the old public
  address. With Smart CDN (Supabase's Pro plan and above) the old address
  stops answering within about a minute; without it, a copy the CDN
  already keeps can go on answering there for up to a year (photographs
  are uploaded with `max-age=31536000`), far past the 48 hours of
  section 2, so production must be on the Pro plan or above.
  `APP_STORE_LAUNCH.md` step 4 ("Release 1.2") checks the plan before
  the Privacy Policy goes live (item 5), and checks the old address on
  production once 0047 is applied (item 8): open a test photograph's
  public address until the answer shows `cf-cache-status: HIT`, remove
  the photograph, and two minutes later the same address must answer 400
  or 404, never 200 or HIT. Run that check again after any change of
  plan.
- A hold that did not finish is asked for again by the database every
  ten minutes (`vintage-hold-retry`, 0047), for every removed photograph
  whose files are not held five minutes after its removal. To see
  whether one is waiting:

  ```sql
  select h.post_id, h.created_at from public.held_files h join public.posts p on p.id = h.post_id and p.removed_at is not null where h.held_at is null and h.released_at is null and (h.media_path is not null or h.thumb_path is not null);
  ```

  It should list none, or only photographs removed in the last few
  minutes. One older than half an hour means its hold keeps failing: the
  `push` function's logs (Supabase → Edge Functions → `push` → Logs) say
  why, by the photograph's id. `supabase/production/18_hold_already_removed.sql`
  asks again for all of them at once, and is safe to run again.
- Each has a row in `held_files`. It is kept 90 days (`keep_until`) by
  default. `preserve = true` keeps it for the law: release never touches
  a preserved row, whatever its `keep_until` (section 3 sets it, with a
  year). So a preserved row is let go by hand, in the monthly routine
  below; nothing else ever clears it.
- The database releases what is due every day at 05:37 UTC
  (`vintage-held-release`, 0047): push version 5 deletes the held files
  whose `keep_until` has passed and which are not preserved, in batches
  of 100 and up to 1,000 a day, and sets their `released_at`. Nobody
  needs to run it. Deleting a member's account does not delete their
  held files: they are kept until `keep_until`, as the Privacy Policy
  says, and then released the same way. A photograph restored and live
  again is never released: its row waits for its `unhold` (section 4).
- Once its files are released, a `held_files` row keeps only the
  photograph's id, its kind and the dates (removed, held, kept until,
  released). Who posted it and where its files were are cleared, as the
  Privacy Policy says. **Confirm with counsel** how long that much may be
  kept. The release changes nothing else: the photograph's own row in
  `posts` (its author, caption, place and the path its file had) and the
  `moderation_actions` row of its removal (a removal made in the SQL
  Editor, as in section 3, writes none) stay, and go with the member's
  account, as the Privacy Policy also says.
- Once a month, in the SQL Editor, first list the preserved photographs
  whose year has passed:

  ```sql
  select post_id, keep_until from public.held_files where preserve and released_at is null and keep_until < now();
  ```

  For each, ask counsel whether it is still under a legal hold (for
  example, because law enforcement asked for it to be kept longer). When
  counsel confirms one is not, let the release delete it:

  ```sql
  update public.held_files set preserve = false where post_id = '<id>';
  ```

  **Confirm with counsel.** One that must stay longer keeps `preserve`,
  with a new `keep_until` counsel gives. The next daily release deletes
  the ones let go; to delete them now instead:

  ```sql
  select public.push_event('release', null);
  ```

  After a minute, check:

  ```sql
  select count(*) as released_in_the_last_hour from public.held_files where released_at > now() - interval '1 hour';
  select count(*) as preserved_but_released from public.held_files where preserve and released_at is not null;
  select count(*) as still_due from public.held_files where held_at is not null and released_at is null and not preserve and keep_until < now();
  ```

  `preserved_but_released` must be 0. `still_due` must be 0, apart from
  a photograph live again whose `unhold` did not finish (section 4). If
  it stays above 0 after the next day's release, the release is failing:
  the `push` function's logs say why.
- OWNER: the founder checks the preserved held files and the daily
  release on the 1st of each month.

## 6. Misuse of the form

- Over its quiet limits (5 an hour or 20 a day from one connection, or
  10 removal requests an hour from everyone together, not counting those
  marked possibly automated), a request is filed without a push: it is
  in Reports, and in Due if it is intimate, but no phone is told when it
  arrives. The limit for everyone together never makes an intimate
  request quiet. An intimate one filed quietly is still reminded of once
  it is an hour old, and again from 24 hours before its deadline, as in
  section 2. A request with the hidden field filled in is filed the same
  quiet way, and marked "possibly automated".
- Past its ceiling (30 a day from one connection, or 500 a day from
  everyone together), the form files nothing more: it tells the person it
  cannot reach us just now, and hands them their whole request as an
  email to support@vintagesocial.app, with the words to copy. A flood
  cannot fill the database, and a real request still reaches us, by
  email, on the same clock (section 2). While a flood lasts, read the
  mailbox more than once a day.
- The same request (the same email, kind, places and words) sent again
  within 24 hours is not filed twice; the sender gets the first reference.
- When the form is flooded: read the Due section first, then the rest of
  Reports by date, oldest first. Never close requests in bulk: a real one
  may be among them.
- A Vercel firewall rule against a flood is added only with the owner's
  approval, and never one that closes the form to everyone: the ceiling
  already closes it to a flood, and leaves the email open.
- The email channel, support@vintagesocial.app, always stays open, and the
  form's own fallback page sends people there when it cannot reach the
  database.

## 7. Templates

From support@vintagesocial.app only. Plain words, no promise the
procedure does not keep. **Confirm with counsel** before first use.

**Received** (to the person who asked).

> Subject: Your request {reference}
>
> We have received your request {reference}, and a person is reading it.
> {For an intimate image: If the image is on VINTAGE and your request is
> complete, we will remove it by {deadline, UTC} at the latest, with the
> identical copies we find.} We will write again when it is done. You do
> not need to do anything else.

**Removed** (to the person who asked).

> We have removed what your request {reference} identified{, and the
> identical copies we found}. The member who posted it has been told it
> was removed, not who asked. If you find it on VINTAGE again, reply to
> this message with where it is.

**Need more** (to the person who asked).

> Thank you for writing. To act on your request we need {what is
> missing: where it is on VINTAGE, as a share link, a username or a
> description / a statement that you believe in good faith it was shared
> without consent / your full name, as your signature / a way to reach
> you}. You can reply to this message, or use the form at
> vintagesocial.app/takedown. We act as soon as we have it.

**Not valid** (to the person who asked).

> We have read your request {reference}. We could not act on it, because
> {we found nothing on VINTAGE that matches what you describe / it is not
> about something on VINTAGE / what is missing}. If you can tell us more,
> reply to this message and a person will read it again.

**Counter-notice received** (to whoever sent the copyright notice).

> The member who posted what your notice {reference} identified has sent
> the counter-notice below. Unless you tell us, within 10 business days,
> that you have filed an action seeking a court order against the member
> about it, we will restore it between 10 and 14 business days after
> {the day the counter-notice arrived}.

**Copyright removed** (to the member).

> We removed your photograph from {date posted} after a copyright notice
> about it. If you believe it was removed by mistake or misidentification,
> you may send a counter-notice to this address. It must include your
> name, address and phone number; the photograph and where it appeared; a
> statement, under penalty of perjury, that you believe in good faith it
> was removed by mistake or misidentification; your consent to the
> jurisdiction of the federal district court for your address (or, outside
> the United States, any judicial district in which VINTAGE may be found),
> and that you will accept service of process from the person who sent the
> notice; and your signature. We send a copy of your counter-notice,
> with your name, address and phone number, to the person who sent the
> notice, as the law requires.

The Privacy Policy promises the member is never told who asked. If counsel
advises sending the notice itself to the member, change the policy first.
**Confirm with counsel.**

## 8. The school network

Not in 1.2: no part of it is built, and nothing in 1.2 sends a code or reads
a school address. Before it ships it needs:

- its own reviewed build, described to App Review;
- custom SMTP for the code emails, with SPF, DKIM and DMARC set up for the
  sending domain;
- the code email templates;
- `amr` confirmed on staging (that a code sign-in can be told from a
  password one);
- the Privacy Policy updated first, before anything reaches a phone.
