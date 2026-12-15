import * as ReactNative from "react-native";
import { anniversary } from "@/darkroom/discovery";
import { isLostDate } from "@/darkroom/eligibility";
import type { LibrarySource, Print } from "@/darkroom/types";
import { countryAt, type Country, type Point } from "./countries";
import { PLACE_LENGTH, type DayPlace, type DayTally } from "./dayCounts";

/**
 * Where the member was on a day, for its On this day reminder: "7 years
 * ago today, you were in Japan." (./dayNoticeWords.ts). One year's place,
 * the year with the most photographs of the day that has one, and none
 * at all when the place cannot be known on the phone, or is only where
 * the member usually is: an American is not told every morning that they
 * were in the United States. With none, the reminder says what it always
 * has, how many photographs and from which years.
 *
 * Two places to look, in this order, for each year:
 *
 *   The member's own posts taken on that day, with the place they chose
 *   for them, in their own words ("Lisbon"): as the server's own memory
 *   names a place. Their posts as the app holds them, or, when it holds
 *   none (a cold launch), read once from VINTAGE, as their profile reads
 *   them (src/memories/dayNotices.ts): the member's own posts, coming to
 *   the phone, with nothing about the library going anywhere.
 *
 *   Where a few of the library's photographs of that day were taken: the
 *   point Photos keeps for each (`photoPoint`, read with no image, no
 *   file and no network), turned into a country with the map of the
 *   world's countries that comes with the app (./countries.ts). The
 *   country at least two of those with a point, and more than half of
 *   them, were taken in, or none: one photograph alone may not be the
 *   member's (`FEWEST_AGREEING`).
 *
 * Nothing here asks any service anything. No point read here, and no
 * place, leaves the phone: the map is the app's own, and the only thing
 * kept is the place the reminder names, with the day's counts
 * (./dayCounts.ts), deleted with them.
 *
 * Where the member usually is, so that it is never named: the country
 * this iPhone's region is set to; the country most of their newest posts'
 * places are in; and, only when a day's country is neither of those, the
 * country or countries most of a few photographs from across the last
 * four years of the library were taken in (`libraryHome`), read once a
 * run. A post's words are not named when they are the words most of the
 * member's posts carry, nor when they are the name of a country they
 * usually are in. With nothing at all to say where home is, no country of
 * the library's is named.
 */

/** One of the member's own posts, as far as its day and its place go. */
export interface OwnPost {
  taken_at: string | null;
  /** When it was posted: the newest are the ones that say where the member is now. */
  created_at?: string | null;
  location?: string | null;
  lat?: number | null;
  lng?: number | null;
}

/** Where one photograph in the library was taken, by its identifier, or null. */
export type PointOf = (id: string) => Promise<Point | null>;

/** At most this many years of a day are read for their photographs' points. */
export const YEARS_READ = 3;
/** At most this many of a year's photographs of the day have their point read. */
export const POINTS_PER_YEAR = 6;
/** The photographs read from each end of a year's day, to choose those from. */
const DAY_ENDS = 12;
/** Across the library, for where the member usually is: this many stretches of the last four years, two from each. */
export const HOME_SLICES = 24;
const HOME_YEARS = 4;
const HOME_FROM_EACH = 2;
/**
 * Where the member usually is, from their posts: the newest this many
 * with a point on the map, and no more. Each is looked up in the map on
 * the JavaScript thread as the app opens (a fraction of a millisecond
 * each, and the map read into memory the first time), so a member with
 * years of posts would otherwise hold it up.
 */
export const HOME_POSTS = 50;
/** No home from the library with fewer photographs than this whose country is sure. */
const HOME_FEWEST = 6;
/** A country is home when at least this share of those is in it. */
const HOME_SHARE = 0.25;
/**
 * No country is named for a day from fewer of its photographs than this
 * that agree on it. One alone may not be the member's own: a friend's
 * photograph, AirDropped or saved from a message, keeps the friend's date
 * and point, and for a member with Camera's location off it would be the
 * only one of the day with a point, so "you were in Japan" would be the
 * friend's trip. The few photographs that say where home is would not
 * stop it either: with location off there are too few of them to say.
 * A wrong country is worse than none (./countries.ts).
 */
