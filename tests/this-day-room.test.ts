import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Memory Room takes in every photograph that comes in for On this day
 * while it is open, whatever the member is looking at and whenever the
 * photograph arrives: before the day was first read, while it is being
 * read, or after.
 *
 * The room's own hook runs here on a minimal stand-in for React's hooks
 * (one component, re-run on every state change, effects run after it and
 * cleaned up when their inputs change), as in imageRetry.test.ts, so what
 * it does is checked, not the words of its source. The library is faked
 * as Photos answers it (this-day-every-photograph.test.ts): a date
 * predicate strict at both ends, a sort by capture time, pages of `first`
 * with `hasNextPage` and `totalCount`. Each answer takes `delayMs`, so a
 * reading of the day takes long enough for a photograph to come in
 * part way through, and the change event Photos sends is told to the
 * room's listener as Photos tells it: the photographs inserted, with when
 * they were taken.
 */

const harness = vi.hoisted(() => {
  type Effect = { deps: unknown[] | undefined; cleanup?: void | (() => void) };
  const slots: unknown[] = [];
  const effects: Effect[] = [];
  let index = 0;
  let effectIndex = 0;
  let pending: (() => void)[] = [];
  let rerender: (() => void) | null = null;
  const changed = (a: unknown[] | undefined, b: unknown[] | undefined) =>
    !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));
  const react = {
    useState<T>(initial: T | (() => T)) {
      const i = index++;
      if (!(i in slots)) slots[i] = typeof initial === "function" ? (initial as () => T)() : initial;
      const set = (next: T | ((prev: T) => T)) => {
        const value = typeof next === "function" ? (next as (prev: T) => T)(slots[i] as T) : next;
        if (Object.is(value, slots[i])) return;
        slots[i] = value;
        rerender?.();
      };
      return [slots[i] as T, set] as const;
    },
    useRef<T>(initial: T) {
      const i = index++;
      if (!(i in slots)) slots[i] = { current: initial };
      return slots[i] as { current: T };
    },
    useCallback<T>(fn: T, deps: unknown[]) {
      const i = index++;
      const last = slots[i] as { fn: T; deps: unknown[] } | undefined;
      if (!last || changed(last.deps, deps)) slots[i] = { fn, deps };
      return (slots[i] as { fn: T }).fn;
    },
    useMemo<T>(make: () => T, deps: unknown[]) {
      const i = index++;
      const last = slots[i] as { value: T; deps: unknown[] } | undefined;
      if (!last || changed(last.deps, deps)) slots[i] = { value: make(), deps };
      return (slots[i] as { value: T }).value;
    },
    useEffect(fn: () => void | (() => void), deps?: unknown[]) {
      const i = effectIndex++;
      const last = effects[i];
      if (!last || changed(last.deps, deps)) {
        pending.push(() => {
          if (last?.cleanup) last.cleanup();
          effects[i] = { deps, cleanup: fn() };
        });
      }
    },
  };
  return {
    react,
    mount<T>(hook: () => T) {
      let result!: T;
      let rendering = false;
      let again = false;
      const run = () => {
        if (rendering) {
          again = true;
          return;
        }
        rendering = true;
        do {
          again = false;
          index = 0;
          effectIndex = 0;
          pending = [];
          result = hook();
          // Effects after each render, as React runs them once it has committed.
          for (const e of pending) e();
        } while (again);
        rendering = false;
      };
      rerender = run;
      run();
      return {
        get current() {
          return result;
        },
        unmount() {
          for (const e of effects) if (e?.cleanup) e.cleanup();
          rerender = null;
        },
      };
    },
    reset() {
      slots.length = 0;
      effects.length = 0;
      rerender = null;
    },
  };
});

interface FakeAsset {
  id: string;
  creationTime: number;
  mediaType: "photo" | "video";
  width: number;
  height: number;
  mediaSubtypes: string[];
  filename: string;
}

const phone = vi.hoisted(() => ({
  assets: [] as FakeAsset[],
  calls: [] as Record<string, unknown>[],
  /** Every answer takes this long, as a busy library does. */
  delayMs: 0,
  /** Run once a call has its answer, before it is handed back: a photograph arriving just after a page was read. */
  afterAnswer: null as ((options: Record<string, unknown>) => void) | null,
  listeners: [] as ((event: unknown) => void)[],
}));

