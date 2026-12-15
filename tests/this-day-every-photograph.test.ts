import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * This Day in the Memory Room holds every photograph of the day.
 *
 * The owner saw it miss a few. Each way one went missing is held here,
 * from expo-media-library's answer to what the room shows:
 *
 *   the day's own photographs were put through the room's rules for
 *     choosing — no screenshots, no PNG, GIF or WebP, nothing under 320
 *     pixels, nothing narrower than 1:2, nothing exactly a screen's
 *     size — and those rules are for choosing a few, not for a day;
 *   a photograph with no date sorted first, and the library read as
 *     empty;
 *   a day read earlier was kept through photographs coming in from
 *     iCloud, and a chapter kept from earlier the same day was shown as
 *     it was, the day read again beside it and not taken in;
 *   a reading begun before midnight was kept as the next day's.
 *
 * The library is faked as Photos answers it, as in
 * on-this-day-library.test.ts: a date predicate strict at both ends that
 * nothing undated passes, a sort by capture time with no date first going
 * up, pages of `first` with `hasNextPage` and `totalCount`, a subtype
 * mask for the counts, and each asset's size, subtypes and file name as
 * Photos reports them.
 */

interface FakeAsset {
  id: string;
  creationTime: number | null;
  mediaType: "photo" | "video";
  width: number;
  height: number;
  mediaSubtypes: string[];
  filename: string;
}

const phone = vi.hoisted(() => ({
  assets: [] as FakeAsset[],
  calls: [] as Record<string, unknown>[],
  /** When above 0, every answer takes this long, as a busy library does. */
  delayMs: 0,
}));

vi.mock("react-native", () => ({ Platform: { OS: "ios", select: (o: Record<string, unknown>) => o.ios ?? o.default } }));
// What a visit reads besides the library: the phone's own stores, faked in memory; the calendar day as the room reads it.
vi.mock("@/darkroom/develop", () => ({ stillInLibrary: async () => null }));
vi.mock("@/darkroom/history", () => ({
  developedRecently: () => false,
  localDay: (t = Date.now()) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  },
  seenWithin: () => false,
}));
vi.mock("@/darkroom/session", () => ({ keepChapter: () => undefined, recallChapter: () => null }));
vi.mock("@/darkroom/setAside", () => ({ isSetAside: () => false, setAsidePrints: () => [] }));

function ms(v: unknown): number {
  return v instanceof Date ? v.getTime() : (v as number);
}

vi.mock("expo-media-library", () => ({
  getAssetsAsync: async (options: Record<string, unknown>) => {
    phone.calls.push(options);
    if (phone.delayMs > 0) await new Promise((r) => setTimeout(r, phone.delayMs));
    const types = ([] as unknown[]).concat(options.mediaType ?? "photo");
    let list = phone.assets.filter((a) => types.includes(a.mediaType));
    // A comparison with no date is never true, as in a Core Data predicate.
    if (options.createdAfter != null) list = list.filter((a) => a.creationTime != null && a.creationTime > ms(options.createdAfter));
    if (options.createdBefore != null) list = list.filter((a) => a.creationTime != null && a.creationTime < ms(options.createdBefore));
    const subtypes = ([] as string[]).concat((options.mediaSubtypes as string[] | undefined) ?? []);
    if (subtypes.length > 0) list = list.filter((a) => a.mediaSubtypes.some((s) => subtypes.includes(s)));
    const sortBy = options.sortBy as [string, boolean][] | undefined;
    const ascending = sortBy?.[0]?.[1] === true;
    // No date sorts first going up, last going down.
    const key = (a: FakeAsset) => a.creationTime ?? -Infinity;
    list.sort((a, b) => (ascending ? key(a) - key(b) : key(b) - key(a)) || a.id.localeCompare(b.id));
    const first = (options.first as number) ?? 20;
    const page = list.slice(0, first);
    return {
      assets: page.map((a) => ({ ...a, uri: `ph://${a.id}`, mediaType: a.mediaType })),
      endCursor: page[page.length - 1]?.id,
      hasNextPage: first < list.length,
      totalCount: list.length,
    };
  },
}));

