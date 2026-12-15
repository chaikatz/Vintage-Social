/**
 * The words VINTAGE stands behind, in the app's own copy.
 *
 * These are the same documents served at /privacy and /terms on the
 * invitation site (public/privacy.html, public/terms.html). Keep the two
 * in step: a change here is a change there. Plain paragraphs; a line
 * beginning with "## " is a heading.
 *
 * DRAFTED FOR LAUNCH — a lawyer has not read these. They describe what
 * the app actually does, which is the part that has to be true; the
 * legal framing is the part to have checked.
 */

export type LegalDoc = "privacy" | "terms";

export const LEGAL_TITLES: Record<LegalDoc, string> = {
  privacy: "Privacy Policy",
  terms: "Terms of Use",
};

/**
 * The day this text goes live on the web: for release 1.3, the day of the
 * website deploy in APP_STORE_LAUNCH.md step 4 ("Release 1.3", item 1),
 * which comes before the app is released. If that day moves, change this
 * date, the two dates APP_STORE_LAUNCH.md holds to it, and run
 * npm run build:legal, in one commit. Keep the form "Month D, YYYY": the
 * Privacy Policy card for existing members reads it (src/utils/legalDate.ts).
 *
 * RELEASE 1.4: still 1.3's date, standing in for 1.4's. The text below
 * already says what Share your year does (1.4), so this is a placeholder:
 * on the day 1.4's text is to go live on the web (before 1.4 is released),
 * set it to that day, change the two dates APP_STORE_LAUNCH.md holds to
 * it, and run npm run build:legal, in one commit. PolicyNews keeps 1.3's
 * own date, December 15, 2026, for 1.3's news (UPDATED_1_3 in
 * src/components/PolicyNews.tsx), the date a 1.3 phone marks its card
 * seen under. While this placeholder stands the two must be equal
 * (tests/policy-news.test.ts): if release-1.3's date moves and is merged
 * here, UPDATED_1_3 moves with it.
 */
export const LEGAL_UPDATED = "December 15, 2026";

/**
 * The house rules, in order: shown at the door (src/components/gate/HouseRules.tsx),
 * in Settings (app/house-rules.tsx), and in the Terms of Use, which hold them
 * in straight quotes. tests/house-rules.test.ts holds the three places to these words.
 */
export const HOUSE_RULES = [
  "What’s posted here stays here.",
  "Invite people you know. Never post your link.",
  "Only your own photographs leave, as prints.",
] as const;

/**
 * DRAFT for release 1.4, waiting on the owner's approval: On this day
 * reminders that name a place (src/memories/dayPlace.ts). The words are
 * the "On this day reminders." paragraph from "From version 1.4" to the
 * end, and the end of the Places paragraph's sentence "In the iPhone app,
 * VINTAGE keeps nothing of where your phone or your photograph was but
 * the place you choose, and the place an On this day reminder names
 * (below)." If they are not approved, the feature goes with them: the
 * reminders then say only how many photographs and from which years, as
 * the paragraph's earlier sentences do; and so does the last sentence of
 * the PRIVACY POLICY card's 1.4 news (NEWS in
 * src/components/PolicyNews.tsx), which says the same in short.
 */