vi.mock("react", () => harness.react);
vi.mock("react-native", () => ({
  Platform: { OS: "ios", select: (o: Record<string, unknown>) => o.ios ?? o.default },
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => undefined }) },
}));
vi.mock("expo-image", () => ({ Image: { clearMemoryCache: async () => true } }));
vi.mock("@/lib/env", () => ({ isDemoMode: () => false }));
vi.mock("@/utils/diskCache", () => ({
  readDiskCache: () => null,
  writeDiskCache: () => undefined,
  deleteDiskCache: () => undefined,
}));
vi.mock("@/darkroom/develop", () => ({ stillInLibrary: async () => null }));
vi.mock("@/darkroom/history", () => ({
  localDay: (t = Date.now()) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  },
  dayFinished: () => null,
  finishDay: () => undefined,
  flushHistory: () => undefined,
  markSeen: () => undefined,
  SEEN_AFTER_MS: 1200,
  seenWithin: () => false,
  developedRecently: () => false,
}));
vi.mock("@/darkroom/setAside", () => ({ isSetAside: () => false, pruneSetAside: () => 0, setAsidePrints: () => [] }));
// The positions kept per chapter are the room's own, in memory; the first-visit page passed, no place on disk.
vi.mock("@/darkroom/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/darkroom/session")>()),
  introSeen: () => true,
  readPlace: () => null,
}));

function ms(v: unknown): number {
  return v instanceof Date ? v.getTime() : (v as number);
}

vi.mock("expo-media-library", () => ({
  getPermissionsAsync: async () => ({ granted: true, status: "granted", canAskAgain: true, accessPrivileges: "all" }),
  requestPermissionsAsync: async () => ({ granted: true, status: "granted", canAskAgain: true, accessPrivileges: "all" }),
  addListener: (listener: (event: unknown) => void) => {
    phone.listeners.push(listener);
    return { remove: () => (phone.listeners = phone.listeners.filter((l) => l !== listener)) };
  },
  getAssetsAsync: async (options: Record<string, unknown>) => {
    phone.calls.push(options);
    if (phone.delayMs > 0) await new Promise((r) => setTimeout(r, phone.delayMs));
    const types = ([] as unknown[]).concat(options.mediaType ?? "photo");
    let list = phone.assets.filter((a) => types.includes(a.mediaType));
    if (options.createdAfter != null) list = list.filter((a) => a.creationTime > ms(options.createdAfter));
    if (options.createdBefore != null) list = list.filter((a) => a.creationTime < ms(options.createdBefore));
    const subtypes = ([] as string[]).concat((options.mediaSubtypes as string[] | undefined) ?? []);
    if (subtypes.length > 0) list = list.filter((a) => a.mediaSubtypes.some((s) => subtypes.includes(s)));
    const ascending = (options.sortBy as [string, boolean][] | undefined)?.[0]?.[1] === true;
    list.sort((a, b) => (ascending ? a.creationTime - b.creationTime : b.creationTime - a.creationTime) || a.id.localeCompare(b.id));
    const first = (options.first as number) ?? 20;
    const page = list.slice(0, first);
    const answer = {
      assets: page.map((a) => ({ ...a, uri: `ph://${a.id}` })),
      endCursor: page[page.length - 1]?.id,
      hasNextPage: first < list.length,
      totalCount: list.length,
    };
    phone.afterAnswer?.(options);
    return answer;
  },
}));

// Imported afresh for each test (`beforeEach`): the year index and lately, which the room keeps between visits, start empty.
let useDarkroom: typeof import("@/darkroom/useDarkroom").useDarkroom;
let LIBRARY_SETTLE_MS: number;

/** Local time, the way the room reads dates. */
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m, d, h, min).getTime();
/** Thursday the 22nd of October 2026, at noon. */
const NOW = at(2026, 9, 22, 12);

