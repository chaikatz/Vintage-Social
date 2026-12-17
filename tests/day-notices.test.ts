import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QueryClient } from "@tanstack/react-query";
import type { LibrarySource, PageRequest, TimeRange } from "@/darkroom/types";

/**
 * On this day from this iPhone: on unless the member turns it off (from
 * build 79; off until turned on before), worked out on the phone from the
 * library's counts alone, scheduled as the
 * phone's own notices for the fortnight ahead, and taken back when it is
 * turned off or the member signs out, the counts deleted with them. A day
 * the server's own memory would arrive on is left to it.
 */

interface Scheduled {
  identifier: string;
  content: { title?: string; body?: string | null; data?: Record<string, unknown>; sound?: unknown };
  trigger: { type: string; date: Date } | null;
}

const h = vi.hoisted(() => ({
  platform: { OS: "ios" },
  demo: false,
  disk: new Map<string, unknown>(),
  permission: "granted" as string,
  access: "all" as "none" | "limited" | "all",
  source: null as unknown,
  scheduled: [] as Scheduled[],
  prefsRead: 0,
  posts: [] as { id?: string; taken_at: string | null; location?: string | null; lat?: number | null; lng?: number | null }[],
  postsRead: 0,
  postsFail: false,
  /** Whether this binary can read a photograph's point, and the points it reads, by the library's identifier. */
  canPoint: false,
  points: new Map<string, { lat: number; lng: number }>(),
  pointsRead: [] as string[],
  locale: "en_US",
  /** The phone's time zone, as it says it now. */
  zone: "Europe/London",
}));

vi.mock("react-native", () => ({
  Platform: h.platform,
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => undefined }) },
  Settings: { get: (key: string) => (key === "AppleLocale" ? h.locale : undefined) },
}));
vi.mock("@/api/places", () => ({
  canReadPhotoPoints: () => h.canPoint,
  photoPointFor: async (id: string) => {
    h.pointsRead.push(id);
    return h.points.get(id) ?? null;
  },
}));
vi.mock("expo-device", () => ({ isDevice: true }));
vi.mock("@/lib/env", () => ({ isDemoMode: () => h.demo }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));
vi.mock("@/darkroom/source", () => ({ darkroomSource: () => h.source }));
vi.mock("@/utils/library", () => ({ libraryAccess: async () => h.access }));
vi.mock("@/api/notifications", () => ({
  DEFAULT_PREFS: { likes: true, comments: true, follows: true, tags: true, messages: true, posts: true, memories: true },
  fetchNotificationPrefs: async () => {
    h.prefsRead += 1;
    return { likes: true, comments: true, follows: true, tags: true, messages: true, posts: true, memories: true };
  },
}));
vi.mock("@/api/posts", () => ({
  fetchUserPosts: async () => {
    h.postsRead += 1;
    if (h.postsFail) throw new Error("no signal");
    return h.posts;
  },
}));
vi.mock("expo-notifications", () => ({
  SchedulableTriggerInputTypes: { DATE: "date" },
  getPermissionsAsync: async () => ({ status: h.permission, canAskAgain: true }),
  getAllScheduledNotificationsAsync: async () => h.scheduled.map((s) => ({ ...s })),
  cancelScheduledNotificationAsync: async (identifier: string) => {
    h.scheduled = h.scheduled.filter((s) => s.identifier !== identifier);
  },
  scheduleNotificationAsync: async (request: Scheduled) => {
    h.scheduled = [...h.scheduled.filter((s) => s.identifier !== request.identifier), request];
    return request.identifier;
  },
  unregisterForNotificationsAsync: async () => undefined,
}));
vi.mock("@/utils/phoneZone", () => ({ phoneZone: () => h.zone }));
vi.mock("@/utils/diskCache", () => ({
  readDiskCache: (file: string, _key: string, parse: (raw: unknown) => unknown) => {
    const raw = h.disk.get(file);
    return raw === undefined ? null : parse(JSON.parse(JSON.stringify(raw)));
  },
  writeDiskCache: (file: string, _key: string, value: unknown) => void h.disk.set(file, JSON.parse(JSON.stringify(value))),
  deleteDiskCache: (file: string) => void h.disk.delete(file),
}));

const { dayNoticeBody } = await import("@/memories/dayNoticeWords");
const { readDaySwitch, writeDaySwitch } = await import("@/memories/daySwitch");
const days = await import("@/memories/dayNotices");
const counts = await import("@/memories/dayCounts");
const { dayCount } = await import("@/darkroom/discovery");
const kept = await import("@/utils/pushKept");

/**
 * A library of our own that answers counts, and pages of photographs with
 * nothing but their identifiers and dates: a page asked for is a
 * photograph read, which only a phone that can read a photograph's point
 * does, for its place. Each photograph's identifier is its time.
 */
function library(photos: { at: Date; screenshot?: boolean }[]): LibrarySource & { pages: number; counts: number } {
  const lib = {
    pages: 0,
    counts: 0,
    count: async ({ from, to }: TimeRange, subtype?: "screenshot") => {
      lib.counts += 1;
      return photos.filter((p) => p.at.getTime() >= from && p.at.getTime() < to && (subtype !== "screenshot" || p.screenshot)).length;
    },
    page: async ({ range, first, order }: PageRequest) => {
      lib.pages += 1;
      const inRange = photos
        .filter((p) => p.at.getTime() >= range.from && p.at.getTime() < range.to)
        .sort((a, b) => (order === "asc" ? a.at.getTime() - b.at.getTime() : b.at.getTime() - a.at.getTime()));
      const prints = inRange.slice(0, first).map((p) => ({
        id: idOf(p.at),
        uri: `ph://${idOf(p.at)}`,
        width: 4032,
        height: 3024,
        takenAt: p.at.getTime(),
        subtypes: p.screenshot ? ["screenshot"] : [],
      }));
      return { prints, hasNextPage: inRange.length > first };
    },
    oldest: async () => (photos.length ? Math.min(...photos.map((p) => p.at.getTime())) : null),
  };
  return lib;
}

const idOf = (d: Date) => `asset-${d.getTime()}`;

/** The same library, its counts held until let go: a run still counting. */
function held(photos: { at: Date; screenshot?: boolean }[]) {
  const lib = library(photos);
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  let asked = 0;
  const count = lib.count;
  lib.count = async (range, subtype) => {
    asked += 1;
    await gate;
    return count(range, subtype);
  };
  return { lib, open, asked: () => asked };
}

