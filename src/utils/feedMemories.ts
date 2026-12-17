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

/**
 * Newest first, as the feed is: by the time it went up, then by id. The
 * times are compared as times, so a row the phone wrote itself ("...Z", a
 * post just confirmed) and one the server wrote ("...+00:00") still sort
 * by when they went up.
 */
function newestFirst<T extends Pick<PostRow, "id" | "created_at">>(a: T, b: T): number {
  const ta = Date.parse(a.created_at);
  const tb = Date.parse(b.created_at);
  const byTime = Number.isNaN(ta) || Number.isNaN(tb) || ta === tb ? b.created_at.localeCompare(a.created_at) : tb - ta;
  return byTime || b.id.localeCompare(a.id);
}

/**
 * Where the memories stand in the feed: just above the post that was the
 * feed's newest when they were put in, so every post that comes to the
 * top after them (the member's own, handed over from its card; new posts
 * put in at the top, or by the "New posts" tag; a pull, Home tapped again)
 * goes in above them, where the reader looks for it. Null while the feed
 * had none: at the very top.
 */
export interface MemoryAnchor {
  id: string;
  created_at: string;
}

/**
 * The memories Home draws: the posts, the day they are memories of (their
 * words, "One year ago today", are read against it, not against the clock,
 * so they stay right while a day that has ended is still drawn), and where
 * they stand in the feed.
 */
export interface PlacedMemories<T> {
  day: MemoryDay;
  posts: readonly T[];
  anchor: MemoryAnchor | null;
}

/** Home's rows, with how many years ago each memory among them went up. */
export interface MemoryRows<T> {
  rows: T[];
  years: ReadonlyMap<string, number>;
}

const NO_YEARS: ReadonlyMap<string, number> = new Map();

/**
 * Home's rows: the feed as it is, with the memories put in (`placed`) as
 * one run where they stand (their anchor: the posts that came to the top
 * after them above, the rest below), newest year first and at most
 * FEED_MEMORIES_MAX, and the feed without the memories it also holds, so
 * a post is never drawn twice. A memory is kept only while it is one on
 * the day it was put in for. With none, the feed itself, the very same
 * list.
 *
 * The anchor is looked for by its id; when it is no longer there (deleted,
 * or past a first page read afresh), by its time: the posts newer than it
 * are the ones that came after.
 */
export function memoryRows<T extends Pick<PostRow, "id" | "created_at">>(
  placed: Pick<PlacedMemories<T>, "day" | "posts" | "anchor"> | undefined,
  feed: T[],
): MemoryRows<T> {
  if (!placed) return { rows: feed, years: NO_YEARS };
  const years = new Map<string, number>();
  const kept: T[] = [];
  for (const post of [...placed.posts].sort(newestFirst)) {
    if (years.has(post.id) || kept.length >= FEED_MEMORIES_MAX) continue;
    const n = yearsAgoOn(post.created_at, placed.day.today, placed.day.utc);
    if (n == null) continue;
    years.set(post.id, n);
    kept.push(post);
  }
  if (kept.length === 0) return { rows: feed, years: NO_YEARS };
  const rest = feed.filter((post) => !years.has(post.id));
  const anchor = placed.anchor;
  let at = 0;
  if (anchor) {
    at = rest.findIndex((post) => post.id === anchor.id);
    if (at < 0) at = rest.findIndex((post) => newestFirst(post, anchor) >= 0);
    if (at < 0) at = rest.length;
  }
  return { rows: [...rest.slice(0, at), ...kept, ...rest.slice(at)], years };
}

/** The posts drawn, kept as the very same list while the new one holds the very same posts in the same order. */
function samePosts<T>(held: readonly T[], next: readonly T[]): readonly T[] {
  return next.length === held.length && next.every((post, i) => post === held[i]) ? held : next;
}

/**
 * The memories Home draws, from those it draws now (`held`) and the day's
 * latest read (`read`). The read at once whenever it adds no post that is
 * not drawn already: the same posts changed (a like, a caption), or fewer
 * (one deleted or reported, a member blocked or unfollowed). One that adds
 * posts only when `free`: before the feed is drawn, or with the reader at
 * the very top, still and untouched, where nothing they are looking at
 * moves (as new posts go in, src/media/newPosts.ts). Until then the posts
 * drawn stay, but only those the read still has, as it has them: a read
 * that takes one away and brings another (a member blocked, and the
 * seventh of the day moves up into the six) takes it away at once all the
 * same.
 */
export function memoriesToPlace<T extends { id: string }>(
  held: readonly T[] | undefined,
  read: readonly T[],
  free: boolean,
): readonly T[] | undefined {
  if (free || read === held) return read;
  const drawn = new Set((held ?? []).map((post) => post.id));
  if (read.every((post) => drawn.has(post.id))) return read;
  if (!held) return held;
  const now = new Map(read.map((post) => [post.id, post] as const));
  const kept = held.flatMap((post) => {
    const still = now.get(post.id);
    return still ? [still] : [];
  });
  return samePosts(held, kept);
}

/** Whether two days are the same one, in the same zone: the same read. */
function sameDay(a: Pick<MemoryDay, "key" | "tz">, b: Pick<MemoryDay, "key" | "tz">): boolean {
  return a.key === b.key && a.tz === b.tz;
}

function anchorAt(top: Pick<PostRow, "id" | "created_at"> | undefined): MemoryAnchor | null {
  return top ? { id: top.id, created_at: top.created_at } : null;
}

/**
 * What Home draws as memories next: from what it draws now (`held`), the
 * read of the day it is (`today`), the read of the day `held` was put in
 * for as the cache holds it now, when that day has ended (`heldDayRead`),
 * the feed's newest post (`top`), and whether the reader is `free` (see
 * memoriesToPlace). The very same `held` when nothing changes.
 *
 * - The day's memories put in afresh (the first, a day's first that has
 *   any, a new day's) stand above the feed's newest post (`top`), and stay
 *   there: posts that come to the top later go in above them. Ones added
 *   to a run already drawn join it where it stands.
 * - A new day (or a new zone) is put in only when the reader is free, as
 *   an addition is: at midnight nothing goes from under a reader further
 *   down. Until then the day that ended stays, with its own words, and
 *   what its own read says of its posts (one deleted, a caption changed)
 *   is taken at once. That read is never asked again: the server answers
 *   only for the day it is.
 */
export function placeMemories<T extends Pick<PostRow, "id" | "created_at">>(
  held: PlacedMemories<T> | undefined,
  today: { day: MemoryDay; posts: readonly T[] },
  heldDayRead: readonly T[] | undefined,
  top: T | undefined,
  free: boolean,
): PlacedMemories<T> | undefined {
  const afresh = (): PlacedMemories<T> => ({
    day: today.day,
    posts: today.posts,
    anchor: today.posts.length > 0 ? anchorAt(top) : null,
  });
  if (!held) return free ? afresh() : held;
  if (!sameDay(held.day, today.day)) {
    if (free) return afresh();
    if (!heldDayRead) return held;
    const posts = samePosts(held.posts, memoriesToPlace(held.posts, heldDayRead, false) ?? held.posts);
    return posts === held.posts ? held : { ...held, posts };
  }
  const posts = samePosts(held.posts, memoriesToPlace(held.posts, today.posts, free) ?? held.posts);
  const anchor =
    held.posts.length === 0 && posts.length > 0
      ? anchorAt(top)
      : held.anchor ?? (posts.length > 0 ? anchorAt(top) : null);
  if (posts === held.posts && anchor === held.anchor) return held;
  return { day: held.day, posts, anchor };
}