let serial = 0;
function asset(t: number): FakeAsset {
  serial += 1;
  const a: FakeAsset = {
    id: `A${String(serial).padStart(5, "0")}`,
    creationTime: t,
    mediaType: "photo",
    width: 4032,
    height: 3024,
    mediaSubtypes: [],
    filename: `IMG_${String(serial).padStart(4, "0")}.HEIC`,
  };
  phone.assets.push(a);
  return a;
}

/** A photograph comes down from iCloud: into the library, and Photos tells the room, as a small change. */
function arrives(t: number): FakeAsset {
  const a = asset(t);
  const event = { hasIncrementalChanges: true, insertedAssets: [{ id: a.id, creationTime: a.creationTime }], deletedAssets: [], updatedAssets: [] };
  for (const l of [...phone.listeners]) l(event);
  return a;
}

/** A library with something every year, on other days than this one, from 2012. */
function library(): void {
  for (let y = 2012; y <= 2025; y++) for (const m of [2, 4, 6]) for (const h of [9, 13, 17]) asset(at(y, m, 5, h));
}

const ids = (prints: readonly { id: string }[] | undefined) => (prints ?? []).map((p) => p.id);

type Room = ReturnType<typeof import("@/darkroom/useDarkroom").useDarkroom>;
let room: { current: Room; unmount: () => void } | null = null;

function open(params: Parameters<typeof useDarkroom>[0] = {}) {
  room = harness.mount(() => useDarkroom(params));
  return room;
}

/** Let the room do all it will: every timer, every answer, every settle after a change. */
async function settle(time = 120_000): Promise<void> {
  await vi.advanceTimersByTimeAsync(time);
}

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW });
  harness.reset();
  vi.resetModules();
  ({ useDarkroom, LIBRARY_SETTLE_MS } = await import("@/darkroom/useDarkroom"));
  // The positions kept per chapter, which outlive a room as they do on the phone.
  (await import("@/darkroom/session")).forgetChapters();
  phone.assets = [];
  phone.calls = [];
  phone.delayMs = 0;
  phone.afterAnswer = null;
  phone.listeners = [];
});

afterEach(() => {
  room?.unmount();
  room = null;
  vi.useRealTimers();
});

describe("Contents' On this day line", () => {
  it("comes back when a photograph comes in for a day that held none, while the member is in another chapter", async () => {
    library();
    const r = open({ mode: "year", year: 2015 });
    await settle();
    expect(r.current.state.where?.mode).toBe("year");
    // The day read whole after the first print: nothing on it, near it, or in its season.
    expect(r.current.state.day).toBe("none");

    // One from the 22nd of October 2017 comes down from iCloud.
    const arrived = arrives(at(2017, 9, 22, 18));
    await settle();

    // Before, the day was let go but Contents was never told: "On this day, nothing today", and the line could not be opened.
    // One photograph is a thin day: it reaches out to the season, and says so.
    expect(r.current.state.day).toBe("season");
    expect(r.current.state.dayYears).toEqual([{ year: 2017, count: 1 }]);
    // And the chapter it opens holds it.
    r.current.choose("on-this-day");
    await settle();
    expect(ids(r.current.state.chapter?.prints)).toContain(arrived.id);
  });

  it("says how many each year holds once photographs come in for a day that had some", async () => {
    library();
    for (const y of [2019, 2021, 2023]) asset(at(y, 9, 22, 9));
    const r = open({ mode: "year", year: 2015 });
    await settle();
    expect(r.current.state.dayYears).toEqual([
      { year: 2023, count: 1 },
      { year: 2021, count: 1 },
      { year: 2019, count: 1 },
    ]);
    arrives(at(2021, 9, 22, 20));
    arrives(at(2017, 9, 22, 8));
    await settle();
    // Before, the counts stayed as first read until the chapter itself was opened.
    expect(r.current.state.dayYears).toEqual([
      { year: 2023, count: 1 },
      { year: 2021, count: 2 },
      { year: 2019, count: 1 },
      { year: 2017, count: 1 },
    ]);
  });
});

