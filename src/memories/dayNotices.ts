import { useEffect } from "react";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { DEFAULT_PREFS, fetchNotificationPrefs, type NotificationPrefs } from "@/api/notifications";
import { canReadPhotoPoints, photoPointFor } from "@/api/places";
import { fetchUserPosts } from "@/api/posts";
import { dayCount, inBackground, ON_THIS_DAY_MINIMUM, yearIndex } from "@/darkroom/discovery";
import { darkroomSource } from "@/darkroom/source";
import type { LibrarySource } from "@/darkroom/types";
import { isDemoMode } from "@/lib/env";
import type { PostRow } from "@/types/db";
import { onReturnFromBackground } from "@/utils/appReturn";
import { libraryAccess } from "@/utils/library";
import { phoneZone } from "@/utils/phoneZone";
import { cancelDayNotices, DAY_NOTICE_PREFIX, dayNoticeGeneration } from "@/utils/pushKept";
import { readTallies, writeTallies, type DayPlace, type DayTally } from "./dayCounts";
import { chooseDayPlace, dayPoints, homeTeller, libraryHome, phoneRegion, usualWords, type OwnPost } from "./dayPlace";
import { readDaySwitch } from "./daySwitch";
import { dayNoticeBody, dayPlaceBody } from "./dayNoticeWords";

export { parseTallies, type DayPlace, type DayTally } from "./dayCounts";

/**
 * On this day from this iPhone: on a day the member's own library holds
 * photographs from in other years, a notice at ten in the morning that
 * opens the Memory Room on that day. On for every member who has not
 * turned it off in Settings (./daySwitch.ts; off until turned on before
 * build 79).
 *
 * Worked out on the phone: how many photographs each of the next fourteen
 * days holds in the years before, from counts alone, and nothing about
 * the library sent anywhere. The notices are the phone's own, scheduled
 * here for the fourteen days ahead and kept in step each day the app is
 * opened; there is no background task.
 *
 * From 1.4 a notice may also name where the member was on the day in one
 * of its years, "7 years ago today, you were in Japan." (./dayPlace.ts):
 * the place they chose for their own posts of that day, or the country
 * the library's photographs of it were taken in, read from the point
 * Photos keeps for a few of them and a map of the world's countries that
 * comes with the app, never asking any service. It is looked for once for
 * each day a notice is wanted, after the day is counted, and kept with
 * the day's counts. A phone whose binary cannot read a photograph's point
 * reads no photograph at all, and names only the places of the member's
 * own posts. Their posts are the ones the app holds, or, on a cold launch
 * before their profile is opened, read once from VINTAGE when a day's
 * place is first looked for: without them a day that names nothing is
 * not settled, and is looked for again on the next run.
 *
 * This file never asks for anything. Every condition is read as it
 * stands: the switch on (as it is unless turned off), notifications
 * already allowed, the whole library shared
 * (with a chosen few, a count says nothing of the day), the member let
 * in, an iPhone outside the demo. When any of them is not so, every
 * notice of this kind is taken back.
 *
 * A day the server's own memory (one of the member's posted photographs,
 * at 15:00 UTC) would arrive on is left to it, while they hear memories:
 * Settings promises a memory at most once a day.
 *
 * The reminders to post (./postReminders.ts) give way to these: never on
 * a day one of these is set for. They wait for a run under way here
 * (`dayNoticesSettled`), and are brought in step again whenever a run here
 * has set the phone's notices, or taken them back (`onDayNoticesSet`).
 *
 * The counts are kept on the phone, so each day's run counts only the new
 * day (./dayCounts.ts). The notices are taken back, and the counts
 * deleted, when the member turns the switch off (theirs) and on every
 * sign-out (every member's, src/utils/pushKept.ts); a run still counting
 * when they are taken back schedules nothing and keeps no count. So a
 * phone left signed out keeps nothing of the member who left.
 */

/** The hour, on the phone's clock, the day's notice arrives. */
export const DAY_NOTICE_HOUR = 10;
/** Days ahead scheduled at once, today included before ten. */
export const DAY_NOTICE_DAYS = 14;

/** One day's notice as it should be on the phone. */
export interface DayNotice {
  /** `vintage.day.` and the local day, YYYY-MM-DD. */
  id: string;
  /** Ten o'clock that day, on the phone's clock. */
  at: Date;
  body: string;
}

