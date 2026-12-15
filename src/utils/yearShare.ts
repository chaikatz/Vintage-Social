import {
  LIST_MOST,
  MONTHS_LONG,
  Spelled,
  counted,
  monthYear,
  sentences,
  spelled,
  yearCardWords,
  type YearCard,
  type YearInFilm,
  type YearRow,
} from "@/utils/yearInFilm";
import { gapLabel } from "@/utils/timeline";
import { signatureDate } from "@/utils/time";
import { memberCredit } from "@/utils/exportLayout";
import { sharesOutside } from "@/utils/shareOutside";
import type { PostRow } from "@/types/db";

/**
 * Share your year: Year in Film as a few still pictures, 1080 × 1920, made
 * on the phone from the member's own photographs and handed to the
 * phone's share sheet (app/year-share.tsx). This file plans them, pure:
 * which pictures, in what order, which photograph on each, and the words.
 *
 * Only your own photographs, and each only as a print. The rows are the
 * member's own (`ownRows`: written by them and not removed, checked again
 * here whatever the read returned), and a photograph is put on a picture
 * only as the 1.2 print (`printPost`, drawn by ExportCard), so house rule
 * III, "Only your own photographs leave, as prints.", stays word for word.
 *
 * Places stay off unless the member turns them on: with them off no place
 * is on any print's label, there is no places picture, the oldest picture
 * names only its month, and every chapter shows its span alone, a name the
 * member wrote included, since it may name a place ("Lisbon with Ana").
 *
 * Never on a picture: a caption, the member's full name, a tag, a like, a
 * comment, a link, a code. The words are neutral, never "you" or "your",
 * because the people who see the pictures read them. Nothing about a share
 * is noted or kept (src/utils/yearInFilm.ts).
 */

/** No more pictures than this in one set. */
export const YEAR_SHARE_MOST = 10;

export type YearFrameKind = "title" | "count" | "chapters" | "chapter-photo" | "places" | "place-photo" | "oldest" | "day" | "end";

/** The pictures in the order they are shared. Each kind appears at most once. */
export const FRAME_ORDER: readonly YearFrameKind[] = ["title", "count", "chapters", "chapter-photo", "places", "place-photo", "oldest", "day", "end"];

/** The pictures that are only a photograph: not made when no photograph is left for them. */
const PRINT_ONLY: ReadonlySet<YearFrameKind> = new Set(["chapter-photo", "place-photo"]);

/** The pictures always in a set, the title and the end: never left out. */
export const FIXED_FRAMES: ReadonlySet<YearFrameKind> = new Set(["title", "end"]);

/** The photographs are chosen subject first: the oldest's own, the day's, the first chapter's, the top place's, then any for the count. */
const CHOOSING: readonly YearFrameKind[] = ["oldest", "day", "chapter-photo", "place-photo", "count"];

export interface YearShareOptions {
  /** Places on the pictures: off unless the member turns them on. */
  places: boolean;
  /** Date stamps: each photograph keeps its own choice while this is on; off takes every stamp away. */
  stamps: boolean;
  /** The pictures the member left out of the set. */
  left: readonly YearFrameKind[];
  /** A photograph the member chose for a picture in place of the one chosen for it, by its id. */
  swaps: Partial<Record<YearFrameKind, string>>;
}

export const YEAR_SHARE_DEFAULTS: YearShareOptions = { places: false, stamps: true, left: [], swaps: {} };

/** Who the pictures are by, as a print's label says it. */
export interface YearShareMember {
  username: string;
  memberNo: number | null | undefined;
  /** Whether the member chose to show their number (Settings, "Show my member number"). */
  showMemberNo: boolean;
}

export interface YearFrame<T> {
  kind: YearFrameKind;
  /** The photograph on it, as a print; null for a picture of words alone. */
  post: T | null;
  /** Left out by the member: shown in the preview, not shared. */
  left: boolean;
  /**
   * The photographs it may be changed to: its own (the year's for the
   * count, the chapter's, the place's, the day's), photographs before
   * films, less those on the other pictures. Empty where there is no other,
   * and for the oldest, whose photograph is what it is about.
   */
  choices: T[];
}

