/**
 * What a reminder to post says (./postReminders.ts). The title is the
 * club's name alone; under it one line, in the voice the rest of the app
 * speaks in: a question or an observation, never an order, no exclamation,
 * nothing counted against the member (no "you haven't posted in 5 days"),
 * and nothing about anyone else. It arrives in the early evening, so
 * "today" is a day nearly lived.
 *
 * The lines take turns: a member's reminders since they last posted go
 * down the list in order, so two in a row never say the same, and the
 * same reminder says the same on every run (the phone's copy is kept, not
 * set again).
 */

export const POST_REMINDER_TITLE = "VINTAGE";

export const POST_REMINDER_LINES: readonly string[] = [
  "What did today look like?",
  "Your roll has room for one more.",
  "One photograph from today is enough.",
  "The light was different today. Keep a little of it.",
  "Bring something you saw this week.",
  "The club would like to see your week.",
];

/** The line for the member's `index`th reminder since they last posted, counted from 0. */
export function postReminderBody(index: number): string {
  const n = POST_REMINDER_LINES.length;
  const i = Number.isFinite(index) ? ((Math.trunc(index) % n) + n) % n : 0;
  return POST_REMINDER_LINES[i];
}
