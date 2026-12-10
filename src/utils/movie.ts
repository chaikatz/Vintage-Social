import { NO_EDITS, dated, editEras, placedAt, type EditedEra, type EraEdits } from "@/utils/eraEdits";
import { eraSpan, eraSpanSpoken, printLabel } from "@/components/eraBook";
import { postedAgo, postedAgoSpoken, shortDate } from "@/utils/time";
import type { PostRow } from "@/types/db";

/**
 * A member's Movie: their own photographs cut into a film, chapter by
 * chapter, worked out afresh from the rows the profile already holds every
 * time they change. Nothing is kept, and nothing is asked of the server:
 * a new post is in its chapter at the next drawing, and a photograph
 * reported, deleted or blocked leaves the film as it leaves the grid.
 *
 * The chapters are the very eras the Eras view draws (editEras), under
 * the names the author gave them and with the photographs they moved.
 * The photographs the eras leave out (undated, or alone in their place or
 * season and year) are not dropped: they play in an Interlude, one per
 * year, placed in time among the chapters.
 *
 * Pure: the player and the view draw what this decides.
 */

/** The film leader: 3, 2, 1 at 800 ms each. */
export const LEADER_MS = 2400;
export const TITLE_MS = 2600;
export const CHAPTER_MS = 2200;
export const PHOTO_SCENE_MS = 3600;
/** A caption this long reads within the scene. */
export const READ_FREE_CHARS = 40;
/** Each character past that adds this much. */
export const READ_MS_PER_CHAR = 35;
export const SCENE_MAX_MS = 6500;
export const FILM_SCENE_MIN_MS = 3000;
export const FILM_SCENE_MAX_MS = 6000;
/** Story bars at most; more chapters share a bar. */
export const MAX_BARS = 24;
/** A frame posted this recently is edged in amber. */
export const NEW_SCENE_DAYS = 7;
/**
 * An interlude's key prefix. It can never equal an automatic title (which
 * ends in a space and a year) or an era the member made (MADE_ERA: "~" and
 * ten letters and digits).
 */
export const INTERLUDE = "~interlude:";

const DAY_MS = 86_400_000;

export type ReelPost = Pick<PostRow, "id" | "taken_at" | "created_at" | "location" | "media_type" | "duration_seconds" | "caption">;

export interface ReelChapter<T> {
  /** The era's key (automatic title or made key), or `${INTERLUDE}${year}`. */
  key: string;
  kind: "era" | "interlude";
  /** The era's shown title (the author's own name if they gave one), or the interlude's year. */
  title: string;
  /** 1-based among the era chapters, in film order; null for an interlude. */
  number: number | null;
  /** An interlude's year; null for an era. */
  year: number | null;
  /** The era itself, for its span; null for an interlude. */
  era: EditedEra<T> | null;
  /** Oldest first. */
  posts: T[];
  /** The earliest placedAt among its dated photographs, else among all of them. */
  start: number;
}

export type ReelItem<T> =
  | { kind: "leader"; key: "leader"; ms: number; chapter: -1 }
  | { kind: "title"; key: "title"; ms: number; chapter: -1 }
  | { kind: "chapter"; key: string; ms: number; chapter: number }
  | { kind: "scene"; key: string; ms: number; chapter: number; post: T; scene: number; inChapter: number }
  | { kind: "end"; key: "end"; ms: 0; chapter: number };

export interface Reel<T> {
  chapters: ReelChapter<T>[];
  /** Empty when there is no photograph. */
  items: ReelItem<T>[];
  /** The photographs in play order (what the player fetches ahead from). */
  scenes: T[];
  years: { first: number; last: number } | null;
  /** The newest posted (by created_at, compared as strings, as the grid orders them). */
  newest: T | null;
}

const EMPTY: Reel<never> = { chapters: [], items: [], scenes: [], years: null, newest: null };

/** No film: what a profile holds while it is read some other way, so the film is cut only when it is watched. */
export const NO_REEL: Reel<never> = EMPTY;

