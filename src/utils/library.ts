import { Linking, Platform } from "react-native";
import * as MediaLibrary from "expo-media-library";
import { Directory, File, Paths } from "expo-file-system";
import { INSTANT_MAX, isLostDate } from "@/darkroom/eligibility";
import { cancelDevelop, developImage, libraryModule, onDevelopProgress } from "@/darkroom/nativeLibrary";
import { prepareImage } from "@/media/nativeMedia";
import { captureDateFromEpoch } from "./exif";
import { sameNightWindow } from "./memories";
import { inspectVideo } from "@/filters/bakeVideo";
import { clipSeconds, clipTooLong } from "./composeDraft";
import { PICKED_MAX_SIDE, PICKED_QUALITY } from "./pickForCompose";

/**
 * Reading the member's own photo library — and only reading it.
 *
 * Everything here runs on the phone and stays there. VINTAGE looks at the
 * library to *suggest*: a photograph from this day some years ago, the rest
 * of the roll from a night you posted about, one at random from the back
 * of the drawer. Nothing is uploaded, indexed or written down until the
 * member picks one and posts it the ordinary way, and the only file that
 * ever leaves the phone is that one — never an inventory of the roll.
 * Opened from On this day or That night, a photograph's library
 * identifier goes to the editor as `libraryId`; if it records where it was
 * taken, that point goes to Apple's map service once the member opens
 * Where, for the places near it, and only a place the member chooses is
 * kept with the post.
 *
 * Permission is the library's own. `libraryGranted(false)` and
 * `libraryAccess()` only report what has already been allowed, so a
 * screen can decide whether there is anything to show without putting a
 * system dialog in front of someone who was just scrolling.
 */

export interface LibraryPhoto {
  id: string;
  /** `ph://` on iOS — fine for thumbnails, not for reading pixels. */
  uri: string;
  width: number;
  height: number;
  /** Milliseconds since the epoch. */
  creationTime: number;
}

function available(): boolean {
  return Platform.OS !== "web";
}

export async function libraryGranted(ask: boolean): Promise<boolean> {
  if (!available()) return false;
  try {
    let permission = await MediaLibrary.getPermissionsAsync(false, ["photo"]);
    if (!permission.granted && ask && permission.canAskAgain) {
      permission = await MediaLibrary.requestPermissionsAsync(false, ["photo"]);
    }
    return permission.granted;
  } catch {
    return false;
  }
}

function toPhoto(asset: MediaLibrary.Asset): LibraryPhoto {
  return {
    id: asset.id,
    uri: asset.uri,
    width: asset.width,
    height: asset.height,
    creationTime: asset.creationTime,
  };
}

/** How much one read of the library asks for at a time. */
const PAGE = 200;
/**
 * Years read at once. Expo answers every module's async calls one at a
 * time on one shared queue, so two keep that queue busy as well as four
 * do — one is read while the next waits — and a call from anywhere else
 * in the app (the session's keychain, the outbox's files) waits behind
 * two library reads rather than four. The Memory Room's own reads are
 * bounded the same way (`MAX_IN_FLIGHT`).
 */
export const YEARS_AT_ONCE = 2;
/** As the Memory Room has it: a date before 1900 is a lost date, not an old photograph. */
const EARLIEST_YEAR = 1900;

/**
 * Photographs between two moments, newest first, read a page at a time
 * until the library says there are no more, or until `limit` when there
 * is one. The library leaves out a photograph taken at either moment
 * exactly. A read that fails part way keeps what it had.
 *
 * Each page goes on from the moment the last one stopped at, not from a
 * cursor, as the Memory Room reads a day (`readAll` in
 * src/darkroom/discovery.ts). Photos finds a cursor by its photograph,
 * and when that photograph was deleted between two pages — or moved, its
 * date changed — the next page failed outright and the rest of the day
 * was left out, or started again from the top. A moment cannot be taken
 * away. The next page starts at the last one's own moment, so frames
 * that share it are not skipped, and a frame read twice is kept once.
 *
 * A page that gets no further than one moment is a page full of frames
 * stamped with the same millisecond — an import from a computer or a
 * scanner, pictures saved from an app — and more of them than a page
 * holds may share it. Going on by time cannot get past them, so that
 * moment is counted (a count reads no photograph) and, when it holds more
 * than the page did, read whole before the reading steps past it, as the
 * Memory Room reads one (`INSTANT_MAX`, which bounds it here too).
 */
