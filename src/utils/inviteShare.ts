/**
 * An invitation sent from the tag sheet (src/components/TagPicker.tsx).
 *
 * A member naming who was there searches for someone who is not in the
 * club yet: the sheet offers to send them a one-person invitation made
 * for them (create_invitation, migration 0053), with a line that says why
 * it came. Its link is made as Invitations makes one (src/utils/inviteLink.ts),
 * and a sheet put away without sending cancels it.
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

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/**
 * The day an invitation was made or lapses, as Invitations says it: "9
 * December". With utc, the day as the server keeps it: the shared links
 * close at the end of a day in UTC, which is the next morning east of it.
 */
export function invitationDay(iso: string, { utc = false }: { utc?: boolean } = {}): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return utc ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