/** Oldest first by placedAt, then by when posted, then by id: the same order whatever order the rows came in. */
function oldestFirst<T extends Pick<PostRow, "id" | "taken_at" | "created_at">>(posts: readonly T[]): T[] {
  return posts
    .map((post) => ({ post, at: placedAt(post) }))
    .sort((a, b) => a.at - b.at || cmp(a.post.created_at, b.post.created_at) || cmp(a.post.id, b.post.id))
    .map((k) => k.post);
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** When a chapter starts: its earliest dated photograph, or, with none, its earliest of all. */
function startOf(posts: readonly Pick<PostRow, "taken_at" | "created_at">[]): number {
  const taken = posts.filter(dated);
  return (taken.length > 0 ? taken : posts).reduce((least, p) => Math.min(least, placedAt(p)), Infinity);
}

/** The year a photograph is placed in, on the phone's own calendar. */
function yearOf(post: Pick<PostRow, "taken_at" | "created_at">): number {
  return new Date(placedAt(post)).getFullYear();
}

/**
 * The film of `posts` (the member's own rows, as the profile read them),
 * arranged as `edits` arranges their eras. Every photograph is in exactly
 * one scene. A row repeated in the list (it never should be) plays once.
 */
export function composeReel<T extends ReelPost>(posts: readonly T[], edits?: EraEdits): Reel<T> {
  const seen = new Set<string>();
  const rows = posts.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
  if (rows.length === 0) return EMPTY as Reel<T>;

  const chapters: ReelChapter<T>[] = [];
  const inEra = new Set<string>();
  for (const era of editEras(rows, edits ?? NO_EDITS)) {
    const ordered = oldestFirst(era.posts);
    for (const p of ordered) inEra.add(p.id);
    chapters.push({ key: era.key, kind: "era", title: era.title, number: null, year: null, era, posts: ordered, start: startOf(ordered) });
  }
  const apart = new Map<number, T[]>();
  for (const p of rows) {
    if (inEra.has(p.id)) continue;
    const year = yearOf(p);
    const list = apart.get(year);
    if (list) list.push(p);
    else apart.set(year, [p]);
  }
  for (const [year, list] of apart) {
    const ordered = oldestFirst(list);
    chapters.push({ key: `${INTERLUDE}${year}`, kind: "interlude", title: String(year), number: null, year, era: null, posts: ordered, start: startOf(ordered) });
  }
  chapters.sort((a, b) => a.start - b.start || cmp(a.key, b.key));
  let n = 0;
  for (const ch of chapters) if (ch.kind === "era") ch.number = ++n;

  const items: ReelItem<T>[] = [
    { kind: "leader", key: "leader", ms: LEADER_MS, chapter: -1 },
    { kind: "title", key: "title", ms: TITLE_MS, chapter: -1 },
  ];
  const scenes: T[] = [];
  chapters.forEach((ch, c) => {
    items.push({ kind: "chapter", key: `chapter:${ch.key}`, ms: CHAPTER_MS, chapter: c });
    ch.posts.forEach((post, inChapter) => {
      items.push({ kind: "scene", key: `scene:${post.id}`, ms: sceneMs(post), chapter: c, post, scene: scenes.length, inChapter });
      scenes.push(post);
    });
  });
  items.push({ kind: "end", key: "end", ms: 0, chapter: chapters.length });

  let first = Infinity;
  let last = -Infinity;
  let newest: T | null = null;
  for (const p of rows) {
    const y = yearOf(p);
    if (y < first) first = y;
    if (y > last) last = y;
    if (!newest || p.created_at > newest.created_at) newest = p;
  }
  return { chapters, items, scenes, years: { first, last }, newest };
}

/** How long a scene stays: a photograph's time, or a film's own length within bounds, and time to read a long caption. */
export function sceneMs(post: Pick<PostRow, "media_type" | "duration_seconds" | "caption">): number {
  const chars = [...(post.caption ?? "").trim()].length;
  const read = Math.max(0, chars - READ_FREE_CHARS) * READ_MS_PER_CHAR;
  const seconds = post.duration_seconds;
  const base =
    post.media_type === "video" && typeof seconds === "number" && seconds > 0
      ? Math.min(FILM_SCENE_MAX_MS, Math.max(FILM_SCENE_MIN_MS, Math.round(seconds * 1000)))
      : PHOTO_SCENE_MS;
  return Math.min(SCENE_MAX_MS, base + read);
}

/** The item index of a photograph's scene, or 0 (the leader) when it is not in the film. */
export function sceneIndex(reel: Reel<{ id: string }>, postId: string | null): number {
  if (postId == null) return 0;
  const i = reel.items.findIndex((it) => it.kind === "scene" && it.post.id === postId);
  return i < 0 ? 0 : i;
}

/** One item on or back, never past either end. */
export function stepIndex(reel: Reel<unknown>, index: number, dir: 1 | -1): number {
  return Math.max(0, Math.min(reel.items.length - 1, index + dir));
}

/**
 * Where the player stands once the film is cut again while it plays: on
 * the same item, if it is still there; else on the first that followed it
 * and still does (the end, at the latest); -1 when nothing is left to play.
 */
export function keepPlace(prev: Reel<{ id: string }>, next: Reel<{ id: string }>, index: number): number {
  if (next.items.length === 0) return -1;
  if (prev.items.length === 0) return 0;
  const at = new Map(next.items.map((it, i) => [it.key, i]));
  const from = Math.max(0, Math.min(prev.items.length - 1, index));
  for (let i = from; i < prev.items.length; i++) {
    const found = at.get(prev.items[i].key);
    if (found !== undefined) return found;
  }
  return next.items.length - 1;
}

export interface Bars {
  count: number;
  /** How full each bar is now, 0 to 1. */
  fills: number[];
  /** The bar running now, and how full it goes over the item; null on the leader, the title and the end. */
  current: { segment: number; from: number; to: number } | null;
}

/**
 * The story bars over the player: one per chapter, or, past MAX_BARS
 * chapters, chapters sharing a bar. A bar fills item by item as its
 * chapter cards and scenes play.
 */
export function reelBars(reel: Reel<unknown>, index: number): Bars {
  const total = reel.chapters.length;
  const count = Math.min(total, MAX_BARS);
  const item = reel.items[index];
  if (!item || count === 0 || item.kind === "leader" || item.kind === "title") {
    return { count, fills: new Array(count).fill(0), current: null };
  }
  if (item.kind === "end") return { count, fills: new Array(count).fill(1), current: null };
  const segmentOf = (c: number) => Math.floor((c * count) / total);
  const segment = segmentOf(item.chapter);
  let size = 0;
  let passed = 0;
  reel.chapters.forEach((ch, c) => {
    if (segmentOf(c) !== segment) return;
    const items = 1 + ch.posts.length;
    size += items;
    if (c < item.chapter) passed += items;
  });
  if (item.kind === "scene") passed += 1 + item.inChapter;
  const from = passed / size;
  const fills = Array.from({ length: count }, (_, s) => (s < segment ? 1 : s > segment ? 0 : from));
  return { count, fills, current: { segment, from, to: (passed + 1) / size } };
}

// ---------------------------------------------------------------------------
// A scene on the stage
// ---------------------------------------------------------------------------

/**
 * A scene's words as MovieScene sets them: the dateline over the frame
 * (Courier, a 15 pt line, two lines at most, growing with the text size
 * to twice its size) and the caption under it (Georgia, a 26 pt line,
 * four lines at most, to 1.6 times), each with its gap to the frame. iOS
 * grows a line's height with its text.
 */
export const SCENE_WORDS = {
  dateline: { line: 15, lines: 2, most: 2, gap: 12 },
  caption: { line: 26, lines: 4, most: 1.6, gap: 16 },
} as const;
/** The frame is never taller than this share of the stage. */
export const MAX_FRAME = 0.62;

/**
 * The most height a scene's words can take at the text size `fontScale`:
 * the dateline and the caption at their most lines (one line where there
 * is none, as the scene keeps the room), and the two gaps.
 */
export function sceneWordsRoom(fontScale: number, words: { dateline: boolean; caption: boolean }): number {
  const scale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  const { dateline, caption } = SCENE_WORDS;
  const datelineLine = Math.ceil(dateline.line * Math.min(scale, dateline.most));
  const captionLine = Math.ceil(caption.line * Math.min(scale, caption.most));
  return datelineLine * (words.dateline ? dateline.lines : 1) + dateline.gap + captionLine * (words.caption ? caption.lines : 1) + caption.gap;
}

/**
 * The frame a photograph is shown in on a stage of `stage`: its own
 * (clamped) proportions `ratio`, `inset` from the sides, never taller than
 * MAX_FRAME of the stage, and never so tall that the words round it
 * (`words` high, sceneWordsRoom) would run off the stage. At the largest
 * text sizes the photograph gives way, not the words.
 */
export function sceneFrame(ratio: number, stage: { width: number; height: number }, inset: number, words: number): { width: number; height: number } {
  let width = Math.max(0, stage.width - inset * 2);
  let height = width / ratio;
  const most = Math.max(0, Math.min(stage.height * MAX_FRAME, stage.height - words));
  if (height > most) {
    height = most;
    width = height * ratio;
  }
  return { width: Math.floor(width), height: Math.floor(height) };
}

/** A slow move over a photograph: scale and drift (as fractions of the frame) at its start and end. */
export interface Pan {
  fromScale: number;
  toScale: number;
  fromX: number;
  toX: number;
  fromY: number;
  toY: number;
}

/**
 * The four moves. Each drifts no further than its scale lets it at either
 * end (|x|, |y| ≤ (scale − 1) / 2), so a frame's edge never shows; applied
 * as translate, then scale about the centre.
 */
export const PANS: readonly Pan[] = [
  { fromScale: 1.06, toScale: 1.18, fromX: 0, toX: -0.04, fromY: 0, toY: 0.02 },
  { fromScale: 1.18, toScale: 1.06, fromX: -0.04, toX: 0, fromY: 0.02, toY: 0 },
  { fromScale: 1.08, toScale: 1.2, fromX: 0.02, toX: -0.03, fromY: -0.02, toY: 0 },
  { fromScale: 1.2, toScale: 1.08, fromX: 0, toX: 0.03, fromY: -0.03, toY: -0.01 },
];

/** A photograph's move, the same every time it plays however the film is cut. */
export function panFor(postId: string): Pan {
  let sum = 0;
  for (let i = 0; i < postId.length; i++) sum += postId.charCodeAt(i);
  return PANS[sum % PANS.length];
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The name on the poster: the member's full name, or their username. */
export function posterName(p: { full_name: string | null; username: string }): string {
  return p.full_name?.trim() || p.username;
}

/** `2019 – 2026`, `2026`, or nothing for an empty film. */
export function reelYears(reel: Reel<unknown>): string {
  if (!reel.years) return "";
  const { first, last } = reel.years;
  return first === last ? String(last) : `${first} – ${last}`;
}

/** The years as VoiceOver says them: `2019 to 2026`. */
export function reelYearsSpoken(reel: Reel<unknown>): string {
  if (!reel.years) return "";
  const { first, last } = reel.years;
  return first === last ? String(last) : `${first} to ${last}`;
}

/** The chapters that are eras (the interludes are not counted as chapters). */
function eraChapters(reel: Reel<unknown>): number {
  return reel.chapters.filter((c) => c.kind === "era").length;
}

/** The poster's line: `2019 – 2026 · 5 chapters · 15 scenes`, the chapters only when there is one. */
export function posterMeta(reel: Reel<unknown>): string {
  const eras = eraChapters(reel);
  const parts = [reelYears(reel)];
  if (eras > 0) parts.push(counted(eras, "chapter", "chapters"));
  if (reel.scenes.length > 0) parts.push(counted(reel.scenes.length, "scene", "scenes"));
  return parts.filter(Boolean).join(" · ");
}

/** The poster's line as VoiceOver says it: `2019 to 2026, 5 chapters, 15 scenes`. */
export function posterSpoken(reel: Reel<unknown>): string {
  const eras = eraChapters(reel);
  const parts = [reelYearsSpoken(reel)];
  if (eras > 0) parts.push(counted(eras, "chapter", "chapters"));
  if (reel.scenes.length > 0) parts.push(counted(reel.scenes.length, "scene", "scenes"));
  return parts.filter(Boolean).join(", ");
}

/** What the view says about how fresh the film is: it is cut again with every post, and when the newest went up. */
export function updatedLine(newestIso: string, now: Date): { text: string; spoken: string } {
  const ago = postedAgo(newestIso, now);
  const spoken = postedAgoSpoken(newestIso, now);
  return {
    text: `Re-cut with every post · newest ${ago === "Just now" ? "just now" : ago}`,
    spoken: `Re-cut with every post. Newest scene ${spoken.charAt(0).toLowerCase()}${spoken.slice(1)}.`,
  };
}

/** Posted within the last NEW_SCENE_DAYS days. */
export function isNewScene(post: { created_at: string }, now: Date): boolean {
  const age = now.getTime() - new Date(post.created_at).getTime();
  return Number.isFinite(age) && age >= 0 && age < NEW_SCENE_DAYS * DAY_MS;
}

/** A chapter's heading in the view: the era's name, or the interlude's year. */
export function chapterHeading(ch: ReelChapter<unknown>): string {
  return ch.kind === "era" ? ch.title : String(ch.year);
}

/** The line under it: `Jun 2019 · 3 scenes`, or `Interlude · 2 scenes`. */
export function chapterMeta(ch: ReelChapter<ReelPost>): string {
  const scenes = counted(ch.posts.length, "scene", "scenes");
  return ch.kind === "era" && ch.era ? `${eraSpan(ch.era)} · ${scenes}` : `Interlude · ${scenes}`;
}

/** The heading as VoiceOver says it: `Lisbon 2019, June 2019, 3 scenes`, or `Interlude, 2021, 2 scenes`. */
export function chapterSpoken(ch: ReelChapter<ReelPost>): string {
  const scenes = counted(ch.posts.length, "scene", "scenes");
  return ch.kind === "era" && ch.era ? `${ch.title}, ${eraSpanSpoken(ch.era)}, ${scenes}` : `Interlude, ${ch.year}, ${scenes}`;
}

/**
 * Over a scene: where and when it was taken, `Alfama, Lisbon · June 2019`.
 * A photograph with no capture date says only its place: a posting date is
 * never passed off as the day it was taken.
 */
export function sceneDateline(post: Pick<PostRow, "taken_at" | "location">): string | null {
  const place = post.location?.trim() || null;
  const taken = post.taken_at ? new Date(post.taken_at) : null;
  const when = taken && !Number.isNaN(taken.getTime()) ? `${MONTHS_LONG[taken.getMonth()]} ${taken.getFullYear()}` : null;
  if (place && when) return `${place} · ${when}`;
  return when ?? place;
}

/** A scene as VoiceOver says it: `Scene 3 of 12. Photograph, Jan 18, 2025, Milan. Fog on the Naviglio.` */
export function sceneLabel(post: ReelPost, ordinal: number, total: number): string {
  const kind = post.media_type === "video" ? "Film" : "Photograph";
  const place = post.location?.trim();
  const caption = post.caption?.trim();
  const head = `Scene ${ordinal} of ${total}. ${kind}, ${shortDate(post.taken_at ?? post.created_at)}${place ? `, ${place}` : ""}.`;
  return caption ? `${head} ${caption}` : head;
}

/** A frame in a chapter's strip, as VoiceOver names it; `New` when it went up this week. */
export function stripLabel(post: ReelPost, now: Date): string {
  const label = printLabel(post);
  if (!isNewScene(post, now)) return label;
  return /[.!?…]$/.test(label) ? `${label} New` : `${label}. New`;
}

/** Sentences joined as VoiceOver reads them, each ending once. */
function sentences(parts: (string | null | undefined)[]): string {
  return parts
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p))
    .map((p) => (/[.!?…]$/.test(p) ? p : `${p}.`))
    .join(" ");
}

