/**
 * When a report must be acted on by (remove_by, 0046), as the admins'
 * queue says it: an intimate image shared without consent is removed no
 * later than 48 hours after a valid request, or after a member's report
 * with that reason (the Terms say so).
 *
 * In the phone's own time, since it is the admin's clock that matters:
 * "Remove by Thu 10 Dec, 14:05 · 31 hours left". Under an hour it says
 * so rather than "0 hours"; once the time has passed it says "Past due".
 * Under twelve hours it is urgent, and drawn in the danger colour
 * (RemovalDeadline), as a deadline already passed is.
 */

const HOUR = 3_600_000;
/** Under this long left, a deadline is drawn as urgent. */
export const URGENT_HOURS = 12;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface DeadlineWords {
  /** The line itself. */
  words: string;
  /** Under twelve hours left, or past. */
  urgent: boolean;
  /** The time has passed. */
  past: boolean;
}

/** "Thu 10 Dec, 14:05", in the phone's own time. */
export function deadlineTime(at: Date): string {
  const hh = String(at.getHours()).padStart(2, "0");
  const mm = String(at.getMinutes()).padStart(2, "0");
  return `${WEEKDAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}, ${hh}:${mm}`;
}

/** What the deadline says at `now` (milliseconds), and whether it is urgent. */
export function deadlineWords(removeBy: string, now: number): DeadlineWords {
  const at = new Date(removeBy);
  const left = at.getTime() - now;
  if (!(left > 0)) return { words: "Past due", urgent: true, past: true };
  const hours = Math.floor(left / HOUR);
  const remaining = hours < 1 ? "under an hour left" : hours === 1 ? "1 hour left" : `${hours} hours left`;
  return {
    words: `Remove by ${deadlineTime(at)} · ${remaining}`,
    urgent: left < URGENT_HOURS * HOUR,
    past: false,
  };
}