export interface YearShareWords {
  kicker: string | null;
  /** May hold a line break (the title's year). */
  headline: string | null;
  body: string | null;
  list: { left: string; right: string }[];
  /** The small typewritten line at the foot of the words: the member on the title, the address on the end. */
  foot: string | null;
}

type Row = YearRow & Pick<PostRow, "author_id" | "removed_at">;

/** Whether a row was posted in `year`, on the phone's calendar, as Year in Film counts it. */
function postedIn(row: { created_at: string }, year: number): boolean {
  const t = new Date(row.created_at);
  return !Number.isNaN(t.getTime()) && t.getFullYear() === year;
}

/**
 * The member's own rows, whatever a read returned: written by them, and
 * not removed. The read is already that (fetchUserPosts); this is the
 * second lock, so a row by anyone else never reaches a picture.
 */
export function ownRows<T extends Row>(rows: readonly T[] | null | undefined, viewerId: string | null | undefined): T[] {
  return (rows ?? []).filter((r) => sharesOutside(r, viewerId) && r.removed_at == null);
}

/**
 * The member's own photographs, by id, as the read just before a share
 * found them; null when that read failed. A refetch that fails still
 * resolves, with `isError` set and the rows of the read before it, and a
 * share never goes ahead on those: a photograph deleted or removed since
 * could be among them. Fail closed: no rows, no share.
 */
export function stillOwnIds<T extends Row>(
  fresh: { isError: boolean; data?: readonly T[] | null },
  viewerId: string | null | undefined,
): Set<string> | null {
  if (fresh.isError || !Array.isArray(fresh.data)) return null;
  return new Set(ownRows(fresh.data, viewerId).map((r) => r.id));
}

/** The member's own rows posted in `year`: the only photographs a picture may hold. */
export function ownYearRows<T extends Row>(rows: readonly T[] | null | undefined, viewerId: string | null | undefined, year: number): T[] {
  return ownRows(rows, viewerId).filter((r) => postedIn(r, year));
}

function isFilm(row: YearRow): boolean {
  return row.media_type === "video";
}

/** Photographs before films; within each, `first` first, then the newest posted, as Year in Film chooses its pictures. */
export function byPreference<T extends YearRow>(rows: readonly T[], first?: string | null): T[] {
  return [...rows].sort((a, b) => {
    const film = Number(isFilm(a)) - Number(isFilm(b));
    if (film !== 0) return film;
    if (first && a.id === first) return -1;
    if (first && b.id === first) return 1;
    return a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0;
  });
}

function cardOf<T, K extends YearCard<T>["kind"]>(data: YearInFilm<T>, kind: K): Extract<YearCard<T>, { kind: K }> | undefined {
  return data.cards.find((c): c is Extract<YearCard<T>, { kind: K }> => c.kind === kind);
}

/**
 * The pictures of a year, in order, at most YEAR_SHARE_MOST, a photograph
 * on one picture at most. `data` is Year in Film worked out from the
 * member's own rows; `rows` are the rows the screen holds. Whatever
 * `data` names, only the viewer's own rows posted that year, and not
 * removed, are ever put on a picture.
 */