import { foldDay } from "@/components/darkroom/chapter";
import { Visit } from "@/components/darkroom/visit";
import { onThisDay, opensOnThisDay, withinDayReach } from "@/darkroom/discovery";
import { EARLIEST_PLAUSIBLE, REFERENCE_DATE } from "@/darkroom/eligibility";
import { nativeSource } from "@/darkroom/nativeSource";
import type { Print } from "@/darkroom/types";

const read = (file: string) => readFileSync(path.resolve(__dirname, "..", file), "utf8");

/** Local time, the way the room reads dates. */
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m, d, h, min).getTime();
const NOW = at(2026, 9, 22, 12);

let serial = 0;
/** A camera's photograph unless told otherwise, put in the library. */
function asset(t: number | null, over: Partial<FakeAsset> = {}): FakeAsset {
  serial += 1;
  const a: FakeAsset = {
    id: `A${String(serial).padStart(5, "0")}`,
    creationTime: t,
    mediaType: "photo",
    width: 4032,
    height: 3024,
    mediaSubtypes: [],
    filename: `IMG_${String(serial).padStart(4, "0")}.HEIC`,
    ...over,
  };
  phone.assets.push(a);
  return a;
}

const ids = (prints: readonly { id: string }[]) => prints.map((p) => p.id);

