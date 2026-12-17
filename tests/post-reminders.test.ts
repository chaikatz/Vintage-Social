import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QueryClient } from "@tanstack/react-query";
import type { LibrarySource, PageRequest, TimeRange } from "@/darkroom/types";
import type { PendingPost } from "@/uploads/types";

/**
 * Reminders to post (src/memories/postReminders.ts): the phone's own
 * notices, after two days without a photograph, at 18:30, then every two
 * or three days, at most three a week, for the fortnight ahead; none on a
 * day the member posts, none on a day another of the phone's own notices
 * has; only for a member let in, on an iPhone, outside the demo, with
 * notifications already allowed and the switch on; taken back on sign-out.
 * And On this day from this iPhone, now on unless turned off, wins the day.
 */

interface Scheduled {
  identifier: string;
  content: { title?: string; body?: string | null; data?: Record<string, unknown>; sound?: unknown };
  trigger: Record<string, unknown> | null;
}

const h = vi.hoisted(() => ({
  platform: { OS: "ios" },
  demo: false,
  disk: new Map<string, unknown>(),
  permission: "granted" as string,
  asked: 0,
  access: "all" as "none" | "limited" | "all",
  source: null as unknown,
  scheduled: [] as Scheduled[],
  scheduleCalls: 0,
  cancelCalls: 0,
  prefs: { likes: true, comments: true, follows: true, tags: true, messages: true, posts: true, memories: true },
  prefsRead: 0,
  posts: [] as { id: string; created_at: string; taken_at: string | null }[],
  postsRead: 0,
  postsFail: false,
  postsGate: null as Promise<void> | null,
  appListeners: new Set<(state: string) => void>(),
  cleanups: [] as (() => void)[],
  /** The query cache the hook is handed (useQueryClient). */
  client: null as unknown,
  /** The phone's time zone, as it says it now. */
  zone: "Europe/London",
}));

