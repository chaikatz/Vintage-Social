import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Release 1.2's three calls, as the app makes them: a member's word that
 * they are 18 or over (attest_adult, 0048), the day they opened the app
 * (note_presence, 0049), and the admins' Growth counts (admin_growth,
 * 0049). Each against a supabase client that answers as told: in demo
 * mode, where the function is missing, on any other error, and when it
 * works; with the exact function names and argument keys. What the
 * functions do in the database is proven on PostgreSQL
 * (supabase/tests/27_age_0048.sql, 28_presence_growth_0049.sql).
 */

const h = vi.hoisted(() => ({
  demo: false,
  calls: [] as { fn: string; args: unknown }[],
  answer: { data: null as unknown, error: null as unknown },
  throws: null as unknown,
}));

vi.mock("@/lib/env", () => ({
  isDemoMode: () => h.demo,
  isSupabaseConfigured: () => true,
  requireEnv: () => ({ supabaseUrl: "https://proj.supabase.co/", supabaseAnonKey: "anon-key" }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (fn: string, args?: unknown) => {
      h.calls.push({ fn, args });
      if (h.throws) return Promise.reject(h.throws);
      return Promise.resolve(h.answer);
    },
  },
}));

import { attestAdult, type AdultVia } from "@/api/age";
import { notePresence } from "@/api/presence";
import { DEMO_GROWTH, fetchGrowth, type Growth } from "@/api/growth";
import { forgetRpcMissing } from "@/api/rpcMissing";

const missing = { code: "PGRST202", message: "Could not find the function" };
const missingInPostgres = { code: "42883", message: "function does not exist" };
const failure = { code: "42501", message: "Admins only" };

beforeEach(() => {
  h.demo = false;
  h.calls = [];
  h.answer = { data: null, error: null };
  h.throws = null;
  forgetRpcMissing();
});

describe("attestAdult (attest_adult, 0048)", () => {
  it("asks attest_adult with p_via, for each place it is given", async () => {
    for (const via of ["apply", "invite", "waiting_room"] as AdultVia[]) await attestAdult(via);
    expect(h.calls).toEqual([
      { fn: "attest_adult", args: { p_via: "apply" } },
      { fn: "attest_adult", args: { p_via: "invite" } },
      { fn: "attest_adult", args: { p_via: "waiting_room" } },
    ]);
  });

  it("asks nothing in demo mode", async () => {
    h.demo = true;
    await expect(attestAdult("apply")).resolves.toBeUndefined();
    expect(h.calls).toEqual([]);
  });

  it("is nothing to record where the database has no such function, and is not asked again for a while", async () => {
    h.answer = { data: null, error: missing };
    await expect(attestAdult("invite")).resolves.toBeUndefined();
    await expect(attestAdult("invite")).resolves.toBeUndefined();
    expect(h.calls).toHaveLength(1);
    forgetRpcMissing();
    h.answer = { data: null, error: missingInPostgres };
    await expect(attestAdult("apply")).resolves.toBeUndefined();
    expect(h.calls).toHaveLength(2);
  });

  it("throws any other error", async () => {
    h.answer = { data: null, error: { code: "22023", message: "invalid:via" } };
    await expect(attestAdult("apply")).rejects.toEqual({ code: "22023", message: "invalid:via" });
  });
});

describe("notePresence (note_presence, 0049)", () => {
  it("asks note_presence with no arguments: noted", async () => {
    await expect(notePresence()).resolves.toBe("noted");
    expect(h.calls).toEqual([{ fn: "note_presence", args: undefined }]);
  });

  it("is noted in demo mode without asking", async () => {
    h.demo = true;
    await expect(notePresence()).resolves.toBe("noted");
    expect(h.calls).toEqual([]);
  });

  it("is missing where the database has no such function, and then is not asked for a while", async () => {
    h.answer = { data: null, error: missing };
    await expect(notePresence()).resolves.toBe("missing");
    await expect(notePresence()).resolves.toBe("missing");
    expect(h.calls).toHaveLength(1);
  });

  it("fails quietly on any other error, or when the request itself throws: it never throws", async () => {
    h.answer = { data: null, error: { code: "42501", message: "Not signed in" } };
    await expect(notePresence()).resolves.toBe("failed");
    h.throws = new Error("Network request failed");
    await expect(notePresence()).resolves.toBe("failed");
  });
});

