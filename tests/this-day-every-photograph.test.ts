import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * This Day in the Memory Room holds every photograph of the day but its
 * screenshots, which it leaves out as the On this day reminders do.
 *
 * The owner saw it miss a few. Each way one went missing is held here,
 * from expo-media-library's answer to what the room shows:
 *
 *   the day's own photographs were put through the room's rules for
 *     choosing — no PNG, GIF or WebP, nothing under 320 pixels, nothing
 *     narrower than 1:2, nothing exactly a screen's size — and those
 *     rules are for choosing a few, not for a day (screenshots stay out,
 *     by the owner's decision, so the chapter, Contents and a reminder's
 *     count name the same photographs);
 *   a photograph with no date sorted first, and the library read as
 *     empty;
 *   a day read earlier was kept through photographs coming in from
 *     iCloud, and a chapter kept from earlier the same day was shown as
 *     it was, the day read again beside it and not taken in;
 *   a reading under way when photographs came in — the room's first
 *     decision, or On this day being opened — was kept as the day, though
 *     it had read their year before they came;
 *   more frames at one exact millisecond than a page holds were cut off
 *     at a page: going on by time could not get past them;
 *   a reading begun before midnight was kept as the next day's.
 *
 * What the room itself does with each reading — Contents told, the
 * chapter on the stage and the one kept taking it in — is held in
 * this-day-room.test.ts, which runs the room's hook.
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
  /** Run once a call has its answer, before it is handed back: the library changing just after a page was read. */
  afterAnswer: null as ((options: Record<string, unknown>) => void) | null,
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
    const answer = {
      assets: page.map((a) => ({ ...a, uri: `ph://${a.id}`, mediaType: a.mediaType })),
      endCursor: page[page.length - 1]?.id,
      hasNextPage: first < list.length,
      totalCount: list.length,
    };
    phone.afterAnswer?.(options);
    return answer;
  },
}));

import { foldDay } from "@/components/darkroom/chapter";
import { Visit } from "@/components/darkroom/visit";
import { dayCount, onThisDay, opensOnThisDay, withinDayReach } from "@/darkroom/discovery";
import { DAY_FIRST, EARLIEST_PLAUSIBLE, INSTANT_MAX, REFERENCE_DATE } from "@/darkroom/eligibility";
import { nativeSource } from "@/darkroom/nativeSource";
import type { Print } from "@/darkroom/types";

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
  phone.afterAnswer = null;
});

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// What the day holds
// ---------------------------------------------------------------------------