vi.mock("react", () => ({
  // The hook's effect, run as it is mounted; its cleanup kept for the unmount.
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect();
    if (cleanup) h.cleanups.push(cleanup);
  },
  useSyncExternalStore: () => undefined,
}));
vi.mock("react-native", () => ({
  Platform: h.platform,
  AppState: {
    currentState: "active",
    addEventListener: (_event: string, listener: (state: string) => void) => {
      h.appListeners.add(listener);
      return { remove: () => h.appListeners.delete(listener) };
    },
  },
  Settings: { get: () => undefined },
}));
vi.mock("@/api/places", () => ({ canReadPhotoPoints: () => false, photoPointFor: async () => null }));
vi.mock("expo-device", () => ({ isDevice: true }));
vi.mock("@/lib/env", () => ({ isDemoMode: () => h.demo }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => h.client }));
vi.mock("@/darkroom/source", () => ({ darkroomSource: () => h.source }));
vi.mock("@/utils/library", () => ({ libraryAccess: async () => h.access }));
vi.mock("@/api/notifications", () => ({
  DEFAULT_PREFS: { likes: true, comments: true, follows: true, tags: true, messages: true, posts: true, memories: true },
  fetchNotificationPrefs: async () => {
    h.prefsRead += 1;
    return { ...h.prefs };
  },
}));
vi.mock("@/api/posts", () => ({
  fetchUserPosts: async () => {
    h.postsRead += 1;
    if (h.postsGate) await h.postsGate;
    if (h.postsFail) throw new Error("no signal");
    return h.posts.map((p) => ({ ...p }));
  },
}));
vi.mock("expo-notifications", () => ({
  SchedulableTriggerInputTypes: { DATE: "date", CALENDAR: "calendar" },
  getPermissionsAsync: async () => ({ status: h.permission, canAskAgain: true }),
  requestPermissionsAsync: async () => {
    h.asked += 1;
    return { status: "granted", canAskAgain: true };
  },
  getAllScheduledNotificationsAsync: async () => h.scheduled.map((s) => ({ ...s })),
  cancelScheduledNotificationAsync: async (identifier: string) => {
    h.cancelCalls += 1;
    h.scheduled = h.scheduled.filter((s) => s.identifier !== identifier);
  },
  scheduleNotificationAsync: async (request: Scheduled) => {
    h.scheduleCalls += 1;
    // As iOS does: a request under an identifier already pending replaces it.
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

const reminders = await import("@/memories/postReminders");
const words = await import("@/memories/postReminderWords");
const { readPostReminderSwitch, writePostReminderSwitch } = await import("@/memories/postReminderSwitch");
const { writeDaySwitch } = await import("@/memories/daySwitch");
const days = await import("@/memories/dayNotices");
const kept = await import("@/utils/pushKept");
const store = await import("@/uploads/store");
const { routeForNotification, isTabRoute } = await import("@/utils/pushRoute");

/** The query cache as the app holds it: what it holds, and the reads made through it. */
function queries(entries: [unknown[], unknown][] = []): QueryClient & { map: Map<string, unknown> } {
  const map = new Map(entries.map(([k, v]) => [JSON.stringify(k), v]));
  return {
    map,
    getQueryData: (key: unknown[]) => map.get(JSON.stringify(key)),
    fetchQuery: async ({ queryKey, queryFn }: { queryKey: unknown[]; queryFn: () => Promise<unknown> }) => {
      const key = JSON.stringify(queryKey);
      if (!map.has(key)) map.set(key, await queryFn());
      return map.get(key);
    },
  } as unknown as QueryClient & { map: Map<string, unknown> };
}

const at = (y: number, m: number, d: number, hour = 12, minute = 0) => new Date(y, m - 1, d, hour, minute);
const post = (id: string, created: Date, taken: Date | null = null) => ({
  id,
  created_at: created.toISOString(),
  taken_at: taken ? taken.toISOString() : null,
});
/** The cache with the member's posts in it. */
const withPosts = (userId: string, posts: ReturnType<typeof post>[]) => queries([[["user-posts", userId], posts]]);

/** Monday 1 March 2027, nine in the morning; the member last posted on Sunday evening. */
const NOW = at(2027, 3, 1, 9);
const SUNDAY = at(2027, 2, 28, 20);

const ids = (prefix = "vintage.post.") =>
  h.scheduled
    .map((s) => s.identifier)
    .filter((id) => id.startsWith(prefix))
    .sort();
const all = () => h.scheduled.map((s) => s.identifier).sort();
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysOf = (list: { id: string }[]) => list.map((r) => r.id.slice("vintage.post.".length));

function pending(userId: string, createdAt: number, id = `p-${createdAt}`): PendingPost {
  return {
    id,
    draft: { userId } as PendingPost["draft"],
    state: "uploading",
    progress: null,
    error: null,
    previewUri: "",
    createdAt,
    previewThumbUri: null,
    previewBaked: false,
  } as unknown as PendingPost;
}

let member = 0;
/** A fresh member for each test: what this launch has heard of one (a post, a read) is not another's. */
const fresh = () => `m${++member}`;

beforeEach(() => {
  h.platform.OS = "ios";
  h.demo = false;
  h.disk.clear();
  h.permission = "granted";
  h.asked = 0;
  h.access = "all";
  h.source = null;
  h.scheduled = [];
  h.scheduleCalls = 0;
  h.cancelCalls = 0;
  h.prefs = { likes: true, comments: true, follows: true, tags: true, messages: true, posts: true, memories: true };
  h.prefsRead = 0;
  h.posts = [];
  h.postsRead = 0;
  h.postsFail = false;
  h.postsGate = null;
  h.zone = "Europe/London";
  store.setPendingPosts([]);
});

afterEach(() => {
  for (const cleanup of h.cleanups.splice(0)) cleanup();
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// The days
// ---------------------------------------------------------------------------

describe("the days a reminder comes on", () => {
  it("are the second day after the last post, then three days on, two, three, two, for the fortnight ahead, at 18:30", () => {
    const planned = reminders.plannedPostReminders({ now: NOW, since: SUNDAY });
    expect(daysOf(planned)).toEqual(["2027-03-02", "2027-03-05", "2027-03-07", "2027-03-10", "2027-03-12"]);
    for (const r of planned) {
      expect(r.at.getHours()).toBe(18);
      expect(r.at.getMinutes()).toBe(30);
      expect(dayOf(r.at)).toBe(r.id.slice("vintage.post.".length));
      expect(r.when).toBe(`${dayOf(r.at)} 18:30`);
    }
  });

  it("never come between nine in the evening and nine in the morning", () => {
    const minutes = reminders.POST_REMINDER_HOUR * 60 + reminders.POST_REMINDER_MINUTE;
    expect(minutes).toBeGreaterThanOrEqual(reminders.QUIET_UNTIL_HOUR * 60);
    expect(minutes).toBeLessThan(reminders.QUIET_FROM_HOUR * 60);
    expect([reminders.QUIET_FROM_HOUR, reminders.QUIET_UNTIL_HOUR]).toEqual([21, 9]);
  });

  it("are never more than three in any seven days, nor closer than two days, whatever day the member last posted", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 400; i++) {
      const now = new Date(2027, 0, 1 + Math.floor(random() * 365), Math.floor(random() * 24), Math.floor(random() * 60));
      const since = new Date(now.getTime() - random() * 90 * 86_400_000);
      const busy = new Set(Array.from({ length: 4 }, () => dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + Math.floor(random() * 14)))));
      const planned = reminders.plannedPostReminders({ now, since, todaySet: random() < 0.5, taken: (d) => busy.has(dayOf(d)) });
      expect(planned.length).toBeLessThanOrEqual(reminders.MOST_REMINDERS_SET);
      const dayNumbers = planned.map((r) => Math.round(new Date(r.at.getFullYear(), r.at.getMonth(), r.at.getDate()).getTime() / 86_400_000));
      for (let j = 1; j < dayNumbers.length; j++) expect(dayNumbers[j] - dayNumbers[j - 1]).toBeGreaterThanOrEqual(2);
      for (const first of dayNumbers) {
        expect(dayNumbers.filter((d) => d >= first && d < first + 7).length).toBeLessThanOrEqual(reminders.MOST_REMINDERS_A_WEEK);
      }
      // None on a day another notice has, none before the second day after the post, and none past the fortnight.
      for (const r of planned) {
        expect(busy.has(dayOf(r.at))).toBe(false);
        expect(r.at.getTime()).toBeGreaterThan(now.getTime());
        expect(r.at.getTime()).toBeGreaterThanOrEqual(new Date(since.getFullYear(), since.getMonth(), since.getDate() + 2).getTime());
        expect(r.at.getTime()).toBeLessThan(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 14).getTime());
      }
    }
  });

  it("are none on the day the member posts, nor the day after", () => {
    const planned = reminders.plannedPostReminders({ now: at(2027, 3, 1, 17), since: at(2027, 3, 1, 16), todaySet: true });
    expect(daysOf(planned)[0]).toBe("2027-03-03");
  });

  it("after a post made once the day's reminder had come, the first is on the third day, not the second", () => {
    // Tuesday's reminder came at 18:30; the member posted at 20:00.
    const evening = at(2027, 3, 2, 20);
    expect(daysOf(reminders.plannedPostReminders({ now: at(2027, 3, 2, 21), since: evening }))[0]).toBe("2027-03-04");
    expect(daysOf(reminders.plannedPostReminders({ now: at(2027, 3, 2, 21), since: evening, afterReminder: true }))).toEqual([
      "2027-03-05",
      "2027-03-08",
      "2027-03-10",
      "2027-03-13",
      "2027-03-15",
    ]);
    // Not known when the member last posted: from today, as before.
    expect(daysOf(reminders.plannedPostReminders({ now: NOW, since: null, afterReminder: true }))[0]).toBe("2027-03-03");
  });

  it("know from the member's posts alone whether the last came after that day's reminder", () => {
    const t = (d: Date) => d.getTime();
    // Sunday's post: a run with a reminder on Tuesday, Friday, Sunday...
    const sunday = t(SUNDAY);
    expect(reminders.postedAfterReminder([sunday, t(at(2027, 3, 2, 19))])).toBe(true);
    // Before 18:30 that day: posting took it back before it came.
    expect(reminders.postedAfterReminder([sunday, t(at(2027, 3, 2, 18, 29))])).toBe(false);
    // The first post of the day counts: one in the morning and another in the evening.
    expect(reminders.postedAfterReminder([sunday, t(at(2027, 3, 2, 9)), t(at(2027, 3, 2, 20))])).toBe(false);
    // A day the run had none for (Wednesday), and the days of a run further on (Friday, Sunday, Wednesday next).
    expect(reminders.postedAfterReminder([sunday, t(at(2027, 3, 3, 20))])).toBe(false);
    expect(reminders.postedAfterReminder([sunday, t(at(2027, 3, 5, 20))])).toBe(true);
    expect(reminders.postedAfterReminder([sunday, t(at(2027, 3, 7, 20))])).toBe(true);
    expect(reminders.postedAfterReminder([sunday, t(at(2027, 3, 10, 20))])).toBe(true);
    expect(reminders.postedAfterReminder([sunday, t(at(2027, 3, 9, 20))])).toBe(false);
    // After a post that answered one, the next run starts a day later: Tuesday's answered, then Friday is its first.
    expect(reminders.postedAfterReminder([sunday, t(at(2027, 3, 2, 20)), t(at(2027, 3, 5, 20))])).toBe(true);
    expect(reminders.postedAfterReminder([sunday, t(at(2027, 3, 2, 20)), t(at(2027, 3, 4, 20))])).toBe(false);
    // In any order; nothing known, or a first post with nothing before it: no.
    expect(reminders.postedAfterReminder([t(at(2027, 3, 2, 20)), sunday])).toBe(true);
    expect(reminders.postedAfterReminder([])).toBe(false);
    expect(reminders.postedAfterReminder([t(at(2027, 3, 2, 20))])).toBe(false);
    // From the day they joined, for their first post.
    expect(reminders.postedAfterReminder([t(at(2027, 3, 2, 20))], sunday)).toBe(true);
    expect(reminders.postedAfterReminder([t(at(2027, 3, 2, 20))], t(at(2027, 3, 2, 8)))).toBe(false);
  });

  it("are never four in seven days for a member who posts each evening a reminder has come", async () => {
    const u = fresh();
    const posts = [post("p0", at(2027, 2, 20, 12))];
    const cache = queries([[["user-posts", u], posts]]);
    const delivered = await live(u, cache, posts, 21, ({ now, came }) => came && now.getHours() === 20);
    expect(delivered.length).toBeGreaterThanOrEqual(6);
    expect(worstWeek(delivered)).toBeLessThanOrEqual(reminders.MOST_REMINDERS_A_WEEK);
    // One every three days, each answered.
    const gaps = dayNumbers(delivered).slice(1).map((n, i) => n - dayNumbers(delivered)[i]);
    expect(gaps.every((g) => g === 3)).toBe(true);
  });

  it("are never four in seven days, however the member posts, over two months of evenings", async () => {
    let seed = 11;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let trial = 0; trial < 12; trial++) {
      const u = fresh();
      h.scheduled = [];
      const posts = [post("p0", at(2027, 2, 20, 12))];
      const cache = queries([[["user-posts", u], posts]]);
      const answer = random();
      const delivered = await live(u, cache, posts, 60, ({ now, came }) =>
        came && now.getHours() >= 19 ? random() < answer : random() < (now.getHours() === 9 ? 0.04 : 0.02),
      );
      expect(worstWeek(delivered), `trial ${trial}: ${delivered.join(" ")}`).toBeLessThanOrEqual(reminders.MOST_REMINDERS_A_WEEK);
    }
  });

  it("pass over a day another of the phone's own notices has, without making it up on another day", () => {
    const planned = reminders.plannedPostReminders({ now: NOW, since: SUNDAY, taken: (d) => dayOf(d) === "2027-03-05" });
    expect(daysOf(planned)).toEqual(["2027-03-02", "2027-03-07", "2027-03-10", "2027-03-12"]);
  });

  it("keep one for today only when an earlier run set it, and only while 18:30 is still to come", () => {
    // Posted on Saturday: today, Monday, is the second day.
    const saturday = at(2027, 2, 27, 11);
    expect(daysOf(reminders.plannedPostReminders({ now: NOW, since: saturday }))[0]).toBe("2027-03-04");
    expect(daysOf(reminders.plannedPostReminders({ now: NOW, since: saturday, todaySet: true }))[0]).toBe("2027-03-01");
    expect(daysOf(reminders.plannedPostReminders({ now: at(2027, 3, 1, 18, 30), since: saturday, todaySet: true }))[0]).toBe("2027-03-04");
  });

  it("count from the day a member who has not posted yet was let in, and from today when that is not known either", () => {
    expect(daysOf(reminders.plannedPostReminders({ now: NOW, since: at(2027, 2, 26, 15) }))[0]).toBe("2027-03-03");
    expect(daysOf(reminders.plannedPostReminders({ now: NOW, since: null }))[0]).toBe("2027-03-03");
    // A post the phone's clock says is still to come (a clock set back): today.
    expect(daysOf(reminders.plannedPostReminders({ now: NOW, since: at(2027, 3, 9) }))[0]).toBe("2027-03-03");
  });

  it("keep the same rhythm for a member quiet for years as one counted day by day", () => {
    for (const back of [6, 7, 30, 365, 3 * 365 + 2, 20_514]) {
      const since = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - back, 8);
      // Day by day, from the first reminder after the post.
      const expected: string[] = [];
      let d = new Date(since.getFullYear(), since.getMonth(), since.getDate() + 2);
      for (let k = 0; d < new Date(2027, 2, 15) && expected.length < 6; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (k++ % 2 === 0 ? 3 : 2))) {
        if (d >= new Date(2027, 2, 2)) expected.push(dayOf(d));
      }
      expect(daysOf(reminders.plannedPostReminders({ now: NOW, since })), `${back} days`).toEqual(expected);
    }
  });

  it("say a line in turn, the first one first, never the same twice running, and the same for the same day on every run", () => {
    const planned = reminders.plannedPostReminders({ now: NOW, since: SUNDAY });
    expect(planned.map((r) => r.body)).toEqual(words.POST_REMINDER_LINES.slice(0, 5));
    for (let i = 1; i < planned.length; i++) expect(planned[i].body).not.toBe(planned[i - 1].body);
    const later = reminders.plannedPostReminders({ now: at(2027, 3, 4, 20), since: SUNDAY });
    for (const r of later) {
      const before = planned.find((p) => p.id === r.id);
      if (before) expect(r.body).toBe(before.body);
    }
  });
});

