/**
 * The date the legal documents were last changed (LEGAL_UPDATED, written
 * "December 4, 2026"), read as a date, and whether a member should be told
 * what changed.
 *
 * Read by hand, by month name, and never with Date.parse: Hermes, the
 * phone's JavaScript engine, does not read that form reliably, and a date
 * that reads as nothing on one phone would tell its member nothing. The
 * date's value changes with each publication; its form does not.
 */

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const;

/** "December 4, 2026" as midnight UTC that day; null for anything not in that form, or no such day. */
export function legalDate(text: string): Date | null {
  const m = /^\s*([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\s*$/.exec(text);
  if (!m) return null;
  const month = (MONTHS as readonly string[]).indexOf(m[1].toLowerCase());
  if (month < 0) return null;
  const day = Number(m[2]);
  const year = Number(m[3]);
  const date = new Date(Date.UTC(year, month, day));
  // The 31st of a 30-day month is not a day.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  return date;
}

/**
 * Whether the card telling a member what is new in the policy is due:
 * not seen on this phone for this publication, and the member let in
 * before it was published. A member let in since then agreed to it as it
 * is. No date, or one that does not read, tells nobody anything.
 */
export function policyNewsDue({
  approvedAt,
  seen,
  updated,
}: {
  approvedAt: string | null | undefined;
  /** Seen on this phone for this publication. */
  seen: boolean;
  /** LEGAL_UPDATED. */
  updated: string;
}): boolean {
  if (seen || !approvedAt) return false;
  const published = legalDate(updated);
  if (!published) return false;
  const approved = new Date(approvedAt).getTime();
  return Number.isFinite(approved) && approved < published.getTime();
}