const at = (y: number, m: number, d: number, hour = 12) => new Date(y, m - 1, d, hour);
const many = (n: number, date: Date, extra: { screenshot?: boolean } = {}) =>
  Array.from({ length: n }, (_, i) => ({ at: new Date(date.getTime() + i * 60_000), ...extra }));

/** Six from 1 March over three years; two from 3 March (too few); three from 5 March and a screenshot; five from 8 March last year. */
const PHOTOS = [
  ...many(2, at(2019, 3, 1)),
  ...many(2, at(2021, 3, 1)),
  ...many(2, at(2023, 3, 1)),
  ...many(2, at(2020, 3, 3)),
  ...many(3, at(2018, 3, 5)),
  ...many(1, at(2018, 3, 5, 18), { screenshot: true }),
  ...many(5, at(2026, 3, 8)),
  // This year's own 1 March is not "another year".
  ...many(4, at(2027, 3, 1, 7)),
];

/** The query cache as the app holds it: the member's own posts and their preferences, when read. */
function queries(entries: [unknown[], unknown][] = []): QueryClient {
  const map = new Map(entries.map(([k, v]) => [JSON.stringify(k), v]));
  return {
    getQueryData: (key: unknown[]) => map.get(JSON.stringify(key)),
    fetchQuery: async ({ queryKey, queryFn }: { queryKey: unknown[]; queryFn: () => Promise<unknown> }) => {
      const key = JSON.stringify(queryKey);
      if (!map.has(key)) map.set(key, await queryFn());
      return map.get(key);
    },
  } as unknown as QueryClient;
}

const MORNING = at(2027, 3, 1, 8);
const ids = () => h.scheduled.map((s) => s.identifier).sort();

beforeEach(() => {
  h.platform.OS = "ios";
  h.demo = false;
  h.disk.clear();
  h.permission = "granted";
  h.access = "all";
  h.source = library(PHOTOS);
  h.scheduled = [];
  h.prefsRead = 0;
  h.posts = [];
  h.postsRead = 0;
  h.postsFail = false;
  h.canPoint = false;
  h.points.clear();
  h.pointsRead = [];
  h.locale = "en_US";
  h.zone = "Europe/London";
  writeDaySwitch("u1", true);
});

describe("what a notice says", () => {
  it("says how many, and the years, and nothing else", () => {
    expect(dayNoticeBody(14, [2016, 2019, 2023])).toBe("14 photographs from this day in 2016, 2019 and 2023.");
    expect(dayNoticeBody(5, [2019])).toBe("5 photographs from this day in 2019.");
    expect(dayNoticeBody(4, [2023, 2019])).toBe("4 photographs from this day in 2019 and 2023.");
  });
});

describe("the switch", () => {
  it("is on for everyone until they turn it off, and kept for each member", () => {
    h.disk.clear();
    expect(readDaySwitch("u1")).toBe(true);
    expect(readDaySwitch("u2")).toBe(true);
    // No member, no notices.
    expect(readDaySwitch("")).toBe(false);
    // Reading it writes nothing: a member who never chose is never written down as having chosen.
    expect(h.disk.has("day-notices-on.json")).toBe(false);
    writeDaySwitch("u1", false);
    expect(readDaySwitch("u1")).toBe(false);
    expect(readDaySwitch("u2")).toBe(true);
    writeDaySwitch("u2", true);
    writeDaySwitch("u1", true);
    expect(readDaySwitch("u1")).toBe(true);
    writeDaySwitch("u1", false);
    expect(h.disk.get("day-notices-on.json")).toEqual({ u1: { v: 1, on: false }, u2: { v: 1, on: true } });
  });

  it("keeps the answer a member gave before it was on by default: on stays on, off stays off", () => {
    // A file from build 78: one member turned it on, another on and then off again.
    h.disk.set("day-notices-on.json", { u1: { v: 1, on: true }, u2: { v: 1, on: false } });
    expect(readDaySwitch("u1")).toBe(true);
    expect(readDaySwitch("u2")).toBe(false);
    expect(readDaySwitch("u3")).toBe(true);
  });

  it("reads an answer it cannot make out, or a file that is not one, as no answer: on", () => {
    h.disk.set("day-notices-on.json", { u1: { v: 2, on: false }, u2: { on: false }, u3: "off", u4: null });
    for (const id of ["u1", "u2", "u3", "u4"]) expect(readDaySwitch(id), id).toBe(true);
    h.disk.set("day-notices-on.json", ["not", "answers"]);
    expect(readDaySwitch("u1")).toBe(true);
  });

  it("schedules a member who never chose, and nothing for one who turned it off", async () => {
    h.disk.clear();
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(ids()).toEqual(["vintage.day.2027-03-01", "vintage.day.2027-03-05", "vintage.day.2027-03-08"]);
    writeDaySwitch("u1", false);
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(ids()).toEqual([]);
  });
});

describe("the days counted", () => {
  it("are today while it is before ten, and the days to today + 13, each at ten", () => {
    const morning = days.noticeDays(MORNING);
    expect(morning).toHaveLength(14);
    expect(morning[0]).toEqual(at(2027, 3, 1, 10));
    expect(morning[13]).toEqual(at(2027, 3, 14, 10));
    const later = days.noticeDays(at(2027, 3, 1, 10));
    expect(later).toHaveLength(13);
    expect(later[0]).toEqual(at(2027, 3, 2, 10));
    expect(later[12]).toEqual(at(2027, 3, 14, 10));
  });

  it("are counted from the library's counts alone, screenshots left out, no photograph read", async () => {
    const lib = library(PHOTOS);
    expect(await dayCount(lib, 2, 1, [2018, 2019, 2020, 2021, 2022, 2023, 2026])).toEqual({ total: 6, years: [2019, 2021, 2023], counts: [2, 2, 2] });
    expect(await dayCount(lib, 2, 5, [2018, 2019])).toEqual({ total: 3, years: [2018], counts: [3] });
    expect(await dayCount(lib, 2, 4, [2018, 2019])).toEqual({ total: 0, years: [], counts: [] });
    expect(lib.pages).toBe(0);
  });
});

