import { NO_EDITS, dated, editEras, type EraEdits } from "@/utils/eraEdits";
import { eraSpan, eraSpanSpoken } from "@/components/eraBook";
import { GAP_MIN_DAYS, gapLabel } from "@/utils/timeline";
import { signatureDate } from "@/utils/time";
import type { PostRow } from "@/types/db";

/**
 * Year in Film: a few cards about what a member posted in a year, shown to
 * them alone, on their own Movie, in December and January. Every card is
 * worked out on the phone from the photographs the profile already holds
 * and the eras as the member arranged them. Nothing is recorded to make
 * it, and nothing about it is kept. It is shared outside VINTAGE only from
 * app/year-share.tsx, as pictures made on the phone of the member's own
 * photographs (src/utils/yearShare.ts); still nothing is kept.
 *
 * Only what those rows can say truthfully: how many, which chapters, which
 * places, the oldest photograph posted that year, and the day the most of
 * that year's photographs were taken on (from the capture dates already
 * on them; how many were taken that day and never posted is not known, so
 * the card never calls it the day you photographed most). Wherever a card
 * counts, photographs and films are counted apart, as the first card
 * counts them. Not who was photographed most (tags across a member's
 * photographs are read nowhere, and the card would be about other
 * members), and not the day the Memory Room went back to most (how often
 * it opens on a day is not recorded, and must not be: the Privacy Policy
 * says the app does not note what you look at).
 */

/** Fewer posted in the year than this: no Year in Film. */
export const YEAR_MIN_POSTS = 3;
/** A day needs this many of the year's photographs to be "the day you posted most from". */
export const DAY_MIN = 3;
/** Chapters listed on the chapters card. */
export const LIST_MOST = 4;
/** Places named in the places headline. */
export const PLACES_NAMED = 3;
/**
 * The oldest photograph posted in the year has a card only when it went up
 * at least this long after the shutter: the timeline's own gap. It is
 * chosen first and judged after, so a card never names a newer one.
 */
export const OLDEST_MIN_DAYS = GAP_MIN_DAYS;

const DAY_MS = 86_400_000;

export type YearRow = Pick<PostRow, "id" | "taken_at" | "created_at" | "location" | "media_type">;

export type YearCard<T> =
  | { kind: "count"; photographs: number; films: number; earlier: number; total: number; picture: T }
  | { kind: "chapters"; chapters: YearChapter[]; total: number; picture: T }
  | { kind: "places"; places: { name: string; count: number; films: number }[]; total: number; repeated: number; picture: T }
  | { kind: "oldest"; post: T; days: number }
  | { kind: "day"; day: { year: number; month: number; date: number }; count: number; films: number; picture: T };

/**
 * A chapter on the chapters card. `fromPlace`: its name is the automatic
 * one the app made from a place and a year ("Lisbon 2026"), not one the
 * member wrote or a season's ("Winter 2026"). Share your year does not
 * go by it: with Places off, every chapter is its span alone
 * (chapterName, src/utils/yearShare.ts).
 */
export interface YearChapter {
  key: string;
  title: string;
  span: string;
  spanSpoken: string;
  added: number;
  /** The photographs of this year in it. */
  ids: string[];
  fromPlace: boolean;
}

export interface YearInFilm<T> {
  year: number;
  cards: YearCard<T>[];
}

/** The year Year in Film is about now: this one in December, the one just ended in January, and none otherwise. */
export function yearInFilmYear(now: Date): number | null {
  const month = now.getMonth();
  if (month === 11) return now.getFullYear();
  if (month === 0) return now.getFullYear() - 1;
  return null;
}

/** An automatic era's name when its photographs carry no place: a season and a year (src/utils/memories.ts). */
const SEASON_TITLE = /^(Winter|Spring|Summer|Autumn) -?\d+$/;

/**
 * Whether an era's name is the one the app made from a place: an automatic
 * name (not one the member gave it or an era they made) that one of its
 * photographs' places begins, or, when none does (they were moved out),
 * any automatic name that is not a season's.
 */
function namedFromPlace(era: { key: string; renamed: boolean; made: boolean; posts: readonly Pick<YearRow, "location">[] }): boolean {
  if (era.renamed || era.made) return false;
  const fromItsPlace = era.posts.some((p) => {
    const place = p.location?.trim();
    return Boolean(place) && era.key.startsWith(`${place} `);
  });
  return fromItsPlace || !SEASON_TITLE.test(era.key);
}

function time(iso: string): number {
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? 0 : t;
}

/** The newest posted of `posts` (ties: the first given). */
function newestPosted<T extends YearRow>(posts: readonly T[]): T {
  return posts.reduce((best, p) => (p.created_at > best.created_at ? p : best));
}

function films(posts: readonly YearRow[]): number {
  return posts.filter((p) => p.media_type === "video").length;
}

/** The newest-posted photograph, or a film when there is no photograph. */
function pictureOf<T extends YearRow>(posts: readonly T[]): T {
  const photographs = posts.filter((p) => p.media_type !== "video");
  return newestPosted(photographs.length > 0 ? photographs : posts);
}

