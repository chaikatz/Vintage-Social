/**
 * An invitation sent from the tag sheet (src/components/TagPicker.tsx).
 *
 * A member naming who was there searches for someone who is not in the
 * club yet: the sheet offers to send them the member's own invitation,
 * with a line that says why it came. The link is the one Invitations
 * shares (src/utils/inviteLink.ts), made on first use by the database.
 *
 * iOS and the web take the words and the link apart (Messages draws its
 * card from the link); Android's sheet carries text only, so there the
 * link follows the words.
 */

/** The line that goes with the link. */
export const TAG_INVITE_TEXT = "I’d like to put you in a photograph on VINTAGE. My invitation:";

export function tagInviteContent(url: string, os: string): { message: string; url: string } | { message: string } {
  return os === "android" ? { message: TAG_INVITE_TEXT + " " + url } : { message: TAG_INVITE_TEXT, url };
}

/** Every invitation the member was given has been taken up: the link opens VINTAGE, but no one else can join through it. */
export function invitationsSpent(link: { allowance: number; used: number }): boolean {
  return link.used >= link.allowance;
}