describe("the notices wanted", () => {
  it("are the days with at least three photographs in the years before, at ten, opening the room on the day", async () => {
    const lib = h.source as ReturnType<typeof library>;
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(ids()).toEqual(["vintage.day.2027-03-01", "vintage.day.2027-03-05", "vintage.day.2027-03-08"]);
    const first = h.scheduled.find((s) => s.identifier === "vintage.day.2027-03-01")!;
    expect(first.content).toEqual({
      title: "On this day",
      body: "6 photographs from this day in 2019, 2021 and 2023.",
      // With the zone it was set in, and the moment: one set in another is set again (below).
      data: { kind: "day", route: "/darkroom?mode=on-this-day", zone: "Europe/London", at: at(2027, 3, 1, 10).getTime() },
      sound: false,
    });
    expect(first.trigger).toEqual({ type: "date", date: at(2027, 3, 1, 10) });
    expect(h.scheduled.find((s) => s.identifier === "vintage.day.2027-03-08")!.content.body).toBe("5 photographs from this day in 2026.");
    // Counted, never read.
    expect(lib.pages).toBe(0);
  });

  it("leaves out today once it is ten", async () => {
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: at(2027, 3, 1, 10) });
    expect(ids()).toEqual(["vintage.day.2027-03-05", "vintage.day.2027-03-08"]);
  });

  it("counts a day once: a later run counts only the new day, and lets go of the days gone by", async () => {
    const first = h.source as ReturnType<typeof library>;
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    const cached = () => (h.disk.get("day-notices.json") as Record<string, Record<string, unknown>>).u1;
    expect(Object.keys(cached())).toHaveLength(14);
    // With the place looked for: none, on a phone that cannot read a photograph's point and with no posts.
    expect(cached()["2027-03-01"]).toEqual({ total: 6, years: [2019, 2021, 2023], counts: [2, 2, 2], place: null });
    // The next morning: fourteen days again, thirteen of them counted already.
    const next = library(PHOTOS);
    h.source = next;
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: at(2027, 3, 2, 8) });
    expect(Object.keys(cached()).sort()).toEqual(Array.from({ length: 14 }, (_, i) => `2027-03-${String(i + 2).padStart(2, "0")}`));
    expect(next.counts).toBeGreaterThan(0);
    expect(next.counts * 3).toBeLessThan(first.counts);
    // With nothing new to count, nothing is asked of the library at all.
    const idle = library(PHOTOS);
    h.source = idle;
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: at(2027, 3, 2, 9) });
    expect(idle.counts).toBe(0);
    expect(ids()).toEqual(["vintage.day.2027-03-05", "vintage.day.2027-03-08"]);
  });

  it("leaves a day to the server's own memory, when the member hears memories", async () => {
    // One of their posts was taken on 5 March 2021 (UTC): the server's 15:00 memory comes that day.
    const posts = [{ id: "p1", taken_at: "2021-03-05T12:00:00+00:00" }, { id: "p2", taken_at: null }];
    await days.refreshDayNotices("u1", true, queries([[["user-posts", "u1"], posts]]), { force: true, now: MORNING });
    expect(ids()).toEqual(["vintage.day.2027-03-01", "vintage.day.2027-03-08"]);
    // Read from the server only for a day one of their posts was taken on, and only once.
    expect(h.prefsRead).toBe(1);
    // With memories off, the day is this phone's to remind them of.
    await days.refreshDayNotices(
      "u1",
      true,
      queries([
        [["user-posts", "u1"], posts],
        [["notification-prefs", "u1"], { memories: false }],
      ]),
      { force: true, now: MORNING },
    );
    expect(ids()).toEqual(["vintage.day.2027-03-01", "vintage.day.2027-03-05", "vintage.day.2027-03-08"]);
    expect(h.prefsRead).toBe(1);
    // Their posts were at hand: none read from the server.
    expect(h.postsRead).toBe(0);
  });

  it("reads their own posts once when the cache holds none (a cold launch), and still leaves the server's day to it", async () => {
    h.posts = [{ id: "p1", taken_at: "2021-03-05T12:00:00+00:00" }];
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(ids()).toEqual(["vintage.day.2027-03-01", "vintage.day.2027-03-08"]);
    expect(h.postsRead).toBe(1);
    expect(h.prefsRead).toBe(1);
    // A member who does not hear memories: their posts are never read for
    // the server's memory, only for the place of a day not yet looked for
    // (5 March, the server's until now), once.
    const memoriesOff = () => queries([[["notification-prefs", "u1"], { memories: false }]]);
    await days.refreshDayNotices("u1", true, memoriesOff(), { force: true, now: MORNING });
    expect(ids()).toEqual(["vintage.day.2027-03-01", "vintage.day.2027-03-05", "vintage.day.2027-03-08"]);
    expect(h.postsRead).toBe(2);
    // With every day's place looked for, no read at all.
    await days.refreshDayNotices("u1", true, memoriesOff(), { force: true, now: MORNING });
    expect(h.postsRead).toBe(2);
  });

  it("schedules nothing when their posts cannot be read, and tries again on the next return the same day", async () => {
    writeDaySwitch("u3", true);
    h.posts = [{ taken_at: "2021-03-05T12:00:00+00:00" }];
    h.postsFail = true;
    await days.refreshDayNotices("u3", true, queries(), { now: MORNING });
    expect(ids()).toEqual([]);
    h.postsFail = false;
    await days.refreshDayNotices("u3", true, queries(), { now: at(2027, 3, 1, 9) });
    expect(ids()).toEqual(["vintage.day.2027-03-01", "vintage.day.2027-03-08"]);
  });

  it("does not leave a day to the server for a photograph taken this year", () => {
    const posts = [{ taken_at: "2027-03-05T09:00:00+00:00" }];
    expect(days.serverRemembers(at(2027, 3, 5, 10), posts)).toBe(false);
    expect(days.serverRemembers(at(2028, 3, 5, 10), posts)).toBe(true);
  });

  it("leaves the server the day its 15:00 UTC memory arrives on the phone's clock, the next day from UTC+9 eastwards", () => {
    const tz = process.env.TZ;
    const posts = [{ taken_at: "2021-03-05T12:00:00+00:00" }];
    const remembers = (zone: string, d: number) => {
      process.env.TZ = zone;
      return days.serverRemembers(at(2027, 3, d, 10), posts);
    };
    try {
      // 15:00 UTC on 5 March is midnight going into 6 March in Tokyo, 04:00 on 6 March in Auckland.
      expect([remembers("Asia/Tokyo", 5), remembers("Asia/Tokyo", 6)]).toEqual([false, true]);
      expect([remembers("Pacific/Auckland", 5), remembers("Pacific/Auckland", 6)]).toEqual([false, true]);
      // West of that, the same day: 20:30 in Kolkata, 07:00 in Los Angeles.
      expect([remembers("Asia/Kolkata", 5), remembers("Asia/Kolkata", 6)]).toEqual([true, false]);
      expect([remembers("America/Los_Angeles", 5), remembers("America/Los_Angeles", 6)]).toEqual([true, false]);
      // An earlier year, by the year of the UTC date the server sends on.
      process.env.TZ = "Asia/Tokyo";
      expect(days.serverRemembers(at(2021, 3, 6, 10), posts)).toBe(false);
      expect(days.serverRemembers(at(2022, 3, 6, 10), posts)).toBe(true);
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
  });

  it("never takes a count made for the same day of an earlier year, nor one kept by month and day alone", async () => {
    // Counted a year ago, before 2026's photographs; and one kept as the counts once were.
    h.disk.set("day-notices.json", {
      u1: { "2026-03-08": { total: 0, years: [] }, "03-05": { total: 0, years: [] }, "2027-03-02": { total: 0, years: [] } },
    });
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(ids()).toEqual(["vintage.day.2027-03-01", "vintage.day.2027-03-05", "vintage.day.2027-03-08"]);
    expect(h.scheduled.find((s) => s.identifier === "vintage.day.2027-03-08")!.content.body).toBe("5 photographs from this day in 2026.");
    const cached = Object.keys((h.disk.get("day-notices.json") as Record<string, Record<string, unknown>>).u1).sort();
    expect(cached).toEqual(Array.from({ length: 14 }, (_, i) => `2027-03-${String(i + 1).padStart(2, "0")}`));
    expect(days.parseTallies({ "03-01": { total: 1, years: [2020] }, "2027-03-01": { total: 1, years: [2020] } })).toEqual({
      "2027-03-01": { total: 1, years: [2020] },
    });
  });
});