describe("what a reminder says", () => {
  it("is VINTAGE, and one quiet line: a question or an observation, nothing counted, nothing loud", () => {
    expect(words.POST_REMINDER_TITLE).toBe("VINTAGE");
    expect(words.POST_REMINDER_LINES.length).toBeGreaterThanOrEqual(5);
    expect(new Set(words.POST_REMINDER_LINES).size).toBe(words.POST_REMINDER_LINES.length);
    for (const line of words.POST_REMINDER_LINES) {
      expect(line, line).toMatch(/^[A-Z][^!]*[.?]$/);
      expect(line.length, line).toBeLessThanOrEqual(60);
      expect(line, line).not.toMatch(/\d|haven|don.t forget|miss|streak|hurry|now!|post now|you have not/i);
    }
    expect(words.POST_REMINDER_LINES[0]).toBe("What did today look like?");
    expect(words.postReminderBody(words.POST_REMINDER_LINES.length)).toBe(words.POST_REMINDER_LINES[0]);
    expect(words.postReminderBody(-1)).toBe(words.POST_REMINDER_LINES[words.POST_REMINDER_LINES.length - 1]);
    expect(words.postReminderBody(Number.NaN)).toBe(words.POST_REMINDER_LINES[0]);
  });
});

// ---------------------------------------------------------------------------
// On the phone
// ---------------------------------------------------------------------------

