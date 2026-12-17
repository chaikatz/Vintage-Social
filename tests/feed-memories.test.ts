import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, type InfiniteData } from "@tanstack/query-core";
import {
  FEED_MEMORIES_MAX,
  calendarDay,
  dayKey,
  dayStamp,
  isLeapYear,
  memoryDay,
  memoriesToPlace,
  memoryRows,
  memoryZone,
  placeMemories,
  yearsAgoOn,
  yearsAgoWords,
  type CalendarDay,
  type MemoryDay,
  type PlacedMemories,
} from "@/utils/feedMemories";
import { placeConfirmedPost } from "@/uploads/feedCache";
import { placeFreshFirstPage } from "@/media/newPosts";
import type { PostWithAuthor } from "@/types/db";

/**
 * One year ago today (build 79): the posts of a member's own feed that went
 * up on today's date in an earlier year, at the top of Home, each once,
 * with "One year ago today" over the photograph's top right corner
 * (src/utils/feedMemories.ts). Here: the words, the day (on the phone's
 * calendar, or UTC's for want of a zone), which posts are memories on it
 * (29 February among them), Home's rows (newest year first, six at most,
 * none twice, none from another day), where they stand in the feed (a post
 * that comes to the top after them goes above them), when they are put in
 * (a new day too, only where nothing under the reader moves), and, read
 * from the source, how Home draws them. The database's side is tests/feed-memories-0059.test.ts and
 * supabase/tests/39_feed_memories_0059.sql; the read and its fallback,
 * tests/feed-memories-api.test.ts; the cards, tests/feed-memories-cards.test.ts.
 */

const root = path.resolve(import.meta.dirname, "..");
/** The source without its comments, so prose that names what is not done is not taken as doing it. */
const code = (file: string) =>
  readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

const day = (year: number, month: number, d: number): CalendarDay => ({ year, month, day: d });
/** A moment on the phone's own calendar, as an ISO time (what created_at is). */
const at = (year: number, month: number, d: number, hour = 12, minute = 0) =>
  new Date(year, month - 1, d, hour, minute).toISOString();

describe("the words", () => {
  it("spell the years out up to ten, singular for one", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(yearsAgoWords)).toEqual([
      "One year ago today",
      "Two years ago today",
      "Three years ago today",
      "Four years ago today",
      "Five years ago today",
      "Six years ago today",
      "Seven years ago today",
      "Eight years ago today",
      "Nine years ago today",
      "Ten years ago today",
    ]);
  });

  it("are figures from eleven on", () => {
    expect(yearsAgoWords(11)).toBe("11 years ago today");
    expect(yearsAgoWords(25)).toBe("25 years ago today");
    expect(yearsAgoWords(100)).toBe("100 years ago today");
  });

  it("never say none, nor a part of a year", () => {
    expect(yearsAgoWords(0)).toBe("One year ago today");
    expect(yearsAgoWords(2.7)).toBe("Two years ago today");
  });
});

