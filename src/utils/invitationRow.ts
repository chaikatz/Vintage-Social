/**
 * A notice that someone joined with your invitation, and named them.
 *
 * The database files it as a note from VINTAGE (a `moderation` row) with
 * the new member as its actor, in words that begin with their username
 * (0044): "<username> joined VINTAGE on your invitation.", with "You
 * follow each other now." or "and asked to follow you." where it applies.
 * Across a block it names nobody ("Someone joined VINTAGE on your
 * invitation.", no actor), and is drawn as any other note.
 */
export const NAMED_INVITATION = /^\S+ joined VINTAGE on your invitation\b/;

export function isNamedInvitation(item: { type: string; actor: unknown; message: string | null }): boolean {
  return item.type === "moderation" && item.actor != null && NAMED_INVITATION.test(item.message ?? "");
}