export const PRIVACY_POLICY = `VINTAGE is a small, invitation-only club for photographs. This policy says what we collect, why, and what you can do about it.

## What we collect

Account details. Your email address and a password (stored as a hash by our authentication provider), the name and username you choose, and an optional portrait, bio and city. If you change your username, we keep your former usernames, and when you changed them, with your account. Your old username is held for you for 14 days, and during that time links to it still open your profile. Only admins can see your former usernames, for example to act on a removal request that names you by one. They are deleted with your account.

Your application. If you apply for membership, the answers you give — who you are, where your photographs live online, what you photograph, and who sent you or, from version 1.3, who you know inside — are read by a person who decides on your membership. From version 1.3, where you name members by their usernames, that person also sees which of the names are members’ usernames; the app does not tell those members that you named them. Your application is kept with your account as the record of that decision, whatever it was, and is deleted with your account.

Who invited you. If you join on a member’s invitation, who invited you is part of your membership record in the club; the app shows it only to the two of you. You and the member who invited you follow each other, unless that member’s account is private, when your follow is a request they answer. Either of you can unfollow. From version 1.3 each invitation is for one person: we keep, with your account, the invitations you make, when, and whether and by whom each was used, or when it was cancelled or lapsed. If you close the link you shared before version 1.3, we keep when you closed it, so that it stays closed. Nothing about the person you send it to is kept unless they join.

Circles. VINTAGE opens to one circle of friends at a time. From version 1.3, admins may note against a member’s account which circle they belong to. Only admins see it, and it is deleted with your account. Nothing about circles is kept about anyone who is not a member.

What you post. Photographs and short films you publish, the filter you chose, your caption, the place you choose and the point on the map it stands for, the members you tag, your likes and comments, who you follow, and the messages you send to other members.

Capture dates. With your permission, VINTAGE reads the date a photograph or film was taken from the file you choose, so the date stamp says when the shutter fired.

Places. A place on a post is always one you choose: you type it, or you pick it from the places VINTAGE suggests. A name you type is looked up with Apple’s map service to find its point on the map. If the photograph you are posting records where it was taken, VINTAGE reads that point on your phone and, when you open Where, suggests the places near it. If you tap “Use my current location”, iOS asks first, if you have not already answered, whether VINTAGE may use your location; if you allow it, VINTAGE reads where your phone is at that moment, once, and suggests the places near it. In both cases, your phone sends that point to Apple’s map service to find them. Nothing is added to a post until you choose a place, and only the place you choose is kept, with its point on the map. VINTAGE does not track where you are and never uses your location in the background. In the iPhone app, VINTAGE keeps nothing of where your phone or your photograph was but the place you choose, and the place an On this day reminder names (below). A film posted from anywhere but the iPhone app, such as a web browser, is uploaded as it was recorded: whatever its file records, which can include where it was made, stays with it. You can turn location off for VINTAGE in your iPhone’s Settings at any time; typing a place works without it.

Your photo library, in the Memory Room and on the Post tab. If you allow it, the Memory Room and the Post tab show you photographs already on your phone so you can find one worth posting. It chooses them by the date each was taken and by what your library records about each one, such as its size and whether it is a screenshot — never by place, and never by looking at what is in the picture. It does not look through your Hidden album. The Post tab shows your newest photographs first; it reads them on your phone while the tab is open and writes nothing down about them except which ones you post, in the list below. Nothing about your library — not the photographs, their dates, or how many there are — is sent to us or to anyone else; for the photograph you are posting, Places above says what is read and where it goes. So that it does not repeat itself, the Memory Room keeps a short list on your phone of the library’s own identifiers and when each was added: photographs you looked at, for up to two months; photographs you posted from either, for a year; and photographs you set aside, until you put them back. It also keeps where you left off, which it offers back for twelve hours. For the photographs you set aside and those around where you left off, it keeps the date each was taken and its size as well, so it can show them again. It also notes which VINTAGE account the list belongs to. The list is deleted when you sign out. If you are signed out some other way, for example from another device, it is deleted the next time the app hears from VINTAGE that you were, and always before anyone else who signs in on this phone could see it. “Forget what the Memory Room has shown me” in Settings clears what it has shown you and where you left off, but keeps the photographs you set aside. Like the rest of the app’s data on your phone, the list can be included in your phone’s own backup. When a photograph is kept in iCloud, iOS brings a screen-sized copy from your own iCloud account to show it, as Photos does; VINTAGE downloads the photograph itself only when you open it to post. Only a photograph you choose to post is uploaded.

On this day reminders. From version 1.2, if you turn on “On this day from this iPhone” in Settings and allow notifications, VINTAGE looks in your photo library on this iPhone, when you open the app, for photographs taken on the coming days in earlier years, by their dates, leaving out screenshots, and asks iOS to remind you on those days. It needs full access to your library and is off until you turn it on. A reminder says how many photographs there are and from which years, and shows none of them. From version 1.4, a reminder may instead say where you were on that day in one of those years, and how many photographs there are, as in “7 years ago today, you were in Japan. 14 photographs from this day.” The place is the one you chose for one of your own posts from that day, or the country your library records the day’s photographs were taken in. To find that country, VINTAGE reads where a few of the day’s photographs were taken, as your library records it, and looks each point up, on this iPhone, in a map of the world’s countries that comes with the app. It does not name the country you are usually in: to tell, it uses the region your iPhone is set to, the places on your own posts and, when those do not settle it, where a few photographs from across your library were taken, looked up the same way. Nothing about your library, and no place or point, is sent to us or to anyone else to make it. The counts, their years and the place a reminder names are kept on this iPhone, so that it need not count them again. Turning it off, or signing out, cancels the reminders already set and deletes the counts and places.

Device token. If you allow notifications, a token that lets us send them to your phone, and the phone’s make and model. It is deleted when you sign out. Since release 1.3, whichever version of the app you use, notices of new photographs come at most once an hour: the first at once, and the rest together in one notice an hour later. For this we keep, with your account, when you were last sent one, up to when it told you, and since when another has been waiting, with the new photographs it is to count until it is sent, and nothing else. These are deleted with your account.

Sharing outside VINTAGE. When you share a photograph outside the app, we note that you began a share or made a link, and the format and paper you chose, and we note when someone opens the link’s page or asks to join from it. Only admins see these notes; they tell the club whether prints sent out bring anyone to the door.

Opening the app. From version 1.2, the first time each day that you open VINTAGE, we note the date against your account, and nothing else: not the time, how long you stay, or what you look at. These notes are used only to count how many members use the club each day, week and month, how many of those post, how many new members open it on three days of their first week, and how many of those also, in that week, post three photographs and follow five members who follow them back. Admins see only those totals, never who opened the app on which days, and a total smaller than five is not shown. Each note is deleted after a year, and all of them with your account.

Your first week. From version 1.3, for each member who joined in the last 30 days, admins see three numbers from that member’s first seven days: how many members they follow who follow them back, how many photographs the members they follow had posted, and how many photographs they posted themselves. They are worked out from follows and posts, so that someone can help a new member find their friends; never from the days you open the app, or from what you look at.

Diagnostics. Our hosting providers keep ordinary server logs (such as IP address and request time) to run the service.

## What we do not do

We do not sell your information. We do not show advertising. We do not use your photographs to train anything. We do not read your contacts. We do not track where you are. We do not upload anything from your photo library except the photographs you post, and the place you choose for one. We add nothing to it unless you choose Save Image, Save Images or Save Video in the share sheet. We do not read your clipboard, except when you tap Paste beside Invitation in the iPhone app (from version 1.2): then VINTAGE reads what you copied, once, on your phone, and keeps only the invitation in it.

## Who can see what

VINTAGE is members-only. Your profile and photographs are visible to approved members. A private account is visible only to the members you have accepted. Messages are visible to the two people in the conversation. Who liked a photograph, and how many did, is shown only to the member who posted it. Admins can see content in order to review reports and keep the club safe. When you block a member, the admins are told which member you blocked, as a report about them.

A link you make with Share outside VINTAGE shows that one photograph or film, with its place, its date and your username, to anyone who has the link, even if your account is private. It works until you turn the link off or delete the photograph.

Your year, shared. In December and January you can share your Year in Film outside VINTAGE from your own profile. The pictures are made on your phone, not on our servers: a title with your username; a few lines about what you posted that year (how many, the chapters you added to, the oldest you posted, the day you posted most from, and your places only if you turn them on); and your own photographs of that year, each as a print with its date, your username, and your member number only if you show it. They never hold anyone else’s photographs, the tags, comments, likes or captions on yours, or a link. Nothing about this share is noted, and the app deletes its copies from the phone’s temporary files when you are done. They go only where you send them from the share sheet; copies you send are outside VINTAGE, and deleting a photograph or your account does not reach them.

A photograph the admins remove leaves the club at once, and its file is moved where no member can reach it. It is kept for 90 days as the record of the removal, or longer when the law requires us to keep it, and then deleted, even if its member deletes their account. That deletion runs by itself every day. Once the file is deleted, our record of holding it keeps only whether it was a photograph or a film, and its dates. The photograph’s own entry (who posted it, its caption and place, and where its file was) and the admins’ note of the removal are kept with its member’s account, and deleted with it.

If you answer a copyright notice with a counter-notice, we send it, with your name, address and phone number, to the person who sent the notice.

## Where it is kept

Data is stored with Supabase (database, authentication and file storage) and delivered through their infrastructure. Push notifications are delivered through Expo’s push service and Apple. Places you type, and the point a suggestion starts from, are looked up with Apple’s map service. Invitation pages, and the form for asking us to remove something, are hosted on Vercel; requests made with the form are kept with Supabase. Emails that let you choose a new password are sent through Resend, our email delivery provider, which handles your email address only to send them. These providers handle your data only to run VINTAGE for us, and only on terms that protect it as well as this policy does. The photographs of the house accounts, and of the account Apple’s reviewers use, are loaded from Wikimedia Commons, whose servers see your phone’s network address as any website would; nothing else is sent to Wikimedia.

## Your choices

As a member you can edit your profile, delete any photograph or comment you posted, remove yourself from a tag, turn each kind of notification off, block another member, and delete your account — all from within the app. Deleting your account removes your profile, photographs, comments, likes, follows, tags, messages, application and share links. The reports you filed are kept without your account attached. Each holds only what was reported and the reason and note you gave, so that it can still be acted on after you leave. The notes about your shares outside VINTAGE are kept without your account attached. Some records may persist in backups for a limited period.

Photographs the admins removed are one exception: see “Who can see what”. The other is an account we must report to the authorities: what we report about it, such as its username and email address, is kept for as long as the law requires, even if the account is deleted.

If your application is still waiting or was not accepted, or your membership is suspended, the app opens on a screen that says so. Delete my account on that screen, confirmed twice, deletes your account and everything listed above with it. You can also write to the support address from your account’s email and we will delete your account for you.

If the admins delete an account (for example someone under 18, an impersonation, spam, or a member removed for breaking the Terms), it is suspended at once and then deleted with everything listed above. We keep a record that they did: when, why, the status it had, and its internal id and membership number, never its name, email or anything it posted.

## Children

VINTAGE is for people aged 18 and over. From version 1.2, the application and the invitation each ask you to confirm that you are before you join, and we keep that you did, when, and on which of them, with your account. We do not knowingly accept members under 18. If we learn that an account belongs to someone under 18, we suspend it and delete it.

## If you are not a member

If something on VINTAGE shows you, or is your work, you can ask us to remove it at vintagesocial.app/takedown, without an account. The form asks for your name and email address, so that we can answer you, where it is, what it shows, and, if you ask for someone else, your relationship to them. A person reads every request. Only admins see it. We use your address only to write to you about it. The member who posted it is told it was removed, never who asked. We keep the request for a year after we receive it, as the record of what was done, and then delete it. To tell a person from a flood of automatic requests, we keep for no more than three days a code made from part of your connection’s address with a secret only our website holds; it cannot be turned back into your address.

## Changes and contact

If this policy changes in a way that matters, we will say so in the app. Questions go to the support address shown in Settings.`;