describe("naming where the member was", () => {
  const TOKYO = { lat: 35.68, lng: 139.76 };
  const KYOTO = { lat: 35.01, lng: 135.77 };
  const NEW_YORK = { lat: 40.73, lng: -73.99 };
  /** These photographs were taken here, as Photos records it. */
  const placed = (photos: { at: Date }[], point: { lat: number; lng: number }) => {
    for (const p of photos) h.points.set(idOf(p.at), point);
    return photos;
  };
  const body = (id: string) => h.scheduled.find((s) => s.identifier === id)?.content.body;
  const kept = (day: string) => (h.disk.get("day-notices.json") as Record<string, Record<string, Record<string, unknown>>>).u1[day];

  /** 1 March: five in 2018 with no place, three in Japan in 2019, two in New York in 2023. */
  function marchFirst() {
    const none = many(5, at(2018, 3, 1));
    const japan = placed(many(3, at(2019, 3, 1)), TOKYO);
    const home = placed(many(2, at(2023, 3, 1)), NEW_YORK);
    h.source = library([...none, ...japan, ...home]);
    h.canPoint = true;
  }

  it("names the country of the most photographed year that has one, worked out on the phone, with the count", async () => {
    marchFirst();
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(body("vintage.day.2027-03-01")).toBe("8 years ago today, you were in Japan. 10 photographs from this day.");
    // Kept with the day's counts, so the next run reads nothing again.
    expect(kept("2027-03-01")).toEqual({ total: 10, years: [2018, 2019, 2023], counts: [5, 3, 2], place: { year: 2019, name: "Japan" } });
    const read = h.pointsRead.length;
    const lib = library([]);
    h.source = lib;
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: at(2027, 3, 1, 9) });
    expect(body("vintage.day.2027-03-01")).toBe("8 years ago today, you were in Japan. 10 photographs from this day.");
    expect(h.pointsRead.length).toBe(read);
    expect(lib.pages).toBe(0);
  });

  it("never names where the member usually is: the count and the years, as before", async () => {
    // Every photograph of the day in New York, on a phone set to the United States.
    h.source = library([...placed(many(3, at(2019, 3, 1)), NEW_YORK), ...placed(many(2, at(2023, 3, 1)), NEW_YORK)]);
    h.canPoint = true;
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(body("vintage.day.2027-03-01")).toBe("5 photographs from this day in 2019 and 2023.");
    expect(kept("2027-03-01").place).toBeNull();
    // Japan, to a phone set to Japan, is home too.
    h.locale = "ja_JP";
    h.disk.delete("day-notices.json");
    marchFirst();
    h.points.clear();
    placed(many(3, at(2019, 3, 1)), TOKYO);
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(body("vintage.day.2027-03-01")).toBe("10 photographs from this day in 2018, 2019 and 2023.");
  });

  it("knows home from the library when the phone's region says otherwise: an American living in Japan", async () => {
    // Two photographs every two months of the last four years, all in Japan.
    const life = Array.from({ length: 24 }, (_, i) => many(2, new Date(2023, 3 + 2 * i, 10, 12))).flat();
    placed(life, TOKYO);
    const day = placed(many(3, at(2019, 3, 1)), KYOTO);
    h.source = library([...life, ...day]);
    h.canPoint = true;
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(body("vintage.day.2027-03-01")).toBe("3 photographs from this day in 2019.");
    // The same day on a phone whose library is mostly elsewhere: named.
    h.disk.delete("day-notices.json");
    placed(life, NEW_YORK);
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(body("vintage.day.2027-03-01")).toBe("8 years ago today, you were in Japan. 3 photographs from this day.");
  });

  it("says the count and the years when no photograph of the day records a place", async () => {
    h.source = library(many(4, at(2020, 3, 1)));
    h.canPoint = true;
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(body("vintage.day.2027-03-01")).toBe("4 photographs from this day in 2020.");
    expect(kept("2027-03-01").place).toBeNull();
  });

  it("names the place the member chose for their own post of that day first, in their words", async () => {
    marchFirst();
    // Taken on 1 March 2018 (the most photographed year), posted as Kyoto; they do not hear memories, so the day is this phone's.
    const posts = [{ id: "p1", taken_at: new Date(2018, 2, 1, 15).toISOString(), location: "Kyoto", lat: KYOTO.lat, lng: KYOTO.lng }];
    await days.refreshDayNotices(
      "u1",
      true,
      queries([
        [["user-posts", "u1"], posts],
        [["notification-prefs", "u1"], { memories: false }],
      ]),
      { force: true, now: MORNING },
    );
    expect(body("vintage.day.2027-03-01")).toBe("9 years ago today, you were in Kyoto. 10 photographs from this day.");
    // Found in their own words: no photograph's point was read for it.
    expect(h.pointsRead).toEqual([]);
  });

  it("reads their own posts for it on a cold launch, when they do not hear memories, once a run", async () => {
    marchFirst();
    h.posts = [{ id: "p1", taken_at: new Date(2018, 2, 1, 15).toISOString(), location: "Kyoto", lat: KYOTO.lat, lng: KYOTO.lng }];
    await days.refreshDayNotices("u1", true, queries([[["notification-prefs", "u1"], { memories: false }]]), { force: true, now: MORNING });
    expect(body("vintage.day.2027-03-01")).toBe("9 years ago today, you were in Kyoto. 10 photographs from this day.");
    expect(h.postsRead).toBe(1);
    expect(h.pointsRead).toEqual([]);
  });

  it("names the library's country when their posts cannot be read, but keeps no 'none' made without them", async () => {
    const none = many(5, at(2018, 3, 1));
    const japan = placed(many(3, at(2019, 3, 1)), TOKYO);
    // Five from 8 March last year, with no place recorded.
    h.source = library([...none, ...japan, ...many(5, at(2026, 3, 8))]);
    h.canPoint = true;
    h.postsFail = true;
    const memoriesOff = () => queries([[["notification-prefs", "u1"], { memories: false }]]);
    await days.refreshDayNotices("u1", true, memoriesOff(), { force: true, now: MORNING });
    expect(body("vintage.day.2027-03-01")).toBe("8 years ago today, you were in Japan. 8 photographs from this day.");
    expect(kept("2027-03-01").place).toEqual({ year: 2019, name: "Japan" });
    expect(body("vintage.day.2027-03-08")).toBe("5 photographs from this day in 2026.");
    expect("place" in kept("2027-03-08")).toBe(false);
    // Asked once on the run, not once for each day.
    expect(h.postsRead).toBe(1);
    // The next run reads them: the place they chose for 8 March last year.
    h.postsFail = false;
    h.posts = [{ id: "p1", taken_at: new Date(2026, 2, 8, 15).toISOString(), location: "Lisbon", lat: 38.72, lng: -9.14 }];
    await days.refreshDayNotices("u1", true, memoriesOff(), { force: true, now: at(2027, 3, 1, 9) });
    expect(body("vintage.day.2027-03-08")).toBe("1 year ago today, you were in Lisbon. 5 photographs from this day.");
    expect(kept("2027-03-08").place).toEqual({ year: 2026, name: "Lisbon" });
    expect(h.postsRead).toBe(2);
  });

  it("reads no photograph on a phone whose binary cannot read a photograph's point", async () => {
    marchFirst();
    h.canPoint = false;
    const lib = h.source as ReturnType<typeof library>;
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(body("vintage.day.2027-03-01")).toBe("10 photographs from this day in 2018, 2019 and 2023.");
    expect(lib.pages).toBe(0);
    expect(h.pointsRead).toEqual([]);
  });

  it("still reminds the member when the place cannot be looked for, and looks again on the next run", async () => {
    marchFirst();
    const lib = h.source as ReturnType<typeof library>;
    const page = lib.page;
    lib.page = async () => {
      throw new Error("Photos is busy");
    };
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(body("vintage.day.2027-03-01")).toBe("10 photographs from this day in 2018, 2019 and 2023.");
    expect("place" in kept("2027-03-01")).toBe(false);
    lib.page = page;
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: at(2027, 3, 1, 9) });
    expect(body("vintage.day.2027-03-01")).toBe("8 years ago today, you were in Japan. 10 photographs from this day.");
  });

  it("reads only a few photographs of a day: at most three years, six from each", async () => {
    // A heavy day in six years, none with a place.
    const photos = [2015, 2016, 2017, 2018, 2019, 2020].flatMap((y) => many(40, at(y, 3, 1, 8)));
    const lib = library(photos);
    h.source = lib;
    h.canPoint = true;
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(body("vintage.day.2027-03-01")).toBe("240 photographs from this day in 2015, 2016, 2017, 2018, 2019 and 2020.");
    expect(h.pointsRead.length).toBeLessThanOrEqual(3 * 6);
    expect(lib.pages).toBeLessThanOrEqual(3 * 2);
  });
});