describe("which posts are memories, on which day", () => {
  it("is a post that went up on today's date in an earlier year, however many years ago", () => {
    const today = day(2026, 12, 17);
    expect(yearsAgoOn(at(2025, 12, 17, 9), today, false)).toBe(1);
    expect(yearsAgoOn(at(2024, 12, 17, 23, 59), today, false)).toBe(2);
    expect(yearsAgoOn(at(2024, 12, 17, 0, 0), today, false)).toBe(2);
    expect(yearsAgoOn(at(2016, 12, 17), today, false)).toBe(10);
    expect(yearsAgoOn(at(2015, 12, 17), today, false)).toBe(11);
  });

  it("is never today's own, a later year's, another day's, or a time that cannot be read", () => {
    const today = day(2026, 12, 17);
    expect(yearsAgoOn(at(2026, 12, 17, 8), today, false)).toBeNull();
    expect(yearsAgoOn(at(2027, 12, 17), today, false)).toBeNull();
    expect(yearsAgoOn(at(2025, 12, 16, 23, 59), today, false)).toBeNull();
    expect(yearsAgoOn(at(2025, 12, 18, 0, 0), today, false)).toBeNull();
    expect(yearsAgoOn(at(2025, 11, 17), today, false)).toBeNull();
    expect(yearsAgoOn("not a time", today, false)).toBeNull();
  });

  it("remembers 29 February on the 28th of a year with no 29th, and on the 29th of one with", () => {
    const leapDay = at(2024, 2, 29, 18);
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2100)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(yearsAgoOn(leapDay, day(2025, 2, 28), false)).toBe(1);
    expect(yearsAgoOn(leapDay, day(2027, 2, 28), false)).toBe(3);
    // A year with its own 29th keeps it for the 29th.
    expect(yearsAgoOn(leapDay, day(2028, 2, 28), false)).toBeNull();
    expect(yearsAgoOn(leapDay, day(2028, 2, 29), false)).toBe(4);
    // Never on 1 March, and the 29th takes no 28th with it.
    expect(yearsAgoOn(leapDay, day(2025, 3, 1), false)).toBeNull();
    expect(yearsAgoOn(at(2027, 2, 28), day(2028, 2, 29), false)).toBeNull();
    expect(yearsAgoOn(at(2027, 2, 28), day(2028, 2, 28), false)).toBe(1);
  });

  it("reads the day on UTC's calendar where the phone's zone is UTC for want of one", () => {
    const lateInUtc = new Date(Date.UTC(2025, 11, 17, 23, 30)).toISOString();
    expect(yearsAgoOn(lateInUtc, day(2026, 12, 17), true)).toBe(1);
    expect(yearsAgoOn(lateInUtc, day(2026, 12, 18), true)).toBeNull();
    expect(calendarDay(new Date(Date.UTC(2025, 0, 1, 0, 30)), true)).toEqual(day(2025, 1, 1));
  });
});

describe("the day", () => {
  it("is written YYYY-MM-DD", () => {
    expect(dayKey(day(2026, 3, 1))).toBe("2026-03-01");
    expect(dayKey(day(987, 12, 31))).toBe("0987-12-31");
  });

  it("changes on the phone's calendar at its midnight, and Home is drawn again for it then", () => {
    const evening = new Date(2026, 11, 17, 23, 59).getTime();
    const morning = new Date(2026, 11, 18, 0, 1).getTime();
    expect(dayStamp(evening).split(" ")[0]).toBe("2026-12-17");
    expect(dayStamp(morning).split(" ")[0]).toBe("2026-12-18");
    expect(dayStamp(evening)).not.toBe(dayStamp(morning));
    // A minute later on the same day is the same stamp, so nothing is drawn again for it.
    expect(dayStamp(evening)).toBe(dayStamp(evening + 30_000));
    // The second half is UTC's day.
    const d = new Date(evening);
    expect(dayStamp(evening).split(" ")[1]).toBe(dayKey(calendarDay(d, true)));
  });

  it("is the phone's own in its zone, and UTC's where the zone is UTC for want of one", () => {
    const stamp = "2026-12-17 2026-12-18";
    expect(memoryDay(stamp, { tz: "America/Los_Angeles", utc: false })).toEqual({
      tz: "America/Los_Angeles",
      utc: false,
      today: day(2026, 12, 17),
      key: "2026-12-17",
    });
    expect(memoryDay(stamp, { tz: "UTC", utc: true })).toEqual({ tz: "UTC", utc: true, today: day(2026, 12, 18), key: "2026-12-18" });
  });
});

describe("the zone", () => {
  afterEach(() => vi.restoreAllMocks());
  const zoneIs = (timeZone: unknown) =>
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(
      () => ({ resolvedOptions: () => ({ timeZone }) }) as unknown as Intl.DateTimeFormat,
    );

  it("is the phone's own, by its name, on the phone's calendar", () => {
    zoneIs("Europe/Lisbon");
    expect(memoryZone()).toEqual({ tz: "Europe/Lisbon", utc: false });
    zoneIs("America/Argentina/Buenos_Aires");
    expect(memoryZone()).toEqual({ tz: "America/Argentina/Buenos_Aires", utc: false });
    zoneIs("Etc/GMT+5");
    expect(memoryZone()).toEqual({ tz: "Etc/GMT+5", utc: false });
  });

  it("is UTC, on UTC's calendar, where the phone cannot say or says something that is not a zone's name", () => {
    zoneIs(undefined);
    expect(memoryZone()).toEqual({ tz: "UTC", utc: true });
    zoneIs("");
    expect(memoryZone()).toEqual({ tz: "UTC", utc: true });
    zoneIs("../../etc/passwd");
    expect(memoryZone()).toEqual({ tz: "UTC", utc: true });
    zoneIs("A".repeat(70));
    expect(memoryZone()).toEqual({ tz: "UTC", utc: true });
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => {
      throw new Error("no zone database");
    });
    expect(memoryZone()).toEqual({ tz: "UTC", utc: true });
  });
});