/** The words of an item on the screen: a kicker over a heading, a line under it, and what VoiceOver says. */
export function cardWords(
  item: ReelItem<ReelPost>,
  reel: Reel<ReelPost>,
  who: { name: string; own: boolean },
): { kicker: string | null; heading: string; sub: string | null; spoken: string } {
  switch (item.kind) {
    case "leader":
      return { kicker: null, heading: "3", sub: null, spoken: "Countdown" };
    case "title": {
      const years = reelYears(reel);
      const spokenYears = reelYearsSpoken(reel);
      return {
        kicker: "VINTAGE presents",
        heading: who.name,
        sub: years ? `A life in photographs, ${years}` : "A life in photographs",
        spoken: spokenYears ? `${who.name}. A life in photographs, ${spokenYears}.` : `${who.name}. A life in photographs.`,
      };
    }
    case "chapter": {
      const ch = reel.chapters[item.chapter];
      if (ch.kind === "era" && ch.era) {
        return {
          kicker: `Chapter ${ch.number}`,
          heading: ch.title,
          sub: eraSpan(ch.era),
          spoken: `Chapter ${ch.number} of ${eraChapters(reel)}. ${ch.title}, ${eraSpanSpoken(ch.era)}.`,
        };
      }
      return { kicker: "Interlude", heading: String(ch.year), sub: null, spoken: `Interlude, ${ch.year}.` };
    }
    case "scene": {
      const caption = item.post.caption?.trim() || null;
      return {
        kicker: sceneDateline(item.post),
        heading: caption ?? "",
        sub: null,
        spoken: sceneLabel(item.post, item.scene + 1, reel.scenes.length),
      };
    }
    case "end": {
      const sub = who.own ? "Re-cut every time you post." : `Re-cut every time ${who.name} posts.`;
      return { kicker: "The end, for now", heading: "To be continued.", sub, spoken: sentences(["The end, for now", "To be continued.", sub]) };
    }
  }
}