describe("what keeps it from scheduling anything", () => {
  const stale: Scheduled = { identifier: "vintage.day.2027-03-01", content: { body: "old" }, trigger: null };
  const theirs: Scheduled = { identifier: "reminder.other", content: { body: "keep" }, trigger: null };

  const conditions: [string, () => void][] = [
    ["the switch off", () => writeDaySwitch("u1", false)],
    ["a chosen few photographs shared", () => void (h.access = "limited")],
    ["no access to the library", () => void (h.access = "none")],
    ["notifications not allowed", () => void (h.permission = "denied")],
    ["notifications never asked about", () => void (h.permission = "undetermined")],
    ["the demo", () => void (h.demo = true)],
    ["not an iPhone", () => void (h.platform.OS = "web")],
  ];

  for (const [name, set] of conditions) {
    it(`${name}: nothing scheduled, and what was is taken back`, async () => {
      h.scheduled = [stale, theirs];
      set();
      await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
      // On the web there is nothing to take back from.
      expect(ids()).toEqual(name === "not an iPhone" ? ["reminder.other", "vintage.day.2027-03-01"] : ["reminder.other"]);
    });
  }

  it("a member not let in: the same", async () => {
    h.scheduled = [stale, theirs];
    await days.refreshDayNotices("u1", false, queries(), { force: true, now: MORNING });
    expect(ids()).toEqual(["reminder.other"]);
  });

  it("nothing at all while it is not yet known whether the member is let in", async () => {
    h.scheduled = [stale, theirs];
    await days.refreshDayNotices("u1", null, queries(), { force: true, now: MORNING });
    expect(ids()).toEqual(["reminder.other", "vintage.day.2027-03-01"]);
  });
});