async function readBetween(after: Date, before: Date, limit = Infinity): Promise<LibraryPhoto[]> {
  const out: LibraryPhoto[] = [];
  const seen = new Set<string>();
  const take = (assets: readonly MediaLibrary.Asset[]): number => {
    let fresh = 0;
    for (const asset of assets) {
      if (out.length >= limit) break;
      if (seen.has(asset.id)) continue;
      seen.add(asset.id);
      out.push(toPhoto(asset));
      fresh += 1;
    }
    return fresh;
  };
  const from = after.getTime();
  let until = before.getTime();
  while (out.length < limit && until > from) {
    let page: MediaLibrary.PagedInfo<MediaLibrary.Asset>;
    try {
      page = await MediaLibrary.getAssetsAsync({
        mediaType: "photo",
        createdAfter: after,
        createdBefore: until,
        sortBy: [["creationTime", false]],
        first: Math.min(PAGE, limit - out.length),
      });
    } catch {
      break;
    }
    const fresh = take(page.assets);
    const last = page.assets[page.assets.length - 1]?.creationTime;
    // A page that brings nothing, or no moment to go on from, ends it.
    if (!page.hasNextPage || page.assets.length === 0 || typeof last !== "number" || !Number.isFinite(last)) break;
    // The library's bound is strict: a millisecond past the last moment keeps the frames that share it.
    if (fresh > 0 && last + 1 < until) {
      until = last + 1;
      continue;
    }
    // A page that got no further than one moment: that moment, whole.
    if (out.length < limit && last > from) {
      try {
        const moment = { mediaType: "photo" as const, createdAfter: Math.max(last - 1, from), createdBefore: last + 1 };
        const held = (await MediaLibrary.getAssetsAsync({ ...moment, first: 0 })).totalCount;
        if (held > page.assets.length) {
          const whole = await MediaLibrary.getAssetsAsync({
            ...moment,
            sortBy: [["creationTime", false]],
            first: Math.min(held, INSTANT_MAX, limit - out.length),
          });
          take(whole.assets);
        }
      } catch {
        // What was read is kept, and the reading goes on past the moment.
      }
    }
    until = last;
  }
  return out;
}

/** Photographs taken between two moments, newest first, up to `limit`. */
export async function photosBetween(from: Date, to: Date, limit = 60): Promise<LibraryPhoto[]> {
  if (!available()) return [];
  return readBetween(from, to, limit);
}

/** The rest of the roll from the night a photograph was taken. */
export function photosFromSameNight(takenAtIso: string, limit = 60): Promise<LibraryPhoto[]> {
  const { from, to } = sameNightWindow(takenAtIso);
  return photosBetween(from, to, limit);
}

export interface LibraryDay {
  yearsAgo: number;
  photos: LibraryPhoto[];
}

/**
 * When the oldest photograph in the library was taken; null for an empty
 * library, or one that would not say. One with no date at all, or one
 * from before 1900, would sort first and say nothing about where the
 * library begins, so the question starts at 1900.
 */
export async function oldestPhotoTime(): Promise<number | null> {
  if (!available()) return null;
  try {
    const page = await MediaLibrary.getAssetsAsync({
      mediaType: "photo",
      createdAfter: new Date(EARLIEST_YEAR, 0, 1).getTime() - 1,
      first: 1,
      sortBy: [["creationTime", true]],
    });
    const taken = page.assets[0]?.creationTime;
    return typeof taken === "number" && Number.isFinite(taken) ? taken : null;
  } catch {
    return null;
  }
}