/** The day, as Home has it (useFeedMemories), on the phone's calendar in Lisbon. */
const onDay = (d: CalendarDay, tz = "Europe/Lisbon"): MemoryDay => ({ tz, utc: false, today: d, key: dayKey(d) });

describe("Home's rows", () => {
  type Row = { id: string; created_at: string };
  const today = onDay(day(2026, 12, 17));
  const placed = (posts: Row[], anchor: PlacedMemories<Row>["anchor"] = null, d = today): PlacedMemories<Row> => ({
    day: d,
    posts,
    anchor,
  });
  const feed: Row[] = [
    { id: "new-1", created_at: at(2026, 12, 17, 9) },
    { id: "new-2", created_at: at(2026, 12, 16, 20) },
    { id: "mem-1y", created_at: at(2025, 12, 17, 18) },
    { id: "old", created_at: at(2025, 6, 1) },
  ];
  const ids = (rows: Row[]) => rows.map((r) => r.id);

  it("are today's memories, newest year first, then the feed without them: each post once", () => {
    const memories: Row[] = [
      { id: "mem-2y", created_at: at(2024, 12, 17, 10) },
      { id: "mem-1y", created_at: at(2025, 12, 17, 18) },
    ];
    const { rows, years } = memoryRows(placed(memories), feed);
    expect(ids(rows)).toEqual(["mem-1y", "mem-2y", "new-1", "new-2", "old"]);
    expect([...years]).toEqual([
      ["mem-1y", 1],
      ["mem-2y", 2],
    ]);
    // The feed's own copy of a memory is the memory: never drawn twice.
    expect(rows.filter((r) => r.id === "mem-1y")).toHaveLength(1);
    // Put in above the feed's newest post: the same rows.
    expect(ids(memoryRows(placed(memories, feed[0]), feed).rows)).toEqual(ids(rows));
  });

  it("are six memories at most, and a memory given twice is drawn once", () => {
    const memories: Row[] = Array.from({ length: 9 }, (_, i) => ({ id: `m${i + 1}`, created_at: at(2025 - i, 12, 17) }));
    const { rows, years } = memoryRows(placed([...memories, memories[0]]), []);
    expect(FEED_MEMORIES_MAX).toBe(6);
    expect(ids(rows)).toEqual(["m1", "m2", "m3", "m4", "m5", "m6"]);
    expect(years.get("m6")).toBe(6);
    expect(years.has("m7")).toBe(false);
  });

  it("say how many years ago on the day they were put in for, not the clock's: only that day's are drawn", () => {
    const memories: Row[] = [{ id: "mem-1y", created_at: at(2025, 12, 17, 18) }];
    // Put in for the 17th: drawn, "One year ago today", whatever the clock says now.
    expect(memoryRows(placed(memories), feed).years.get("mem-1y")).toBe(1);
    // Put in for the 18th, a post of the 17th is not a memory: the feed itself.
    const tomorrow = memoryRows(placed(memories, null, onDay(day(2026, 12, 18))), feed);
    expect(tomorrow.rows).toBe(feed);
    expect(tomorrow.years.size).toBe(0);
  });

  it("are the feed itself, the very same list, while there are none or none could be read", () => {
    expect(memoryRows(undefined, feed).rows).toBe(feed);
    expect(memoryRows(placed([]), feed).rows).toBe(feed);
    expect(memoryRows(undefined, feed).years.size).toBe(0);
    // A post of the feed's that falls on the day is not made a memory here: only the database's answer is.
    expect(ids(memoryRows(undefined, feed).rows)).toEqual(["new-1", "new-2", "mem-1y", "old"]);
  });

  it("stand above the post that was the feed's newest when they were put in: whatever comes to the top after goes above them", () => {
    const memories: Row[] = [{ id: "mem-1y", created_at: at(2025, 12, 17, 18) }];
    const later: Row[] = [
      { id: "own", created_at: at(2026, 12, 17, 11) },
      { id: "fresh", created_at: at(2026, 12, 17, 10) },
      ...feed,
    ];
    const { rows } = memoryRows(placed(memories, feed[0]), later);
    expect(ids(rows)).toEqual(["own", "fresh", "mem-1y", "new-1", "new-2", "old"]);
  });

  it("are found by the anchor's time once the anchor is gone: deleted, or past a first page read afresh", () => {
    const memories: Row[] = [{ id: "mem-1y", created_at: at(2025, 12, 17, 18) }];
    const gone = { id: "gone", created_at: at(2026, 12, 17, 8) };
    const later: Row[] = [{ id: "fresh", created_at: at(2026, 12, 17, 10) }, ...feed];
    expect(ids(memoryRows(placed(memories, gone), later).rows)).toEqual(["fresh", "new-1", "mem-1y", "new-2", "old"]);
    // A time the phone wrote itself ("...Z") and one the server wrote ("+00:00") compare as times.
    const serverTime = { id: "gone", created_at: "2026-12-17T08:00:00+00:00" };
    const phoneRows: Row[] = [{ id: "own", created_at: "2026-12-17T08:00:00.500Z" }, { id: "older", created_at: "2026-12-17T07:59:59.900Z" }];
    expect(ids(memoryRows(placed(memories, serverTime), phoneRows).rows)).toEqual(["own", "mem-1y", "older"]);
    // Every post held newer than it: below all of them, and older pages, when read, below the memories.
    const newer = { id: "gone", created_at: at(2026, 6, 1) };
    expect(ids(memoryRows(placed(memories, newer), feed.slice(0, 2)).rows)).toEqual(["new-1", "new-2", "mem-1y"]);
  });

  it("stand at the very top while the feed had no post when they were put in, or its newest was a memory itself", () => {
    const memories: Row[] = [{ id: "mem-1y", created_at: at(2025, 12, 17, 18) }];
    expect(ids(memoryRows(placed(memories, null), feed).rows)[0]).toBe("mem-1y");
    // A quiet club: the newest post is a year old today, and a memory; the next to come goes above it.
    const quiet: Row[] = [memories[0], { id: "older", created_at: at(2025, 6, 1) }];
    expect(ids(memoryRows(placed(memories, memories[0]), quiet).rows)).toEqual(["mem-1y", "older"]);
    const next: Row[] = [{ id: "own", created_at: at(2026, 12, 17, 9) }, ...quiet];
    expect(ids(memoryRows(placed(memories, memories[0]), next).rows)).toEqual(["own", "mem-1y", "older"]);
  });
});

