/**
 * What a report is about, for the admins' queue.
 *
 * Several members can report the same photograph or comment, and each
 * report is its own row. Removing the content sends its author a notice
 * every time it is asked (admin_remove_post writes one per call), so once
 * one report's Remove has gone through, the others on the same thing are
 * closed with it rather than removed again.
 */

interface ReportRef {
  id: string;
  post_id: string | null;
  comment_id: string | null;
  /** A removal request (0046) is never closed with the others: see sameTarget. */
  target_type?: string;
}

/**
 * The thing a removal acts on, as the queue chooses it: the photograph
 * when there is one, otherwise the comment. Null for a report about a
 * member, which has nothing to remove.
 */
export function removalTarget(report: Pick<ReportRef, "post_id" | "comment_id">): string | null {
  if (report.post_id) return `post:${report.post_id}`;
  if (report.comment_id) return `comment:${report.comment_id}`;
  return null;
}

/**
 * The other reports in the list about the same photograph or comment.
 *
 * A removal request from the website's form is left out on either side.
 * It stays open after its photograph is removed, so the copies of it can
 * be found and the person who asked written to (RemovalCard): closed
 * with a member's report on the same photograph, it would leave the
 * queue with neither done.
 */
export function sameTarget<T extends ReportRef>(rows: readonly T[] | undefined, report: ReportRef): T[] {
  const target = removalTarget(report);
  if (!target || !rows || report.target_type === "removal") return [];
  return rows.filter((r) => r.id !== report.id && r.target_type !== "removal" && removalTarget(r) === target);
}

/**
 * The queue's list without the reports drawn above it in Due: each is
 * drawn once, in Due, wherever the queue's pages would have put it.
 */
export function notDue<T extends { id: string }>(rows: T[], due: readonly { id: string }[]): T[] {
  if (!due.length) return rows;
  const shown = new Set(due.map((r) => r.id));
  return rows.filter((r) => !shown.has(r.id));
}