/**
 * Today's month and day in another year, from its first moment to the
 * next day's, in local time. Null when that year has no such day: the
 * 29th of February is not looked for in a year without one, rather than
 * read as the 1st of March. The Memory Room reads it as the 28th of a
 * common year instead (`anniversary` in src/darkroom/discovery.ts), as
 * the reminders count it, so on the 29th of February this page shows
 * the leap years alone and the room the 28th of the others besides; the
 * difference is kept, not an oversight.
 *
 * Local time is the phone's time zone now, not the one a photograph was
 * taken in: Photos hands back when the shutter fired as one instant, and
 * the offset the camera wrote is in the file's own EXIF, read only by
 * opening each photograph's original. Its place is cheap to read, but
 * a point cannot be turned into a time zone on the phone, offline, and
 * the privacy policy says the Memory Room chooses photographs "never by
 * place". A photograph taken late in the evening in another time zone
 * can fall on the next day here, or the day before, as it does in the
 * Memory Room (`around` in src/darkroom/discovery.ts says why neither is
 * read).
 */
export function sameDayIn(year: number, month: number, date: number): { from: Date; to: Date } | null {
  const from = new Date(year, month, date);
  if (from.getFullYear() !== year || from.getMonth() !== month || from.getDate() !== date) return null;
  return { from, to: new Date(year, month, date + 1) };
}

/** The years On this day looks in: last year first, back to the year of the oldest photograph. */
export function yearsToLook(today: Date, oldest: number | null): number[] {
  if (oldest == null || !Number.isFinite(oldest)) return [];
  const first = Math.max(EARLIEST_YEAR, new Date(oldest).getFullYear());
  const out: number[] = [];
  for (let year = today.getFullYear() - 1; year >= first; year--) out.push(year);
  return out;
}