export function yearShareFrames<T extends Row>(
  data: YearInFilm<T> | null,
  rows: readonly T[] | null | undefined,
  viewerId: string | null | undefined,
  options: YearShareOptions,
): YearFrame<T>[] {
  if (!data) return [];
  const mine = ownYearRows(rows, viewerId, data.year);
  const count = cardOf(data, "count");
  const chapters = cardOf(data, "chapters");
  const places = options.places ? cardOf(data, "places") : undefined;
  const oldest = cardOf(data, "oldest");
  const day = cardOf(data, "day");

  // Each picture's own photographs, the card's own choice first.
  const pools = new Map<YearFrameKind, T[]>();
  if (count) pools.set("count", byPreference(mine, count.picture.id));
  if (chapters && chapters.chapters.length > 0) {
    const ids = new Set(chapters.chapters[0].ids);
    pools.set("chapter-photo", byPreference(mine.filter((p) => ids.has(p.id)), chapters.picture.id));
  }
  if (places && places.places.length > 0) {
    const top = places.places[0].name.trim().toLocaleLowerCase();
    pools.set("place-photo", byPreference(mine.filter((p) => p.location?.trim().toLocaleLowerCase() === top), places.picture.id));
  }
  if (oldest) pools.set("oldest", mine.filter((p) => p.id === oldest.post.id));
  if (day) {
    const on = mine.filter((p) => {
      if (!p.taken_at) return false;
      const t = new Date(p.taken_at);
      return t.getFullYear() === day.day.year && t.getMonth() === day.day.month && t.getDate() === day.day.date;
    });
    pools.set("day", byPreference(on, day.picture.id));
  }

  // A photograph the member chose is taken if it is the picture's own and still free.
  const used = new Set<string>();
  const chosen = new Map<YearFrameKind, T>();
  for (const kind of CHOOSING) {
    const pool = pools.get(kind);
    if (!pool) continue;
    const swap = options.swaps[kind];
    const pick = (swap ? pool.find((p) => p.id === swap && !used.has(p.id)) : undefined) ?? pool.find((p) => !used.has(p.id));
    if (!pick) continue;
    used.add(pick.id);
    chosen.set(kind, pick);
  }

  const present = new Set<YearFrameKind>(["title", "end"]);
  if (count) present.add("count");
  if (chapters) present.add("chapters");
  if (chapters) present.add("chapter-photo");
  if (places) present.add("places");
  if (places) present.add("place-photo");
  // The oldest is about its own photograph: no picture without it.
  if (oldest && chosen.has("oldest")) present.add("oldest");
  if (day) present.add("day");

  const left = new Set(options.left.filter((k) => !FIXED_FRAMES.has(k)));
  const frames: YearFrame<T>[] = [];
  for (const kind of FRAME_ORDER) {
    if (!present.has(kind)) continue;
    const post = chosen.get(kind) ?? null;
    if (PRINT_ONLY.has(kind) && !post) continue;
    const others = new Set([...chosen].filter(([k]) => k !== kind).map(([, p]) => p.id));
    const choices = kind === "oldest" || !post ? [] : (pools.get(kind) ?? []).filter((p) => !others.has(p.id));
    frames.push({ kind, post, left: left.has(kind), choices: choices.length > 1 ? choices : [] });
  }
  return frames.slice(0, YEAR_SHARE_MOST);
}

/** The pictures that will be shared: the set, less those left out. */
export function framesToShare<T>(frames: readonly YearFrame<T>[]): YearFrame<T>[] {
  return frames.filter((f) => !f.left);
}

/** The fields of a photograph its print reads (src/components/ExportCard.tsx), and the files it is drawn from. */
export type PrintSource = Pick<
  PostRow,
  "id" | "width" | "height" | "location" | "taken_at" | "created_at" | "show_date_stamp" | "media_type" | "media_path" | "thumb_path"
>;

/**
 * A photograph as its print shows it on a picture: only the fields the
 * print reads, the place only with Places on, the stamp only where the
 * member put one on the post and Date stamps is on, and the member's
 * username. No caption, no tags, no counts.
 */
export function printPost(post: PrintSource, options: Pick<YearShareOptions, "places" | "stamps">, username: string) {
  return {
    id: post.id,
    width: post.width,
    height: post.height,
    location: options.places ? post.location : null,
    taken_at: post.taken_at,
    created_at: post.created_at,
    show_date_stamp: post.show_date_stamp && options.stamps,
    media_type: post.media_type,
    media_path: post.media_path,
    thumb_path: post.thumb_path,
    author: { username },
  };
}