const FEWEST_AGREEING = 2;

/** A post's place as the reminder can say it: its words, trimmed, spaces made one. */
export function placeWords(location: string | null | undefined): string | null {
  const words = (location ?? "").replace(/\s+/g, " ").trim();
  return words && Array.from(words).length <= PLACE_LENGTH ? words : null;
}

const fold = (s: string) => s.toLocaleLowerCase().replace(/^the /, "");

/**
 * The member's own posts with a place, taken on the same day in an earlier
 * year, by year: the anniversary as On this day reads it (the 29th of
 * February is the 28th in a common year), on the phone's own calendar.
 */
export function postsOnTheDay<T extends OwnPost>(posts: readonly T[], day: Date): Map<number, T[]> {
  const out = new Map<number, T[]>();
  for (const post of posts) {
    if (!post.taken_at || !placeWords(post.location)) continue;
    const t = new Date(post.taken_at);
    if (!Number.isFinite(t.getTime()) || isLostDate(t.getTime())) continue;
    const year = t.getFullYear();
    if (year >= day.getFullYear()) continue;
    const a = anniversary(year, day.getMonth(), day.getDate());
    if (t.getMonth() !== a.getMonth() || t.getDate() !== a.getDate()) continue;
    out.set(year, [...(out.get(year) ?? []), post]);
  }
  return out;
}

/** The words most of the member's posts with a place carry, folded, when at least three and a third of them do. */
export function usualWords(posts: readonly OwnPost[]): string | null {
  const counts = new Map<string, number>();
  let placed = 0;
  for (const post of posts) {
    const words = placeWords(post.location);
    if (!words) continue;
    placed += 1;
    counts.set(fold(words), (counts.get(fold(words)) ?? 0) + 1);
  }
  let best: string | null = null;
  let most = 0;
  for (const [words, n] of counts) {
    if (n > most) {
      best = words;
      most = n;
    }
  }
  return best && most >= 3 && most * 3 >= placed ? best : null;
}

/**
 * The country most of the member's newest posts' places are in, when at
 * least two are: the newest fifty with a point, by when they were posted
 * (when they were taken, for a post that does not say).
 */
export function postsHome(posts: readonly OwnPost[]): string | null {
  const placed = posts.filter((p): p is OwnPost & { lat: number; lng: number } => p.lat != null && p.lng != null);
  const when = (p: OwnPost) => Date.parse(p.created_at ?? p.taken_at ?? "") || 0;
  const newest = placed.length > HOME_POSTS ? [...placed].sort((a, b) => when(b) - when(a)).slice(0, HOME_POSTS) : placed;
  const counts = new Map<string, number>();
  for (const post of newest) {
    const country = countryAt({ lat: post.lat, lng: post.lng });
    if (country) counts.set(country.code, (counts.get(country.code) ?? 0) + 1);
  }
  let best: string | null = null;
  let most = 0;
  for (const [code, n] of counts) {
    if (n > most) {
      best = code;
      most = n;
    }
  }
  return most >= 2 ? best : null;
}

/**
 * The country at least two of these points, and more than half of them,
 * were taken in, or null; a point the map is not sure of counts against
 * every country. Only a day's own photographs are read this way: where
 * the member usually is has its own counts (`postsHome`, `libraryHome`).
 */
export function countryOfMost(points: readonly Point[]): Country | null {
  const counts = new Map<string, { country: Country; n: number }>();
  for (const point of points) {
    const country = countryAt(point);
    if (!country) continue;
    const seen = counts.get(country.code);
    counts.set(country.code, { country, n: (seen?.n ?? 0) + 1 });
  }
  for (const { country, n } of counts.values()) if (n >= FEWEST_AGREEING && n * 2 > points.length) return country;
  return null;
}