describe("setting them on the phone", () => {
  it("as the phone's own notices at 18:30 on its wall clock, titled VINTAGE, silent, opening the Post tab", async () => {
    const u = fresh();
    await reminders.refreshPostReminders(u, true, withPosts(u, [post("a", SUNDAY)]), { now: NOW });
    expect(ids()).toEqual(["2027-03-02", "2027-03-05", "2027-03-07", "2027-03-10", "2027-03-12"].map((d) => `vintage.post.${d}`));
    const first = h.scheduled.find((s) => s.identifier === "vintage.post.2027-03-02")!;
    expect(first.content).toEqual({
      title: "VINTAGE",
      body: "What did today look like?",
      data: { kind: "post-reminder", route: "/(tabs)/create", when: "2027-03-02 18:30", zone: "Europe/London" },
      sound: false,
    });
    // A calendar trigger with no time zone: 18:30 wherever the phone is that day, so never in the night after a flight.
    expect(first.trigger).toEqual({ type: "calendar", year: 2027, month: 3, day: 2, hour: 18, minute: 30, repeats: false });
  });

  it("open the Post tab when tapped: its route, as a tab, never pushed over itself", () => {
    const data = { kind: "post-reminder", route: reminders.POST_TAB_ROUTE, when: "2027-03-02 18:30" };
    expect(routeForNotification(data)).toBe("/(tabs)/create");
    expect(isTabRoute(routeForNotification(data)!)).toBe(true);
    // The Post tab is the tabs' "create" (app/(tabs)/_layout.tsx), the route Your first three opens too.
    expect(code("app/(tabs)/_layout.tsx")).toMatch(/name="create"\s*options=\{\{\s*title: "Post",/);
    expect(code("src/components/FirstThree.tsx")).toContain('router.navigate("/(tabs)/create")');
  });

  it("touch nothing but vintage.post.: On this day's, another app's, and a name that only begins the same are left", async () => {
    const u = fresh();
    h.scheduled = [
      { identifier: "vintage.day.2027-03-08", content: { body: "On this day" }, trigger: null },
      { identifier: "another.app.notice", content: { body: "theirs" }, trigger: null },
      { identifier: "vintage.posts.2027-03-02", content: { body: "not ours" }, trigger: null },
      { identifier: "vintage.post.2027-03-03", content: { body: "a day no longer wanted" }, trigger: null },
    ];
    await reminders.refreshPostReminders(u, true, withPosts(u, [post("a", SUNDAY)]), { now: NOW });
    expect(all()).toEqual([
      "another.app.notice",
      "vintage.day.2027-03-08",
      "vintage.post.2027-03-02",
      "vintage.post.2027-03-05",
      "vintage.post.2027-03-07",
      "vintage.post.2027-03-10",
      "vintage.post.2027-03-12",
      "vintage.posts.2027-03-02",
    ]);
  });

  it("are set once: a run with nothing new, or a launch after, takes back nothing and sets nothing again", async () => {
    const u = fresh();
    const cache = withPosts(u, [post("a", SUNDAY)]);
    await reminders.refreshPostReminders(u, true, cache, { now: NOW });
    const before = h.scheduled.map((s) => s);
    const [scheduled, cancelled] = [h.scheduleCalls, h.cancelCalls];
    await reminders.refreshPostReminders(u, true, cache, { now: at(2027, 3, 1, 13) });
    await reminders.refreshPostReminders(u, true, withPosts(u, [post("a", SUNDAY)]), { now: at(2027, 3, 1, 21) });
    expect(h.scheduleCalls).toBe(scheduled);
    expect(h.cancelCalls).toBe(cancelled);
    expect(h.scheduled).toEqual(before);
    for (const [i, s] of h.scheduled.entries()) expect(s).toBe(before[i]);
  });

  it("are the same after the app is closed and opened again: nothing taken back, nothing set again", async () => {
    const u = fresh();
    h.posts = [post("a", SUNDAY)];
    await reminders.refreshPostReminders(u, true, queries(), { now: NOW });
    const before = h.scheduled.map((s) => s);
    const [scheduled, cancelled] = [h.scheduleCalls, h.cancelCalls];
    // A new launch: nothing of the last one in memory, the cache empty.
    vi.resetModules();
    const relaunched = await import("@/memories/postReminders");
    expect(relaunched).not.toBe(reminders);
    await relaunched.refreshPostReminders(u, true, queries(), { now: at(2027, 3, 1, 20) });
    expect([h.scheduleCalls, h.cancelCalls]).toEqual([scheduled, cancelled]);
    for (const [i, s] of h.scheduled.entries()) expect(s).toBe(before[i]);
    expect(h.postsRead).toBe(2);
  });

  it("never become two for one day, however many runs are asked for at once", async () => {
    const u = fresh();
    const cache = withPosts(u, [post("a", SUNDAY)]);
    await Promise.all(Array.from({ length: 6 }, () => reminders.refreshPostReminders(u, true, cache, { now: NOW })));
    expect(ids()).toHaveLength(5);
    expect(new Set(ids()).size).toBe(5);
    // Asked for while one was under way: one more after it, not five.
    expect(h.scheduleCalls).toBe(5);
  });

  it("replace one that says something else, or was set for another time", async () => {
    const u = fresh();
    h.scheduled = [
      {
        identifier: "vintage.post.2027-03-02",
        content: { title: "VINTAGE", body: "An older line.", data: { kind: "post-reminder", route: "/(tabs)/create", when: "2027-03-02 18:30" } },
        trigger: null,
      },
      {
        identifier: "vintage.post.2027-03-05",
        content: { title: "VINTAGE", body: "Your roll has room for one more.", data: { kind: "post-reminder", route: "/(tabs)/create", when: "2027-03-05 19:00" } },
        trigger: null,
      },
    ];
    await reminders.refreshPostReminders(u, true, withPosts(u, [post("a", SUNDAY)]), { now: NOW });
    expect(h.scheduled.find((s) => s.identifier === "vintage.post.2027-03-02")!.content.body).toBe("What did today look like?");
    expect(h.scheduled.find((s) => s.identifier === "vintage.post.2027-03-05")!.content.data!.when).toBe("2027-03-05 18:30");
  });

  it("are set again when the phone has changed time zone, and only then: 18:30 where the phone is, never home time", async () => {
    const u = fresh();
    const cache = withPosts(u, [post("a", SUNDAY)]);
    await reminders.refreshPostReminders(u, true, cache, { now: NOW });
    expect(ids()).toHaveLength(5);
    // Landed in Tokyo: iOS may hold each to the zone it was set in, so every one is set again here.
    h.zone = "Asia/Tokyo";
    const [scheduled, cancelled] = [h.scheduleCalls, h.cancelCalls];
    await reminders.refreshPostReminders(u, true, cache, { now: at(2027, 3, 1, 13) });
    expect(h.scheduleCalls - scheduled).toBe(5);
    expect(h.cancelCalls - cancelled).toBe(5);
    expect(ids()).toHaveLength(5);
    for (const s of h.scheduled) expect(s.content.data!.zone).toBe("Asia/Tokyo");
    // Still there: nothing more.
    const before = h.scheduled.map((s) => s);
    await reminders.refreshPostReminders(u, true, cache, { now: at(2027, 3, 1, 14) });
    for (const [i, s] of h.scheduled.entries()) expect(s).toBe(before[i]);
  });

  it("set the rest when the phone will not take one", async () => {
    const Notifications = await import("expo-notifications");
    const real = Notifications.scheduleNotificationAsync;
    const refuse = vi.spyOn(Notifications, "scheduleNotificationAsync").mockImplementation(async (request) => {
      if (request.identifier === "vintage.post.2027-03-05") throw new Error("refused");
      return real(request);
    });
    try {
      const u = fresh();
      await reminders.refreshPostReminders(u, true, withPosts(u, [post("a", SUNDAY)]), { now: NOW });
    } finally {
      refuse.mockRestore();
    }
    expect(ids()).toEqual(["vintage.post.2027-03-02", "vintage.post.2027-03-07", "vintage.post.2027-03-10", "vintage.post.2027-03-12"]);
  });

  it("stay far inside the 64 notices an iPhone keeps, with On this day's at their most", async () => {
    expect(reminders.MOST_REMINDERS_SET + days.DAY_NOTICE_DAYS).toBeLessThanOrEqual(20);
    await reminders.reconcilePostReminders(
      Array.from({ length: 30 }, (_, i) => ({
        id: `vintage.post.x${i}`,
        at: at(2027, 3, 1 + i, 18, 30),
        when: `x${i}`,
        body: "What did today look like?",
      })),
    );
    expect(ids()).toHaveLength(reminders.MOST_REMINDERS_SET);
  });
});

describe("what keeps them from being set", () => {
  const theirs: Scheduled = { identifier: "another.app.notice", content: { body: "keep" }, trigger: null };
  const day: Scheduled = { identifier: "vintage.day.2027-03-08", content: { body: "keep" }, trigger: null };
  const stale: Scheduled = { identifier: "vintage.post.2027-03-02", content: { body: "old" }, trigger: null };

  const conditions: [string, (u: string) => void][] = [
    ["the switch turned off", (u) => writePostReminderSwitch(u, false)],
    ["notifications not allowed", () => void (h.permission = "denied")],
    ["notifications never asked about", () => void (h.permission = "undetermined")],
    ["the demo", () => void (h.demo = true)],
    ["not an iPhone", () => void (h.platform.OS = "android")],
  ];
  for (const [name, set] of conditions) {
    it(`${name}: nothing set, what was taken back, nothing else touched, and nothing asked`, async () => {
      const u = fresh();
      h.scheduled = [theirs, day, stale];
      set(u);
      await reminders.refreshPostReminders(u, true, withPosts(u, [post("a", SUNDAY)]), { now: NOW });
      expect(all()).toEqual(["another.app.notice", "vintage.day.2027-03-08"]);
      expect(h.asked).toBe(0);
    });
  }

  it("a member not let in: the same", async () => {
    const u = fresh();
    h.scheduled = [theirs, stale];
    await reminders.refreshPostReminders(u, false, withPosts(u, [post("a", SUNDAY)]), { now: NOW });
    expect(all()).toEqual(["another.app.notice"]);
  });

  it("nothing at all while it is not known whether the member is let in, nor without a member", async () => {
    h.scheduled = [theirs, stale];
    await reminders.refreshPostReminders("m-unknown", null, queries(), { now: NOW });
    await reminders.refreshPostReminders("", true, queries(), { now: NOW });
    expect(all()).toEqual(["another.app.notice", "vintage.post.2027-03-02"]);
    expect(h.postsRead + h.prefsRead).toBe(0);
  });

  it("on the web, nothing is set and nothing is asked of a phone there is not", async () => {
    h.platform.OS = "web";
    const u = fresh();
    await reminders.refreshPostReminders(u, true, withPosts(u, [post("a", SUNDAY)]), { now: NOW });
    expect(all()).toEqual([]);
    expect(h.cancelCalls + h.scheduleCalls).toBe(0);
  });
});

describe("the switch", () => {
  it("is on for every member who never chose, kept for each member, and their own answer wins", () => {
    expect(readPostReminderSwitch("u1")).toBe(true);
    expect(readPostReminderSwitch("")).toBe(false);
    expect(h.disk.size).toBe(0);
    writePostReminderSwitch("u1", false);
    expect(readPostReminderSwitch("u1")).toBe(false);
    expect(readPostReminderSwitch("u2")).toBe(true);
    writePostReminderSwitch("u2", true);
    expect(h.disk.get("post-reminders-on.json")).toEqual({ u1: { v: 1, on: false }, u2: { v: 1, on: true } });
    h.disk.set("post-reminders-on.json", { u1: { v: 9, on: false } });
    expect(readPostReminderSwitch("u1")).toBe(true);
  });

  it("is kept through a sign-out: a choice, not something of the member's to take away", async () => {
    writePostReminderSwitch("u1", false);
    await kept.pushAfterSignedOut();
    expect(readPostReminderSwitch("u1")).toBe(false);
  });

  it("turned off while a run reads: nothing of that run is set", async () => {
    const u = fresh();
    let open!: () => void;
    h.postsGate = new Promise<void>((resolve) => (open = resolve));
    const run = reminders.refreshPostReminders(u, true, queries(), { now: NOW });
    await vi.waitFor(() => expect(h.postsRead).toBe(1));
    // What Settings does (pinned below).
    writePostReminderSwitch(u, false);
    await kept.cancelPostReminders();
    h.posts = [post("a", SUNDAY)];
    open();
    await run;
    expect(ids()).toEqual([]);
    // Not set and then taken back: never set at all.
    expect(h.scheduleCalls).toBe(0);
  });
});

describe("giving way to the phone's other notices", () => {
  it("never on a day On this day from this iPhone has a notice set for", async () => {
    const u = fresh();
    h.scheduled = [{ identifier: "vintage.day.2027-03-07", content: { body: "6 photographs from this day." }, trigger: null }];
    await reminders.refreshPostReminders(u, true, withPosts(u, [post("a", SUNDAY)]), { now: NOW });
    expect(ids()).toEqual(["vintage.post.2027-03-02", "vintage.post.2027-03-05", "vintage.post.2027-03-10", "vintage.post.2027-03-12"]);
  });

  it("takes back one already set for a day On this day comes to have a notice for", async () => {
    const u = fresh();
    const cache = withPosts(u, [post("a", SUNDAY)]);
    await reminders.refreshPostReminders(u, true, cache, { now: NOW });
    h.scheduled.push({ identifier: "vintage.day.2027-03-05", content: { body: "3 photographs from this day in 2020." }, trigger: null });
    await reminders.refreshPostReminders(u, true, cache, { now: NOW });
    expect(ids()).not.toContain("vintage.post.2027-03-05");
    expect(ids("vintage.day.")).toEqual(["vintage.day.2027-03-05"]);
  });

  it("leaves a day to the server's own memory while the member hears memories, and takes it when they do not", async () => {
    // Photographs posted last year, taken on 6, 7 and 8 March 2024: whatever the phone's time zone, the server's memory
    // of one of them arrives on 7 March on its clock (src/memories/dayNotices.ts, serverRemembers).
    const u = fresh();
    const posts = [6, 7, 8].map((d) => post(`m${d}`, SUNDAY, new Date(Date.UTC(2024, 2, d, 12))));
    expect(days.serverRemembers(at(2027, 3, 7), posts)).toBe(true);
    expect(days.serverRemembers(at(2027, 3, 5), posts)).toBe(false);
    await reminders.refreshPostReminders(u, true, withPosts(u, posts), { now: NOW });
    expect(ids()).not.toContain("vintage.post.2027-03-07");
    const v = fresh();
    h.prefs = { ...h.prefs, memories: false };
    await reminders.refreshPostReminders(v, true, withPosts(v, posts), { now: NOW });
    expect(ids()).toContain("vintage.post.2027-03-07");
  });

  it("waits for On this day's run under way, and gives way to the notice it sets", async () => {
    const u = fresh();
    // Three photographs from 5 March, a year back: On this day has a notice for 5 March.
    const photos = [0, 1, 2].map((i) => ({ at: new Date(2026, 2, 5, 12, i) }));
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    h.source = library(photos, gate);
    const cache = withPosts(u, [post("a", SUNDAY)]);
    const day = days.refreshDayNotices(u, true, cache, { force: true, now: NOW });
    const remind = reminders.refreshPostReminders(u, true, cache, { now: NOW });
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Still counting: nothing of the reminders read or set yet.
    expect(h.scheduleCalls).toBe(0);
    open();
    await Promise.all([day, remind]);
    expect(ids("vintage.day.")).toEqual(["vintage.day.2027-03-05"]);
    expect(ids()).toEqual(["vintage.post.2027-03-02", "vintage.post.2027-03-07", "vintage.post.2027-03-10", "vintage.post.2027-03-12"]);
  });

  it("is told each time On this day has set its notices", async () => {
    const u = fresh();
    h.source = library([0, 1, 2].map((i) => ({ at: new Date(2026, 2, 9, 12, i) })));
    let heard = 0;
    const stop = days.onDayNoticesSet(() => void (heard += 1));
    try {
      await days.refreshDayNotices(u, true, withPosts(u, [post("a", SUNDAY)]), { force: true, now: NOW });
      expect(heard).toBe(1);
      // And when it takes them back (the switch turned off), so a day it gave up can have a reminder.
      writeDaySwitch(u, false);
      await days.refreshDayNotices(u, true, withPosts(u, [post("a", SUNDAY)]), { force: true, now: NOW });
      expect(heard).toBe(2);
    } finally {
      stop();
    }
    await days.refreshDayNotices(u, true, withPosts(u, [post("a", SUNDAY)]), { force: true, now: NOW });
    expect(heard).toBe(2);
  });
});

describe("when the member posts", () => {
  it("takes back today's and tomorrow's at once, before anything is read, and sets the rest from the new day", async () => {
    const u = fresh();
    // Set on Saturday's post: today's (Monday) by an earlier run, then Thursday, Saturday...
    const saturday = at(2027, 2, 27, 11);
    h.scheduled = [];
    await reminders.refreshPostReminders(u, true, withPosts(u, [post("a", saturday)]), { now: at(2027, 2, 28, 10) });
    expect(ids()[0]).toBe("vintage.post.2027-03-01");
    // Monday, five in the afternoon: Share. The read that follows is held.
    let open!: () => void;
    h.postsGate = new Promise<void>((resolve) => (open = resolve));
    const posted = at(2027, 3, 1, 17);
    const done = reminders.notePosted(u, true, queries(), posted.getTime(), { now: posted });
    await vi.waitFor(() => expect(h.postsRead).toBe(1));
    expect(ids().filter((id) => id < "vintage.post.2027-03-03")).toEqual([]);
    h.posts = [post("a", saturday), post("b", posted)];
    open();
    await done;
    expect(ids()).toEqual(["vintage.post.2027-03-03", "vintage.post.2027-03-06", "vintage.post.2027-03-08", "vintage.post.2027-03-11", "vintage.post.2027-03-13"]);
  });

  it("is heard from the outbox the moment Share hands the post over, compose untouched, and another member's post is not theirs", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(NOW);
    const u = fresh();
    h.client = withPosts(u, [post("a", SUNDAY)]);
    reminders.usePostReminders(u, true, null);
    await vi.advanceTimersByTimeAsync(reminders.POST_REMINDER_FIRST_RUN_MS);
    await settle();
    expect(ids()[0]).toBe("vintage.post.2027-03-02");
    // Someone else's post still on its way on this phone: nothing changes.
    store.setPendingPosts([pending("someone-else", Date.now())]);
    await settle();
    expect(ids()[0]).toBe("vintage.post.2027-03-02");
    // Theirs, now: Monday morning. Tuesday's goes; the next is Wednesday's.
    store.setPendingPosts([pending(u, Date.now())]);
    await settle();
    expect(ids()[0]).toBe("vintage.post.2027-03-03");
    // The outbox's own changes to the same post (its progress) are heard as nothing new.
    const calls = h.scheduleCalls + h.cancelCalls;
    store.setPendingPosts([{ ...pending(u, store.getPendingPosts()[0].createdAt), progress: 0.5 }]);
    await settle();
    expect(h.scheduleCalls + h.cancelCalls).toBe(calls);
    expect(code("app/compose.tsx")).not.toMatch(/postReminders|notePosted/);
  });

  it("hears a post the outbox puts up on a later day (shared offline, or failed and tried again) as posted that day", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const u = fresh();
    const monday = at(2027, 3, 1, 12);
    vi.setSystemTime(monday);
    h.client = withPosts(u, [post("old", at(2027, 2, 20, 12))]);
    reminders.usePostReminders(u, true, null);
    // Monday noon: Share, with no signal. Reminders from Monday: Wednesday first.
    store.setPendingPosts([{ ...pending(u, monday.getTime(), "job1"), state: "waiting-network" } as PendingPost]);
    await settle();
    expect(ids()[0]).toBe("vintage.post.2027-03-03");
    // It fails, and is tried again on Wednesday morning, when it goes up.
    store.setPendingPosts([{ ...pending(u, monday.getTime(), "job1"), state: "failed" } as PendingPost]);
    const wednesday = at(2027, 3, 3, 10);
    vi.setSystemTime(wednesday);
    store.setPendingPosts([{ ...pending(u, monday.getTime(), "job1"), state: "done" } as PendingPost]);
    await settle();
    // Wednesday's and Thursday's go; the next is Friday's.
    expect(ids()[0]).toBe("vintage.post.2027-03-05");
    expect(ids()).not.toContain("vintage.post.2027-03-03");
    store.setPendingPosts([]);
    await settle();
    expect(ids()[0]).toBe("vintage.post.2027-03-05");
  });

  it("hears nothing more of a post that goes up the day it was shared, nor of one discarded", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const u = fresh();
    vi.setSystemTime(NOW);
    h.client = withPosts(u, [post("old", at(2027, 2, 20, 12))]);
    reminders.usePostReminders(u, true, null);
    store.setPendingPosts([pending(u, NOW.getTime(), "job1"), pending(u, NOW.getTime() - 1, "job2")]);
    await settle();
    const calls = h.scheduleCalls + h.cancelCalls;
    vi.setSystemTime(at(2027, 3, 1, 15));
    store.setPendingPosts([{ ...pending(u, NOW.getTime(), "job1"), state: "done" } as PendingPost]);
    await settle();
    expect(h.scheduleCalls + h.cancelCalls).toBe(calls);
    // job2 discarded (gone without going up), and Tuesday comes: nothing.
    vi.setSystemTime(at(2027, 3, 2, 9));
    store.setPendingPosts([]);
    await settle();
    expect(h.scheduleCalls + h.cancelCalls).toBe(calls);
  });

  it("an older post heard after a newer one changes nothing", async () => {
    const u = fresh();
    await reminders.notePosted(u, true, queries(), at(2027, 3, 1, 8).getTime(), { now: NOW });
    const before = ids();
    await reminders.notePosted(u, true, queries(), SUNDAY.getTime(), { now: NOW });
    expect(ids()).toEqual(before);
    expect(before[0]).toBe("vintage.post.2027-03-03");
  });
});