/** A print's photograph as `printPost` gives it. */
export type PrintPost = ReturnType<typeof printPost>;

// ---------------------------------------------------------------------------
// The pictures' words (read by anyone the pictures are sent to)
// ---------------------------------------------------------------------------

/** The end picture's three lines, and nothing else: never a username, a link or "by invitation only". */
export const END_WORDS = { wordmark: "VINTAGE", tagline: "Members only", site: "vintagesocial.app" } as const;

/**
 * A chapter's name as a picture shows it: with Places off, its span alone,
 * whatever its name (one the member wrote, "Lisbon with Ana", can name a
 * place as surely as one the app made from it); with them on, its name.
 */
export function chapterName(ch: { title: string; span: string }, places: boolean): string {
  return places ? ch.title : ch.span;
}

const NONE: YearShareWords = { kicker: null, headline: null, body: null, list: [], foot: null };

/** Year in Film's words for a card that never says who or when: the count's line under it, the places'. */
function sameAsYear<T extends YearRow>(card: YearCard<T>, year: number) {
  return yearCardWords(card, year, new Date(year, 11, 31, 12));
}

/** A picture's words: neutral, from the same cards as Year in Film. */
export function yearShareWords<T extends YearRow>(
  kind: YearFrameKind,
  data: YearInFilm<T>,
  options: Pick<YearShareOptions, "places">,
  member: YearShareMember,
): YearShareWords {
  const { year } = data;
  switch (kind) {
    case "title":
      return { ...NONE, kicker: END_WORDS.wordmark, headline: `${year},\nin film.`, foot: memberCredit(member.username, member.memberNo, member.showMemberNo) };
    case "count": {
      const c = cardOf(data, "count");
      if (!c) return NONE;
      return { ...NONE, kicker: `${year}, in film`, headline: `${counted(c.total, c.films)}.`, body: sameAsYear(c, year).body };
    }
    case "chapters": {
      const c = cardOf(data, "chapters");
      if (!c) return NONE;
      const list = c.chapters.slice(0, LIST_MOST).map((ch) => {
        const name = chapterName(ch, options.places);
        return { left: name, right: name === ch.span ? "" : ch.span };
      });
      if (c.total > LIST_MOST) list.push({ left: `and ${c.total - LIST_MOST} more`, right: "" });
      return { ...NONE, kicker: "Chapters", headline: `Added to ${spelled(c.total)} ${c.total === 1 ? "chapter" : "chapters"}.`, list };
    }
    case "chapter-photo": {
      const c = cardOf(data, "chapters");
      if (!c || c.chapters.length === 0) return NONE;
      return { ...NONE, kicker: chapterName(c.chapters[0], options.places) };
    }
    case "places": {
      const c = cardOf(data, "places");
      if (!options.places || !c) return NONE;
      const said = sameAsYear(c, year);
      return { ...NONE, kicker: "Places", headline: said.headline, body: said.body };
    }
    case "place-photo": {
      const c = cardOf(data, "places");
      if (!options.places || !c || c.places.length === 0) return NONE;
      return { ...NONE, kicker: c.places[0].name };
    }
    case "oldest": {
      const c = cardOf(data, "oldest");
      if (!c || !c.post.taken_at) return NONE;
      const place = options.places ? c.post.location?.trim() : null;
      const taken = monthYear(c.post.taken_at);
      return {
        ...NONE,
        kicker: `The oldest posted in ${year}`,
        headline: place ? `${place}, ${taken}.` : `${taken}.`,
        body: `Posted in ${MONTHS_LONG[new Date(c.post.created_at).getMonth()]}, ${gapLabel(c.days)} after it was taken.`,
      };
    }
    case "day": {
      const c = cardOf(data, "day");
      if (!c) return NONE;
      const { year: y, month, date } = c.day;
      return {
        ...NONE,
        kicker: "The day posted most from",
        headline: `${signatureDate(new Date(y, month, date, 12).toISOString())}.`,
        body:
          c.films === 0
            ? `${Spelled(c.count)} of the photographs posted in ${year} are from that day.`
            : `${counted(c.count, c.films)} posted in ${year} are from that day.`,
      };
    }
    case "end":
      return { ...NONE, headline: END_WORDS.wordmark, body: END_WORDS.tagline, foot: END_WORDS.site };
  }
}

