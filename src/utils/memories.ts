import type { PostRow } from "@/types/db";

/**
 * When a photograph was actually taken — the date that matters on VINTAGE.
 *
 * `taken_at` is what the camera recorded; `created_at` is only when the post
 * was made. Everything that sorts, groups or remembers by date reads this
 * one accessor, so the fallback for a file that carried no capture date is
 * decided once, here.
 */
export function takenDate(post: Pick<PostRow, "taken_at" | "created_at">): Date {
  return new Date(post.taken_at ?? post.created_at);
}

/**
 * Newest capture first. Used for the gallery's taken order (and, once, the
 * profile's Taken grid).
 *
 * Each date is read once, not twice for every comparison: a sort compares
 * a few times per photograph, and reading an ISO date afresh each time was
 * most of the work of drawing a long grid or timeline (some forty thousand
 * dates for two thousand photographs in no particular order). Those taken
 * at the same moment keep the order they came in, as before.
 */
export function sortByTaken<T extends Pick<PostRow, "taken_at" | "created_at">>(posts: T[]): T[] {
  return byTimeDescending(posts, (post) => takenDate(post).getTime());
}

/** `items` by `timeOf`, newest first, each item's time read once; equal times keep their order. */
export function byTimeDescending<T>(items: readonly T[], timeOf: (item: T) => number): T[] {
  const keyed = items.map((item, i) => ({ item, i, t: timeOf(item) }));
  keyed.sort((a, b) => b.t - a.t || a.i - b.i);
  return keyed.map((k) => k.item);
}

// ---------------------------------------------------------------------------
// On this day
// ---------------------------------------------------------------------------

export interface Memory<T = PostRow> {
  post: T;
  /** Whole years between the capture and today; always at least 1. */
  yearsAgo: number;
  /** The free-text place the author wrote, if any. */
  place: string | null;
}

/**
 * The member's own photographs taken on today's month and day in an
 * earlier year, newest capture first.
 *
 * This is the shape a push notification will read from later — the query
 * is "posts whose taken_at falls on this calendar day in a prior year",
 * which is the same whether it runs on the phone or on a schedule.
 */
export function onThisDay<T extends Pick<PostRow, "taken_at" | "created_at" | "location">>(
  posts: T[],
  today: Date = new Date(),
): Memory<T>[] {
  const month = today.getMonth();
  const day = today.getDate();
  const year = today.getFullYear();
  const out: Memory<T>[] = [];
  for (const post of posts) {
    // Only a real capture date counts. A posting date is when it was
    // shared, which is not a memory of anything.
    if (!post.taken_at) continue;
    const taken = new Date(post.taken_at);
    if (Number.isNaN(taken.getTime())) continue;
    if (taken.getMonth() !== month || taken.getDate() !== day) continue;
    const yearsAgo = year - taken.getFullYear();
    if (yearsAgo < 1) continue;
    out.push({ post, yearsAgo, place: post.location ?? null });
  }
  return out.sort((a, b) => a.yearsAgo - b.yearsAgo);
}

/**
 * "1 year ago today, you were in Los Angeles."
 *
 * The exact sentence a notification would carry, so the strip in the app
 * and a push read the same way.
 */
export function memoryHeadline(memory: Pick<Memory, "yearsAgo" | "place">): string {
  const when = memory.yearsAgo === 1 ? "1 year ago today" : `${memory.yearsAgo} years ago today`;
  return memory.place ? `${when}, you were in ${memory.place}.` : `${when}.`;
}

/** The short form for a strip: "1 YEAR AGO · LOS ANGELES". */
export function memoryLabel(memory: Pick<Memory, "yearsAgo" | "place">): string {
  const when = memory.yearsAgo === 1 ? "1 year ago" : `${memory.yearsAgo} years ago`;
  return memory.place ? `${when} · ${memory.place}` : when;
}

// ---------------------------------------------------------------------------
// Eras
// ---------------------------------------------------------------------------

export interface Era<T = PostRow> {
  /** "St. Barths 2023", "Summer 2021". */
  title: string;
  posts: T[];
  /** Newest capture in the era, for ordering. */
  latest: Date;
}

const SEASONS = ["Winter", "Winter", "Spring", "Spring", "Spring", "Summer", "Summer", "Summer", "Autumn", "Autumn", "Autumn", "Winter"];

function seasonOf(date: Date): string {
  return SEASONS[date.getMonth()];
}

/** Calendars by time zone, each made once, as making one is slow. Null where the zone cannot be read. */
const calendars = new Map<string, Intl.DateTimeFormat | null>();

function calendarIn(zone: string): Intl.DateTimeFormat | null {
  let calendar = calendars.get(zone);
  if (calendar === undefined) {
    try {
      calendar = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "numeric" });
    } catch {
      calendar = null;
    }
    calendars.set(zone, calendar);
  }
  return calendar;
}

type Reading = { year: number; season: string };