const two = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const utcMonthDay = (d: Date) => `${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;

/** The hour, in UTC, the server sends its posted-photo memories (the push migration, 0017). */
const SERVER_MEMORY_HOUR_UTC = 15;

/** The days a notice may be scheduled for: today while it is before ten, and the days up to today + 13. */
export function noticeDays(now: Date): Date[] {
  const first = now.getHours() < DAY_NOTICE_HOUR ? 0 : 1;
  const out: Date[] = [];
  for (let i = first; i < DAY_NOTICE_DAYS; i++) {
    out.push(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, DAY_NOTICE_HOUR));
  }
  return out;
}

/**
 * The days the server's posted-photo memory would arrive on: the month and
 * day, in UTC as the server reads them, of each of the member's own
 * photographs, with the earliest year one was taken in.
 */
function serverDays(posts: readonly Pick<PostRow, "taken_at">[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of posts) {
    if (!p.taken_at) continue;
    const t = new Date(p.taken_at);
    if (!Number.isFinite(t.getTime())) continue;
    const key = utcMonthDay(t);
    const year = t.getUTCFullYear();
    out.set(key, Math.min(out.get(key) ?? year, year));
  }
  return out;
}

/**
 * Whether the server would send its own memory on local day D. It sends at
 * 15:00 UTC, for the member's posts taken on that UTC date's month and day
 * in an earlier year. From UTC+9 eastwards 15:00 UTC is already the next
 * day on the phone's clock, so D's send is whichever 15:00 UTC, of the UTC
 * day before D's date or of D's own, falls on D.
 */
export function serverRemembers(day: Date, posts: readonly Pick<PostRow, "taken_at">[]): boolean {
  const days = serverDays(posts);
  for (const back of [-1, 0]) {
    const send = new Date(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate() + back, SERVER_MEMORY_HOUR_UTC));
    if (localDay(send) !== localDay(day)) continue;
    const earliest = days.get(utcMonthDay(send));
    if (earliest !== undefined && earliest < send.getUTCFullYear()) return true;
  }
  return false;
}

/**
 * The notices wanted for the days ahead, from the library's counts. Each
 * day is counted over the years before its own; a day already counted
 * (`known`, by the local day, YYYY-MM-DD) is not counted again. By the
 * whole day, not the month and day: a count made a year ago leaves out the
 * year since. `remembered` says which days
 * the server's memory has. At most fourteen.
 */
export async function wantedDayNotices({
  source,
  now,
  known,
  remembered,
  where,
}: {
  source: LibrarySource;
  now: Date;
  known: Record<string, DayTally>;
  remembered: (day: Date) => boolean | Promise<boolean>;
  /**
   * The place a wanted day's notice names, looked for only when its counts
   * do not already hold one (or hold that there is none): null for none,
   * undefined when it cannot be known on this run, so it is looked for
   * again on the next.
   */
  where?: (day: Date, tally: DayTally) => Promise<DayPlace | null | undefined>;
}): Promise<{ wanted: DayNotice[]; tallies: Record<string, DayTally> }> {
  const days = noticeDays(now);
  const tallies: Record<string, DayTally> = {};
  let years: number[] | null = null;
  for (const day of days) {
    const key = localDay(day);
    let tally = known[key];
    if (!tally) {
      years ??= (await yearIndex(source, now.getTime())).map((y) => y.year);
      tally = await dayCount(
        source,
        day.getMonth(),
        day.getDate(),
        years.filter((y) => y < day.getFullYear()),
      );
    }
    tallies[key] = tally;
  }
  const wanted: DayNotice[] = [];
  for (const day of days) {
    const key = localDay(day);
    let tally = tallies[key];
    if (tally.total < ON_THIS_DAY_MINIMUM) continue;
    if (await remembered(day)) continue;
    if (tally.place === undefined && where) {
      // A place that could not be looked for never costs the day its notice: it says the count, and is looked for again.
      const place = await where(day, tally).catch(() => undefined);
      if (place !== undefined) tally = tallies[key] = { ...tally, place };
    }
    const body = tally.place ? dayPlaceBody(tally.place, tally.total, day) : dayNoticeBody(tally.total, tally.years);
    wanted.push({ id: DAY_NOTICE_PREFIX + key, at: day, body });
  }
  return { wanted: wanted.slice(0, DAY_NOTICE_DAYS), tallies };
}

/**
 * The phone's notices of this kind made to match those wanted: the ones
 * no longer wanted, no longer saying the same, or set in another time
 * zone, taken back; the missing ones added. Nothing outside `vintage.day.`
 * is touched. One the phone will not take (ten o'clock passed while the
 * day was counted) does not keep the others from it.
 *
 * Each is set for a moment (a date trigger is a span of time on iOS, not
 * a time on the clock), so one set before a flight would still come at ten
 * at home: three in the morning in Tokyo for a phone set in Los Angeles,
 * and perhaps on a day a reminder to post has too. The zone and the moment
 * are kept with each, and one set in another zone, or for another moment,
 * is set again here.
 */
export async function reconcileDayNotices(wanted: readonly DayNotice[]): Promise<void> {
  const want = new Map(wanted.slice(0, DAY_NOTICE_DAYS).map((n) => [n.id, n]));
  const zone = phoneZone();
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const have = new Map<string, string | null>();
  for (const request of scheduled) {
    if (!request.identifier.startsWith(DAY_NOTICE_PREFIX)) continue;
    const body = request.content.body ?? null;
    const data = (request.content.data ?? {}) as Record<string, unknown>;
    const still = want.get(request.identifier);
    if (still && still.body === body && data.zone === zone && data.at === still.at.getTime()) {
      have.set(request.identifier, body);
      continue;
    }
    await Notifications.cancelScheduledNotificationAsync(request.identifier);
  }
  // The room opens on the day itself (app/darkroom.tsx); an explicit route wins over the kind (src/utils/pushRoute.ts).
  const route = `${ROOM}?mode=on-this-day`;
  for (const notice of want.values()) {
    if (have.has(notice.id)) continue;
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: notice.id,
        content: { title: "On this day", body: notice.body, data: { kind: "day", route, zone, at: notice.at.getTime() }, sound: false },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: notice.at },
      });
    } catch {
      // The next day is still worth its notice; this one is tried again on the next run.
    }
  }
}

/** The Memory Room's route. */
const ROOM = "/darkroom";

/** Whether every condition holds, read as it stands and never asked for. */
async function conditionsHold(userId: string, approved: boolean | null): Promise<boolean> {
  if (Platform.OS !== "ios" || isDemoMode()) return false;
  if (!readDaySwitch(userId)) return false;
  if (approved !== true) return false;
  try {
    if ((await Notifications.getPermissionsAsync()).status !== "granted") return false;
  } catch {
    return false;
  }
  return (await libraryAccess()) === "all";
}

/**
 * What each member's last run found, today: `YYYY-MM-DD on` or
 * `YYYY-MM-DD off`, how many times the notices had been taken back by
 * then, and the phone's time zone. Taken back since (a sign-out, the
 * switch turned off), the day's run is not done: a member who signs out
 * and in again the same day has them scheduled again. Nor is it in
 * another zone: a phone that has flown has them set again where it is.
 */
const lastRun = new Map<string, string>();
/** Each member's run under way, and how many times the notices had been taken back as it was asked for. */
const running = new Map<string, { run: Promise<void>; generation: number }>();

/** Told each time a run has brought the phone's notices of this kind in step, or taken them back. */
const setListeners = new Set<() => void>();

/** Hear each time a run here has set the phone's On this day notices, or taken them back. Returns the way to stop. */
export function onDayNoticesSet(listener: () => void): () => void {
  setListeners.add(listener);
  return () => {
    setListeners.delete(listener);
  };
}

/**
 * Resolves once the member's run under way, if any, has finished (never
 * rejects): what is read of the phone's notices after it is what that run
 * left there.
 */
export function dayNoticesSettled(userId: string): Promise<void> {
  return running.get(userId)?.run ?? Promise.resolve();
}

/**
 * Bring the phone's notices in step: at most once a local day for each
 * way the conditions stand, unless `force` (the switch has just changed,
 * or access has just come). `approved` null is not known yet: nothing is
 * done until it is.
 */
export function refreshDayNotices(
  userId: string,
  approved: boolean | null,
  queryClient: QueryClient,
  opts: { force?: boolean; now?: Date } = {},
): Promise<void> {
  if (!userId || approved === null) return Promise.resolve();
  const before = running.get(userId);
  // A run asked for before the notices were last taken back schedules nothing: not one to wait on in place of this.
  if (before && !opts.force && before.generation === dayNoticeGeneration()) return before.run;
  const generation = dayNoticeGeneration();
  const run: Promise<void> = (before?.run ?? Promise.resolve())
    .then(() => runDayNotices(userId, approved, queryClient, opts))
    .catch(() => undefined)
    .finally(() => {
      if (running.get(userId)?.run === run) running.delete(userId);
    });
  running.set(userId, { run, generation });
  return run;
}

async function runDayNotices(userId: string, approved: boolean, queryClient: QueryClient, opts: { force?: boolean; now?: Date }): Promise<void> {
  const now = opts.now ?? new Date();
  const generation = dayNoticeGeneration();
  // Read after this run's own taking back, when it takes them back. With the phone's zone: a day's run done before
  // a flight is done again in the new zone, so its notices are set again there.
  const stamp = (on: boolean) => `${localDay(now)} ${on ? "on" : "off"} ${dayNoticeGeneration()} ${phoneZone()}`;
  const hold = await conditionsHold(userId, approved);
  if (!opts.force && lastRun.get(userId) === stamp(hold)) return;
  if (!hold) {
    await cancelDayNotices();
    lastRun.set(userId, stamp(false));
    daySet();
    return;
  }
  const lib = darkroomSource();
  if (!lib) {
    await cancelDayNotices();
    lastRun.set(userId, stamp(false));
    daySet();
    return;
  }
  // The room's own reading in the background line: the member's questions go first.
  const source = inBackground(lib);

  // Their posts as the cache holds them, or, when it holds none (a cold
  // launch, before the profile is opened), read once. A read that fails
  // fails the run: tried again on the next return, never a day scheduled
  // that the server's memory may also arrive on.
  let own: readonly PostRow[] | null = queryClient.getQueryData<PostRow[]>(["user-posts", userId]) ?? null;
  const ownPosts = async (): Promise<readonly PostRow[]> => {
    if (own) return own;
    const read = await queryClient.fetchQuery({ queryKey: ["user-posts", userId], queryFn: () => fetchUserPosts(userId), retry: false });
    own = read;
    return read;
  };
  let memories: boolean | null = null;
  const hearsMemories = async () => {
    if (memories === null) {
      const prefs =
        queryClient.getQueryData<NotificationPrefs>(["notification-prefs", userId]) ??
        (await fetchNotificationPrefs(userId).catch(() => DEFAULT_PREFS));
      memories = prefs.memories;
    }
    return memories;
  };
  // Where the member was, for each day a notice is wanted: their posts at
  // hand (or read above for the server's memory), else read once here (a
  // member who does not hear memories has not had them read above); the
  // library's photographs only where this binary can read their points.
  const points = canReadPhotoPoints();
  let unread = false;
  const placePosts = async (): Promise<readonly OwnPost[] | null> => {
    if (own || unread) return own;
    try {
      return await ownPosts();
    } catch {
      // Not read on this run: not asked again until the next.
      unread = true;
      return null;
    }
  };
  let home: ((code: string) => Promise<boolean>) | null = null;
  const where = async (day: Date, tally: DayTally): Promise<DayPlace | null | undefined> => {
    const read = await placePosts();
    const posts: readonly OwnPost[] = read ?? [];
    home ??= homeTeller({
      region: phoneRegion(),
      posts,
      sample: points ? () => libraryHome(source, now, photoPointFor) : null,
    });
    const place = await chooseDayPlace({
      day,
      tally,
      posts,
      usual: usualWords(posts),
      isHome: home,
      readYear: points ? (year) => dayPoints(source, year, day, photoPointFor) : null,
    });
    // A place the library gave stands; "none", without their posts to say otherwise, is looked for again.
    return place ?? (read ? null : undefined);
  };
  const { wanted, tallies } = await wantedDayNotices({
    source,
    now,
    known: readTallies(userId),
    where,
    // With their posts at hand, the preference is read only for a day one of
    // them was taken on; without, the preference first, so a member who does
    // not hear memories costs no read of their posts.
    remembered: async (day) => {
      const atHand = own;
      if (atHand) return serverRemembers(day, atHand) && (await hearsMemories());
      return (await hearsMemories()) && serverRemembers(day, await ownPosts());
    },
  });
  // Taken back while this run counted or scheduled (a sign-out, or the
  // switch turned off, each of which takes them back and deletes the
  // counts itself): nothing of this run is kept, and the day's run is not
  // done.
  const overtaken = () => dayNoticeGeneration() !== generation || !readDaySwitch(userId);
  if (overtaken()) return;
  // Written with nothing awaited since the check, so a sign-out or the
  // switch turned off from here on deletes them after they are written.
  writeTallies(userId, tallies);
  await reconcileDayNotices(wanted);
  if (overtaken()) {
    await cancelDayNotices();
    return;
  }
  lastRun.set(userId, stamp(true));
  daySet();
}

/** Tell those listening that a run has set the phone's notices of this kind (or taken them back). */
function daySet(): void {
  for (const listener of [...setListeners]) {
    try {
      listener();
    } catch {
      // One listener's failure is not this run's.
    }
  }
}

/**
 * Kept with the tabs: on arrival, and on each return to the app, the
 * phone's notices brought in step with the library and the conditions.
 * `approved` null while the profile is not yet read.
 */
export function useDayNotices(userId: string | null | undefined, approved: boolean | null): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!userId || approved === null) return;
    const run = () => void refreshDayNotices(userId, approved, queryClient);
    run();
    return onReturnFromBackground(run);
  }, [userId, approved, queryClient]);
}