describe("fetchGrowth (admin_growth, 0049)", () => {
  const growth: Growth = {
    ...DEMO_GROWTH,
    as_of: "2026-12-08T10:00:00.000Z",
    presence_since: null,
    activation: null,
  };

  it("asks admin_growth with no arguments, and gives back what it answers", async () => {
    h.answer = { data: growth, error: null };
    await expect(fetchGrowth()).resolves.toEqual(growth);
    expect(h.calls).toEqual([{ fn: "admin_growth", args: undefined }]);
  });

  it("gives the fixed demo counts in demo mode, some withheld, without asking", async () => {
    h.demo = true;
    await expect(fetchGrowth()).resolves.toBe(DEMO_GROWTH);
    expect(h.calls).toEqual([]);
    // Fewer than five, withheld: the demo shows how that reads.
    expect(DEMO_GROWTH.actives.day).toBeNull();
    expect(DEMO_GROWTH.actives.weekly.some((w) => w.actives === null)).toBe(true);
    // Rates and shares are fractions from 0 to 1, to two places.
    for (const share of [DEMO_GROWTH.activation?.rate, DEMO_GROWTH.posting.week_share, DEMO_GROWTH.posting.month_share,
      DEMO_GROWTH.invitations.within_14d.per_new_member]) {
      expect(share).not.toBeNull();
      expect(share!).toBeGreaterThanOrEqual(0);
      expect(share!).toBeLessThanOrEqual(1);
      expect(Math.round(share! * 100) / 100).toBe(share);
    }
  });

  it("gives demo counts that could all be true at once, as admin_growth would give them", () => {
    const { members, activation, actives, posting } = DEMO_GROWTH;
    // Eight Monday weeks, oldest first, ending with the week of as_of.
    expect(actives.weekly).toHaveLength(8);
    const starts = actives.weekly.map((w) => new Date(`${w.week_start}T00:00:00Z`));
    for (const [i, d] of starts.entries()) {
      expect(d.getUTCDay(), actives.weekly[i].week_start).toBe(1);
      if (i > 0) expect(d.getTime() - starts[i - 1].getTime()).toBe(7 * 86400000);
    }
    const asOf = new Date(DEMO_GROWTH.as_of).getTime();
    expect(asOf - starts[7].getTime()).toBeGreaterThanOrEqual(0);
    expect(asOf - starts[7].getTime()).toBeLessThan(7 * 86400000);
    // Activation's cohort joined between presence_since and a week ago, so within the last 30 days but not the last 7.
    const a = activation!;
    expect(a.cohort).toBeLessThanOrEqual(members.joined_30d - members.joined_7d);
    // An activated member met all three rules, and a count given is five or more.
    for (const n of [a.mutual_5, a.posts_3, a.days_3]) {
      expect(n).not.toBeNull();
      expect(n!).toBeGreaterThanOrEqual(a.activated!);
      expect(n!).toBeLessThanOrEqual(a.cohort);
    }
    expect(a.activated!).toBeGreaterThanOrEqual(5);
    expect(a.rate).toBe(Math.round((a.activated! / a.cohort) * 100) / 100);
    expect(posting.week_share).toBe(Math.round((posting.week_posted! / posting.week_actives!) * 100) / 100);
    expect(posting.month_share).toBe(Math.round((posting.month_posted! / posting.month_actives!) * 100) / 100);
  });

  it("is null where the database has no such function", async () => {
    h.answer = { data: null, error: missing };
    await expect(fetchGrowth()).resolves.toBeNull();
    await expect(fetchGrowth()).resolves.toBeNull();
    expect(h.calls).toHaveLength(1);
  });

  it("throws any other error, an admin's refusal among them", async () => {
    h.answer = { data: null, error: failure };
    await expect(fetchGrowth()).rejects.toEqual(failure);
  });
});
