import { useEffect } from "react";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { DEFAULT_PREFS, fetchNotificationPrefs, type NotificationPrefs } from "@/api/notifications";
import { dayCount, inBackground, ON_THIS_DAY_MINIMUM, yearIndex } from "@/darkroom/discovery";
import { darkroomSource } from "@/darkroom/source";
import type { LibrarySource } from "@/darkroom/types";
import { isDemoMode } from "@/lib/env";
import type { PostRow } from "@/types/db";
import { onReturnFromBackground } from "@/utils/appReturn";
import { readDiskCache, writeDiskCache } from "@/utils/diskCache";
import { libraryAccess } from "@/utils/library";
import { cancelDayNotices, DAY_NOTICE_PREFIX } from "@/utils/pushKept";
import { readDaySwitch } from "./daySwitch";
import { dayNoticeBody } from "./dayNoticeWords";

/**
 * On this day from this iPhone: on a day the member's own library holds
 * photographs from in other years, a notice at ten in the morning that
 * opens the Memory Room on that day. Only when they turned it on in
 * Settings (off for everyone until then).
 *
 * Worked out on the phone, from counts alone: how many photographs each
 * of the next fourteen days holds in the years before, never a photograph
 * read, and nothing about the library sent anywhere. The notices are the
 * phone's own, scheduled here for the fourteen days ahead and kept in
 * step each day the app is opened; there is no background task.
 *
 * This file never asks for anything. Every condition is read as it
 * stands: the switch on, notifications allowed, the whole library shared
 * (with a chosen few, a count says nothing of the day), the member let
 * in, an iPhone outside the demo. When any of them is not so, every
 * notice of this kind is taken back.
 *
 * A day the server's own memory (one of the member's posted photographs,
 * at 15:00 UTC) would arrive on is left to it, while they hear memories:
 * Settings promises a memory at most once a day.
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

export interface DayTally {
  total: number;
  years: number[];
}

const two = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const monthDay = (d: Date) => `${two(d.getMonth() + 1)}-${two(d.getDate())}`;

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
    const key = `${two(t.getUTCMonth() + 1)}-${two(t.getUTCDate())}`;
    const year = t.getUTCFullYear();
    out.set(key, Math.min(out.get(key) ?? year, year));
  }
  return out;
}

/** Whether the server would send its own memory on day D: one of the member's posts taken on D's month and day in an earlier year. */
export function serverRemembers(day: Date, posts: readonly Pick<PostRow, "taken_at">[]): boolean {
  const earliest = serverDays(posts).get(monthDay(day));
  return earliest !== undefined && earliest < day.getFullYear();
}

/**
 * The notices wanted for the days ahead, from the library's counts. Each
 * day is counted over the years before its own; a day already counted
 * (`known`, by MM-DD) is not counted again. `remembered` says which days
 * the server's memory has. At most fourteen.
 */
export async function wantedDayNotices({
  source,
  now,
  known,
  remembered,
}: {
  source: LibrarySource;
  now: Date;
  known: Record<string, DayTally>;
  remembered: (day: Date) => boolean | Promise<boolean>;
}): Promise<{ wanted: DayNotice[]; tallies: Record<string, DayTally> }> {
  const days = noticeDays(now);
  const tallies: Record<string, DayTally> = {};
  let years: number[] | null = null;
  for (const day of days) {
    const key = monthDay(day);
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
    const tally = tallies[monthDay(day)];
    if (tally.total < ON_THIS_DAY_MINIMUM) continue;
    if (await remembered(day)) continue;
    wanted.push({ id: DAY_NOTICE_PREFIX + localDay(day), at: day, body: dayNoticeBody(tally.total, tally.years) });
  }
  return { wanted: wanted.slice(0, DAY_NOTICE_DAYS), tallies };
}

/**
 * The phone's notices of this kind made to match those wanted: the ones
 * no longer wanted, or no longer saying the same, taken back; the missing
 * ones added. Nothing outside `vintage.day.` is touched. One the phone
 * will not take (ten o'clock passed while the day was counted) does not
 * keep the others from it.
 */