beforeEach(() => {
  phone.assets = [];
  phone.calls = [];
  phone.delayMs = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// What the day holds
// ---------------------------------------------------------------------------

describe("the day's own photographs", () => {
  it("are every photograph Photos holds of the day: screenshots, saved pictures, small, narrow and screen-sized ones too", async () => {
    asset(at(2014, 0, 2)); // the oldest, on another day
    const day = [
      asset(at(2019, 9, 22, 9)), // the camera's own
      asset(at(2019, 9, 22, 9, 30), { mediaSubtypes: ["screenshot"], width: 1179, height: 2556, filename: "IMG_0002.PNG" }),
      asset(at(2019, 9, 22, 10), { width: 1200, height: 800, filename: "saved.png" }), // from the web
      asset(at(2019, 9, 22, 11), { width: 240, height: 180 }), // a small copy sent in a message
      asset(at(2019, 9, 22, 12), { width: 1000, height: 2400 }), // cropped narrower than 1:2
      asset(at(2019, 9, 22, 13), { width: 1170, height: 2532, filename: "IMG_0006.JPG" }), // a screen's size, not marked as one
      asset(at(2019, 9, 22, 14), { width: 480, height: 480, filename: "IMG_0007.GIF" }),
      asset(at(2019, 9, 22, 15), { width: 0, height: 0 }), // a size Photos did not say
    ];
    asset(at(2019, 9, 22, 16), { mediaType: "video" }); // a film is not a photograph
    asset(at(2019, 9, 23, 8)); // the next day is not the day

    const result = await onThisDay(nativeSource, { now: NOW, maxReach: "day" });

    // Before, only the camera's own photograph: seven of the day's eight were left out.
    expect(ids(result.prints)).toEqual(ids(day));
    expect(result.years).toEqual([{ year: 2019, count: day.length }]);
    // Photographs only were asked for.
    expect(phone.calls.every((c) => c.mediaType === "photo")).toBe(true);
  });

  it("are shown whole, but the room still decides on the camera's: a day of screenshots does not open it", async () => {
    asset(at(2014, 0, 2));
    const camera = [asset(at(2016, 9, 22, 9)), asset(at(2018, 9, 22, 9))];
    const shots = [10, 11, 12, 13, 14].map((h) => asset(at(2016, 9, 22, h), { mediaSubtypes: ["screenshot"], width: 1179, height: 2556 }));

    const thin = await onThisDay(nativeSource, { now: NOW });
    // Two moments of the camera's: it reaches wider, and keeps every photograph of the day.
    expect(thin.reach).toBe("season");
    expect(thin.moments).toBe(2);
    for (const p of [...camera, ...shots]) expect(ids(thin.prints)).toContain(p.id);
    expect(opensOnThisDay(thin)).toBe(false);

    // A third of the camera's, and the day itself holds enough: every one of them, screenshots and all.
    const third = asset(at(2020, 9, 22, 9));
    const full = await onThisDay(nativeSource, { now: NOW });
    expect(full.reach).toBe("day");
    expect(full.moments).toBe(3);
    expect(ids(full.prints)).toEqual([third.id, camera[1].id, camera[0].id, ...ids(shots)]);
    expect(opensOnThisDay(full)).toBe(true);
  });

  it("are read to the end of a heavy day, a page of at most 150 at a time, from where the last one stopped", async () => {
    asset(at(2014, 0, 2));
    const wedding = Array.from({ length: 400 }, (_, i) => asset(at(2017, 9, 22, 8) + i * 90_000));
    const result = await onThisDay(nativeSource, { now: NOW, maxReach: "day" });
    expect(ids(result.prints)).toEqual(ids(wedding));
    const reads = phone.calls.filter((c) => c.first !== 0 && c.createdBefore === at(2017, 9, 23, 0));
    expect(reads.length).toBeGreaterThanOrEqual(3);
    expect(reads.every((c) => (c.first as number) <= 150 && c.after === undefined)).toBe(true);
  });

  it("leave out only a date that says the real one was lost", async () => {
    // Today is the local day that holds Photos' reference date, the first instant of 2001 in UTC.
    const ref = new Date(REFERENCE_DATE);
    const now = new Date(ref.getFullYear() + 25, ref.getMonth(), ref.getDate(), 12).getTime();
    asset(at(1999, 5, 15)); // the oldest, on another day
    asset(REFERENCE_DATE); // an app that lost the real date wrote this one
    const real = asset(REFERENCE_DATE + 60_000);
    const result = await onThisDay(nativeSource, { now, maxReach: "day" });
    expect(ids(result.prints)).toEqual([real.id]);
  });
});

// ---------------------------------------------------------------------------
// Where the library begins
// ---------------------------------------------------------------------------

describe("the oldest photograph", () => {
  it("is asked from 1900, so one with no date, or a lost one, does not empty the room", async () => {
    asset(null, { id: "NO-DATE" });
    asset(new Date(1850, 0, 1).getTime());
    const oldest = asset(at(2018, 3, 3));
    const anniversary = asset(at(2020, 9, 22, 8));

    // Before, the one with no date sorted first, and the library read as empty: no years, no day.
    expect(await nativeSource.oldest()).toBe(oldest.creationTime);
    const asked = phone.calls[phone.calls.length - 1];
    expect(asked).toMatchObject({ first: 1, sortBy: [["creationTime", true]] });
    expect(ms(asked.createdAfter)).toBe(EARLIEST_PLAUSIBLE - 1);
    const result = await onThisDay(nativeSource, { now: NOW });
    expect(ids(result.prints)).toEqual([anniversary.id]);
  });

  it("is null for a library with nothing dated in it", async () => {
    asset(null);
    expect(await nativeSource.oldest()).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Photographs that come in
// ---------------------------------------------------------------------------

describe("photographs that come in", () => {
  it("are the day's to read again when they are on it, or near it, in an earlier year, and not when just taken", () => {
    expect(withinDayReach([at(2017, 9, 22, 23, 30)], NOW)).toBe(true);
    // Near enough to be one of the few from around a thin day.
    expect(withinDayReach([at(2019, 9, 12, 9)], NOW)).toBe(true);
    expect(withinDayReach([at(2019, 8, 30, 9)], NOW)).toBe(false);
    // Just taken, or this year: never On this day.
    expect(withinDayReach([NOW - 60_000, at(2026, 9, 20)], NOW)).toBe(false);
    // Across New Year: the 3rd of January's season reaches back into December.
    expect(withinDayReach([at(2019, 11, 25)], at(2027, 0, 3))).toBe(true);
    expect(withinDayReach([at(2020, 0, 10)], at(2026, 11, 31))).toBe(true);
    // Undated, or a lost date, is none; one of several is enough.
    expect(withinDayReach([null, undefined, 0, REFERENCE_DATE], NOW)).toBe(false);
    expect(withinDayReach([NOW - 60_000, at(2012, 9, 22, 8)], NOW)).toBe(true);
  });

  it("let go of the day a visit read, so the next ask reads them in", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    asset(at(2014, 0, 2));
    for (const y of [2019, 2021, 2023]) asset(at(y, 9, 22, 9));
    const visit = new Visit(nativeSource);
    visit.libraryChanged(true);
    const before = await visit.askDay();
    expect(before.prints).toHaveLength(3);

    // One from the day in 2017 comes down from iCloud while the room is open: a small change, not the whole library.
    const arrived = asset(at(2017, 9, 22, 18));
    visit.libraryChanged(false, withinDayReach([arrived.creationTime], Date.now()));
    const after = await visit.askDay();
    // Before, the day read earlier was kept, and this one was not in it until tomorrow.
    expect(ids(after.prints)).toContain(arrived.id);
    expect(after.prints).toHaveLength(4);
  });

  it("that cannot be the day's leave the day as it was read", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    asset(at(2014, 0, 2));
    for (const y of [2019, 2021, 2023]) asset(at(y, 9, 22, 9));
    const visit = new Visit(nativeSource);
    visit.libraryChanged(true);
    const first = await visit.askDay();
    const reads = phone.calls.length;
    const taken = asset(NOW - 60_000);
    visit.libraryChanged(false, withinDayReach([taken.creationTime], Date.now()));
    expect(await visit.askDay()).toBe(first);
    expect(phone.calls.length).toBe(reads);
  });
});

describe("a reading of the day that runs past midnight", () => {
  it("is kept as the day it was asked on, not handed back as the next day's", async () => {
    // Two seconds to midnight on the 22nd, with a slow library.
    vi.useFakeTimers({ now: at(2026, 9, 22, 23, 59) + 58_000 });
    phone.delayMs = 1_000;
    asset(at(2014, 0, 2));
    for (const y of [2019, 2021, 2023]) asset(at(y, 9, 22, 9));
    const next = [2018, 2020, 2022].map((y) => asset(at(y, 9, 23, 9)));
    const visit = new Visit(nativeSource);
    visit.libraryChanged(true);

    const reading = visit.askDay();
    await vi.advanceTimersByTimeAsync(120_000);
    const yesterday = await reading;
    expect(yesterday.prints.every((p) => new Date(p.takenAt).getDate() === 22)).toBe(true);

    // Now the 23rd: the 22nd's anniversaries are not today's. Before, they were kept as the 23rd's.
    expect(new Date(Date.now()).getDate()).toBe(23);
    expect(visit.knownDay()).toBeNull();
    const asking = visit.askDay();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(ids((await asking).prints)).toEqual(ids([...next].reverse()));
  });
});

// ---------------------------------------------------------------------------
// The day read again, taken into its chapter
// ---------------------------------------------------------------------------

function print(id: string, takenAt: number): Print {
  return { id, uri: `ph://${id}`, width: 4032, height: 3024, takenAt, subtypes: [] };
}

describe("On this day read again, taken into its chapter", () => {
  // The day as it was read this morning: 2023, 2019, 2015, newest year first.
  const a = print("a", at(2023, 9, 22, 9));
  const b = print("b", at(2023, 9, 22, 18));
  const c = print("c", at(2019, 9, 22, 10));
  const d = print("d", at(2015, 9, 22, 8));
  const e = print("e", at(2015, 9, 22, 20));
  const morning = [a, b, c, d, e];

  it("takes in photographs that came in since, with the member left on the same print", () => {
    // Two came down from iCloud: one in 2023, ahead of the member, and a 2017.
    const x = print("x", at(2023, 9, 22, 12));
    const y = print("y", at(2017, 9, 22, 9));
    const evening = [a, x, b, c, y, d, e];
    expect(foldDay(morning, 3, evening)).toEqual({ prints: evening, index: 5 });
    expect(evening[5].id).toBe("d");
  });

  it("takes back the whole day for a deck restored from disk, which held only the prints around the member", () => {
    const deck = [c, d];
    expect(foldDay(deck, 1, morning)).toEqual({ prints: morning, index: 3 });
  });

  it("keeps the print in front where it falls when the reading no longer holds it, until the member turns past it", () => {
    // `c` was taken out of the library; `y` came in.
    const y = print("y", at(2017, 9, 22, 9));
    const now = [a, b, y, d, e];
    expect(foldDay(morning, 2, now)).toEqual({ prints: [a, b, c, y, d, e], index: 2 });
    // The first of all, and the last of all, stay first and last.
    expect(foldDay(morning, 0, [b, c, d, e])).toEqual({ prints: morning, index: 0 });
    expect(foldDay(morning, 4, [a, b, c, d])).toEqual({ prints: morning, index: 4 });
  });

  it("leaves the end page past the last print the member had, so one that came in after it is the next page", () => {
    const z = print("z", at(2012, 9, 22, 9));
    expect(foldDay(morning, morning.length, [...morning, z])).toEqual({ prints: [...morning, z], index: morning.length });
    expect(foldDay(morning, morning.length, [a, b, c, d])).toEqual({ prints: [a, b, c, d], index: 4 });
  });

  it("changes nothing when the reading holds the same prints", () => {
    expect(foldDay(morning, 2, morning.map((p) => ({ ...p })))).toBeNull();
  });
});

describe("the room takes the day in", () => {
  const room = read("src/darkroom/useDarkroom.ts");
  const fn = (name: string) => room.slice(room.indexOf(`const ${name} = useCallback`), room.indexOf("= useCallback", room.indexOf(`const ${name} = useCallback`) + name.length + 20));

  it("after the first print, into the chapter on the stage and the one kept, whether or not it knew how far the day reached", () => {
    const after = fn("afterFirstPrint");
    expect(after).toMatch(/const known = visit\.knownDay\(\);\s*\(known \? Promise\.resolve\(known\) : askDay\(true\)\)\.then\(takeDay\)\.catch\(\(\) => undefined\);/);
    const take = fn("takeDay");
    // Before, only a deck that did not know its reach took the day in, and only when the print in front was still in it.
    expect(take).not.toMatch(/reach == null/);
    expect(take).toMatch(/const folded = foldDay\(c\.prints, c\.index, result\.prints\);/);
    expect(take).toMatch(/if \(folded\) commit\(\{ chapter: \{ \.\.\.c, \.\.\.folded, reach: result\.reach, rebase: c\.rebase \+ 1 \} \}\);/);
    expect(take).toMatch(/const kept = recallChapter\(key\);[\s\S]*?foldDay\(kept\.prints, kept\.index, result\.prints\)/);
  });

  it("when photographs come in for it while the room is open, read in the back line", () => {
    const changed = fn("libraryChanged");
    expect(changed).toMatch(/const day = whole \|\| withinDayReach\(arrived, Date\.now\(\)\);\s*visit\.libraryChanged\(whole, day\);/);
    expect(changed).toMatch(/if \(day && dayHeld && !reopening\) void askDay\(true\)\.then\(takeDay\)\.catch\(\(\) => undefined\);/);
    // What came in, and what changed, are told by when they were taken.
    expect(room).toMatch(/for \(const a of \[\.\.\.\(event\.insertedAssets \?\? \[\]\), \.\.\.\(event\.updatedAssets \?\? \[\]\)\]\) arrived\.push\(a\?\.creationTime\);/);
    expect(room).toMatch(/void libraryChanged\(all, ids, times\);/);
  });
});