describe("keeping the phone's notices in step", () => {
  it("touches only vintage.day., takes back the unwanted, keeps the same, replaces the changed, adds the missing", async () => {
    const keep: Scheduled = {
      identifier: "vintage.day.2027-03-01",
      content: {
        body: "6 photographs from this day in 2019, 2021 and 2023.",
        data: { kind: "day", route: "/darkroom?mode=on-this-day", zone: "Europe/London", at: at(2027, 3, 1, 10).getTime() },
      },
      trigger: { type: "date", date: at(2027, 3, 1, 10) },
    };
    h.scheduled = [
      { identifier: "vintage.day.2027-02-20", content: { body: "gone" }, trigger: null },
      keep,
      { identifier: "vintage.day.2027-03-08", content: { body: "4 photographs from this day in 2026." }, trigger: null },
      { identifier: "another.app.notice", content: { body: "theirs" }, trigger: null },
      { identifier: "vintage.daylight", content: { body: "not ours either" }, trigger: null },
    ];
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    expect(ids()).toEqual(["another.app.notice", "vintage.day.2027-03-01", "vintage.day.2027-03-05", "vintage.day.2027-03-08", "vintage.daylight"]);
    // The one that said the same was left as it was, not scheduled again.
    expect(h.scheduled.find((s) => s.identifier === "vintage.day.2027-03-01")).toBe(keep);
    expect(h.scheduled.find((s) => s.identifier === "vintage.day.2027-03-08")!.content.body).toBe("5 photographs from this day in 2026.");
  });

  it("sets one again after the phone has changed time zone: a date trigger is a moment, so it would come at ten back home", async () => {
    // Set in Los Angeles for ten there; the phone is now in Tokyo, where the same day's ten is another moment.
    const there = new Date(Date.UTC(2027, 2, 5, 18));
    const here = new Date(Date.UTC(2027, 2, 5, 1));
    const body = "3 photographs from this day in 2018.";
    const route = "/darkroom?mode=on-this-day";
    h.scheduled = [
      { identifier: "vintage.day.2027-03-05", content: { body, data: { kind: "day", route, zone: "America/Los_Angeles", at: there.getTime() } }, trigger: { type: "date", date: there } },
      // Set by build 78, with no zone kept: set again once.
      { identifier: "vintage.day.2027-03-08", content: { body: "5 photographs from this day in 2026." }, trigger: { type: "date", date: at(2027, 3, 8, 10) } },
    ];
    h.zone = "Asia/Tokyo";
    await days.reconcileDayNotices([
      { id: "vintage.day.2027-03-05", at: here, body },
      { id: "vintage.day.2027-03-08", at: at(2027, 3, 8, 10), body: "5 photographs from this day in 2026." },
    ]);
    const moved = h.scheduled.find((s) => s.identifier === "vintage.day.2027-03-05")!;
    expect(moved.trigger).toEqual({ type: "date", date: here });
    expect(moved.content.data).toEqual({ kind: "day", route, zone: "Asia/Tokyo", at: here.getTime() });
    expect(h.scheduled.find((s) => s.identifier === "vintage.day.2027-03-08")!.content.data!.zone).toBe("Asia/Tokyo");
    // In the same zone, for the same moment: left as it is.
    const before = h.scheduled.map((s) => s);
    await days.reconcileDayNotices([
      { id: "vintage.day.2027-03-05", at: here, body },
      { id: "vintage.day.2027-03-08", at: at(2027, 3, 8, 10), body: "5 photographs from this day in 2026." },
    ]);
    for (const [i, s] of h.scheduled.entries()) expect(s).toBe(before[i]);
  });

  it("runs again the same day in a new time zone, so a phone that has flown has its notices set where it is", async () => {
    h.source = library(PHOTOS);
    await days.refreshDayNotices("u3", true, queries(), { now: MORNING });
    expect(ids()).toHaveLength(3);
    const first = h.scheduled.map((s) => s);
    // The same zone, later the same day: the day's run is done.
    await days.refreshDayNotices("u3", true, queries(), { now: at(2027, 3, 1, 9) });
    for (const [i, s] of h.scheduled.entries()) expect(s).toBe(first[i]);
    // Landed in Tokyo: the next return runs again, and every notice is set again there.
    h.zone = "Asia/Tokyo";
    await days.refreshDayNotices("u3", true, queries(), { now: at(2027, 3, 1, 9) });
    expect(ids()).toHaveLength(3);
    for (const s of h.scheduled) expect(s.content.data!.zone).toBe("Asia/Tokyo");
  });

  it("schedules the rest when the phone will not take one", async () => {
    const wanted = [1, 2, 3].map((d) => ({ id: `vintage.day.2027-03-0${d}`, at: at(2027, 3, d, 10), body: "3 photographs from this day in 2020." }));
    const Notifications = await import("expo-notifications");
    const real = Notifications.scheduleNotificationAsync;
    const refuse = vi.spyOn(Notifications, "scheduleNotificationAsync").mockImplementation(async (request) => {
      if (request.identifier === "vintage.day.2027-03-01") throw new Error("Trigger date is in the past");
      return real(request);
    });
    try {
      await days.reconcileDayNotices(wanted);
    } finally {
      refuse.mockRestore();
    }
    expect(ids()).toEqual(["vintage.day.2027-03-02", "vintage.day.2027-03-03"]);
  });

  it("never schedules more than fourteen", async () => {
    await days.reconcileDayNotices(
      Array.from({ length: 20 }, (_, i) => ({ id: `vintage.day.x${i}`, at: at(2027, 3, 1 + i, 10), body: "3 photographs from this day in 2020." })),
    );
    expect(h.scheduled).toHaveLength(14);
  });

  it("runs once a local day for each way things stand, unless the switch has just changed", async () => {
    const lib = library(PHOTOS);
    h.source = lib;
    writeDaySwitch("u2", false);
    await days.refreshDayNotices("u2", true, queries(), { now: MORNING });
    expect(ids()).toEqual([]);
    writeDaySwitch("u2", true);
    await days.refreshDayNotices("u2", true, queries(), { now: MORNING });
    expect(ids()).toHaveLength(3);
    const counted = lib.counts;
    h.scheduled = [];
    await days.refreshDayNotices("u2", true, queries(), { now: at(2027, 3, 1, 9) });
    expect(ids()).toEqual([]);
    expect(lib.counts).toBe(counted);
    await days.refreshDayNotices("u2", true, queries(), { now: at(2027, 3, 1, 9), force: true });
    expect(ids()).toHaveLength(3);
  });
});

