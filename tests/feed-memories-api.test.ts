import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryObserver, focusManager, onlineManager } from "@tanstack/react-query";

/**
 * Today's memories, the app's read (src/api/memories.ts) and Home's query
 * of it (src/hooks/useFeedMemories.ts): what is asked of feed_memories
 * (migration 0059) and how; a post whose author the reader may not see
 * left out, as the feed leaves it out; the database without 0059 yet (build
 * 79 can reach members first), which is no memories, quietly, and not
 * asked again for a while; any other failure, which shows nothing and is
 * not tried again by itself; once a day, under the feed's own key, so a
 * block or an unfollow reads them again and a post deleted or reported
 * leaves them at once; a pull reads them again; a new day, a new read,
 * while the day that ended, still drawn, is followed and never asked
 * again; and the demo's two.
 */

const h = vi.hoisted(() => ({
  demo: false,
  calls: [] as unknown[][],
  answer: { data: [] as unknown, error: null as unknown },
}));

vi.mock("@/lib/env", () => ({
  isDemoMode: () => h.demo,
  isSupabaseConfigured: () => true,
  requireEnv: () => ({ supabaseUrl: "https://proj.supabase.co", supabaseAnonKey: "anon-key" }),
}));

// The read as supabase-js builds it: the function, then the columns, the order and the limit, then the answer.
vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (fn: string, args: unknown) => {
      h.calls.push(["rpc", fn, args]);
      const chain = {
        select: (columns: string) => {
          h.calls.push(["select", columns]);
          return chain;
        },
        order: (column: string, how: unknown) => {
          h.calls.push(["order", column, how]);
          return chain;
        },
        limit: (n: number) => {
          h.calls.push(["limit", n]);
          return Promise.resolve(h.answer);
        },
      };
      return chain;
    },
  },
}));

// The app's one clock listens for the app going to the background.
vi.mock("react-native", () => ({
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => {} }) },
  Platform: { OS: "ios", select: (choices: { ios?: unknown; default?: unknown }) => choices.ios ?? choices.default },
}));

const { FEED_MEMORIES, fetchFeedMemories } = await import("@/api/memories");
const { POST_WITH_AUTHOR } = await import("@/api/posts");
const { forgetRpcMissing } = await import("@/api/rpcMissing");
const { feedMemoriesKey, feedMemoriesQuery, heldDayQuery } = await import("@/hooks/useFeedMemories");
const { calendarDay, dayKey } = await import("@/utils/feedMemories");
const { removePostEverywhere } = await import("@/utils/postCache");
const { DEMO_IDS } = await import("@/demo/fixtures");

type Day = Parameters<typeof fetchFeedMemories>[1];
const lisbon = (year = 2026, month = 12, d = 17): Day => ({
  tz: "Europe/Lisbon",
  utc: false,
  today: { year, month, day: d },
  key: dayKey({ year, month, day: d }),
});

const row = (id: string, author: unknown = { id: "u2", username: "ana", full_name: null, avatar_url: null }) => ({
  id,
  author_id: "u2",
  media_path: `u2/${id}.jpg`,
  created_at: "2025-12-17T18:00:00.000Z",
  author,
});
const missing = (code: string) => ({ data: null, error: { code, message: "Could not find the function public.feed_memories(p_tz)" } });
const rpcCalls = () => h.calls.filter((c) => c[0] === "rpc");

beforeEach(() => {
  h.demo = false;
  h.calls = [];
  h.answer = { data: [], error: null };
  forgetRpcMissing();
});

