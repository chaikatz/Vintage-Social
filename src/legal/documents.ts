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

export const LEGAL_UPDATED = "December 9, 2026";

export const PRIVACY_POLICY = `VINTAGE is a small, invitation-only club for photographs. This policy says what we collect, why, and what you can do about it.

## What we collect

Account details. Your email address and a password (stored as a hash by our authentication provider), the name and username you choose, and an optional portrait, bio and city.

Your application. If you apply for membership, the answers you give — who you are, where your photographs live online, what you photograph, who sent you — are read by a person who decides on your membership. Your application is kept with your account as the record of that decision, whatever it was, and is deleted with your account.

What you post. Photographs and short films you publish, the filter you chose, your caption, the place you choose and the point on the map it stands for, the members you tag, your likes and comments, who you follow, and the messages you send to other members.

Capture dates. With your permission, VINTAGE reads the date a photograph or film was taken from the file you choose, so the date stamp says when the shutter fired.

Places. A place on a post is always one you choose: you type it, or you pick it from the places VINTAGE suggests. A name you type is looked up with Apple’s map service to find its point on the map. If the photograph you are posting records where it was taken, VINTAGE reads that point on your phone and, when you open Where, suggests the places near it. If you tap “Use my current location”, iOS asks first, if you have not already answered, whether VINTAGE may use your location; if you allow it, VINTAGE reads where your phone is at that moment, once, and suggests the places near it. In both cases, your phone sends that point to Apple’s map service to find them. Nothing is added to a post until you choose a place, and only the place you choose is kept, with its point on the map. VINTAGE does not track where you are and never uses your location in the background. In the iPhone app, VINTAGE keeps nothing of where your phone or your photograph was but the place you choose. A film posted from anywhere but the iPhone app, such as a web browser, is uploaded as it was recorded: whatever its file records, which can include where it was made, stays with it. You can turn location off for VINTAGE in your iPhone’s Settings at any time; typing a place works without it.

Your photo library, in the Memory Room and on the Post tab. If you allow it, the Memory Room and the Post tab show you photographs already on your phone so you can find one worth posting. It chooses them by the date each was taken and by what your library records about each one, such as its size and whether it is a screenshot — never by place, and never by looking at what is in the picture. It does not look through your Hidden album. The Post tab shows your newest photographs first; it reads them on your phone while the tab is open and writes nothing down about them except which ones you post, in the list below. Nothing about your library — not the photographs, their dates, or how many there are — is sent to us or to anyone else; for the photograph you are posting, Places above says what is read and where it goes. So that it does not repeat itself, the Memory Room keeps a short list on your phone of the library’s own identifiers and when each was added: photographs you looked at, for up to two months; photographs you posted from either, for a year; and photographs you set aside, until you put them back. It also keeps where you left off, which it offers back for twelve hours. For the photographs you set aside and those around where you left off, it keeps the date each was taken and its size as well, so it can show them again. It also notes which VINTAGE account the list belongs to. The list is deleted when you sign out. If you are signed out some other way, for example from another device, it is deleted the next time the app hears from VINTAGE that you were, and always before anyone else who signs in on this phone could see it. “Forget what the Memory Room has shown me” in Settings clears what it has shown you and where you left off, but keeps the photographs you set aside. Like the rest of the app’s data on your phone, the list can be included in your phone’s own backup. When a photograph is kept in iCloud, iOS brings a screen-sized copy from your own iCloud account to show it, as Photos does; VINTAGE downloads the photograph itself only when you open it to post. Only a photograph you choose to post is uploaded.

Device token. If you allow notifications, a token that lets us send them to your phone, and the phone’s make and model. It is deleted when you sign out.

Sharing outside VINTAGE. When you share a photograph outside the app, we note that you began a share or made a link, and the format and paper you chose, and we note when someone opens the link’s page or asks to join from it. Only admins see these notes; they tell the club whether prints sent out bring anyone to the door.

Diagnostics. Our hosting providers keep ordinary server logs (such as IP address and request time) to run the service.

## What we do not do

We do not sell your information. We do not show advertising. We do not use your photographs to train anything. We do not read your contacts. We do not track where you are. We do not upload anything from your photo library except the photographs you post, and the place you choose for one. We add nothing to it unless you choose Save Image or Save Video in the share sheet.

## Who can see what

VINTAGE is members-only. Your profile and photographs are visible to approved members. A private account is visible only to the members you have accepted. Messages are visible to the two people in the conversation. Who liked a photograph, and how many did, is shown only to the member who posted it. Admins can see content in order to review reports and keep the club safe. When you block a member, the admins are told which member you blocked, as a report about them.

A link you make with Share outside VINTAGE shows that one photograph or film, with its place, its date and your username, to anyone who has the link, even if your account is private. It works until you turn the link off or delete the photograph.

## Where it is kept

Data is stored with Supabase (database, authentication and file storage) and delivered through their infrastructure. Push notifications are delivered through Expo’s push service and Apple. Places you type, and the point a suggestion starts from, are looked up with Apple’s map service. Invitation pages are hosted on Vercel. These providers handle your data only to run VINTAGE for us, and only on terms that protect it as well as this policy does. The house accounts’ photographs are loaded from Wikimedia Commons, whose servers see your phone’s network address as any website would; nothing else is sent to Wikimedia.

## Your choices

As a member you can edit your profile, delete any photograph or comment you posted, remove yourself from a tag, turn each kind of notification off, block another member, and delete your account — all from within the app. Deleting your account removes your profile, photographs, comments, likes, follows, tags, messages, application and share links. The reports you filed are kept without your account attached. Each holds only what was reported and the reason and note you gave, so that it can still be acted on after you leave. The notes about your shares outside VINTAGE are kept without your account attached. Some records may persist in backups for a limited period.

If your application is still waiting or was not accepted, or your membership is suspended, the app opens on a screen that says so. Delete my account on that screen, confirmed twice, deletes your account and everything listed above with it. You can also write to the support address from your account’s email and we will delete your account for you.

## Children

VINTAGE is for people aged 18 and over. We do not knowingly accept members under 18.

## Changes and contact

If this policy changes in a way that matters, we will say so in the app. Questions go to the support address shown in Settings.`;

export const TERMS_OF_USE = `These terms are the agreement between you and VINTAGE when you use the app. You agree to them when you apply for membership or accept an invitation.

## Membership

VINTAGE is by application or invitation. Membership can be declined, waitlisted, suspended or ended by the club's admins, and you can leave at any time by deleting your account. Each member is issued a permanent membership number; it is never reassigned.

Some accounts are the club's own house accounts. They show public-domain and licensed photographs so that the club is not empty when you arrive. They also follow, like and comment on one another's photographs: those likes and comments were made by script, not written by people. They are not members, and no one answers from them.

## Your photographs

You keep every right to what you post. You give VINTAGE the permission needed to store and show your photographs, films and words to the members who are allowed to see them, and to make them available to you and to the people you share a print with. Post only work you have the right to post.

## Conduct

VINTAGE is a quiet place, and it has no tolerance for objectionable content or for abuse of other members. Do not post content that is unlawful, hateful, harassing, sexually explicit, violent, or that reveals someone's private information. Do not impersonate others, spam, or promote. Do not post other people's work as your own.

Anyone can report a photograph, comment or member from within the app. Reports are read by people, not machines. The admins may remove content, warn, suspend or remove a member for breaking these terms, and act on reports within 24 hours of receiving them. You can block any member; once blocked, neither of you sees the other's content.

## Invitations

Members may invite others with their invitation link. An invitation is spent when someone joins through it. Invitations are for people you know; sharing them publicly may lead to their withdrawal.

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
