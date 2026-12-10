/**
 * What taking up an invitation came to. Mirrors `redeem_invitation` in
 * the database (migration 0053), and says each answer once, here, for
 * every screen.
 *
 * The first five are the ones `redeem_invite_link` gives, the way builds
 * 1.1 and 1.2 join; 0053 maps its four new answers onto them for those
 * builds (used and expired to closed, cancelled and ended to unknown),
 * whose sentences are fixed. 1.3 asks `redeem_invitation` and says the
 * true reason.
 */
export type RedeemResult =
  | "joined"
  | "already_member"
  | "unknown"
  | "own"
  | "closed"
  | "used"
  | "cancelled"
  | "expired"
  | "ended";

export const REDEEM_RESULTS: readonly RedeemResult[] = [
  "joined",
  "already_member",
  "unknown",
  "own",
  "closed",
  "used",
  "cancelled",
  "expired",
  "ended",
];

export function asRedeemResult(value: unknown): RedeemResult {
  return REDEEM_RESULTS.includes(value as RedeemResult) ? (value as RedeemResult) : "unknown";
}

/** The sentence for each answer; nothing to say when it worked (or already had). */
export function describeRedeem(result: RedeemResult): string | null {
  switch (result) {
    case "joined":
    case "already_member":
      return null;
    case "unknown":
      return "That invitation isn’t one we know. Check it against what you were sent.";
    case "own":
      return "That is your own invitation.";
    case "closed":
      return "That invitation is no longer open: the member who sent it has no invitations left.";
    case "used":
      return "That invitation has been used. Each one lets in one person: ask the member who sent it for another.";
    case "cancelled":
      return "That invitation has been cancelled. Ask the member who sent it for another.";
    case "expired":
      return "That invitation has lapsed: no one used it within 30 days. Ask the member who sent it for another.";
    case "ended":
      return "That link no longer lets anyone in. Ask the member who sent it for an invitation of your own.";
  }
}