/** The two letters of a region in a locale: "en_US" and "en-US" are "US"; "en" is none. */
export function regionOf(locale: unknown): string | null {
  if (typeof locale !== "string") return null;
  const m = /^[A-Za-z]{2,3}(?:[-_][A-Za-z]{4})?[-_]([A-Za-z]{2})(?:$|[-_@])/.exec(locale.trim());
  return m ? m[1].toUpperCase() : null;
}

/**
 * The region this iPhone is set to (Settings, General, Language & Region),
 * read on the phone; null when it says none. iOS keeps it as the
 * AppleLocale setting, which React Native's Settings reads on an iPhone
 * (the browser build has no Settings); the JavaScript locale is the
 * second choice.
 */
export function phoneRegion(): string | null {
  try {
    const settings = (ReactNative as { Settings?: { get(key: string): unknown } }).Settings;
    const region = regionOf(settings?.get("AppleLocale"));
    if (region) return region;
  } catch {
    // Not an iPhone, or no such setting: the locale below.
  }
  try {
    return regionOf(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    return null;
  }
}

/** Up to `n` of these, spread from the first to the last. */
function spread<T>(list: readonly T[], n: number): T[] {
  if (list.length <= n) return [...list];
  if (n <= 1) return list.slice(0, Math.max(0, n));
  return Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))]);
}

/** A photograph whose point is worth reading: not a screenshot, and with a real date. */
const camera = (p: Print) => !p.subtypes.includes("screenshot") && !isLostDate(p.takenAt);

/** Each point, one photograph at a time: the native module is asked politely, not all at once. */
async function pointsOf(prints: readonly Print[], pointOf: PointOf): Promise<Point[]> {
  const out: Point[] = [];
  for (const print of prints) {
    const point = await pointOf(print.id).catch(() => null);
    if (point) out.push(point);
  }
  return out;
}

/**
 * Where a few of the library's photographs of the day, in one earlier
 * year, were taken: up to six, spread through the day (from its first
 * twelve and its last twelve), screenshots left out.
 */
export async function dayPoints(source: LibrarySource, year: number, day: Date, pointOf: PointOf): Promise<Point[]> {
  const date = anniversary(year, day.getMonth(), day.getDate());
  const range = { from: date.getTime(), to: new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime() };
  const first = await source.page({ range, first: DAY_ENDS, order: "asc" });
  let prints = first.prints;
  if (first.hasNextPage) {
    const last = await source.page({ range, first: DAY_ENDS, order: "desc" });
    const seen = new Set(prints.map((p) => p.id));
    prints = [...prints, ...last.prints.filter((p) => !seen.has(p.id)).reverse()];
  }
  return pointsOf(spread(prints.filter(camera), POINTS_PER_YEAR), pointOf);
}

/**
 * Where the member usually is, from the library: the countries at least a
 * quarter of a few photographs from across the last four years were taken
 * in, two from each of 24 stretches. Null when fewer than six of them say
 * a country the map is sure of.
 */
export async function libraryHome(source: LibrarySource, now: Date, pointOf: PointOf): Promise<Set<string> | null> {
  const to = now.getTime();
  const from = new Date(now.getFullYear() - HOME_YEARS, now.getMonth(), now.getDate()).getTime();
  const step = (to - from) / HOME_SLICES;
  const prints: Print[] = [];
  for (let i = 0; i < HOME_SLICES; i++) {
    const range = { from: Math.round(from + i * step), to: Math.round(from + (i + 1) * step) };
    const page = await source.page({ range, first: HOME_FROM_EACH, order: i % 2 === 0 ? "asc" : "desc" });
    prints.push(...page.prints.filter(camera));
  }
  const counts = new Map<string, number>();
  let sure = 0;
  for (const point of await pointsOf(prints, pointOf)) {
    const country = countryAt(point);
    if (!country) continue;
    sure += 1;
    counts.set(country.code, (counts.get(country.code) ?? 0) + 1);
  }
  if (sure < HOME_FEWEST) return null;
  return new Set([...counts].filter(([, n]) => n >= HOME_SHARE * sure).map(([code]) => code));
}