describe("putting memories in", () => {
  type Row = { id: string; n?: number };
  const a = { id: "a" };
  const b = { id: "b" };
  const c = { id: "c" };
  const g = { id: "g" };

  it("is at once before the feed is drawn, or with the reader at the very top", () => {
    expect(memoriesToPlace(undefined, [a, b], true)).toEqual([a, b]);
    expect(memoriesToPlace([a], [a, b, c], true)).toEqual([a, b, c]);
  });

  it("waits, keeping what is drawn, when it would add posts above a reader further down", () => {
    expect(memoriesToPlace<Row>(undefined, [a, b], false)).toBeUndefined();
    const held = [a];
    expect(memoriesToPlace(held, [a, b], false)).toBe(held);
    // A day's first read that found none, then one that finds some: they wait.
    expect(memoriesToPlace<Row>([], [c], false)).toEqual([]);
  });

  it("is at once, anywhere, when it adds nothing: the same posts changed, or fewer, or none", () => {
    const liked = [{ id: "a", n: 1 }, b];
    expect(memoriesToPlace<Row>([a, b], liked, false)).toBe(liked);
    expect(memoriesToPlace<Row>([a, b], [b], false)).toEqual([b]);
    expect(memoriesToPlace<Row>([a, b], [], false)).toEqual([]);
    expect(memoriesToPlace<Row>(undefined, [], false)).toEqual([]);
  });

  it("takes a post away at once even when the same read brings another, which waits (a member blocked, the seventh moving up)", () => {
    expect(memoriesToPlace<Row>([a, b, c], [a, c, g], false)).toEqual([a, c]);
    // As the read has them: a change to one kept comes with it.
    const a2 = { id: "a", n: 2 };
    const kept = memoriesToPlace<Row>([a, b, c], [a2, c, g], false);
    expect(kept).toEqual([a2, c]);
    expect(kept?.[0]).toBe(a2);
    // Nothing taken away and nothing changed: the very same posts drawn.
    const held = [a, b];
    expect(memoriesToPlace<Row>(held, [a, b, g], false)).toBe(held);
    // At the top, the whole read.
    expect(memoriesToPlace<Row>([a, b, c], [a, c, g], true)).toEqual([a, c, g]);
  });
});