/** What each picture is called when VoiceOver names it. */
const SPOKEN_KIND: Record<YearFrameKind, string> = {
  title: "Title",
  count: "How many",
  chapters: "Chapters",
  "chapter-photo": "A chapter",
  places: "Places",
  "place-photo": "A place",
  oldest: "Oldest",
  day: "The day posted most from",
  end: "The end",
};

/**
 * A picture as VoiceOver reads it in the preview: "Picture 3 of 7. Oldest.
 * The oldest posted in 2026. January 2025. Posted in March, 2 months after
 * it was taken. A photograph, as a print.", and whether it is left out.
 */
export function yearShareSpoken(words: YearShareWords, kind: YearFrameKind, at: number, of: number, hasPrint: boolean, left = false): string {
  return sentences([
    `Picture ${at} of ${of}`,
    SPOKEN_KIND[kind],
    words.kicker,
    words.headline?.replace(/\s*\n\s*/g, " "),
    words.body,
    ...words.list.map((r) => (r.right ? `${r.left}, ${r.right}` : r.left)),
    words.foot,
    hasPrint ? "A photograph, as a print" : null,
    left ? "Left out of the set" : null,
  ]);
}

// ---------------------------------------------------------------------------
// The screen's own words, said to the member on their own screen
// ---------------------------------------------------------------------------

/** The button on Year in Film's last card that opens the share, and its hint. */
export const YEAR_SHARE_ACTION = {
  label: "Share your year",
  hint: "Opens a preview of the pictures you can share outside VINTAGE.",
} as const;

export const YEAR_SHARE_LINES = {
  what: "Only photographs you posted, each as a print. Places stay off unless you turn them on.",
  who: "Share only what you are happy for people outside VINTAGE to see, including anyone in your photographs.",
  lock: "Nothing is posted by VINTAGE. You choose where it goes.",
  placesHint: "Off: no place name appears in the pictures.",
  placesOnHint: "On: the places you gave your photographs appear in the pictures.",
  stampsHint: "On: a photograph has its date stamp only if you put one on it.",
  stampsOffHint: "Off: no date stamp on any photograph.",
  outOfSeason: "Your year can be shared in December and January.",
  tooFew: "Your year can be shared once it has three posts.",
  web: "Sharing your year is for the iPhone app.",
  demo: "This preview build makes no pictures to share.",
  failedTitle: "Couldn’t share",
  failedBody: "Nothing was shared. Try again in a moment.",
} as const;

/** "Share all 7", or "Share the picture" when there is only one. */
export function shareAllLabel(n: number): string {
  return n === 1 ? "Share the picture" : `Share all ${n}`;
}

/** "Printing 3 of 7…" while the pictures are made. */
export function printingLabel(at: number, of: number): string {
  return `Printing ${at} of ${of}…`;
}

/** Under the buttons: what the share sheet offers. To be settled once a TestFlight build shows what Instagram does with several. */
export function sheetLine(n: number): string {
  return n === 1 ? "In the share sheet: Instagram, Messages, or Save Image." : `In the share sheet: Instagram, Messages, or Save ${n} Images.`;
}

/** The file a picture is shared as: `vintage-2026-01.jpg`, so a set keeps its order in Photos and AirDrop. */
export function yearShareFileName(year: number, index: number): string {
  return `vintage-${year}-${String(index + 1).padStart(2, "0")}.jpg`;
}
