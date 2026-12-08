import type { MembershipStatus } from "@/types/db";

/**
 * Your first three: a new member's way into posting. For the first
 * fourteen days after they are let in, until three photographs are
 * posted or the card is put away, Home and their own empty grid point at
 * the Memory Room, where photographs they never posted are waiting on
 * their own iPhone. Progress is the profile's own post count, which the
 * outbox reads again after every post.
 *
 * Pure: whether it is shown is decided here; the card and its put-away
 * flag are src/components/FirstThree.tsx.
 */

export const FIRST_THREE = 3;
/** Days after approval that the card is offered. */
export const FIRST_THREE_DAYS = 14;

const DAY_MS = 86_400_000;

export interface FirstThreeProgress {
  done: number;
  of: 3;
}

export function firstThreeState({
  status,
  postCount,
  approvedAt,
  now,
  dismissed,
}: {
  status: MembershipStatus | null | undefined;
  postCount: number | null | undefined;
  approvedAt: string | null | undefined;
  now: number;
  dismissed: boolean;
}): FirstThreeProgress | null {
  if (status !== "approved" || dismissed) return null;
  const done = Math.max(0, Math.floor(postCount ?? 0));
  if (done >= FIRST_THREE) return null;
  if (!approvedAt) return null;
  const since = new Date(approvedAt).getTime();
  if (!Number.isFinite(since)) return null;
  // A clock a little behind the server's puts approval a moment in the future: still new.
  if (now - since >= FIRST_THREE_DAYS * DAY_MS) return null;
  return { done, of: 3 };
}