/**
 * Whether a country is where the member usually is: the phone's region,
 * then their posts (looked up once, and only when the region does not
 * settle it), then (asked once, and only when it comes to it) the
 * library's few. With none of the three to go on, every country is.
 */
export function homeTeller({
  region,
  posts,
  sample,
}: {
  region: string | null;
  posts: readonly OwnPost[];
  sample: (() => Promise<Set<string> | null>) | null;
}): (code: string) => Promise<boolean> {
  let fromPosts: string | null | undefined;
  let library: Promise<Set<string> | null> | null = null;
  return async (code) => {
    if (code === region) return true;
    if (fromPosts === undefined) fromPosts = postsHome(posts);
    if (code === fromPosts) return true;
    if (sample) {
      library ??= sample().catch(() => null);
      const codes = await library;
      if (codes) return codes.has(code);
    }
    return region == null && fromPosts == null;
  };
}

/**
 * The years to look in, the most photographs first (the newer of two the
 * same), then any year only the member's own posts hold, newest first.
 * Counts kept before there were counts by year leave the newest first.
 */
export function yearsByCount(tally: DayTally, postYears: readonly number[], day: Date): number[] {
  const counts = tally.counts && tally.counts.length === tally.years.length ? tally.counts : null;
  const library = tally.years
    .map((year, i) => ({ year, n: counts ? counts[i] : 0 }))
    .filter((y) => y.year < day.getFullYear())
    .sort((a, b) => b.n - a.n || b.year - a.year)
    .map((y) => y.year);
  const own = [...new Set(postYears)].filter((y) => y < day.getFullYear() && !library.includes(y)).sort((a, b) => b - a);
  return [...library, ...own];
}

/** The words of one year's posts of the day: those most of them carry, the earliest taken of two the same. */
async function ownWords(posts: readonly OwnPost[], usual: string | null, isHome: (code: string) => Promise<boolean>): Promise<string | null> {
  const byWords = new Map<string, { words: string; n: number; first: number; post: OwnPost }>();
  for (const post of posts) {
    const words = placeWords(post.location);
    if (!words) continue;
    const t = new Date(post.taken_at ?? 0).getTime();
    const seen = byWords.get(fold(words));
    if (!seen) byWords.set(fold(words), { words, n: 1, first: t, post });
    else byWords.set(fold(words), { ...seen, n: seen.n + 1, ...(t < seen.first ? { first: t, words, post } : {}) });
  }
  const ranked = [...byWords.entries()].sort((a, b) => b[1].n - a[1].n || a[1].first - b[1].first);
  for (const [folded, { words, post }] of ranked) {
    if (folded === usual) continue;
    // Words that are only the name of the country they usually are in.
    const country = post.lat != null && post.lng != null ? countryAt({ lat: post.lat, lng: post.lng }) : null;
    if (country && fold(country.name) === folded && (await isHome(country.code))) continue;
    return words;
  }
  return null;
}

/**
 * The place a day's reminder names, or null. Year by year, the most
 * photographs first: the place the member chose for their own posts of
 * that day, then the country the library's photographs of it were taken
 * in (at most three years read, and only with `readYear`), the first that
 * is not where they usually are.
 */
export async function chooseDayPlace({
  day,
  tally,
  posts,
  usual,
  isHome,
  readYear,
}: {
  day: Date;
  tally: DayTally;
  posts: readonly OwnPost[];
  usual: string | null;
  isHome: (code: string) => Promise<boolean>;
  readYear: ((year: number) => Promise<Point[]>) | null;
}): Promise<DayPlace | null> {
  const onTheDay = postsOnTheDay(posts, day);
  let read = 0;
  for (const year of yearsByCount(tally, [...onTheDay.keys()], day)) {
    const words = await ownWords(onTheDay.get(year) ?? [], usual, isHome);
    if (words) return { year, name: words };
    if (!readYear || read >= YEARS_READ || !tally.years.includes(year)) continue;
    read += 1;
    const country = countryOfMost(await readYear(year));
    if (country && !(await isHome(country.code))) return { year, name: country.name };
  }
  return null;
}
