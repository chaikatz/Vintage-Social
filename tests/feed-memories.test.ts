import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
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
  yearsAgoOn,
  yearsAgoWords,
  type CalendarDay,
} from "@/utils/feedMemories";

/**
 * One year ago today (build 79): the posts of a member's own feed that went
 * up on today's date in an earlier year, at the top of Home, each once,
 * with "One year ago today" over the photograph's top right corner
 * (src/utils/feedMemories.ts). Here: the words, the day (on the phone's
 * calendar, or UTC's for want of a zone), which posts are memories on it
 * (29 February among them), Home's rows (newest year first, six at most,
 * none twice, none from another day), and, read from the source, how Home
 * draws them. The database's side is tests/feed-memories-0059.test.ts and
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

describe("Home's rows", () => {
  type Row = { id: string; created_at: string };
  const today = { today: day(2026, 12, 17), utc: false };
  const feed: Row[] = [
    { id: "new-1", created_at: at(2026, 12, 17, 9) },
    { id: "new-2", created_at: at(2026, 12, 16, 20) },
    { id: "mem-1y", created_at: at(2025, 12, 17, 18) },
    { id: "old", created_at: at(2025, 6, 1) },
  ];

  it("are today's memories, newest year first, then the feed without them: each post once", () => {
    const memories: Row[] = [
      { id: "mem-2y", created_at: at(2024, 12, 17, 10) },
      { id: "mem-1y", created_at: at(2025, 12, 17, 18) },
    ];
    const { rows, years } = memoryRows(memories, feed, today);
    expect(rows.map((r) => r.id)).toEqual(["mem-1y", "mem-2y", "new-1", "new-2", "old"]);
    expect([...years]).toEqual([
      ["mem-1y", 1],
      ["mem-2y", 2],
    ]);
    // The feed's own copy of a memory is the memory: never drawn twice.
    expect(rows.filter((r) => r.id === "mem-1y")).toHaveLength(1);
  });

  it("are six memories at most, and a memory given twice is drawn once", () => {
    const memories: Row[] = Array.from({ length: 9 }, (_, i) => ({ id: `m${i + 1}`, created_at: at(2025 - i, 12, 17) }));
    const { rows, years } = memoryRows([...memories, memories[0]], [], today);
    expect(FEED_MEMORIES_MAX).toBe(6);
    expect(rows.map((r) => r.id)).toEqual(["m1", "m2", "m3", "m4", "m5", "m6"]);
    expect(years.get("m6")).toBe(6);
    expect(years.has("m7")).toBe(false);
  });

  it("go the moment the day changes, whatever the day's read still holds", () => {
    const memories: Row[] = [{ id: "mem-1y", created_at: at(2025, 12, 17, 18) }];
    expect(memoryRows(memories, feed, today).rows[0].id).toBe("mem-1y");
    const tomorrow = memoryRows(memories, feed, { today: day(2026, 12, 18), utc: false });
    expect(tomorrow.rows).toBe(feed);
    expect(tomorrow.years.size).toBe(0);
  });

  it("are the feed itself, the very same list, while there are none or none could be read", () => {
    expect(memoryRows(undefined, feed, today).rows).toBe(feed);
    expect(memoryRows([], feed, today).rows).toBe(feed);
    expect(memoryRows(undefined, feed, today).years.size).toBe(0);
    // A post of the feed's that falls on the day is not made a memory here: only the database's answer is.
    expect(memoryRows(undefined, feed, today).rows.map((r) => r.id)).toEqual(["new-1", "new-2", "mem-1y", "old"]);
  });
});

describe("putting memories in", () => {
  type Row = { id: string; n?: number };
  const a = { id: "a" };
  const b = { id: "b" };
  const c = { id: "c" };

  it("is at once before the feed is drawn, or with the reader at the very top", () => {
    expect(memoriesToPlace(undefined, [a, b], true)).toEqual([a, b]);
    expect(memoriesToPlace([a], [a, b, c], true)).toEqual([a, b, c]);
  });

  it("waits, keeping what is drawn, when it would add posts above a reader further down", () => {
    expect(memoriesToPlace<Row>(undefined, [a, b], false)).toBeUndefined();
    const held = [a];
    expect(memoriesToPlace(held, [a, b], false)).toBe(held);
    // A new day's, after yesterday's went: nothing drawn, and the new ones wait.
    expect(memoriesToPlace<Row>([], [c], false)).toEqual([]);
  });

  it("is at once, anywhere, when it adds nothing: the same posts changed, or fewer, or none", () => {
    const liked = [{ id: "a", n: 1 }, b];
    expect(memoriesToPlace<Row>([a, b], liked, false)).toBe(liked);
    expect(memoriesToPlace<Row>([a, b], [b], false)).toEqual([b]);
    expect(memoriesToPlace<Row>([a, b], [], false)).toEqual([]);
    expect(memoriesToPlace<Row>(undefined, [], false)).toEqual([]);
  });
});

describe("Home", () => {
  const home = code("app/(tabs)/index.tsx");
  const hook = code("src/hooks/useFeedMemories.ts");

  it("reads today's memories with the feed, and draws them only once the feed has been drawn", () => {
    expect(home).toMatch(/import \{ useFeedMemories \} from "@\/hooks\/useFeedMemories";/);
    expect(home).toMatch(/import \{ memoriesToPlace, memoryRows \} from "@\/utils\/feedMemories";/);
    expect(home).toMatch(/const memories = useFeedMemories\(userId\);/);
    expect(home).toMatch(/const hasFeed = feed\.data != null;/);
    expect(home).toMatch(
      /const \{ rows, years \} = useMemo\(\s*\(\) => memoryRows\(hasFeed \? placedMemories : undefined, posts, memories\.day\),\s*\[hasFeed, placedMemories, memories\.day, posts\],\s*\);/,
    );
    // Nothing of the read's failure on screen, and nothing asked again from here.
    expect(home).not.toMatch(/memories\.(isError|error|refetch|status)/);
  });

  it("puts memories in only where nothing under the reader moves, and looks again as the reader comes back to the top", () => {
    expect(home).toMatch(/const \[placedMemories, setPlacedMemories\] = useState<readonly PostWithAuthor\[\] \| undefined>\(undefined\);/);
    expect(home).toMatch(/memoryPostsRef\.current = memories\.posts;/);
    expect(home).toMatch(/const feedDrawn = posts\.length > 0;/);
    expect(home).toMatch(
      /useEffect\(\(\) => \{\s*const free = !feedDrawn \|\| atTop\(\);\s*setPlacedMemories\(\(held\) => memoriesToPlace\(held, memoryPostsRef\.current, free\)\);\s*\}, \[memories\.posts, feedDrawn, focused, feed\.dataUpdatedAt, seenIndex, atTop\]\);/,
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
    expect(hook).toMatch(/return \{ posts: memories\.data \?\? NONE, day \};/);
  });
});