describe("reading what is needed, and no more", () => {
  it("reads nothing from VINTAGE when the cache holds the member's posts and preferences", async () => {
    const u = fresh();
    const cache = queries([
      [["user-posts", u], [post("a", SUNDAY)]],
      [["notification-prefs", u], { ...h.prefs }],
    ]);
    await reminders.refreshPostReminders(u, true, cache, { now: NOW });
    expect([h.postsRead, h.prefsRead]).toEqual([0, 0]);
    expect(ids()).toHaveLength(5);
  });

  it("reads their posts once on a cold launch, into the cache, and nothing on the returns after", async () => {
    const u = fresh();
    h.posts = [post("a", SUNDAY)];
    const cache = queries();
    await reminders.refreshPostReminders(u, true, cache, { now: NOW });
    expect([h.postsRead, h.prefsRead]).toEqual([1, 1]);
    expect(cache.map.has(JSON.stringify(["user-posts", u]))).toBe(true);
    // The cache has let them go (no screen showed them): what was read stands for a while.
    cache.map.clear();
    await reminders.refreshPostReminders(u, true, cache, { now: at(2027, 3, 1, 14) });
    expect([h.postsRead, h.prefsRead]).toEqual([1, 1]);
    expect(ids()).toHaveLength(5);
    // And is read again after.
    await reminders.refreshPostReminders(u, true, cache, { now: at(2027, 3, 1, 16) });
    expect([h.postsRead, h.prefsRead]).toEqual([2, 2]);
  });

  it("changes nothing when their posts cannot be read, and tries again on the next return", async () => {
    const u = fresh();
    h.scheduled = [{ identifier: "vintage.post.2027-03-02", content: { body: "set before" }, trigger: null }];
    h.postsFail = true;
    await reminders.refreshPostReminders(u, true, queries(), { now: NOW });
    expect(all()).toEqual(["vintage.post.2027-03-02"]);
    h.postsFail = false;
    h.posts = [post("a", SUNDAY)];
    await reminders.refreshPostReminders(u, true, queries(), { now: NOW });
    expect(ids()).toHaveLength(5);
    expect(h.postsRead).toBe(2);
  });

  it("counts from the day a member who has never posted was let in", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const u = fresh();
    h.client = withPosts(u, []);
    reminders.usePostReminders(u, true, at(2027, 2, 26, 15).toISOString());
    await reminders.refreshPostReminders(u, true, withPosts(u, []), { now: NOW });
    expect(ids()[0]).toBe("vintage.post.2027-03-03");
  });
});