export const TERMS_OF_USE = `These terms are the agreement between you and VINTAGE when you use the app. You agree to them when you apply for membership or accept an invitation.

## Membership

VINTAGE is by application or invitation. Membership can be declined, waitlisted, suspended or ended by the club's admins, and you can leave at any time by deleting your account. Each member is issued a permanent membership number; it is never reassigned. You must be 18 or over to apply or to accept an invitation, and from version 1.2 the app asks you to confirm it. If we learn that a member is under 18, we suspend the account and delete it.

Some accounts are the club's own house accounts. They show public-domain and licensed photographs. Only members who already follow them see them. They also follow, like and comment on one another's photographs: those likes and comments were made by script, not written by people. They are not members, and no one answers from them.

## House rules

VINTAGE has three house rules. They are part of these terms. From version 1.3 the app shows them when you apply, when you accept an invitation, and in Settings.

I. What's posted here stays here.

II. Invite people you know. Never post your link.

III. Only your own photographs leave, as prints.

The first: do not copy, screenshot or pass on outside VINTAGE what other members post or send you here, except to report it to us or to the authorities, or to get help. The second: each invitation is for someone you know, sent to them; a link posted where anyone can find it may have its invitations withdrawn. The third: a photograph leaves VINTAGE only as a print, shared by the member who posted it.

## Your photographs

You keep every right to what you post. You give VINTAGE the permission needed to store and show your photographs, films and words to the members who are allowed to see them, and to make them available to you and, as the prints and films you ask for, to the people you share them with. Post only work you have the right to post.

## Conduct

VINTAGE is a quiet place, and it has no tolerance for objectionable content or for abuse of other members. Do not post content that is unlawful, hateful, harassing, sexually explicit, violent, or that reveals someone's private information. Do not impersonate others, spam, or promote. Do not post other people's work as your own.

Anyone can report a photograph, comment or member from within the app. Someone who is not a member can ask for something to be removed at vintagesocial.app/takedown. Reports are read by people, not machines. The admins may remove content, warn, suspend or remove a member for breaking these terms. They act on reports and removal requests within 24 hours of receiving them, and remove an intimate image shared without consent no later than 48 hours after a valid request. You can block any member; once blocked, neither of you sees the other's content.

## Intimate images shared without consent

If an intimate image of you, or of someone you are authorized to act for, is on VINTAGE without consent, ask us to remove it at vintagesocial.app/takedown (no account needed) or write to the support address. Say where it is (a share link, a username, or a description), how to reach you, that you believe in good faith it was shared without consent, and sign with your name. We remove it as soon as we can and no later than 48 hours after we receive a valid request, and remove the identical copies we know of. The member who posted it is told it was removed, not who asked.

## Copyright

If you believe something on VINTAGE infringes your copyright, send a notice at vintagesocial.app/takedown or write to the support address. We remove what a valid notice identifies and tell the member who posted it, who may send a counter-notice. We end the membership of members who repeatedly infringe.

## Invitations

Members invite others one person at a time: each invitation is made for one person you know and lets one person in. An unused one can be cancelled, and lapses after 30 days. An invitation is spent when someone joins with it. Links from earlier versions of the app keep working until a day the club announces. When someone joins on your invitation, you and they follow each other, unless your account is private, when their follow is a request you answer. Either of you can unfollow. How many invitations a member has is set by the admins. They may give a member more, and may withdraw the invitations of a link posted where anyone can find it (house rule II).

## The service

VINTAGE is provided as it is. We work to keep it available and your photographs safe, but we cannot promise uninterrupted service, and we are not liable for loss arising from its use to the extent the law allows. We may change or discontinue features.

## Ending

You may delete your account at any time from within the app: a member from Settings, anyone else with Delete my account on the screen the app opens on. You can also write to the support address. We may end your membership for breaking these terms. Sections about your content, conduct and liability continue to apply to the period you were a member.

## Contact

Questions about these terms go to the support address shown in Settings.`;

export function legalText(doc: LegalDoc): string {
  return doc === "privacy" ? PRIVACY_POLICY : TERMS_OF_USE;
}

/**
 * What deleting an account keeps, in the Privacy Policy's own words, said
 * by both screens that delete one (Settings → Delete account, and Delete
 * my account on the waiting screen) before they ask. A report is sent,
 * and migration 0031 keeps it, with no reporter, so that it can still be
 * acted on: "anything you posted or sent is removed" was no longer so.
 * tests/store-legal.test.ts holds this sentence to the policy and to what
 * the reports table does when its reporter goes.
 */
export const DELETION_KEEPS_REPORTS = "The reports you filed are kept without your account attached.";