/** `task` for each item, no more than `width` at once; the answers in the items' order. */
async function inTurn<T, R>(items: readonly T[], width: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await task(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
  return out;
}

/**
 * Every photograph from this calendar day in every earlier year, most
 * recent year first, each year's newest first. The oldest photograph
 * says how far back to look, so a run of empty years is looked through,
 * not taken for the start of the library. One question a year, its
 * photographs read a page at a time, two years at once. Photographs
 * only: a film taken that day is not among them.
 *
 * Every photograph of the day, screenshots and saved pictures among
 * them, and none whose date only says the real one was lost
 * (`isLostDate`) — the turn of 1970, which a clock that was never set
 * writes, and Photos' reference date, the first instant of 2001 in UTC,
 * which an app that lost the date writes. Those are not photographs of
 * this day in 1970 or 2000, and the Memory Room does not show them as
 * such either. The room's On this day (`onTheDay` in
 * src/darkroom/discovery.ts) also leaves out screenshots, as the
 * reminders do, and finds the 29th of February in a common year on the
 * 28th (`sameDayIn` says why this page does not): on a day that holds
 * screenshots this page shows more than the room's chapter.
 */
export async function photosOnThisDay(today: Date = new Date()): Promise<LibraryDay[]> {
  if (!available()) return [];
  const years = yearsToLook(today, await oldestPhotoTime());
  const month = today.getMonth();
  const date = today.getDate();
  const days = await inTurn(years, YEARS_AT_ONCE, async (year): Promise<LibraryDay | null> => {
    const day = sameDayIn(year, month, date);
    if (!day) return null;
    // A millisecond before midnight, so one taken at midnight exactly is kept.
    const photos = (await readBetween(new Date(day.from.getTime() - 1), day.to)).filter((p) => !isLostDate(p.creationTime));
    return photos.length > 0 ? { yearsAgo: today.getFullYear() - year, photos } : null;
  });
  return days.filter((d): d is LibraryDay => d != null);
}

/**
 * How much of the library VINTAGE may see, as the member last left it:
 * only read, never asked for. `limited` is a chosen selection — the
 * library then holds only the photographs the member picked, and On this
 * day can show no more than those.
 */
export type LibraryAccess = "none" | "limited" | "all";

export async function libraryAccess(): Promise<LibraryAccess> {
  if (!available()) return "none";
  try {
    const permission = await MediaLibrary.getPermissionsAsync(false, ["photo"]);
    if (!permission.granted) return "none";
    return permission.accessPrivileges === "limited" ? "limited" : "all";
  } catch {
    return "none";
  }
}

/**
 * How a page that shows the library's own day asks React Query for it:
 * kept `fresh` long, but read again each time the page is opened (each
 * mount, `refetchOnMount: "always"`), what was kept shown until the new
 * reading is in. With the page closed nothing hears the library change,
 * and photographs come in meanwhile — down from iCloud, from another of
 * the member's devices — that a kept answer would leave out until it went
 * stale. The On this day page (`onThisDayQuery`) and the picker
 * (app/library-picker.tsx) both.
 */
export function libraryQuery<K extends readonly unknown[], T>(queryKey: K, queryFn: () => Promise<T>, fresh: number) {
  return { queryKey, queryFn, staleTime: fresh, refetchOnMount: "always" as const };
}

/**
 * The On this day page's library rows (app/memories.tsx): every
 * photograph from the day, or none without access, kept an hour for this
 * day and this access, and read again each time the page is opened
 * (`libraryQuery`).
 */
export function onThisDayQuery(dayKey: string, reach: LibraryAccess | undefined) {
  return libraryQuery(
    ["library-on-this-day", dayKey, reach] as const,
    async (): Promise<LibraryDay[]> => ((await libraryAccess()) !== "none" ? photosOnThisDay() : []),
    60 * 60_000,
  );
}

/**
 * Whether VINTAGE has never asked for the library, and still may: `none`
 * to libraryAccess, but with nothing yet to turn on in iPhone Settings,
 * where iOS gives VINTAGE's page a Photos row only once the app has
 * asked. Only read, like libraryAccess; the Memory Room is where it asks.
 */
export async function libraryNeverAsked(): Promise<boolean> {
  if (!available()) return false;
  try {
    const permission = await MediaLibrary.getPermissionsAsync(false, ["photo"]);
    return permission.status === "undetermined" && permission.canAskAgain;
  } catch {
    return false;
  }
}

/**
 * iOS's own sheet for choosing more photographs to share with VINTAGE.
 * It says nothing when the member is done; the library's change event
 * does (`watchLibrary`). False where there is no such sheet.
 */
export async function chooseMorePhotos(): Promise<boolean> {
  if (Platform.OS !== "ios") return false;
  try {
    await MediaLibrary.presentPermissionsPickerAsync(["photo"]);
    return true;
  } catch {
    return false;
  }
}

/** VINTAGE's page in Settings, where the whole library can be opened to it. */
export function openLibrarySettings(): void {
  Linking.openSettings().catch(() => undefined);
}

/**
 * Calls `changed` once the library has settled after a change: a
 * photograph added or taken away, or a different selection shared. A
 * burst of changes, as iCloud brings photographs down, is one call.
 * Returns the way to stop.
 */
export function watchLibrary(changed: () => void, settleMs = 2000): () => void {
  if (!available()) return () => undefined;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let sub: { remove: () => void } | null = null;
  try {
    sub = MediaLibrary.addListener(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        changed();
      }, settleMs);
    });
  } catch {
    sub = null;
  }
  return () => {
    if (timer) clearTimeout(timer);
    sub?.remove();
  };
}

