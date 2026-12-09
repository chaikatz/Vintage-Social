import type { DeletionReason } from "@/api/moderation";
import type { ProfileRow } from "@/types/db";
import { showAlert, type AlertButton } from "@/utils/alert";

/**
 * An admin deletes an account (0051): asked twice, so it is never a slip.
 *
 * The first question says what goes and asks why: someone under 18, an
 * impersonation or spam, or something else (account_deletions.reason).
 * The second asks again, for good, and reminds the admin to save the
 * details of an account in a CyberTipline case first (SAFETY_OPERATIONS.md,
 * section 3): once it is deleted, they are gone. Only "Delete for good"
 * calls onDelete; Cancel at either question does nothing.
 */
export const DELETION_REASONS: readonly { text: string; reason: DeletionReason }[] = [
  { text: "Under 18", reason: "under_18" },
  { text: "Impersonation or spam", reason: "impersonation_or_spam" },
  { text: "Something else", reason: "other" },
];

export function askDeleteAccount(
  username: string,
  onDelete: (reason: DeletionReason) => void,
  alert: (title: string, message?: string, buttons?: AlertButton[]) => void = showAlert,
): void {
  const forGood = (reason: DeletionReason) =>
    alert(
      `Delete ${username} for good?`,
      "If they are in a report to the CyberTipline, save their details first (Safety operations, section 3).",
      [
        { text: "Delete for good", style: "destructive", onPress: () => onDelete(reason) },
        { text: "Cancel", style: "cancel" },
      ],
    );
  alert(
    `Delete ${username}’s account?`,
    "Their photographs, messages and everything else of theirs are deleted, and it can’t be undone. Why are you deleting it?",
    [
      ...DELETION_REASONS.map(({ text, reason }) => ({ text, onPress: () => forGood(reason) })),
      { text: "Cancel", style: "cancel" },
    ],
  );
}

/**
 * Whether Admin → Members offers Delete for this account: one that is not
 * approved (a member is suspended first, so a deletion is two deliberate
 * steps), and never an admin's or a house account's, which the database
 * refuses.
 */
export function canDeleteAccount(member: Pick<ProfileRow, "status" | "role" | "is_house">): boolean {
  return member.status !== "approved" && member.role !== "admin" && !member.is_house;
}

/** What an admin is told once a deletion is asked for. */
export function deletionStarted(username: string): [string, string] {
  return [
    "Being deleted",
    `${username} is suspended now. Their account and everything of theirs are gone within a few minutes.`,
  ];
}