export async function reconcileDayNotices(wanted: readonly DayNotice[]): Promise<void> {
  const want = new Map(wanted.slice(0, DAY_NOTICE_DAYS).map((n) => [n.id, n]));
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const have = new Map<string, string | null>();
  for (const request of scheduled) {
    if (!request.identifier.startsWith(DAY_NOTICE_PREFIX)) continue;
    const body = request.content.body ?? null;
    const still = want.get(request.identifier);
    if (still && still.body === body) {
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
        content: { title: "On this day", body: notice.body, data: { kind: "day", route }, sound: false },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: notice.at },
      });
    } catch {
      // The next day is still worth its notice; this one is tried again on the next run.
    }
  }
}

/** The Memory Room's route. */
const ROOM = "/darkroom";

// The counts already made, by MM-DD, so each day's run counts only the new
// day. In the cache folder: losing them costs a count, nothing more.
const FILE = "day-notices.json";
const KEY = "vintage.day-notices";
const IN_CACHE = { dir: "cache" } as const;

function byMember(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

export function parseTallies(raw: unknown): Record<string, DayTally> {
  const out: Record<string, DayTally> = {};
  const all = byMember(raw);
  if (!all) return out;
  for (const [key, value] of Object.entries(all)) {
    if (!/^\d{2}-\d{2}$/.test(key) || !value || typeof value !== "object") continue;
    const { total, years } = value as Record<string, unknown>;
    if (typeof total !== "number" || !Number.isFinite(total) || !Array.isArray(years)) continue;
    if (!years.every((y) => Number.isInteger(y))) continue;
    out[key] = { total, years: years as number[] };
  }
  return out;
}

function readTallies(userId: string): Record<string, DayTally> {
  return parseTallies(readDiskCache(FILE, KEY, byMember, IN_CACHE)?.[userId]);
}

function writeTallies(userId: string, tallies: Record<string, DayTally>): void {
  writeDiskCache(FILE, KEY, { ...(readDiskCache(FILE, KEY, byMember, IN_CACHE) ?? {}), [userId]: tallies }, IN_CACHE);
}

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

/** What each member's last run found, today: `YYYY-MM-DD on` or `YYYY-MM-DD off`. */
const lastRun = new Map<string, string>();
const running = new Map<string, Promise<void>>();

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
  if (before && !opts.force) return before;
  const run = (before ?? Promise.resolve())
    .then(() => runDayNotices(userId, approved, queryClient, opts))
    .catch(() => undefined)
    .finally(() => {
      if (running.get(userId) === run) running.delete(userId);
    });
  running.set(userId, run);
  return run;
}

async function runDayNotices(userId: string, approved: boolean, queryClient: QueryClient, opts: { force?: boolean; now?: Date }): Promise<void> {
  const now = opts.now ?? new Date();
  const hold = await conditionsHold(userId, approved);
  const stamp = `${localDay(now)} ${hold ? "on" : "off"}`;
  if (!opts.force && lastRun.get(userId) === stamp) return;
  if (!hold) {
    await cancelDayNotices();
    lastRun.set(userId, stamp);
    return;
  }
  const lib = darkroomSource();
  if (!lib) {
    await cancelDayNotices();
    lastRun.set(userId, stamp);
    return;
  }
  // The room's own reading in the background line: the member's questions go first.
  const source = inBackground(lib);

  const posts = queryClient.getQueryData<PostRow[]>(["user-posts", userId]) ?? [];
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
  const { wanted, tallies } = await wantedDayNotices({
    source,
    now,
    known: readTallies(userId),
    // The preference is read only for a day one of their posts was taken on.
    remembered: async (day) => serverRemembers(day, posts) && (await hearsMemories()),
  });
  writeTallies(userId, tallies);
  await reconcileDayNotices(wanted);
  lastRun.set(userId, stamp);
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