describe("the read", () => {
  it("asks feed_memories in the member's zone for the feed's own columns, newest first, six at most", async () => {
    h.answer = { data: [row("p1"), row("p2")], error: null };
    const got = await fetchFeedMemories("me", lisbon());
    expect(got.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(FEED_MEMORIES).toBe("feed_memories");
    expect(h.calls).toEqual([
      ["rpc", "feed_memories", { p_tz: "Europe/Lisbon" }],
      ["select", POST_WITH_AUTHOR],
      ["order", "created_at", { ascending: false }],
      ["order", "id", { ascending: false }],
      ["limit", 6],
    ]);
  });

  it("leaves out a post whose author the reader may not see, as the feed does", async () => {
    h.answer = { data: [row("p1", null), row("p2")], error: null };
    expect((await fetchFeedMemories("me", lisbon())).map((p) => p.id)).toEqual(["p2"]);
  });

  it("asks nothing for nobody", async () => {
    expect(await fetchFeedMemories("", lisbon())).toEqual([]);
    expect(h.calls).toEqual([]);
  });

  for (const code of ["PGRST202", "42883"]) {
    it(`reads a database without 0059 (${code}) as no memories, and does not ask again for a while`, async () => {
      h.answer = missing(code);
      expect(await fetchFeedMemories("me", lisbon())).toEqual([]);
      expect(await fetchFeedMemories("me", lisbon())).toEqual([]);
      expect(rpcCalls()).toHaveLength(1);
      // Looked for again later (here, once forgotten): there by then, it answers.
      forgetRpcMissing();
      h.answer = { data: [row("p1")], error: null };
      expect((await fetchFeedMemories("me", lisbon())).map((p) => p.id)).toEqual(["p1"]);
      expect(rpcCalls()).toHaveLength(2);
    });
  }

  it("passes any other failure on, for the query to keep to itself", async () => {
    const boom = { code: "57014", message: "canceling statement due to statement timeout" };
    h.answer = { data: null, error: boom };
    await expect(fetchFeedMemories("me", lisbon())).rejects.toBe(boom);
    // And is asked again next time: only a missing function is left alone.
    h.answer = { data: [], error: null };
    await fetchFeedMemories("me", lisbon());
    expect(rpcCalls()).toHaveLength(2);
  });
});

describe("Home's query", () => {
  let client: QueryClient;
  let stop: (() => void) | undefined;
  beforeEach(() => {
    client = new QueryClient();
    // Listening to the app coming back and to the signal, as the app's provider has it.
    client.mount();
  });
  afterEach(() => {
    stop?.();
    stop = undefined;
    client.unmount();
    client.clear();
    focusManager.setFocused(undefined);
    onlineManager.setOnline(true);
  });

  const observe = (day: Day, userId = "me") => {
    const observer = new QueryObserver(client, feedMemoriesQuery(userId, day));
    stop = observer.subscribe(() => {});
    return observer;
  };
  const settled = (observer: { getCurrentResult(): { fetchStatus: string } }) =>
    vi.waitFor(() => expect(observer.getCurrentResult().fetchStatus).toBe("idle"));

  it("is kept under the feed's own key, then the day and the zone", () => {
    expect(feedMemoriesKey("me", lisbon())).toEqual(["feed", "me", "memories", "2026-12-17", "Europe/Lisbon"]);
    const q = feedMemoriesQuery("me", lisbon());
    expect(q.staleTime).toBe(Infinity);
    expect(q.retry).toBe(false);
    expect(q.refetchOnWindowFocus).toBe(false);
    expect(feedMemoriesQuery("", lisbon()).enabled).toBe(false);
  });

  it("reads once a day: not again on coming back to the app, nor when the signal returns", async () => {
    h.answer = { data: [row("p1")], error: null };
    const observer = observe(lisbon());
    await settled(observer);
    expect(observer.getCurrentResult().data?.map((p) => p.id)).toEqual(["p1"]);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await settled(observer);
    expect(rpcCalls()).toHaveLength(1);
  });

  it("without 0059: no memories, no failure, and nothing asked again", async () => {
    h.answer = missing("PGRST202");
    const observer = observe(lisbon());
    await settled(observer);
    const result = observer.getCurrentResult();
    expect(result.status).toBe("success");
    expect(result.data).toEqual([]);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await settled(observer);
    expect(rpcCalls()).toHaveLength(1);
  });

  it("another failure shows nothing and is not tried again by itself; only once the signal returns", async () => {
    h.answer = { data: null, error: { code: "500", message: "server error" } };
    const observer = observe(lisbon());
    await settled(observer);
    expect(observer.getCurrentResult().status).toBe("error");
    expect(observer.getCurrentResult().data).toBeUndefined();
    expect(rpcCalls()).toHaveLength(1);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await settled(observer);
    expect(rpcCalls()).toHaveLength(1);
    // The phone's signal back: one more try, and that is all.
    h.answer = { data: [row("p1")], error: null };
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(observer.getCurrentResult().data?.map((p) => p.id)).toEqual(["p1"]));
    await settled(observer);
    expect(rpcCalls()).toHaveLength(2);
  });

  it("a new day is a new read, and yesterday's are not shown while it is out", async () => {
    h.answer = { data: [row("p1")], error: null };
    const observer = observe(lisbon(2026, 12, 17));
    await settled(observer);
    let release!: () => void;
    h.answer = { data: [], error: null };
    const gate = new Promise<void>((r) => (release = r));
    const original = h.answer;
    // The next day's answer waits, so what is shown meanwhile can be seen.
    h.answer = gate.then(() => original) as unknown as typeof h.answer;
    observer.setOptions(feedMemoriesQuery("me", lisbon(2026, 12, 18)));
    expect(observer.getCurrentResult().data).toBeUndefined();
    release();
    await settled(observer);
    expect(observer.getCurrentResult().data).toEqual([]);
    expect(rpcCalls()).toHaveLength(2);
  });

  it("is read again when the feed is (a block, an unfollow), and loses a post deleted or reported at once", async () => {
    h.answer = { data: [row("p1"), row("p2")], error: null };
    const observer = observe(lisbon());
    await settled(observer);
    // A block: the member's page invalidates the feed, which reads the memories again with it.
    h.answer = { data: [row("p2")], error: null };
    await client.invalidateQueries({ queryKey: ["feed"] });
    await settled(observer);
    expect(rpcCalls()).toHaveLength(2);
    expect(observer.getCurrentResult().data?.map((p) => p.id)).toEqual(["p2"]);
    // Deleted, or reported: taken out by hand at once (the read after only confirms it).
    h.answer = { data: [], error: null };
    await removePostEverywhere(client, "p2");
    expect(observer.getCurrentResult().data?.map((p) => p.id) ?? []).toEqual([]);
  });

  it("is read again by a pull, Home tapped again or the return to the app (Home's refreshFromTop), once", async () => {
    h.answer = { data: [row("p1"), row("p2")], error: null };
    const observer = observe(lisbon());
    await settled(observer);
    // Taken down, or its author went private, since the morning's read.
    h.answer = { data: [row("p2")], error: null };
    await client.invalidateQueries({ queryKey: ["feed", "me", "memories"] });
    await settled(observer);
    expect(observer.getCurrentResult().data?.map((p) => p.id)).toEqual(["p2"]);
    expect(rpcCalls()).toHaveLength(2);
  });

  it("follows the day that ended, still drawn, as the cache holds it, and never asks for it again", async () => {
    h.answer = { data: [row("p1"), row("p2")], error: null };
    const today = observe(lisbon(2026, 12, 17));
    await settled(today);
    // Midnight: today's read moves to the 18th; the 17th, still drawn, is followed.
    const d17 = lisbon(2026, 12, 17);
    const d18 = lisbon(2026, 12, 18);
    const ended = heldDayQuery("me", d18, d17);
    expect(ended.ended).toBe(true);
    expect(ended.options.queryKey).toEqual(feedMemoriesKey("me", d17));
    expect(ended.options.enabled).toBe(false);
    const held = new QueryObserver(client, ended.options);
    const stopHeld = held.subscribe(() => {});
    h.answer = { data: [row("p9")], error: null };
    today.setOptions(feedMemoriesQuery("me", d18));
    await settled(today);
    expect(held.getCurrentResult().data?.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(rpcCalls()).toHaveLength(2);
    // A block reads everything again, a pull the memories, the signal returns: only the 18th is asked for, so
    // the server's answer for the day it is never lands under the 17th's key.
    await client.invalidateQueries();
    await client.invalidateQueries({ queryKey: ["feed", "me", "memories"] });
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await settled(today);
    // The 17th, the 18th, and the 18th again for the block and for the pull; the 17th's answer is as it was.
    expect(rpcCalls()).toHaveLength(4);
    expect(today.getCurrentResult().data?.map((p) => p.id)).toEqual(["p9"]);
    expect(held.getCurrentResult().data?.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(held.getCurrentResult().fetchStatus).toBe("idle");
    // A post of it deleted meanwhile goes from it at once.
    await removePostEverywhere(client, "p1");
    expect(held.getCurrentResult().data?.map((p) => p.id)).toEqual(["p2"]);
    stopHeld();
  });

  it("on the day itself, the held day's read is today's own, and Home is told of none", () => {
    const d17 = lisbon(2026, 12, 17);
    expect(heldDayQuery("me", d17, undefined)).toMatchObject({ ended: false, options: { queryKey: feedMemoriesKey("me", d17), enabled: false } });
    expect(heldDayQuery("me", d17, { ...d17 }).ended).toBe(false);
    // Another zone is another read, as another day is.
    expect(heldDayQuery("me", d17, { ...d17, tz: "America/New_York" }).ended).toBe(true);
  });
});

describe("the demo", () => {
  it("has two of its own for Elena: Tomas a year ago today, June two years ago today, newest first", async () => {
    h.demo = true;
    const now = new Date();
    const today: Day = { tz: "UTC", utc: false, today: calendarDay(now, false), key: dayKey(calendarDay(now, false)) };
    const elena = await fetchFeedMemories(DEMO_IDS.elena, today);
    expect(elena.map((p) => [p.id, p.author.username])).toEqual([
      ["demo-post-32", "tomas.lindqvist"],
      ["demo-post-33", "june.nakamura"],
    ]);
    // Arthur follows neither.
    expect(await fetchFeedMemories(DEMO_IDS.arthur, today)).toEqual([]);
    // Tomorrow, none.
    const tomorrow = calendarDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12), false);
    expect(await fetchFeedMemories(DEMO_IDS.elena, { ...today, today: tomorrow, key: dayKey(tomorrow) })).toEqual([]);
    expect(h.calls).toEqual([]);
  });
});