describe("placing the day's memories (placeMemories)", () => {
  type Row = { id: string; created_at: string };
  const d17 = onDay(day(2026, 12, 17));
  const d18 = onDay(day(2026, 12, 18));
  const m1: Row = { id: "m1", created_at: at(2025, 12, 17, 18) };
  const m2: Row = { id: "m2", created_at: at(2024, 12, 17, 9) };
  const n18: Row = { id: "n18", created_at: at(2025, 12, 18, 9) };
  const x: Row = { id: "x", created_at: at(2026, 12, 17, 9) };
  const y: Row = { id: "y", created_at: at(2026, 12, 17, 10) };
  const anchorOf = (r: Row) => ({ id: r.id, created_at: r.created_at });

  it("puts the day's in afresh above the feed's newest post, before the feed is drawn or at the top; nothing for a reader further down", () => {
    expect(placeMemories<Row>(undefined, { day: d17, posts: [m1] }, undefined, x, true)).toEqual({
      day: d17,
      posts: [m1],
      anchor: anchorOf(x),
    });
    expect(placeMemories<Row>(undefined, { day: d17, posts: [m1] }, undefined, x, false)).toBeUndefined();
    // Before the feed is drawn: no post to stand above, so the very top.
    expect(placeMemories<Row>(undefined, { day: d17, posts: [m1] }, undefined, undefined, true)?.anchor).toBeNull();
    // A read with none has no place.
    expect(placeMemories<Row>(undefined, { day: d17, posts: [] }, undefined, x, true)?.anchor).toBeNull();
  });

  it("keeps its place: a later pass at the top, after posts came above, moves nothing", () => {
    const read = [m1];
    const held = placeMemories<Row>(undefined, { day: d17, posts: read }, undefined, x, true)!;
    // The same read, a newer post now the feed's newest, the reader at the top: the very same.
    expect(placeMemories<Row>(held, { day: d17, posts: read }, undefined, y, true)).toBe(held);
    // A memory added at the top joins the run where it stands.
    const more = placeMemories<Row>(held, { day: d17, posts: [m1, m2] }, undefined, y, true)!;
    expect(more.posts).toEqual([m1, m2]);
    expect(more.anchor).toBe(held.anchor);
    // Further down, it waits; one taken away goes at once, and the place stays.
    expect(placeMemories<Row>(held, { day: d17, posts: [m1, m2] }, undefined, y, false)).toBe(held);
    const fewer = placeMemories<Row>(more, { day: d17, posts: [m2] }, undefined, y, false)!;
    expect(fewer.posts).toEqual([m2]);
    expect(fewer.anchor).toBe(held.anchor);
  });

  it("puts a day's first that has any above the feed's newest then, and fills in a place it had none for once the feed comes", () => {
    const none = placeMemories<Row>(undefined, { day: d17, posts: [] }, undefined, x, true)!;
    expect(placeMemories<Row>(none, { day: d17, posts: [m1] }, undefined, y, true)).toEqual({
      day: d17,
      posts: [m1],
      anchor: anchorOf(y),
    });
    // Put in while the feed was loading: at the very top, and once it has come, above its newest, which is
    // where they already are, so nothing moves.
    const early = placeMemories<Row>(undefined, { day: d17, posts: [m1] }, undefined, undefined, true)!;
    const filled = placeMemories<Row>(early, { day: d17, posts: early.posts }, undefined, x, false)!;
    expect(filled.anchor).toEqual(anchorOf(x));
    expect(memoryRows(filled, [x]).rows.map((r) => r.id)).toEqual(memoryRows(early, [x]).rows.map((r) => r.id));
  });

  it("at midnight keeps the day that ended, with its words, until the reader is free; then the new day's, none or some", () => {
    const held = placeMemories<Row>(undefined, { day: d17, posts: [m1] }, undefined, x, true)!;
    const feed = [x];
    // The clock turns, the new day's read is out (none yet) or in: the 17th's stay for a reader further down.
    expect(placeMemories<Row>(held, { day: d18, posts: [] }, [m1], x, false)).toBe(held);
    expect(placeMemories<Row>(held, { day: d18, posts: [n18] }, [m1], x, false)).toBe(held);
    const drawn = memoryRows(held, feed);
    expect(drawn.rows.map((r) => r.id)).toEqual(["m1", "x"]);
    expect(drawn.years.get("m1")).toBe(1);
    // At the top: the new day's, afresh.
    expect(placeMemories<Row>(held, { day: d18, posts: [] }, [m1], y, true)).toEqual({ day: d18, posts: [], anchor: null });
    expect(placeMemories<Row>(held, { day: d18, posts: [n18] }, [m1], y, true)).toEqual({
      day: d18,
      posts: [n18],
      anchor: anchorOf(y),
    });
  });

  it("takes a post of the day that ended away at once when its own read loses it (deleted meanwhile), and nothing from today's", () => {
    const held = placeMemories<Row>(undefined, { day: d17, posts: [m1, m2] }, undefined, x, true)!;
    const lost = placeMemories<Row>(held, { day: d18, posts: [n18] }, [m2], x, false)!;
    expect(lost.posts).toEqual([m2]);
    expect(lost.day).toBe(d17);
    expect(lost.anchor).toBe(held.anchor);
    // Its read no longer held at all: what is drawn stays.
    expect(placeMemories<Row>(held, { day: d18, posts: [] }, undefined, x, false)).toBe(held);
  });

  it("reads a new zone as a new day: put in only when the reader is free", () => {
    const held = placeMemories<Row>(undefined, { day: d17, posts: [m1] }, undefined, x, true)!;
    const elsewhere = onDay(day(2026, 12, 17), "America/New_York");
    expect(placeMemories<Row>(held, { day: elsewhere, posts: [] }, [m1], x, false)).toBe(held);
    expect(placeMemories<Row>(held, { day: elsewhere, posts: [] }, [m1], x, true)?.day).toBe(elsewhere);
    // The same day read again later (the UTC half of the clock's stamp turned): the same read.
    expect(placeMemories<Row>(held, { day: { ...d17 }, posts: held.posts }, undefined, x, false)).toBe(held);
  });
});