describe("the day's own photographs", () => {
  it("are every photograph Photos holds of the day but its screenshots: saved pictures, small, narrow and screen-sized ones too", async () => {
    asset(at(2014, 0, 2)); // the oldest, on another day
    // A screenshot is left out, as the reminders leave it out.
    asset(at(2019, 9, 22, 9, 30), { mediaSubtypes: ["screenshot"], width: 1179, height: 2556, filename: "IMG_0002.PNG" });
    const day = [
      asset(at(2019, 9, 22, 9)), // the camera's own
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

    // Before, only the camera's own photograph: six of the day's seven were left out.
    expect(ids(result.prints)).toEqual(ids(day));
    expect(result.years).toEqual([{ year: 2019, count: day.length }]);
    // Photographs only were asked for.
    expect(phone.calls.every((c) => c.mediaType === "photo")).toBe(true);
  });

  it("are shown whole, but the room still decides on the camera's: a day of saved pictures does not open it", async () => {
    asset(at(2014, 0, 2));
    const camera = [asset(at(2016, 9, 22, 9)), asset(at(2018, 9, 22, 9))];
    const saved = [10, 11, 12, 13, 14].map((h) => asset(at(2016, 9, 22, h), { width: 1200, height: 800, filename: `saved${h}.png` }));

    const thin = await onThisDay(nativeSource, { now: NOW });
    // Two moments of the camera's: it reaches wider, and keeps every photograph of the day.
    expect(thin.reach).toBe("season");
    expect(thin.moments).toBe(2);
    for (const p of [...camera, ...saved]) expect(ids(thin.prints)).toContain(p.id);
    expect(opensOnThisDay(thin)).toBe(false);

    // A third of the camera's, and the day itself holds enough: every one of them, saved pictures and all.
    const third = asset(at(2020, 9, 22, 9));
    const full = await onThisDay(nativeSource, { now: NOW });
    expect(full.reach).toBe("day");
    expect(full.moments).toBe(3);
    expect(ids(full.prints)).toEqual([third.id, camera[1].id, ...ids([camera[0], ...saved].sort((a, b) => a.creationTime! - b.creationTime!))]);
    expect(opensOnThisDay(full)).toBe(true);
  });

  it("leave out screenshots, so the chapter, Contents' years and a reminder's count name the same photographs", async () => {
    asset(at(2014, 0, 2));
    const shot = (y: number, h: number) => asset(at(y, 9, 22, h), { mediaSubtypes: ["screenshot"], width: 1179, height: 2556, filename: "IMG.PNG" });
    const kept = [
      asset(at(2016, 9, 22, 9)),
      asset(at(2016, 9, 22, 11), { width: 1200, height: 800, filename: "saved.png" }),
      asset(at(2019, 9, 22, 9)),
      asset(at(2021, 9, 22, 9)),
    ];
    shot(2016, 10);
    shot(2019, 15);
    // A year whose day holds nothing but screenshots is no year of the day's.
    shot(2018, 9);
    shot(2018, 10);

    const result = await onThisDay(nativeSource, { now: NOW, maxReach: "day" });
    expect(new Set(ids(result.prints))).toEqual(new Set(ids(kept)));
    expect(result.prints.every((p) => !p.subtypes.includes("screenshot"))).toBe(true);
    expect(result.years).toEqual([
      { year: 2021, count: 1 },
      { year: 2019, count: 1 },
      { year: 2016, count: 2 },
    ]);

    // The reminder for the day, counted from the library's counts alone.
    const reminder = await dayCount(nativeSource, 9, 22, [2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]);
    expect(reminder.total).toBe(result.prints.length);
    expect(reminder.years).toEqual(result.years.map((y) => y.year).sort((a, b) => a - b));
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

  it("are read however many share one exact millisecond, as an import from a computer stamps them", async () => {
    asset(at(2014, 0, 2));
    const morning = Array.from({ length: 40 }, (_, i) => asset(at(2017, 9, 22, 8) + i * 60_000));
    // Three hundred scans, stamped with the moment they came in, and the evening after them.
    const pile = Array.from({ length: 300 }, () => asset(at(2017, 9, 22, 14), { filename: "scan.jpg", width: 3000, height: 2000 }));
    const evening = Array.from({ length: 20 }, (_, i) => asset(at(2017, 9, 22, 19) + i * 60_000));

    const result = await onThisDay(nativeSource, { now: NOW, maxReach: "day" });

    // Before, 150 of the pile: the next page read the same 150 again, and stepped past the instant.
    expect(result.prints).toHaveLength(360);
    expect(new Set(ids(result.prints))).toEqual(new Set(ids([...morning, ...pile, ...evening])));
    expect(result.years).toEqual([{ year: 2017, count: 360 }]);
    // The instant was counted, then read in one page; every other page is at most 150.
    const instant = (c: Record<string, unknown>) => ms(c.createdBefore) - ms(c.createdAfter) === 2;
    const once = phone.calls.filter((c) => instant(c) && c.first !== 0);
    expect(once).toHaveLength(1);
    expect(once[0].first).toBe(300);
    expect(ms(once[0].createdAfter)).toBe(at(2017, 9, 22, 14) - 1);
    expect(phone.calls.filter((c) => !instant(c) && c.first !== 0).every((c) => (c.first as number) <= DAY_FIRST)).toBe(true);
  });

  it("read an instant whole no further than the reading's own bound", async () => {
    asset(at(2014, 0, 2));
    Array.from({ length: INSTANT_MAX + 50 }, () => asset(at(2017, 9, 22, 14)));
    const result = await onThisDay(nativeSource, { now: NOW, maxReach: "day" });
    expect(result.prints.length).toBeLessThanOrEqual(INSTANT_MAX);
    expect(result.prints.length).toBeGreaterThan(DAY_FIRST);
    expect(phone.calls.every((c) => ((c.first as number | undefined) ?? 0) <= INSTANT_MAX)).toBe(true);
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

describe("a reading of the day under way when photographs come in", () => {
  /** Just after the 22nd of 2017 has been read, one from that day comes in and the visit is told. */
  function arrivesAfter2017(visit: Visit): { arrived: FakeAsset | null } {
    const seen = { arrived: null as FakeAsset | null };
    phone.afterAnswer = (options) => {
      if (seen.arrived || options.first === 0 || ms(options.createdBefore) !== at(2017, 9, 23, 0)) return;
      phone.afterAnswer = null;
      seen.arrived = asset(at(2017, 9, 22, 18));
      visit.libraryChanged(false, withinDayReach([seen.arrived.creationTime], Date.now()));
    };
    return seen;
  }

  it("for the room's first decision answers it, but is not kept as the day", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    asset(at(2014, 0, 2));
    for (const y of [2019, 2021, 2023]) asset(at(y, 9, 22, 9));
    const visit = new Visit(nativeSource);
    visit.libraryChanged(true);
    const change = arrivesAfter2017(visit);

    const first = await visit.askDayOnly(Date.now());
    expect(change.arrived).not.toBeNull();
    // It decided on three, read before the fourth came.
    expect(first?.prints).toHaveLength(3);
    expect(visit.dayCurrent(first!)).toBe(false);
    // Before, it was kept as the visit's day, complete, and the fourth never read in.
    expect(visit.knownDay()).toBeNull();
    const day = await visit.askDay();
    expect(ids(day.prints)).toContain(change.arrived!.id);
    expect(visit.dayCurrent(day)).toBe(true);
    expect(visit.knownDay()).toBe(day);
  });

  it("for On this day answers whoever waited on it, and the next ask reads the day again", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    asset(at(2014, 0, 2));
    for (const y of [2019, 2021, 2023]) asset(at(y, 9, 22, 9));
    const visit = new Visit(nativeSource);
    visit.libraryChanged(true);
    const change = arrivesAfter2017(visit);

    const stale = await visit.askDay();
    expect(stale.prints).toHaveLength(3);
    expect(visit.dayCurrent(stale)).toBe(false);
    expect(visit.knownDay()).toBeNull();
    const fresh = await visit.askDay();
    expect(ids(fresh.prints)).toContain(change.arrived!.id);
    expect(visit.dayCurrent(fresh)).toBe(true);
  });

  it("does not put a whole reading of the day back to the day alone", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    asset(at(2014, 0, 2));
    asset(at(2019, 9, 22, 9));
    asset(at(2019, 9, 20, 9)); // from around it
    const visit = new Visit(nativeSource);
    visit.libraryChanged(true);
    const whole = await visit.askDay();
    expect(whole.reach).toBe("season");
    await visit.askDayOnly(Date.now());
    expect(visit.knownDay()).toBe(whole);
  });

  it("are not a change the day was read before when they cannot be the day's", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    asset(at(2014, 0, 2));
    for (const y of [2019, 2021, 2023]) asset(at(y, 9, 22, 9));
    const visit = new Visit(nativeSource);
    visit.libraryChanged(true);
    const day = await visit.askDay();
    visit.libraryChanged(false, withinDayReach([NOW - 60_000], Date.now()));
    expect(visit.dayCurrent(day)).toBe(true);
    visit.libraryChanged(false, withinDayReach([at(2016, 9, 22, 9)], Date.now()));
    expect(visit.dayCurrent(day)).toBe(false);
  });
});

describe("a reading of the day that runs past midnight", () => {
  it("is not joined by an ask made after midnight, which reads the new day", async () => {
    // Two seconds to midnight on the 22nd, with a slow library.
    vi.useFakeTimers({ now: at(2026, 9, 22, 23, 59) + 58_000 });
    phone.delayMs = 1_000;
    asset(at(2014, 0, 2));
    const day = [2019, 2021, 2023].map((y) => asset(at(y, 9, 22, 9)));
    const next = [2018, 2020, 2022].map((y) => asset(at(y, 9, 23, 9)));
    const visit = new Visit(nativeSource);
    visit.libraryChanged(true);

    const reading = visit.askDay();
    let answered = false;
    void reading.then(() => (answered = true));
    // Asked again the same day, while it is read: the same reading.
    expect(visit.askDay()).toBe(reading);

    // Past midnight, the 22nd's reading still under way.
    await vi.advanceTimersByTimeAsync(4_000);
    expect(new Date(Date.now()).getDate()).toBe(23);
    expect(answered).toBe(false);

    const asking = visit.askDay();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(ids((await reading).prints)).toEqual(ids([...day].reverse()));
    // Before, this ask was handed the 22nd's reading, and the room showed yesterday's prints as today's.
    expect(asking).not.toBe(reading);
    const today = await asking;
    expect(ids(today.prints)).toEqual(ids([...next].reverse()));
    // Today's is the one kept; the 22nd's is not, though it was answered after it was begun.
    expect(visit.knownDay()).toBe(today);
    await expect(visit.askDay()).resolves.toBe(today);
  });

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

  it("keeps the print in front where it falls when the reading no longer holds it, and lets it go with the next reading once it is not in front", () => {
    // `c` was taken out of the library; `y` came in.
    const y = print("y", at(2017, 9, 22, 9));
    const now = [a, b, y, d, e];
    const folded = foldDay(morning, 2, now)!;
    expect(folded).toEqual({ prints: [a, b, c, y, d, e], index: 2 });
    // The member turns on to `y`: `c` stays behind them in the chapter, and goes with the next reading.
    expect(foldDay(folded.prints, 3, now)).toEqual({ prints: now, index: 2 });
    // The first of all, and the last of all, stay first and last: the chapter already holds the reading so, and nothing moves.
    expect(foldDay(morning, 0, [b, c, d, e])).toBeNull();
    expect(foldDay(morning, 4, [a, b, c, d])).toBeNull();
    // With another come in besides, the one in front still stays first.
    const z = print("z", at(2012, 9, 22, 9));
    expect(foldDay(morning, 0, [b, c, d, e, z])).toEqual({ prints: [...morning, z], index: 0 });
  });

  it("leaves a member on the end page just past the last print they had: one that came in after it takes the end page's place", () => {
    const z = print("z", at(2012, 9, 22, 9));
    const folded = foldDay(morning, morning.length, [...morning, z])!;
    expect(folded).toEqual({ prints: [...morning, z], index: morning.length });
    // In front of the member now, where the end page was; the end page follows it.
    expect(folded.prints[folded.index].id).toBe("z");
    // One that came in before the last print is behind them: still on the end page.
    const x = print("x", at(2023, 9, 22, 12));
    expect(foldDay(morning, morning.length, [a, x, b, c, d, e])).toEqual({ prints: [a, x, b, c, d, e], index: 6 });
    expect(foldDay(morning, morning.length, [a, b, c, d])).toEqual({ prints: [a, b, c, d], index: 4 });
  });

  it("changes nothing when the reading holds the same prints", () => {
    expect(foldDay(morning, 2, morning.map((p) => ({ ...p })))).toBeNull();
  });

  it("changes nothing when the chapter already holds the reading, with the print in front kept where it falls", () => {
    // Taken in once already: the same reading again (the chapter put on the stage again) moves no page.
    const y = print("y", at(2017, 9, 22, 9));
    const now = [a, b, y, d, e];
    const folded = foldDay(morning, 2, now)!;
    expect(foldDay(folded.prints, folded.index, now)).toBeNull();
  });
});