/**
 * What each moment was read as in a zone, kept: a grid is read again with
 * every change to an arrangement, and a calendar is slower than the
 * phone's own getters. Let go of when it grows past a few grids' worth.
 */
const readings = new Map<string, Map<number, Reading>>();
const READINGS_KEPT = 10_000;

/**
 * The year a photograph was taken in, and its season: on the calendar of
 * `zone` when one is given and can be read there, and otherwise on the
 * phone's own, as always.
 */
function yearAndSeason(taken: Date, zone: string | undefined): Reading {
  const calendar = zone ? calendarIn(zone) : null;
  if (calendar && zone) {
    const read = readings.get(zone) ?? new Map<number, Reading>();
    const known = read.get(taken.getTime());
    if (known) return known;
    try {
      let year = NaN;
      let month = NaN;
      for (const part of calendar.formatToParts(taken)) {
        if (part.type === "year") year = Number(part.value);
        else if (part.type === "month") month = Number(part.value);
      }
      if (Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12) {
        const reading = { year, season: SEASONS[month - 1] };
        if (read.size >= READINGS_KEPT) read.clear();
        read.set(taken.getTime(), reading);
        readings.set(zone, read);
        return reading;
      }
    } catch {
      // Read on the phone's own calendar instead.
    }
  }
  return { year: taken.getFullYear(), season: seasonOf(taken) };
}

/**
 * Group a member's own photographs into eras: a place and a year when the
 * author named the place, otherwise a season and a year. Purely a way of
 * reading the grid — nothing is stored, so the grouping can change freely.
 *
 * Singletons are dropped. One photograph is a photograph, not an era.
 *
 * The year and the season are the phone's own, unless `zone` names a time
 * zone to read them in ("Europe/Lisbon"). Then a photograph taken late on
 * New Year's Eve falls in the same year wherever the grid is read. A zone
 * that cannot be read is read as the phone's own.
 */
export function groupEras<T extends Pick<PostRow, "taken_at" | "created_at" | "location">>(
  posts: T[],
  minSize = 2,
  zone?: string,
): Era<T>[] {
  const buckets = new Map<string, Era<T>>();
  for (const post of posts) {
    if (!post.taken_at) continue;
    const taken = takenDate(post);
    if (Number.isNaN(taken.getTime())) continue;
    const place = post.location?.trim();
    const { year, season } = yearAndSeason(taken, zone);
    const title = place ? `${place} ${year}` : `${season} ${year}`;
    const era = buckets.get(title);
    if (era) {
      era.posts.push(post);
      if (taken > era.latest) era.latest = taken;
    } else {
      buckets.set(title, { title, posts: [post], latest: taken });
    }
  }
  return [...buckets.values()]
    .filter((e) => e.posts.length >= minSize)
    .map((e) => ({ ...e, posts: sortByTaken(e.posts) }))
    .sort((a, b) => b.latest.getTime() - a.latest.getTime());
}

export interface EraSummary<T = PostRow> {
  /** Exactly `groupEras`'s eras. */
  eras: Era<T>[];
  /** Photographs with no capture date, or one that cannot be read: no era can be told for them. */
  undated: number;
  /** Dated photographs that share their place, or their season, and year with no other. */
  apart: number;
}

/**
 * The eras, and an honest count of what they leave out, so a page that
 * reads a grid as eras can say so. Every photograph is in exactly one era
 * or counted once, as undated or as apart.
 */
export function eraSummary<T extends Pick<PostRow, "taken_at" | "created_at" | "location">>(
  posts: T[],
  minSize = 2,
): EraSummary<T> {
  const eras = groupEras(posts, minSize);
  const undated = posts.filter((p) => !p.taken_at || Number.isNaN(takenDate(p).getTime())).length;
  const gathered = eras.reduce((n, e) => n + e.posts.length, 0);
  return { eras, undated, apart: posts.length - undated - gathered };
}

/**
 * The era a photograph is in, its photographs newest capture first, found
 * among the eras `groupEras` makes of `posts` (a photograph is in one at
 * most). A screen handed only the photograph (the gallery, opened from an
 * era on a profile) works it out again from the same rows by the same
 * rule, so it holds the era the profile showed. Null when the photograph
 * is in none, or is no longer among the rows.
 */
export function eraOf<T extends Pick<PostRow, "id" | "taken_at" | "created_at" | "location">>(
  posts: T[],
  id: string,
): Era<T> | null {
  return groupEras(posts).find((e) => e.posts.some((p) => p.id === id)) ?? null;
}

// ---------------------------------------------------------------------------
// Same night
// ---------------------------------------------------------------------------

/** How far either side of a capture "the same night" reaches. */
export const SAME_NIGHT_HOURS = 12;

/** The window around a capture that counts as the same night. */
export function sameNightWindow(iso: string, hours = SAME_NIGHT_HOURS): { from: Date; to: Date } {
  const centre = new Date(iso).getTime();
  return { from: new Date(centre - hours * 3_600_000), to: new Date(centre + hours * 3_600_000) };
}
