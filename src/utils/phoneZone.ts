/**
 * The phone's time zone as it stands now: its name where the phone can say
 * (Europe/London), else its distance from UTC in minutes ("UTC+60").
 *
 * Kept with each of the phone's own notices (src/memories/postReminders.ts,
 * src/memories/dayNotices.ts): iOS may hold a notice to the zone it was set
 * in, so one set in another zone is set again in this one, the first time
 * the app comes back to the front after the phone has travelled.
 */
export function phoneZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof zone === "string" && zone) return zone;
  } catch {
    // Said by its distance from UTC instead.
  }
  const minutes = -new Date().getTimezoneOffset();
  return `UTC${minutes < 0 ? "-" : "+"}${Math.abs(minutes)}`;
}