/**
 * The year's cards, from the member's own rows as the profile read them
 * and their eras as they arranged them; null when they posted fewer than
 * YEAR_MIN_POSTS in it. A photograph belongs to the year it was posted in,
 * on the phone's calendar.
 */
export function yearInFilm<T extends YearRow>(posts: readonly T[], edits: EraEdits | undefined, year: number): YearInFilm<T> | null {
  const mine = posts.filter((p) => {
    const t = new Date(p.created_at);
    return !Number.isNaN(t.getTime()) && t.getFullYear() === year;
  });
  if (mine.length < YEAR_MIN_POSTS) return null;
  const ids = new Set(mine.map((p) => p.id));
  const cards: YearCard<T>[] = [];

  // How many.
  const filmed = films(mine);
  const earlier = mine.filter((p) => dated(p) && new Date(p.taken_at!).getFullYear() < year).length;
  cards.push({ kind: "count", photographs: mine.length - filmed, films: filmed, earlier, total: mine.length, picture: pictureOf(mine) });

  // The chapters added to: the Eras view's own eras, over all of the member's rows.
  const added = editEras([...posts], edits ?? NO_EDITS)
    .map((era) => ({ era, added: era.posts.filter((p) => ids.has(p.id)) }))
    .filter((e) => e.added.length > 0)
    .sort((a, b) => b.added.length - a.added.length || b.era.latest.getTime() - a.era.latest.getTime());
  if (added.length > 0) {
    cards.push({
      kind: "chapters",
      chapters: added.map(({ era, added: these }) => ({
        key: era.key,
        title: era.title,
        span: eraSpan(era),
        spanSpoken: eraSpanSpoken(era),
        added: these.length,
        ids: these.map((p) => p.id),
        fromPlace: namedFromPlace(era),
      })),
      total: added.length,
      picture: pictureOf(added[0].added),
    });
  }

  // The places, merged however they were written, named as most lately written.
  const places = new Map<string, T[]>();
  for (const p of mine) {
    const place = p.location?.trim();
    if (!place) continue;
    const key = place.toLocaleLowerCase();
    const list = places.get(key);
    if (list) list.push(p);
    else places.set(key, [p]);
  }
  if (places.size > 0) {
    const named = [...places.values()]
      .map((list) => ({ name: newestPosted(list).location!.trim(), count: list.length, list }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    cards.push({
      kind: "places",
      places: named.map(({ name, count, list }) => ({ name, count, films: films(list) })),
      total: named.length,
      repeated: named.filter((p) => p.count >= 2).length,
      picture: pictureOf(named[0].list),
    });
  }

  // The oldest posted in the year: the first taken of those taken in an
  // earlier year. Only then is it asked whether it went up well after it
  // was taken; if not, there is no card, rather than a newer one called
  // the oldest.
  let oldest: { post: T; taken: number } | null = null;
  for (const p of mine) {
    if (!dated(p)) continue;
    const taken = new Date(p.taken_at!);
    if (taken.getFullYear() >= year) continue;
    const t = taken.getTime();
    if (!oldest || t < oldest.taken || (t === oldest.taken && p.created_at < oldest.post.created_at)) oldest = { post: p, taken: t };
  }
  if (oldest) {
    const days = (time(oldest.post.created_at) - oldest.taken) / DAY_MS;
    if (days >= OLDEST_MIN_DAYS) cards.push({ kind: "oldest", post: oldest.post, days });
  }

  // The day the most of the year's photographs were taken on, by their capture dates.
  const days = new Map<string, { day: { year: number; month: number; date: number }; posts: T[] }>();
  for (const p of mine) {
    if (!dated(p)) continue;
    const taken = new Date(p.taken_at!);
    const day = { year: taken.getFullYear(), month: taken.getMonth(), date: taken.getDate() };
    const key = `${day.year}-${day.month}-${day.date}`;
    const entry = days.get(key);
    if (entry) entry.posts.push(p);
    else days.set(key, { day, posts: [p] });
  }
  let most: { day: { year: number; month: number; date: number }; posts: T[] } | null = null;
  const order = (d: { year: number; month: number; date: number }) => d.year * 10_000 + d.month * 100 + d.date;
  for (const entry of days.values()) {
    if (!most || entry.posts.length > most.posts.length || (entry.posts.length === most.posts.length && order(entry.day) > order(most.day))) most = entry;
  }
  if (most && most.posts.length >= DAY_MIN) {
    const latest = most.posts.reduce((best, p) => (time(p.taken_at!) > time(best.taken_at!) ? p : best));
    cards.push({ kind: "day", day: most.day, count: most.posts.length, films: films(most.posts), picture: latest });
  }

  return { year, cards };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const SMALL = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
export const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** One to nine in words, as the app writes small numbers in a sentence; the rest in figures. */
export function spelled(n: number): string {
  return Number.isInteger(n) && n >= 1 && n <= 9 ? SMALL[n] : String(n);
}

/** The same, at the start of a sentence. */
export function Spelled(n: number): string {
  const s = spelled(n);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** `this year`, or `in 2026` once that year is over. */
export function yearWhen(year: number, now: Date): string {
  return now.getFullYear() === year ? "this year" : `in ${year}`;
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** `Three photographs and one film`, `Four photographs`, `One film`: photographs and films counted apart, at the start of a sentence. */
export function counted(total: number, filmed: number): string {
  const p = total - filmed;
  const f = filmed;
  if (p > 0 && f > 0) return `${Spelled(p)} ${plural(p, "photograph", "photographs")} and ${spelled(f)} ${plural(f, "film", "films")}`;
  if (p > 0) return `${Spelled(p)} ${plural(p, "photograph", "photographs")}`;
  return `${Spelled(f)} ${plural(f, "film", "films")}`;
}

/** `January 2025`: the month a photograph was taken, as the oldest card names it. */
export function monthYear(iso: string): string {
  const d = new Date(iso);
  return `${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
}

/** Sentences joined as VoiceOver reads them, each ending once. */
export function sentences(parts: (string | null | undefined)[]): string {
  return parts
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p))
    .map((p) => (/[.!?…]$/.test(p) ? p : `${p}.`))
    .join(" ");
}

/** A card's words: its kicker, headline, a line under it, its list, and what VoiceOver says. */
export function yearCardWords(
  card: YearCard<YearRow & { caption?: string }>,
  year: number,
  now: Date,
): { kicker: string; headline: string; body: string | null; list: { left: string; right: string }[]; spoken: string } {
  const when = yearWhen(year, now);
  let kicker: string;
  let headline: string;
  let body: string | null = null;
  const list: { left: string; right: string }[] = [];
  // The list as VoiceOver says it: the spans in words, not the abbreviations and the dash they are set in.
  const said: string[] = [];
  switch (card.kind) {
    case "count": {
      kicker = `Your ${year}, in film`;
      headline = `${counted(card.total, card.films)}.`;
      const k = card.earlier;
      if (k > 0 && k === card.total) body = `All of them were taken before ${year}.`;
      else if (k > 0) body = `${Spelled(k)} of them ${k === 1 ? "was" : "were"} taken before ${year}.`;
      break;
    }
    case "chapters": {
      const n = card.total;
      kicker = "Your chapters";
      headline = `You added to ${spelled(n)} ${plural(n, "chapter", "chapters")} ${when}.`;
      for (const ch of card.chapters.slice(0, LIST_MOST)) {
        list.push({ left: ch.title, right: ch.span });
        said.push(`${ch.title}, ${ch.spanSpoken}`);
      }
      if (n > LIST_MOST) {
        list.push({ left: `and ${n - LIST_MOST} more`, right: "" });
        said.push(`And ${n - LIST_MOST} more`);
      }
      break;
    }
    case "places": {
      const names = card.places.map((p) => p.name);
      const n = names.length;
      kicker = "Your places";
      headline =
        n === 1
          ? `${names[0]}.`
          : n === 2
            ? `${names[0]} and ${names[1]}.`
            : n === 3
              ? `${names[0]}, ${names[1]} and ${names[2]}.`
              : `${names.slice(0, PLACES_NAMED).join(", ")} and ${n - PLACES_NAMED} more.`;
      if (n === 1) body = `${counted(card.places[0].count, card.places[0].films)} from there.`;
      else if (card.repeated === 0) body = `${Spelled(n)} places, each once.`;
      else if (card.repeated === n) body = `${Spelled(n)} places, every one more than once.`;
      else body = `${Spelled(n)} places, ${spelled(card.repeated)} of them more than once.`;
      break;
    }
    case "oldest": {
      const place = card.post.location?.trim();
      const taken = monthYear(card.post.taken_at!);
      kicker = `The oldest ${card.post.media_type === "video" ? "film" : "photograph"} you posted ${when}`;
      headline = place ? `${place}, ${taken}.` : `${taken}.`;
      body = `You posted it in ${MONTHS_LONG[new Date(card.post.created_at).getMonth()]}, ${gapLabel(card.days)} after it was taken.`;
      break;
    }
    case "day": {
      const { year: y, month, date } = card.day;
      // The day the most of the year's posts were taken on: not "the day you
      // photographed most", which the photographs never posted would decide.
      kicker = "The day you posted most from";
      headline = `${signatureDate(new Date(y, month, date, 12).toISOString())}.`;
      body =
        card.films === 0
          ? `${Spelled(card.count)} of the photographs you posted ${when} are from that day.`
          : `${counted(card.count, card.films)} you posted ${when} are from that day.`;
      break;
    }
  }
  const spoken = sentences([kicker, headline, body, ...said]);
  return { kicker, headline, body, list, spoken };
}

/** The one plain line on your own Movie that opens the year (a chevron after it says it opens), and its hint. */
export function yearBannerWords(year: number, cards: number): { title: string; hint: string } {
  return {
    title: `Your ${year} in film`,
    hint: `Opens ${spelled(cards)} ${plural(cards, "card", "cards")} about what you posted in ${year}.`,
  };
}
