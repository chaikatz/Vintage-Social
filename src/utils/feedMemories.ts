import type { PostRow } from "@/types/db";

/**
 * One year ago today: the posts of a member's own feed (theirs, and those
 * of the members they follow) that went up on today's date in an earlier
 * year, set at the top of Home above the newest posts, on a slightly warmer
 * sheet, with "One year ago today" over the photograph's top right corner.
 *
 * The database finds them (feed_memories, migration 0059), by the date the
 * post went up in the member's own time zone, under exactly the feed's
 * rules of who may see what. What is here decides the rest, the same way
 * on the phone and in the demo: which day it is and in which zone, how
 * many years ago each post went up, the words for it, and the rows Home
 * draws, each post once. A post's day is the posting date, not the day it
 * was taken, which the card's label already gives: it is the post that is
 * remembered.
 */

/** The most memories Home shows at once, newest year first: feed_memories' own limit. */
export const FEED_MEMORIES_MAX = 6;

/** A day on a calendar: the year, the month (1 to 12) and the day of the month. */
export interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

/**
 * The day it is, where the member is: the zone the database is asked in,
 * by its name (as PostgreSQL knows zones: "Europe/Lisbon"), whether the
 * phone's calendar is read as UTC's, and today on that calendar, with its
 * "YYYY-MM-DD", which keys the day's read.
 */
export interface MemoryDay {
  tz: string;
  utc: boolean;
  today: CalendarDay;
  key: string;
}

/** What a zone's name may be: the database checks it too, and reads any it does not know as UTC. */
const ZONE_NAME = /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/;

/**
 * The phone's own time zone, by name, and its calendar with it. Where the
 * phone cannot say (no zone database, or a name that is not one), the
 * zone is UTC and so is the calendar, so the day the database is asked
 * for is the day the cards are read on.
 */
export function memoryZone(): { tz: string; utc: boolean } {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof tz === "string" && ZONE_NAME.test(tz)) return { tz, utc: false };
  } catch {
    // No zone to be had: UTC, below.
  }
  return { tz: "UTC", utc: true };
}

/** A moment's day on the phone's calendar, or on UTC's. */
export function calendarDay(at: Date, utc: boolean): CalendarDay {
  return utc
    ? { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() }
    : { year: at.getFullYear(), month: at.getMonth() + 1, day: at.getDate() };
}

/** "YYYY-MM-DD". */
export function dayKey(d: CalendarDay): string {
  const pad = (n: number, w: number) => String(n).padStart(w, "0");
  return `${pad(d.year, 4)}-${pad(d.month, 2)}-${pad(d.day, 2)}`;
}

/**
 * The day on both calendars, the phone's and UTC's, as one string: what
 * Home follows the clock by. It changes only when one of the two days
 * does, so the screen is drawn again for it at most twice a day.
 */
export function dayStamp(ms: number): string {
  const at = new Date(ms);
  return `${dayKey(calendarDay(at, false))} ${dayKey(calendarDay(at, true))}`;
}

function parseKey(key: string): CalendarDay | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  return m ? { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) } : null;
}

/**
 * The day a stamp (dayStamp) stands for, in the phone's zone: its own
 * calendar's day, or UTC's where the zone is UTC for want of one.
 */
export function memoryDay(stamp: string, zone: { tz: string; utc: boolean } = memoryZone()): MemoryDay {
  const [local, utc] = stamp.split(" ");
  const today = parseKey(zone.utc ? utc ?? "" : local ?? "") ?? calendarDay(new Date(), zone.utc);
  return { tz: zone.tz, utc: zone.utc, today, key: dayKey(today) };
}

/** Whether a year has a 29 February. */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * How many years ago a post went up, when it went up on `today`'s date in
 * an earlier year; null otherwise (another day, this year, or a time that
 * cannot be read). A post of 29 February is remembered on the 28th in a
 * year that has no 29th, as 0059 remembers it.
 */
export function yearsAgoOn(createdAt: string, today: CalendarDay, utc: boolean): number | null {
  const at = new Date(createdAt);
  if (Number.isNaN(at.getTime())) return null;
  const posted = calendarDay(at, utc);
  if (posted.year >= today.year) return null;
  const sameDay = posted.month === today.month && posted.day === today.day;
  const leapDay =
    posted.month === 2 && posted.day === 29 && today.month === 2 && today.day === 28 && !isLeapYear(today.year);
  return sameDay || leapDay ? today.year - posted.year : null;
}

const WORDS = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

/**
 * "One year ago today", "Two years ago today", up to "Ten years ago
 * today"; then in figures, "11 years ago today". Set in capitals by the
 * cards' label style; written here as it is read aloud.
 */
export function yearsAgoWords(years: number): string {
  const n = Math.max(1, Math.floor(years));
  const count = n <= WORDS.length ? WORDS[n - 1] : String(n);
  return `${count} ${n === 1 ? "year" : "years"} ago today`;
}

/** Newest first, as the feed is: by the time it went up, then by id. */
function newestFirst<T extends Pick<PostRow, "id" | "created_at">>(a: T, b: T): number {
  return b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id);
}

/** Home's rows, with how many years ago each memory among them went up. */
export interface MemoryRows<T> {
  rows: T[];
  years: ReadonlyMap<string, number>;
}

const NO_YEARS: ReadonlyMap<string, number> = new Map();

/**
 * Home's rows: today's memories first, newest year first and at most
 * FEED_MEMORIES_MAX, then the feed as it is, without the memories it also
 * holds, so a post is never drawn twice. A memory is kept only while it is
 * one: on `today`, which follows the clock, so yesterday's go the moment
 * the day changes, whatever the read still holds. With none, the feed
 * itself, the very same list.
 */
export function memoryRows<T extends Pick<PostRow, "id" | "created_at">>(
  memories: readonly T[] | undefined,
  feed: T[],
  day: Pick<MemoryDay, "today" | "utc">,
): MemoryRows<T> {
  const years = new Map<string, number>();
  const kept: T[] = [];
  for (const post of [...(memories ?? [])].sort(newestFirst)) {
    if (years.has(post.id) || kept.length >= FEED_MEMORIES_MAX) continue;
    const n = yearsAgoOn(post.created_at, day.today, day.utc);
    if (n == null) continue;
    years.set(post.id, n);
    kept.push(post);
  }
  if (kept.length === 0) return { rows: feed, years: NO_YEARS };
  return { rows: [...kept, ...feed.filter((post) => !years.has(post.id))], years };
}

/**
 * The memories Home draws, from those it draws now (`held`) and the day's
 * latest read (`read`). The read at once whenever it adds no post that is
 * not drawn already: the same posts changed (a like, a caption), or fewer
 * (one deleted or reported, a member blocked or unfollowed, a new day).
 * One that adds posts only when `free`: before the feed is drawn, or with
 * the reader at the very top, still and untouched, where nothing they are
 * looking at moves (as new posts go in, src/media/newPosts.ts). Until
 * then, what is drawn stays.
 */
export function memoriesToPlace<T extends { id: string }>(
  held: readonly T[] | undefined,
  read: readonly T[],
  free: boolean,
): readonly T[] | undefined {
  if (free || read === held) return read;
  const drawn = new Set((held ?? []).map((post) => post.id));
  return read.every((post) => drawn.has(post.id)) ? read : held;
}