describe("a post that comes to the top while memories are drawn is the first row", () => {
  const ME = "me";
  const post = (id: string, created_at: string, author = "friend"): PostWithAuthor =>
    ({
      id,
      author_id: author,
      media_type: "photo",
      media_path: `${author}/${id}.jpg`,
      thumb_path: null,
      created_at,
      removed_at: null,
      author: { id: author, username: author, full_name: null, avatar_url: null },
    }) as unknown as PostWithAuthor;
  const flatten = (data: InfiniteData<PostWithAuthor[]> | undefined) => {
    const seen = new Set<string>();
    return (data?.pages ?? []).flat().filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
  };
  const today = onDay(day(2026, 12, 17));
  const memories = [post("m1", at(2025, 12, 17, 18)), post("m2", at(2024, 12, 17, 9)), post("m3", at(2023, 12, 17, 9))];
  const a = post("a", at(2026, 12, 17, 9));
  const b = post("b", at(2026, 12, 16, 9));
  const c = post("c", at(2026, 12, 15, 9));

  function drawn() {
    const client = new QueryClient();
    client.setQueryData<InfiniteData<PostWithAuthor[]>>(["feed", ME], { pages: [[a, b, c]], pageParams: [null] });
    const feed = () => flatten(client.getQueryData<InfiniteData<PostWithAuthor[]>>(["feed", ME]));
    const placed = placeMemories(undefined, { day: today, posts: memories }, undefined, feed()[0], true)!;
    const rows = () => memoryRows(placed, feed()).rows.map((p) => p.id);
    expect(rows()).toEqual(["m1", "m2", "m3", "a", "b", "c"]);
    return { client, feed, placed, rows };
  }

  it("the member's own post, handed over from its card (placeConfirmedPost)", async () => {
    const { client, feed, placed, rows } = drawn();
    const own = post("own", new Date().toISOString(), ME);
    expect(await placeConfirmedPost(client, ME, own)).toBe(true);
    expect(rows()).toEqual(["own", "m1", "m2", "m3", "a", "b", "c"]);
    // Home's next pass, at the top, with the post now the feed's newest: nothing moves.
    expect(placeMemories(placed, { day: today, posts: memories }, undefined, feed()[0], true)).toBe(placed);
    client.clear();
  });

  it("new posts put in at the top, or by the \"New posts\" tag (placeFreshFirstPage)", async () => {
    const { client, placed, rows } = drawn();
    const n1 = post("n1", at(2026, 12, 17, 11));
    const n2 = post("n2", at(2026, 12, 17, 10));
    expect(await placeFreshFirstPage(client, ["feed", ME], [n1, n2, a], Date.now(), 3)).toBe("placed");
    expect(rows()).toEqual(["n1", "n2", "m1", "m2", "m3", "a", "b", "c"]);
    // A first page read afresh that no longer reaches the post they stood above: below what is newer, by time.
    const many = [post("n5", at(2026, 12, 17, 15)), post("n4", at(2026, 12, 17, 14)), post("n3", at(2026, 12, 17, 13))];
    client.setQueryData<InfiniteData<PostWithAuthor[]>>(["feed", ME], { pages: [many], pageParams: [null] });
    expect(memoryRows(placed, many).rows.map((p) => p.id)).toEqual(["n5", "n4", "n3", "m1", "m2", "m3"]);
    client.clear();
  });
});