describe("taking them back", () => {
  it("on sign-out, every one of them with On this day's, and nothing else", async () => {
    h.scheduled = [
      { identifier: "vintage.post.2027-03-02", content: {}, trigger: null },
      { identifier: "vintage.post.2027-03-05", content: {}, trigger: null },
      { identifier: "vintage.day.2027-03-08", content: {}, trigger: null },
      { identifier: "another.app.notice", content: {}, trigger: null },
      { identifier: "vintage.posts.x", content: {}, trigger: null },
    ];
    await kept.pushAfterSignedOut();
    expect(all()).toEqual(["another.app.notice", "vintage.posts.x"]);
    expect(kept.POST_REMINDER_PREFIX).toBe("vintage.post.");
    // Neither prefix begins the other: taking back the one never takes the other.
    expect(kept.DAY_NOTICE_PREFIX.startsWith(kept.POST_REMINDER_PREFIX)).toBe(false);
    expect(kept.POST_REMINDER_PREFIX.startsWith(kept.DAY_NOTICE_PREFIX)).toBe(false);
  });

  it("on a sign-out while a run reads: nothing set for the member who left", async () => {
    const u = fresh();
    let open!: () => void;
    h.postsGate = new Promise<void>((resolve) => (open = resolve));
    const run = reminders.refreshPostReminders(u, true, queries(), { now: NOW });
    await vi.waitFor(() => expect(h.postsRead).toBe(1));
    await kept.pushAfterSignedOut();
    h.posts = [post("a", SUNDAY)];
    open();
    await run;
    expect(ids()).toEqual([]);
    expect(h.scheduleCalls).toBe(0);
  });

  it("on a sign-out while they are being set: what was set is taken back", async () => {
    const Notifications = await import("expo-notifications");
    const real = Notifications.scheduleNotificationAsync;
    let signedOut: Promise<void> | null = null;
    const meanwhile = vi.spyOn(Notifications, "scheduleNotificationAsync").mockImplementation(async (request) => {
      signedOut ??= kept.pushAfterSignedOut();
      return real(request);
    });
    try {
      const u = fresh();
      await reminders.refreshPostReminders(u, true, withPosts(u, [post("a", SUNDAY)]), { now: NOW });
      await signedOut;
    } finally {
      meanwhile.mockRestore();
    }
    expect(signedOut).not.toBeNull();
    expect(ids()).toEqual([]);
  });

  it("on a sign-out while a run reads, a run asked for meanwhile, waiting its turn, sets nothing either", async () => {
    const u = fresh();
    let open!: () => void;
    h.postsGate = new Promise<void>((resolve) => (open = resolve));
    h.posts = [post("a", SUNDAY)];
    const reading = reminders.refreshPostReminders(u, true, queries(), { now: NOW });
    await vi.waitFor(() => expect(h.postsRead).toBe(1));
    // A return to the app, and a post heard, while it reads: each waits its turn.
    const waiting = reminders.refreshPostReminders(u, true, queries(), { now: NOW });
    const posted = reminders.notePosted(u, true, queries(), at(2027, 3, 1, 8).getTime(), { now: NOW });
    await kept.pushAfterSignedOut();
    open();
    await Promise.all([reading, waiting, posted]);
    expect(ids()).toEqual([]);
    expect(h.scheduleCalls).toBe(0);
  });

  it("forgets what it heard of the member once they have signed out", async () => {
    const u = fresh();
    h.posts = [post("a", SUNDAY)];
    const cache = queries();
    await reminders.refreshPostReminders(u, true, cache, { now: NOW });
    expect(h.postsRead).toBe(1);
    cache.map.clear();
    await kept.pushAfterSignedOut();
    // Signed in again within the hours what was read would stand for: read afresh, not taken from the member who left.
    await reminders.refreshPostReminders(u, true, cache, { now: at(2027, 3, 1, 10) });
    expect(h.postsRead).toBe(2);
    expect(ids()).toHaveLength(5);
    expect(kept.signOutCount()).toBeGreaterThan(0);
  });

  it("never throws, and leaves the web alone", async () => {
    h.platform.OS = "web";
    h.scheduled = [{ identifier: "vintage.post.2027-03-02", content: {}, trigger: null }];
    await expect(kept.cancelPostReminders()).resolves.toBeUndefined();
    expect(all()).toEqual(["vintage.post.2027-03-02"]);
    h.platform.OS = "ios";
    const Notifications = await import("expo-notifications");
    const broken = vi.spyOn(Notifications, "getAllScheduledNotificationsAsync").mockRejectedValue(new Error("no"));
    try {
      await expect(kept.cancelPostReminders()).resolves.toBeUndefined();
    } finally {
      broken.mockRestore();
    }
  });
});