/** What VoiceOver says for one photograph of a day: when it was taken, and which of the day's it is. */
export function photoLabel(photo: LibraryPhoto, index: number, total: number, yearsAgo: number): string {
  const taken = new Date(photo.creationTime);
  const hours = taken.getHours();
  const time = `${hours % 12 || 12}:${String(taken.getMinutes()).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
  const when = yearsAgo === 1 ? "1 year ago" : `${yearsAgo} years ago`;
  return `${when}, ${time}. Photograph ${index + 1} of ${total}.`;
}

/** A row of On this day's contact sheet: a year's heading, or up to a row's width of its photographs. */
export type DayRow =
  | { kind: "year"; key: string; day: LibraryDay }
  | { kind: "photos"; key: string; day: LibraryDay; first: number; photos: LibraryPhoto[] };

/** The days as rows for a list that draws only what is on screen. Every photograph has a place in one. */
export function dayRows(days: readonly LibraryDay[], perRow: number): DayRow[] {
  const width = Math.max(1, Math.floor(perRow));
  const out: DayRow[] = [];
  for (const day of days) {
    if (day.photos.length === 0) continue;
    out.push({ kind: "year", key: `year-${day.yearsAgo}`, day });
    for (let i = 0; i < day.photos.length; i += width) {
      out.push({ kind: "photos", key: `${day.yearsAgo}-${i}`, day, first: i, photos: day.photos.slice(i, i + width) });
    }
  }
  return out;
}

/** How long a photograph coming down from iCloud may go with no word of it (no photograph, no progress) before the screen says it could not open it. */
export const OPEN_TIMEOUT_MS = 60_000;
/** However steadily its progress comes, a photograph is waited for no longer than this in all. */
export const OPEN_LONGEST_MS = 10 * 60_000;

let renditions = 0;

/**
 * The photograph as the Memory Room develops one (`modules/vintage-library`):
 * Photos renders its current version at the editor's size, upright and in
 * sRGB, as a plain JPEG with nothing of the original carried over, and
 * brings it down from iCloud when it must. Never the full original, never
 * a Live Photo's video, and never a full-size render of an edited one,
 * which is what reading the photograph's own file asked Photos for.
 *
 * A download is watched for a stall, as DOWNLOAD AND POST's is
 * (`src/darkroom/develop.ts`): each step of progress Photos reports starts
 * `OPEN_TIMEOUT_MS` afresh, so a photograph still coming in on a slow
 * connection is waited for, up to `OPEN_LONGEST_MS` in all. A screen that
 * stops waiting (`signal`) has Photos stop at once.
 *
 * `null` when there is no module (the browser, a dev client built before
 * it) or Photos could not make it, so the file is read instead; `"gone"`
 * when the photograph is no longer in the library, or iCloud went quiet,
 * when there is nothing more to try; `"stopped"` when the screen stopped
 * waiting, and a copy that still comes is deleted.
 */
async function rendition(
  photo: LibraryPhoto,
  signal?: AbortSignal,
): Promise<{ uri: string; width: number; height: number } | "gone" | "stopped" | null> {
  const mod = libraryModule();
  if (!mod) return null;
  if (signal?.aborted) return "stopped";
  renditions += 1;
  const requestId = `open-${Date.now().toString(36)}-${renditions}`;
  let quiet: ReturnType<typeof setTimeout> | null = null;
  let longest: ReturnType<typeof setTimeout> | null = null;
  let stopListening: () => void = () => undefined;
  let onAbort: () => void = () => undefined;
  // Listening starts before the request does, so no early progress is missed.
  const late = new Promise<"late" | "stopped">((resolve) => {
    const wait = () => {
      if (quiet) clearTimeout(quiet);
      quiet = setTimeout(() => resolve("late"), OPEN_TIMEOUT_MS);
    };
    wait();
    longest = setTimeout(() => resolve("late"), OPEN_LONGEST_MS);
    let heard = 0;
    stopListening = onDevelopProgress(mod, requestId, (fraction) => {
      if (fraction <= heard) return;
      heard = fraction;
      wait();
    });
    onAbort = () => resolve("stopped");
    signal?.addEventListener("abort", onAbort);
  });
  const work = developImage(mod, photo.id, { maxSide: PICKED_MAX_SIDE, allowNetwork: true, requestId });
  const result = await Promise.race([work, late]);
  if (quiet) clearTimeout(quiet);
  if (longest) clearTimeout(longest);
  stopListening();
  signal?.removeEventListener("abort", onAbort);
  if (result === "late" || result === "stopped") {
    cancelDevelop(mod, requestId);
    // A copy Photos makes all the same is not kept.
    work.then((made) => (made.status === "ok" ? throwAway(made.uri) : undefined)).catch(() => undefined);
    return result === "late" ? "gone" : "stopped";
  }
  if (result.status === "ok") return { uri: keep(result.uri), width: result.width, height: result.height };
  return result.status === "missing" ? "gone" : null;
}

/** Copies made here to open a photograph, not yet thrown away. */
const opened = new Set<string>();

function keep(uri: string): string {
  opened.add(uri);
  return uri;
}

/**
 * A copy made to open a photograph that the screen no longer wants (it
 * was left while the copy was being made). Only copies made here are ever
 * deleted; one that cannot go now is in the caches, which iOS clears.
 */
export function discardOpened(uri: string | null | undefined): void {
  if (!uri || !opened.has(uri)) return;
  throwAway(uri);
}

function throwAway(uri: string): void {
  opened.delete(uri);
  if (!available() || !uri.startsWith("file:")) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Left in the caches.
  }
}

/**
 * What the compose screen needs to open on a library photograph: a file
 * it can read, its size, and when it was taken. The `ph://` URI the
 * library hands out is not a file, so a copy is made here: the Memory
 * Room's rendition where the module is there (`rendition`), otherwise the
 * photograph's own file, decoded. `null` when it cannot be opened, and
 * when `signal` stopped it: a screen the member has left opens nothing,
 * and a copy made meanwhile is deleted.
 */
export async function composeParamsFor(
  photo: LibraryPhoto,
  opts: { signal?: AbortSignal } = {},
): Promise<{
  uri: string;
  mediaType: "photo";
  width: string;
  height: string;
  duration: string;
  takenAt: string;
} | null> {
  const { signal } = opts;
  const made = await rendition(photo, signal).catch(() => null);
  if (made === "gone" || made === "stopped" || signal?.aborted) {
    if (made && typeof made === "object") discardOpened(made.uri);
    return null;
  }
  if (made) {
    return {
      uri: made.uri,
      mediaType: "photo",
      width: String(Math.round(made.width)),
      height: String(Math.round(made.height)),
      duration: "0",
      takenAt: captureDateFromEpoch(photo.creationTime) ?? "",
    };
  }
  try {
    const info = await MediaLibrary.getAssetInfoAsync(photo.id);
    const original = info.localUri ?? info.uri;
    if (!original || signal?.aborted) return null;
    // The library hands back the original file — HEIC, on its side — which
    // the filter renderer cannot read. It is decoded straight to the
    // editor's size, upright and in sRGB, exactly as a picked photograph
    // is (see `pickForCompose`). The image manipulator decoded the whole
    // original at background priority, which is slow in Low Power Mode,
    // and leaves a Display P3 photograph in P3, which the renderer would
    // read as sRGB. The size that comes back is the upright one, and a
    // decode with no picture in it is no photograph to open.
    const ready = await prepareImage(original, { maxSide: PICKED_MAX_SIDE, quality: PICKED_QUALITY });
    if (!ready.uri || !(ready.width > 0) || !(ready.height > 0)) return null;
    if (ready.uri !== original) keep(ready.uri);
    if (signal?.aborted) {
      discardOpened(ready.uri);
      return null;
    }
    return {
      uri: ready.uri,
      mediaType: "photo",
      width: String(ready.width),
      height: String(ready.height),
      duration: "0",
      takenAt: captureDateFromEpoch(info.creationTime ?? photo.creationTime) ?? "",
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// A clip of the Post tab's roll
// ---------------------------------------------------------------------------

/** A clip of the roll, as the roll read it: a photograph's fields, and its length. */
export interface LibraryClip extends LibraryPhoto {
  /** Seconds, as Photos reports it. */
  duration: number;
}

/**
 * However long a clip takes to come down from iCloud, it is waited for no
 * longer than this. Photos says nothing of a clip's progress through this
 * door, so there is no stall to watch for, as there is for a photograph
 * (`OPEN_TIMEOUT_MS`): only the whole wait is bounded. Leaving the tab
 * ends the wait sooner. The request itself cannot be stopped from here,
 * and runs on in Photos, as the photograph's last resort does
 * (`composeParamsFor`); a file it writes into the app's caches after the
 * wait is over is deleted as it comes.
 */
export const CLIP_OPEN_LONGEST_MS = 3 * 60_000;

/** The app's own copies of the roll's clips, in its caches, which iOS clears in time. */
const CLIPS = "roll-clips";

let clipCopies = 0;

/** A file address as the editor and the outbox read one: the library writes some as a bare path. */
function asFileUri(uri: string | null | undefined): string | null {
  if (typeof uri !== "string" || uri === "") return null;
  if (uri.startsWith("file:")) return uri;
  return uri.startsWith("/") ? `file://${uri}` : null;
}

/** Whether a file is in this app's own caches, and so the app's to keep or delete. */
function inOwnCaches(uri: string): boolean {
  const caches = Paths.cache.uri.replace(/\/+$/, "");
  return uri.startsWith(`${caches}/`);
}

/**
 * The clip as a file that is the app's own. Photos hands back the clip's
 * own file in the library, which is copied into the caches at once (a copy
 * on the same disk costs next to nothing), so the editor and the outbox
 * read the app's file, as they read a picked clip, whatever Photos does
 * with its library meanwhile. A slow-motion clip, kept by Photos as an
 * edit over its original, is written out by the library into the app's
 * caches already: that file is used as it is. Only the app's own copies
 * are noted to be deleted (`keep`); the library's file never is.
 */
function ownCopy(found: string): string | null {
  if (inOwnCaches(found)) return keep(found);
  try {
    const dir = new Directory(Paths.cache, CLIPS);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const ext = found.match(/\.([A-Za-z0-9]{2,4})$/)?.[1]?.toLowerCase() ?? "mov";
    clipCopies += 1;
    const copy = new File(Paths.cache, CLIPS, `${Date.now().toString(36)}-${clipCopies}.${ext}`);
    new File(found).copy(copy);
    return keep(copy.uri);
  } catch {
    return null;
  }
}

/**
 * A clip's length as Photos has it now, in seconds, or null when Photos
 * no longer has the clip (or would not say). One question over the clip's
 * own millisecond, as the roll reads one instant (`INSTANT_MAX`), the clip
 * found among its answers by its identifier; nothing else is read.
 *
 * The roll's length can be old. It reads Photos again from the top when
 * the app comes back, but keeps what it read further down as it was
 * (`mergeNewest`), so a clip the member has just trimmed in Photos, as
 * "Too long" told them to, can still wear its old length there. Before a
 * clip is refused for its length, this is asked.
 */
export async function clipSecondsNow(clip: Pick<LibraryClip, "id" | "creationTime">): Promise<number | null> {
  try {
    const page = await MediaLibrary.getAssetsAsync({
      mediaType: "video",
      createdAfter: clip.creationTime - 1,
      createdBefore: clip.creationTime + 1,
      first: INSTANT_MAX,
    });
    const found = page.assets.find((a) => a.id === clip.id);
    return found && Number.isFinite(found.duration) && found.duration > 0 ? found.duration : null;
  } catch {
    return null;
  }
}

/** What the editor is handed for a clip of the roll: the parameters a picked clip comes with. */
export type ClipParams = {
  uri: string;
  mediaType: "video";
  width: string;
  height: string;
  duration: string;
  takenAt: string;
};

/**
 * How opening a clip of the roll ended: its parameters; stopped (the tab
 * was left, nothing to say); no file came (`"cloud"`: not on this phone,
 * and not brought down from iCloud in time); Photos refused it outright,
 * or its copy could not be made (`"unreadable"`: a slow-motion clip the
 * library could not write out among them, which no wait will mend); or
 * its file plays past the minute, whatever Photos said of its length
 * (`"long"`: a slow-motion clip, written out slowed).
 */
export type ClipOpened = { status: "ok"; params: ClipParams } | { status: "stopped" | "cloud" | "unreadable" | "long" };

/**
 * What the editor opens on a clip of the Post tab's roll: the same
 * parameters the picker hands over for one (`pickFromLibrary`), so the
 * clip goes the way a picked clip goes from there: the editor's still
 * and its film, its play and sound, and the outbox's develop, its size
 * cap and its upload. Its size is the one the roll read with it; its
 * date is when Photos says it was taken, read as a photograph's is.
 *
 * Its length is its file's own, read once the file is the app's
 * (`inspectVideo`), and that is the length the post is given. Photos'
 * length need not be the file's: a slow-motion clip is written out at the
 * length it plays, slowed, which can run well past the minute when Photos
 * says fifteen seconds. One whose file plays past the minute is not
 * opened (`"long"`), and its copy is deleted. Where the file cannot be
 * read for its length (no native module: the browser, Android), Photos'
 * is taken, as before.
 *
 * Photos is asked for the clip (`getAssetInfoAsync`), and brings it down
 * from iCloud when it must. That call answers with more than this wants,
 * the place the clip was made among it: the file's address is the one
 * answer read, and nothing else of it is kept or passed on. No library
 * identifier goes with the clip either, so nothing reads its place for
 * the Where sheet, and the Memory Room's list of what was posted never
 * hears of it.
 *
 * Not opened (`ClipOpened`) when the clip is gone from the library, when
 * Photos refuses it, when iCloud does not answer in
 * `CLIP_OPEN_LONGEST_MS`, and when `signal` stopped it: a screen the
 * member has left opens nothing, and a copy that comes late is deleted as
 * it comes.
 */
export async function clipParamsFor(clip: LibraryClip, opts: { signal?: AbortSignal } = {}): Promise<ClipOpened> {
  const { signal } = opts;
  if (signal?.aborted) return { status: "stopped" };
  const asked = MediaLibrary.getAssetInfoAsync(clip.id, { shouldDownloadFromNetwork: true });
  let timer: ReturnType<typeof setTimeout> | null = null;
  let onAbort: () => void = () => undefined;
  const late = new Promise<"stopped" | "waited">((resolve) => {
    timer = setTimeout(() => resolve("waited"), CLIP_OPEN_LONGEST_MS);
    onAbort = () => resolve("stopped");
    signal?.addEventListener("abort", onAbort);
  });
  // Photos refusing outright (an exception, not an empty answer) is told apart from a file that did not come.
  const answer = await Promise.race([asked.catch(() => "refused" as const), late]);
  if (timer) clearTimeout(timer);
  signal?.removeEventListener("abort", onAbort);
  if (answer === "stopped" || answer === "waited") {
    // A slow-motion clip the library writes out all the same, into the app's caches, is not kept.
    asked
      .then((after) => {
        const file = asFileUri(after?.localUri);
        if (file && inOwnCaches(file)) throwAway(file);
      })
      .catch(() => undefined);
    return { status: answer === "stopped" ? "stopped" : "cloud" };
  }
  if (answer === "refused") return { status: signal?.aborted ? "stopped" : "unreadable" };
  const found = asFileUri(answer?.localUri);
  if (!found || signal?.aborted) {
    if (found && inOwnCaches(found)) throwAway(found);
    return { status: signal?.aborted ? "stopped" : "cloud" };
  }
  const uri = ownCopy(found);
  if (!uri) return { status: signal?.aborted ? "stopped" : "unreadable" };
  if (signal?.aborted) {
    discardOpened(uri);
    return { status: "stopped" };
  }
  const info = await inspectVideo(uri);
  const seconds = info && info.duration > 0 ? info.duration : clip.duration;
  if (signal?.aborted || clipTooLong(seconds * 1000)) {
    discardOpened(uri);
    return { status: signal?.aborted ? "stopped" : "long" };
  }
  return {
    status: "ok",
    params: {
      uri,
      mediaType: "video",
      width: String(Math.round(clip.width)),
      height: String(Math.round(clip.height)),
      // Whole seconds of the file itself, held to the 1 to 60 the posts table accepts, as a picked clip's are.
      duration: String(clipSeconds(seconds * 1000)),
      takenAt: captureDateFromEpoch(clip.creationTime) ?? "",
    },
  };
}