describe("a photograph that comes in while the day is being read", () => {
  it("is in the day the room opens on, when it arrives as the room decides how to open", async () => {
    library();
    const day = [2019, 2021, 2023].map((y) => asset(at(y, 9, 22, 9)));
    phone.delayMs = 1_000;
    let arrived: FakeAsset | null = null;
    // Just after the 22nd of 2017 was read for the first decision, one from that day comes in.
    phone.afterAnswer = (options) => {
      if (arrived || options.first === 0 || ms(options.createdBefore) !== at(2017, 9, 23, 0)) return;
      phone.afterAnswer = null;
      queueMicrotask(() => {
        arrived = arrives(at(2017, 9, 22, 18));
      });
    };
    const r = open();
    await settle();
    expect(arrived).not.toBeNull();
    expect(r.current.state.where?.mode).toBe("on-this-day");
    // Before, the reading begun before it was kept as the visit's day, and the room never read it again: three, not four.
    expect(ids(r.current.state.chapter?.prints)).toEqual([day[2].id, day[1].id, day[0].id, arrived!.id]);
    expect(r.current.state.dayYears?.map((y) => y.year)).toEqual([2023, 2021, 2019, 2017]);
  });

  it("is read in before the room decides how to open: a day it makes full enough opens on itself", async () => {
    library();
    const day = [2019, 2021].map((y) => asset(at(y, 9, 22, 9)));
    phone.delayMs = 1_000;
    let arrived: FakeAsset | null = null;
    // Just after the 22nd of 2013 was read for the first decision, one from that day comes in: the third moment.
    phone.afterAnswer = (options) => {
      if (arrived || options.first === 0 || ms(options.createdBefore) !== at(2013, 9, 23, 0)) return;
      phone.afterAnswer = null;
      queueMicrotask(() => {
        arrived = arrives(at(2013, 9, 22, 18));
      });
    };
    const r = open();
    await settle();
    expect(arrived).not.toBeNull();
    // Before, the rule decided on the reading begun before it came, two moments, and the room opened on Surprise.
    expect(r.current.state.where?.mode).toBe("on-this-day");
    expect(ids(r.current.state.chapter?.prints)).toEqual([day[1].id, day[0].id, arrived!.id]);
    expect(r.current.state.day).toBe("day");
    expect(r.current.state.dayYears?.map((y) => y.year)).toEqual([2021, 2019, 2013]);
  });

  it("is in the chapter opened from Contents while the day was being read", async () => {
    library();
    const day = [2019, 2021, 2023].map((y) => asset(at(y, 9, 22, 9)));
    const r = open({ mode: "year", year: 2015 });
    await settle();
    expect(r.current.state.where?.mode).toBe("year");

    // A slow library from here on: one from 2017 comes in, and the member opens On this day as it settles.
    phone.delayMs = 1_000;
    const first = arrives(at(2017, 9, 22, 18));
    await vi.advanceTimersByTimeAsync(LIBRARY_SETTLE_MS + 1);
    let second: FakeAsset | null = null;
    // While that reading is under way, just after it has read the 22nd of 2016, one from that day comes in.
    phone.afterAnswer = (options) => {
      if (second || options.first === 0 || ms(options.createdBefore) !== at(2016, 9, 23, 0)) return;
      phone.afterAnswer = null;
      queueMicrotask(() => {
        second = arrives(at(2016, 9, 22, 7));
      });
    };
    r.current.choose("on-this-day");
    await settle();

    expect(second).not.toBeNull();
    expect(r.current.state.where?.mode).toBe("on-this-day");
    // Before, the chapter was shown from the reading the second change landed in, and read no further.
    expect(ids(r.current.state.chapter?.prints)).toEqual([day[2].id, day[1].id, day[0].id, first.id, second!.id]);
  });

  it("is taken into the chapter on the stage, the member left on the print they were on", async () => {
    library();
    const day = [2019, 2021, 2023].map((y) => asset(at(y, 9, 22, 9)));
    const r = open();
    await settle();
    expect(r.current.state.where?.mode).toBe("on-this-day");
    r.current.settle(1);
    expect(r.current.state.chapter?.index).toBe(1);
    const arrived = arrives(at(2021, 9, 22, 7));
    await settle();
    const c = r.current.state.chapter!;
    expect(ids(c.prints)).toEqual([day[2].id, arrived.id, day[1].id, day[0].id]);
    // The member was on 2021's: still on it, one further along now that one came in ahead of it.
    expect(c.prints[c.index].id).toBe(day[1].id);
  });
});
