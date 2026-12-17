/**
 * The camera reads the same QR code many times a second for as long as it
 * is in the frame. Reception wants it once: a card held up is one guest.
 * The same text is passed on again only after SCAN_REPEAT_MS, so a card
 * still in the frame after "Next guest" reads again (and answers "Already
 * in since …"), and a different card is read at once.
 */

/** How long the same text is held back after it was read, in milliseconds. */
export const SCAN_REPEAT_MS = 2500;

/** The last text passed on, and when (Date.now()). */
export interface LastScan {
  text: string;
  at: number;
}

/**
 * Whether `text`, read at `now`, is the one passed on less than
 * SCAN_REPEAT_MS ago. A clock that went backwards is not a repeat, so a
 * changed clock never silences the camera.
 */
export function isRepeat(last: LastScan | null, text: string, now: number): boolean {
  if (!last || last.text !== text) return false;
  const gap = now - last.at;
  return gap >= 0 && gap < SCAN_REPEAT_MS;
}