describe("Home", () => {
  const home = code("app/(tabs)/index.tsx");
  const hook = code("src/hooks/useFeedMemories.ts");

  it("reads today's memories with the feed, and draws them only once the feed has been drawn", () => {
    expect(home).toMatch(/import \{ useFeedMemories \} from "@\/hooks\/useFeedMemories";/);
    expect(home).toMatch(/import \{ memoryRows, placeMemories, type PlacedMemories \} from "@\/utils\/feedMemories";/);
    // Told the day of the memories it draws, so a day that has ended and is still drawn is followed (heldDayQuery).
    expect(home).toMatch(/const memories = useFeedMemories\(userId, placedMemories\?\.day\);/);
    expect(home.indexOf("const [placedMemories, setPlacedMemories]")).toBeLessThan(home.indexOf("useFeedMemories(userId"));
    expect(home).toMatch(/const hasFeed = feed\.data != null;/);
    // Their words are read against the day they were put in for, which they carry: not the clock's.
    expect(home).toMatch(
      /const \{ rows, years \} = useMemo\(\s*\(\) => memoryRows\(hasFeed \? placedMemories : undefined, posts\),\s*\[hasFeed, placedMemories, posts\],\s*\);/,
    );
    // Nothing of the read's failure on screen, and nothing asked again from here.
    expect(home).not.toMatch(/memories\.(isError|error|refetch|status)/);
  });

  it("puts memories in only where nothing under the reader moves, above the feed's newest then, and looks again as the reader comes back to the top", () => {
    expect(home).toMatch(/const \[placedMemories, setPlacedMemories\] = useState<PlacedMemories<PostWithAuthor> \| undefined>\(undefined\);/);
    expect(home).toMatch(/memoriesRef\.current = memories;/);
    expect(home).toMatch(/const topRef = useRef<PostWithAuthor \| undefined>\(posts\[0\]\);\s*topRef\.current = posts\[0\];/);
    expect(home).toMatch(/const feedDrawn = posts\.length > 0;/);
    expect(home).toMatch(
      /useEffect\(\(\) => \{\s*const free = !feedDrawn \|\| atTop\(\);\s*const \{ day, posts: read, heldDayPosts \} = memoriesRef\.current;\s*const top = topRef\.current;\s*setPlacedMemories\(\(held\) => placeMemories\(held, \{ day, posts: read \}, heldDayPosts, top, free\)\);\s*\}, \[memories\.posts, memories\.day, memories\.heldDayPosts, feedDrawn, focused, feed\.dataUpdatedAt, seenIndex, atTop\]\);/,
    );
    // The one place they are put in; the list's own handlers still only write down where it is (tests/feed-speed.test.ts).
    expect(home.match(/setPlacedMemories\(/g)).toHaveLength(1);
    expect(home.indexOf("setPlacedMemories((held)")).toBeGreaterThan(home.indexOf("const toTop = useCallback"));
  });

  it("draws the rows: memories first, the list keyed by post, so a post is one row", () => {
    expect(home).toMatch(/data=\{rows\}/);
    expect(home).toMatch(/keyExtractor=\{\(p\) => p\.id\}/);
    expect(home).toMatch(/const rowIds = useMemo\(\(\) => rows\.map\(\(p\) => p\.id\), \[rows\]\);/);
    expect(home.match(/data=\{/g)).toHaveLength(1);
  });

  it("tells each card how many years ago, for its words and its sheet; any other card is told nothing", () => {
    expect(home).toMatch(/yearsAgo=\{years\.get\(item\.id\)\}/);
    const render = home.slice(home.indexOf("const renderItem = useCallback("), home.indexOf("const note ="));
    expect(render).toMatch(/openProfile, visibleId, focused, years\],/);
    // A memory is a full post: liked, commented on, opened, played, from the very same props as any other.
    expect(render).toMatch(/onToggleLike=\{toggleLike\}/);
    expect(render).toMatch(/active=\{focused && item\.id === visibleId\}/);
  });

  it("counts the reader's place in the rows drawn, and tells the outbox and the new posts' look of the feed alone", () => {
    expect(home).toMatch(/const postIds = useMemo\(\(\) => posts\.map\(\(p\) => p\.id\), \[posts\]\);/);
    expect(home).toMatch(/useEffect\(\(\) => notePostsInFeed\(postIds\), \[postIds\]\);/);
    expect(home).toMatch(/const newPosts = useNewPosts\(\{ userId, posts, focused, hasFeed: feed\.data != null, atTop, toTop \}\);/);
    expect(home).toMatch(/const seenIndex = useMemo\(\(\) => \(seenId \? rowIds\.indexOf\(seenId\) : -1\), \[rowIds, seenId\]\);/);
    expect(home).toMatch(/idsAround\(rowIds, Math\.max\(0, seenIndex\), \{ keepFirst: HOME_FIRST_DRAW \}\)/);
    expect(home).toMatch(/prefetchAhead\(rows, Math\.max\(seenIndex, FIRST_SCREEN - 1\)\)/);
    // The feed's own reads and refreshes are as they were: the memories have a read of their own.
    expect(home).toMatch(/queryKey: \["feed", userId\],\s*queryFn: \(\{ pageParam \}\) => fetchFeedPage\(userId, pageParam\),/);
  });

  it("follows the day by the app's one clock, and reads once a day, by the day and the zone", () => {
    expect(hook).toMatch(/const readStamp = \(\) => dayStamp\(minuteClock\.get\(\)\);/);
    expect(hook).toMatch(/const stamp = useSyncExternalStore\(minuteClock\.subscribe, readStamp, readStamp\);/);
    expect(hook).toMatch(/const day = useMemo\(\(\) => memoryDay\(stamp\), \[stamp\]\);/);
    expect(hook).toMatch(/const memories = useQuery\(feedMemoriesQuery\(userId, day\)\);/);
    expect(hook).toMatch(/return \["feed", userId, "memories", day\.key, day\.tz\] as const;/);
    // And the day still drawn once it has ended, followed and never asked for (tests/feed-memories-api.test.ts).
    expect(hook).toMatch(/const ended = heldDayQuery\(userId, day, heldDay\);\s*const held = useQuery\(ended\.options\);/);
    expect(hook).toMatch(/return \{ posts: memories\.data \?\? NONE, day, heldDayPosts: ended\.ended \? held\.data : undefined \};/);
  });

  it("reads the day's memories again with every refresh from the top: a pull, Home tapped again, the return to the app", () => {
    const refresh = home.slice(home.indexOf("const refreshFromTop = useCallback("), home.indexOf("const [pulled, setPulled]"));
    expect(refresh).toMatch(/void queryClient\.invalidateQueries\(\{ queryKey: \["feed", userId, "memories"\] \}\);/);
    // Before the feed's own read, which it does not wait on; pulled, Home tapped again and back in the app all come here.
    expect(refresh.indexOf('queryKey: ["feed", userId, "memories"]')).toBeLessThan(refresh.indexOf("return refreshFromFirstPage("));
    expect(home).toMatch(/void refreshFromTop\(\)\.finally\(/);
    expect(home).toMatch(/refetchRef\.current = refreshFromTop;/);
    expect(home.match(/void refetchRef\.current\(\)/g)?.length).toBeGreaterThanOrEqual(3);
  });
});