describe("kept with the tabs", () => {
  it("waits a few seconds after the tabs arrive, then on each return to the app, and stops when they go", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(NOW);
    const u = fresh();
    h.client = withPosts(u, [post("a", SUNDAY)]);
    reminders.usePostReminders(u, true, null);
    await settle();
    expect(h.scheduleCalls).toBe(0);
    await vi.advanceTimersByTimeAsync(reminders.POST_REMINDER_FIRST_RUN_MS - 1);
    await settle();
    expect(h.scheduleCalls).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    await settle();
    expect(ids()).toHaveLength(5);
    // Gone from the phone (taken back elsewhere); a return to the app sets them again.
    h.scheduled = [];
    // Coming back from what is only the system's (Control Center): no return.
    appState("inactive");
    appState("active");
    await settle();
    expect(ids()).toEqual([]);
    appState("background");
    appState("active");
    await settle();
    expect(ids()).toHaveLength(5);
    // Unmounted (signed out): a return does nothing.
    for (const cleanup of h.cleanups.splice(0)) cleanup();
    h.scheduled = [];
    appState("background");
    appState("active");
    await settle();
    expect(ids()).toEqual([]);
  });

  it("takes every one back at once for a member no longer let in, though the tabs leave for the gate straight after", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(NOW);
    const u = fresh();
    h.client = withPosts(u, [post("a", SUNDAY)]);
    await reminders.refreshPostReminders(u, true, h.client as QueryClient, { now: NOW });
    expect(ids()).toHaveLength(5);
    h.scheduled.push({ identifier: "another.app.notice", content: { body: "keep" }, trigger: null });
    // Suspended: TabsLayout runs the hooks with approved false, then redirects and unmounts at once.
    reminders.usePostReminders(u, false, null);
    for (const cleanup of h.cleanups.splice(0)) cleanup();
    await settle();
    expect(all()).toEqual(["another.app.notice"]);
    expect(h.asked).toBe(0);
  });

  it("does nothing until the profile is read", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const u = fresh();
    h.client = withPosts(u, [post("a", SUNDAY)]);
    reminders.usePostReminders(u, null, null);
    reminders.usePostReminders(null, true, null);
    await vi.advanceTimersByTimeAsync(10_000);
    await settle();
    expect(h.cleanups).toHaveLength(0);
    expect(ids()).toEqual([]);
  });

  it("is mounted after On this day's, before the tabs decide where the member belongs", () => {
    const layout = code("app/(tabs)/_layout.tsx");
    const body = layout.slice(layout.indexOf("export default function TabsLayout("), layout.indexOf("function TabHeader("));
    const day = body.indexOf("useDayNotices(");
    const remind = body.indexOf("usePostReminders(");
    expect(remind).toBeGreaterThan(day);
    expect(remind).toBeLessThan(body.indexOf("if (session === null) return"));
    expect(body.replace(/\s+/g, " ")).toContain(
      'usePostReminders( session?.user?.id, profileLoaded ? profile?.status === "approved" : null, profile?.approved_at ?? profile?.created_at ?? null, );',
    );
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

describe("in Settings", () => {
  const settings = code("app/settings.tsx");

  it("offers Reminders to post after On this day from this iPhone, where it is offered, on until turned off, in the app's words", () => {
    const row = settings.slice(settings.indexOf("<Text style={styles.prefLabel}>Reminders to post</Text>") - 200);
    expect(settings.indexOf("Reminders to post</Text>")).toBeGreaterThan(settings.indexOf('accessibilityLabel="On this day from this iPhone"'));
    expect(settings.indexOf("Reminders to post</Text>")).toBeLessThan(settings.indexOf("<Text style={styles.settingLabel}>Appearance</Text>"));
    expect(row).toMatch(/^[\s\S]*?\{dayOffered \? \(\s*<View style=\{styles\.prefRow\}>/);
    expect(row.replace(/\s+/g, " ")).toContain(
      "In the evening, after a couple of days without a photograph, a quiet word to bring one. At most three a week, and none on a day you post.",
    );
    expect(row).toMatch(/<Switch\s+value=\{remindOn\}\s+onValueChange=\{\(on\) => void toggleRemind\(on\)\}\s+accessibilityLabel="Reminders to post"/);
    expect(settings).toMatch(/const \[remindOn, setRemindOn\] = useState\(\(\) => readPostReminderSwitch\(userId\)\);/);
  });

  it("takes every reminder back at once when it is turned off, and asks for notifications only from the member's own tap", () => {
    const toggle = settings.slice(settings.indexOf("const toggleRemind = async"), settings.indexOf("const savedPrivate"));
    expect(toggle).toMatch(
      /if \(!on\) \{\s*setRemindOn\(false\);\s*writePostReminderSwitch\(userId, false\);\s*await cancelPostReminders\(\);\s*return;\s*\}/,
    );
    expect(toggle).toMatch(/if \(status === "undetermined" && before\.canAskAgain\) status = await askForNotices\(userId\);[\s\S]*?if \(status !== "granted"\) return;\s*setRemindOn\(true\);\s*writePostReminderSwitch\(userId, true\);/);
    expect(toggle).toMatch(/finally \{\s*asking\.current = false;\s*void refreshPostReminders\(userId, approvedRef\.current, queryClient\);\s*\}/);
  });

  it("sets the phone's own notices at once when the member allows notifications from Settings' own link", () => {
    const turnOn = settings.slice(settings.indexOf("const turnOnNotices = async"), settings.indexOf("const toggleDay = async"));
    expect(turnOn).toMatch(
      /finally \{\s*asking\.current = false;\s*setNotices\(await noticePermission\(\)\);\s*void refreshDayNotices\(userId, approvedRef\.current, queryClient, \{ force: true \}\);\s*void refreshPostReminders\(userId, approvedRef\.current, queryClient\);\s*\}/,
    );
  });

  it("no longer says On this day from this iPhone is off until it is turned on", () => {
    const row = settings.slice(settings.indexOf("<Text style={styles.prefLabel}>On this day from this iPhone</Text>"), settings.indexOf('accessibilityLabel="On this day from this iPhone"'));
    expect(row).not.toMatch(/\boff\b|turn it on|until you/i);
  });
});

describe("in the source", () => {
  it("asks for nothing, and reaches VINTAGE only through the api, as On this day does", () => {
    const src = code("src/memories/postReminders.ts");
    expect(src).not.toMatch(/requestPermissionsAsync|askForNotices|registerForPush/);
    expect(src).not.toMatch(/supabase|\bfetch\(/);
    expect(src).toContain('import { fetchUserPosts } from "@/api/posts";');
    // The outbox is listened to, never changed.
    expect(src).toContain('import { getPendingPosts, subscribePendingPosts } from "@/uploads/store";');
    expect(src).not.toMatch(/from "@\/uploads"|enqueuePost/);
  });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * The member's phone over `days` days from 21 February 2027: each moment
 * (9:00, 18:30, 19:00, 20:00, 22:00) delivers the reminders due, then the
 * member posts when `posts` says so (heard as Share is), or the app comes
 * back to the front. Returns the days a reminder came on.
 */
async function live(
  userId: string,
  cache: QueryClient,
  list: ReturnType<typeof post>[],
  days: number,
  postsNow: (moment: { now: Date; came: boolean }) => boolean,
): Promise<string[]> {
  const delivered: string[] = [];
  for (let d = 0; d < days; d++) {
    for (const [hour, minute] of [[9, 0], [18, 30], [19, 0], [20, 0], [22, 0]]) {
      const now = at(2027, 2, 21 + d, hour, minute);
      h.scheduled = h.scheduled.filter((s) => {
        const t = s.trigger as { year: number; month: number; day: number; hour: number; minute: number } | null;
        if (!t || !s.identifier.startsWith("vintage.post.")) return true;
        const due = new Date(t.year, t.month - 1, t.day, t.hour, t.minute).getTime() <= now.getTime();
        if (due) delivered.push(s.identifier.slice("vintage.post.".length));
        return !due;
      });
      const posted = list.some((p) => dayOf(new Date(p.created_at)) === dayOf(now));
      if (!posted && postsNow({ now, came: delivered.includes(dayOf(now)) })) {
        list.unshift(post(`p${d}-${hour}`, now));
        await reminders.notePosted(userId, true, cache, now.getTime(), { now });
      } else {
        await reminders.refreshPostReminders(userId, true, cache, { now });
      }
    }
  }
  return delivered;
}

const dayNumbers = (list: string[]) => list.map((s) => Math.round(new Date(`${s}T12:00:00`).getTime() / 86_400_000));

/** The most reminders that came in any seven days running. */
function worstWeek(list: string[]): number {
  const nums = dayNumbers(list);
  let worst = 0;
  for (const first of nums) worst = Math.max(worst, nums.filter((n) => n >= first && n < first + 7).length);
  return worst;
}

function appState(state: string): void {
  for (const listener of [...h.appListeners]) listener(state);
}

/**
 * Lets every promise under way settle: nothing on the way to the phone
 * waits on a timer, so the microtask queue drained before the next turn
 * of the loop is all of it (setImmediate is never faked here).
 */
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

/** A library that answers counts from the photographs given, held until `gate` opens. */
function library(photos: { at: Date }[], gate: Promise<void> = Promise.resolve()): LibrarySource {
  return {
    count: async ({ from, to }: TimeRange, subtype?: "screenshot") => {
      await gate;
      if (subtype === "screenshot") return 0;
      return photos.filter((p) => p.at.getTime() >= from && p.at.getTime() < to).length;
    },
    page: async ({ range, first }: PageRequest) => {
      await gate;
      const inRange = photos.filter((p) => p.at.getTime() >= range.from && p.at.getTime() < range.to);
      return {
        prints: inRange.slice(0, first).map((p) => ({ id: `a-${p.at.getTime()}`, uri: "", width: 1, height: 1, takenAt: p.at.getTime(), subtypes: [] })),
        hasNextPage: inRange.length > first,
      };
    },
    oldest: async () => (photos.length ? Math.min(...photos.map((p) => p.at.getTime())) : null),
  } as unknown as LibrarySource;
}