describe("taking them back", () => {
  it("on sign-out, ours alone, whatever else the phone has", async () => {
    h.scheduled = [
      { identifier: "vintage.day.2027-03-01", content: {}, trigger: null },
      { identifier: "vintage.day.2027-03-05", content: {}, trigger: null },
      { identifier: "another.app.notice", content: {}, trigger: null },
    ];
    await kept.pushAfterSignedOut();
    expect(ids()).toEqual(["another.app.notice"]);
    expect(kept.DAY_NOTICE_PREFIX).toBe("vintage.day.");
    const src = code("src/utils/pushKept.ts");
    const after = src.slice(src.indexOf("export async function pushAfterSignedOut"));
    // Then the reminders to post (tests/post-reminders.test.ts), before anything of the token.
    expect(after).toMatch(/\{\s*signedOutTimes \+= 1;\s*await cancelDayNotices\(\);\s*forgetDayCounts\(\);\s*await cancelPostReminders\(\);\s*currentToken = null;\s*if \(keptToken\(\) == null\) return;/);
  });

  it("on a sign-out while the library is still being counted: nothing scheduled for the member who left", async () => {
    const { lib, open, asked } = held(PHOTOS);
    h.source = lib;
    const run = days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    await vi.waitFor(() => expect(asked()).toBeGreaterThan(0));
    await kept.pushAfterSignedOut();
    open();
    await run;
    expect(ids()).toEqual([]);
  });

  it("on a sign-out that comes while they are being scheduled: what was scheduled is taken back", async () => {
    const Notifications = await import("expo-notifications");
    const real = Notifications.scheduleNotificationAsync;
    let signedOut: Promise<void> | null = null;
    const meanwhile = vi.spyOn(Notifications, "scheduleNotificationAsync").mockImplementation(async (request) => {
      signedOut ??= kept.pushAfterSignedOut();
      return real(request);
    });
    try {
      await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
      await signedOut;
    } finally {
      meanwhile.mockRestore();
    }
    expect(signedOut).not.toBeNull();
    expect(ids()).toEqual([]);
  });

  it("and scheduled again when the member signs in again the same day", async () => {
    writeDaySwitch("u4", true);
    await days.refreshDayNotices("u4", true, queries(), { now: MORNING });
    expect(ids()).toHaveLength(3);
    await kept.pushAfterSignedOut();
    expect(ids()).toEqual([]);
    // The tabs again, after signing in: not forced.
    await days.refreshDayNotices("u4", true, queries(), { now: at(2027, 3, 1, 9) });
    expect(ids()).toHaveLength(3);
  });

  it("and when they sign in again before the run under way at the sign-out has finished", async () => {
    writeDaySwitch("u5", true);
    const { lib, open, asked } = held(PHOTOS);
    h.source = lib;
    const first = days.refreshDayNotices("u5", true, queries(), { now: MORNING });
    await vi.waitFor(() => expect(asked()).toBeGreaterThan(0));
    await kept.pushAfterSignedOut();
    const again = days.refreshDayNotices("u5", true, queries(), { now: MORNING });
    expect(again).not.toBe(first);
    open();
    await again;
    expect(ids()).toHaveLength(3);
  });

  it("on sign-out, the counts with them: every member's, and the file", async () => {
    writeDaySwitch("u2", true);
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    await days.refreshDayNotices("u2", true, queries(), { force: true, now: MORNING });
    expect(Object.keys(h.disk.get("day-notices.json") as Record<string, unknown>).sort()).toEqual(["u1", "u2"]);
    await kept.pushAfterSignedOut();
    expect(h.disk.has("day-notices.json")).toBe(false);
  });

  it("when the switch is turned off, that member's counts alone, the file going with the last of them", async () => {
    writeDaySwitch("u2", true);
    await days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    await days.refreshDayNotices("u2", true, queries(), { force: true, now: MORNING });
    const theirs = (h.disk.get("day-notices.json") as Record<string, unknown>).u2;
    expect(Object.keys(theirs as Record<string, unknown>)).toHaveLength(14);
    // What Settings does when it is turned off (pinned below).
    writeDaySwitch("u1", false);
    counts.forgetDayCounts("u1");
    await kept.cancelDayNotices();
    expect(h.disk.get("day-notices.json")).toEqual({ u2: theirs });
    // Nothing of theirs left: nothing else touched.
    counts.forgetDayCounts("u1");
    expect(h.disk.get("day-notices.json")).toEqual({ u2: theirs });
    counts.forgetDayCounts("u2");
    expect(h.disk.has("day-notices.json")).toBe(false);
  });

  it("and a file that cannot be read as counts goes too", () => {
    h.disk.set("day-notices.json", ["not", "counts"]);
    counts.forgetDayCounts("u1");
    expect(h.disk.has("day-notices.json")).toBe(false);
  });

  it("on a sign-out while the library is still being counted: no count kept for the member who left", async () => {
    const { lib, open, asked } = held(PHOTOS);
    h.source = lib;
    const run = days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    await vi.waitFor(() => expect(asked()).toBeGreaterThan(0));
    await kept.pushAfterSignedOut();
    open();
    await run;
    expect(ids()).toEqual([]);
    expect(h.disk.has("day-notices.json")).toBe(false);
  });

  it("on the switch turned off while the library is still being counted: no count kept for that member", async () => {
    writeDaySwitch("u2", true);
    await days.refreshDayNotices("u2", true, queries(), { force: true, now: MORNING });
    const { lib, open, asked } = held(PHOTOS);
    h.source = lib;
    const run = days.refreshDayNotices("u1", true, queries(), { force: true, now: MORNING });
    await vi.waitFor(() => expect(asked()).toBeGreaterThan(0));
    writeDaySwitch("u1", false);
    counts.forgetDayCounts("u1");
    await kept.cancelDayNotices();
    open();
    await run;
    expect(ids()).toEqual([]);
    expect(Object.keys(h.disk.get("day-notices.json") as Record<string, unknown>)).toEqual(["u2"]);
  });

  it("when Settings' switch is turned off", () => {
    const settings = code("app/settings.tsx");
    expect(settings).toMatch(
      /if \(!on\) \{\s*setDayOn\(false\);\s*writeDaySwitch\(userId, false\);\s*forgetDayCounts\(userId\);\s*await cancelDayNotices\(\);\s*return;\s*\}/,
    );
  });

  it("never throws, and leaves the web alone", async () => {
    h.platform.OS = "web";
    h.scheduled = [{ identifier: "vintage.day.2027-03-01", content: {}, trigger: null }];
    await expect(kept.cancelDayNotices()).resolves.toBeUndefined();
    expect(ids()).toEqual(["vintage.day.2027-03-01"]);
  });
});

// ---------------------------------------------------------------------------
// In the source
// ---------------------------------------------------------------------------

const root = path.resolve(import.meta.dirname, "..");
function code(file: string): string {
  return readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("in the source", () => {
  it("sends nothing anywhere from src/memories, and asks for nothing", () => {
    const dir = path.join(root, "src/memories");
    const files = readdirSync(dir).filter((f) => statSync(path.join(dir, f)).isFile() && /\.tsx?$/.test(f));
    expect(files.sort()).toEqual([
      "countries.ts",
      "countryShapes.ts",
      "dayCounts.ts",
      "dayNoticeWords.ts",
      "dayNotices.ts",
      "dayPlace.ts",
      "daySwitch.ts",
      "postReminderSwitch.ts",
      "postReminderWords.ts",
      "postReminders.ts",
    ]);
    for (const f of files) {
      const src = code(`src/memories/${f}`);
      expect(src, f).not.toMatch(/\bfetch\(/);
      expect(src, f).not.toMatch(/supabase/i);
      expect(src, f).not.toMatch(/requestPermissionsAsync|requestAccess|askForNotices|presentPermissionsPickerAsync|chooseMorePhotos/);
      expect(src, f).not.toMatch(/exif|getAssetInfoAsync|console\./i);
      // No map service, no geocoder: a place is never asked of anyone.
      expect(src, f).not.toMatch(/expo-location|reverseGeocode|geocode|nearbyPlaces|searchPlaces|\.nearby\(|\.search\(|rememberPlace/i);
    }
    // A place is read from the member's own posts alone (the words they chose), never from a library photograph's metadata.
    for (const f of files.filter((name) => name !== "dayPlace.ts")) expect(code(`src/memories/${f}`), f).not.toMatch(/\.location\b/);
    expect(code("src/memories/dayPlace.ts").match(/[\w.]+\.location\b/g)).toEqual(["post.location", "post.location", "post.location"]);
    // And a library photograph's point only through the module's photoPoint, by its identifier.
    expect(code("src/memories/dayNotices.ts")).toContain('import { canReadPhotoPoints, photoPointFor } from "@/api/places";');
    for (const f of files.filter((name) => name !== "dayNotices.ts")) expect(code(`src/memories/${f}`), f).not.toContain("@/api/places");
  });

  it("lives outside the room and the Post tab, which keep their own rules", () => {
    expect(readdirSync(path.join(root, "src/darkroom"))).not.toContain("dayNotices.ts");
    expect(readdirSync(path.join(root, "src/post"))).not.toContain("dayNotices.ts");
  });

  it("reads the library in the room's background line", () => {
    expect(code("src/memories/dayNotices.ts")).toMatch(/const source = inBackground\(lib\);/);
  });

  it("is kept with the tabs, beside the push registration, and asks nothing of the profile before it is read", () => {
    const layout = code("app/(tabs)/_layout.tsx");
    const body = layout.slice(layout.indexOf("export default function TabsLayout("), layout.indexOf("function TabHeader("));
    const day = body.indexOf('useDayNotices(session?.user?.id, profileLoaded ? profile?.status === "approved" : null);');
    expect(day).toBeGreaterThan(body.indexOf("usePushRegistration("));
    expect(day).toBeLessThan(body.indexOf("if (session === null) return"));
  });

  it("is offered in Settings after the notification preferences, on until turned off, with its own words", () => {
    const settings = code("app/settings.tsx");
    const row = settings.slice(settings.indexOf("{dayOffered ? ("));
    expect(settings.indexOf("{dayOffered ? (")).toBeGreaterThan(settings.indexOf('["memories", "On this day", "One of your own, from this day in another year."]'));
    expect(row).toContain("On this day from this iPhone");
    expect(row.replace(/\s+/g, " ")).toContain(
      "On the day, a reminder of photographs on this iPhone from that day in other years. Worked out on this iPhone; nothing about your library is sent.",
    );
    expect(row).toContain("Needs full access to your photo library.");
    expect(settings).toMatch(/const \[dayOn, setDayOn\] = useState\(\(\) => readDaySwitch\(userId\)\);/);
    // Turned on: notifications asked for first, from the member's own tap, and the switch stays off without them.
    expect(settings).toMatch(/if \(status === "undetermined" && before\.canAskAgain\) status = await askForNotices\(userId\);[\s\S]*?if \(status !== "granted"\) return;\s*setDayOn\(true\);/);
  });

  it("sends a member whose library was never asked for to the Memory Room, where its first page asks, and keeps Open Settings for the rest", () => {
    const settings = code("app/settings.tsx");
    const row = settings.slice(settings.indexOf("{dayOffered ? ("), settings.indexOf("<Switch", settings.indexOf("{dayOffered ? (")));
    // iPhone Settings has no Photos row for an app that never asked: Open Settings would lead nowhere.
    const unasked = row.slice(row.indexOf("libraryUnasked && darkroomAvailable() ? ("), row.indexOf(") : ("));
    expect(unasked).toContain("Open the Memory Room to allow access to your photographs.");
    expect(unasked).toMatch(/onPress=\{\(\) => router\.push\("\/darkroom"\)\}/);
    expect(unasked).not.toContain("openSettings");
    const turnedDown = row.slice(row.indexOf(") : ("));
    expect(turnedDown).toContain("Needs full access to your photo library.");
    expect(turnedDown).toMatch(/onPress=\{\(\) => void Linking\.openSettings\(\)\}/);
    // Read with the rest of what the phone says, on focus and on the switch, and never asked from here.
    const readPhone = settings.slice(settings.indexOf("const readPhone = useCallback("), settings.indexOf("useFocusEffect("));
    expect(readPhone).toMatch(/if \(!dayOffered \|\| !readDaySwitch\(userIdRef\.current\)\) return;[\s\S]*void libraryNeverAsked\(\)\.then\(setLibraryUnasked\);/);
    expect(settings).toMatch(/setLibrary\(access\);\s*setLibraryUnasked\(await libraryNeverAsked\(\)\);/);
    expect(settings).not.toMatch(/requestAccess|requestPermissionsAsync|libraryGranted\(true\)/);
  });

  it("makes every link under Notifications and On this day 44 points tall to the finger", () => {
    const settings = code("app/settings.tsx");
    const block = settings.slice(settings.indexOf('<Text style={styles.settingLabel}>Notifications</Text>'), settings.indexOf("<Text style={styles.settingLabel}>Appearance</Text>"));
    // Each opening tag, to the ">" on a line of its own that closes it.
    const pressables = block.match(/<Pressable\b[\s\S]*?\n\s*>\n/g) ?? [];
    expect(pressables.length).toBe(5);
    for (const p of pressables) expect(p).toContain("style={styles.linkHit}");
    expect(settings).toMatch(/linkHit: \{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" \}/);
    // The words themselves add no height of their own to the 44.
    expect(settings).toMatch(/phoneLink: \{ fontSize: 13, color: colors\.accent \},/);
  });
});
