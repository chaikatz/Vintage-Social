import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The first hundred keys, the app's side (src/api/keys.ts, migration
 * 0057): each call's database function and arguments; what each does
 * where the server has no 0057 yet (a read answers null and is not asked
 * again for a while, a change says the server isn't ready); any other
 * refusal passed on as it came, for the screen's own words; what the
 * Wallet card's function answers, as the key screen takes it; and the
 * demo, which keeps the database's rules in its words. The rules
 * themselves are tested against PostgreSQL (supabase/tests/37_keys_0057.sql).
 */

const h = vi.hoisted(() => ({
  demo: false,
  calls: [] as unknown[][],
  answers: {} as Record<string, { data: unknown; error: unknown }>,
  /** An answer worked out per call, ahead of `answers`. */
  answer: null as null | ((fn: string, args: unknown) => { data: unknown; error: unknown } | undefined),
  invoked: [] as unknown[][],
  invokeAnswer: { data: null, error: null } as { data: unknown; error: unknown },
}));

vi.mock("@/lib/env", () => ({
  isDemoMode: () => h.demo,
  isSupabaseConfigured: () => true,
  requireEnv: () => ({ supabaseUrl: "https://proj.supabase.co", supabaseAnonKey: "anon-key" }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: async (fn: string, args?: unknown) => {
      h.calls.push(args === undefined ? [fn] : [fn, args]);
      return (
        h.answer?.(fn, args) ??
        h.answers[fn] ?? { data: null, error: { code: "PGRST202", message: `Could not find the function public.${fn}` } }
      );
    },
    functions: {
      invoke: async (name: string, options?: unknown) => {
        h.invoked.push([name, options]);
        return h.invokeAnswer;
      },
    },
  },
}));

const api = await import("@/api/keys");
const {
  FOUNDING_REREAD_EVERY,
  KEYS_NOT_READY,
  admitByCode,
  admitMember,
  createEvent,
  demoDoorCode,
  endFoundingRun,
  fetchEvents,
  fetchKeys,
  fetchMyKey,
  fetchWalletPass,
  foundingRunNow,
  issueFoundingKeys,
  issueKey,
  reportMyKeyLost,
  resetDemoKeys,
  setKeyStatus,
  startFoundingRun,
  walletAnswer,
  watchFoundingRun,
} = api;
const { forgetRpcMissing } = await import("@/api/rpcMissing");
const { errorMessage } = await import("@/utils/errorMessage");
const { DOOR_CODE, todayIso } = await import("@/utils/keys");
const demo = await import("@/demo/store");
const { DEMO_IDS } = await import("@/demo/fixtures");

const missing = (fn: string) => ({ data: null, error: { code: "42883", message: `function public.${fn}() does not exist` } });

const RECORD = {
  id: "k1",
  key_no: 14,
  status: "issued",
  holder: { id: "u1", username: "ana", full_name: "Ana Duarte", avatar_url: "u1/a.jpg", member_no: 14, status: "approved" },
  issued_at: "2026-12-20T19:30:00+00:00",
  issued_by: "vintage",
  status_changed_at: "2026-12-20T19:30:00+00:00",
  created_at: "2026-12-20T19:30:00+00:00",
  has_chip: false,
};

const ADMISSION = {
  outcome: "admitted",
  member: { id: "u1", username: "ana", full_name: "Ana Duarte", avatar_url: null },
  key_no: 14,
  key_status: "issued",
  key_status_at: "2026-12-20T19:30:00+00:00",
  entered_at: "2026-12-21T21:14:00+00:00",
  admitted: 3,
};

beforeEach(() => {
  h.demo = false;
  h.calls = [];
  h.answers = {};
  h.answer = null;
  h.invoked = [];
  h.invokeAnswer = { data: null, error: null };
  forgetRpcMissing();
  endFoundingRun();
  resetDemoKeys();
  demo.demoReset();
});

describe("each call asks its own function, with its own arguments", () => {
  it("the member's own key: my_key, read with a default for anything missing", async () => {
    h.answers.my_key = { data: { id: "k1", key_no: 14, issued_at: "2026-12-20T19:30:00+00:00" }, error: null };
    expect(await fetchMyKey()).toEqual({ id: "k1", key_no: 14, issued_at: "2026-12-20T19:30:00+00:00" });
    h.answers.my_key = { data: null, error: null };
    expect(await fetchMyKey()).toBeNull();
    h.answers.my_key = { data: { key_no: 3 }, error: null };
    expect(await fetchMyKey()).toEqual({ id: "", key_no: 3, issued_at: "" });
    h.answers.my_key = { data: { id: "k1" }, error: null };
    expect(await fetchMyKey()).toBeNull();
    expect(h.calls).toEqual([["my_key"], ["my_key"], ["my_key"], ["my_key"]]);
  });

  it("reporting it lost: report_my_key_lost, its Nº", async () => {
    h.answers.report_my_key_lost = { data: 14, error: null };
    expect(await reportMyKeyLost()).toBe(14);
    expect(h.calls).toEqual([["report_my_key_lost"]]);
  });

  it("every key: admin_list_keys, each read with defaults, anything that is not a key left out", async () => {
    h.answers.admin_list_keys = {
      data: [RECORD, { key_no: 2, status: "weird" }, "nonsense", { id: "x" }],
      error: null,
    };
    expect(await fetchKeys()).toEqual([
      RECORD,
      {
        id: "",
        key_no: 2,
        status: "made",
        holder: null,
        issued_at: null,
        issued_by: null,
        status_changed_at: "",
        created_at: "",
        has_chip: false,
      },
    ]);
    h.answers.admin_list_keys = { data: null, error: null };
    expect(await fetchKeys()).toEqual([]);
    expect(h.calls).toEqual([["admin_list_keys"], ["admin_list_keys"]]);
  });

  it("issuing: admin_issue_key with the Nº and the member", async () => {
    h.answers.admin_issue_key = { data: RECORD, error: null };
    expect(await issueKey(14, "u1")).toEqual(RECORD);
    expect(h.calls).toEqual([["admin_issue_key", { p_key_no: 14, p_member: "u1" }]]);
  });

  it("marking: admin_set_key_status with the Nº and lost or revoked", async () => {
    h.answers.admin_set_key_status = { data: { ...RECORD, status: "lost" }, error: null };
    expect((await setKeyStatus(14, "lost")).status).toBe("lost");
    expect((await setKeyStatus(14, "revoked")).status).toBe("lost");
    expect(h.calls).toEqual([
      ["admin_set_key_status", { p_key_no: 14, p_status: "lost" }],
      ["admin_set_key_status", { p_key_no: 14, p_status: "revoked" }],
    ]);
  });

  it("the evenings: admin_list_events and admin_create_event", async () => {
    const evening = { id: "e1", name: "First evening", held_on: "2026-12-19", created_at: "2026-12-17T10:00:00+00:00", admitted: 4 };
    h.answers.admin_list_events = { data: [evening, { id: "e2" }, 7], error: null };
    expect(await fetchEvents()).toEqual([evening, { id: "e2", name: "", held_on: "", created_at: "", admitted: 0 }]);
    h.answers.admin_create_event = { data: { ...evening, admitted: 0 }, error: null };
    expect(await createEvent("First evening", "2026-12-19")).toEqual({ ...evening, admitted: 0 });
    expect(h.calls).toEqual([["admin_list_events"], ["admin_create_event", { p_name: "First evening", p_held_on: "2026-12-19" }]]);
  });

  it("Reception: reception_admit with the evening and the code, reception_admit_member with the evening and the member", async () => {
    h.answers.reception_admit = { data: ADMISSION, error: null };
    h.answers.reception_admit_member = { data: { ...ADMISSION, key_no: null, key_status: null, key_status_at: null }, error: null };
    expect(await admitByCode("e1", "VK1ABC")).toEqual(ADMISSION);
    expect((await admitMember("e1", "u1")).key_no).toBeNull();
    expect(h.calls).toEqual([
      ["reception_admit", { p_event: "e1", p_code: "VK1ABC" }],
      ["reception_admit_member", { p_event: "e1", p_member: "u1" }],
    ]);
  });

  it("an admission read with defaults: an outcome it does not know is a card it does not know", async () => {
    h.answers.reception_admit = { data: { outcome: "what", admitted: "x" }, error: null };
    expect(await admitByCode("e1", "x")).toEqual({
      outcome: "unknown_code",
      member: null,
      key_no: null,
      key_status: null,
      key_status_at: null,
      entered_at: null,
      admitted: 0,
    });
  });

  it("the Wallet card: wallet-pass, with an empty body", async () => {
    h.invokeAnswer = { data: { pass: "UEsDBA==", serial: "k1" }, error: null };
    expect(await fetchWalletPass()).toEqual({ kind: "ready", pass: "UEsDBA==", serial: "k1" });
    expect(h.invoked).toEqual([["wallet-pass", { body: {} }]]);
  });
});

describe("a server without 0057", () => {
  it("answers each read with null, notes it, and does not ask again for a while", async () => {
    for (const [read, fn] of [
      [fetchMyKey, "my_key"],
      [fetchKeys, "admin_list_keys"],
      [fetchEvents, "admin_list_events"],
    ] as const) {
      for (const code of ["PGRST202", "42883"]) {
        forgetRpcMissing();
        h.calls = [];
        h.answers[fn] = { data: null, error: { code, message: "no such function" } };
        expect(await read()).toBeNull();
        expect(await read()).toBeNull();
        expect(h.calls, fn).toEqual([[fn]]);
      }
    }
  });

  it("says each change isn't ready on the server, in words an alert shows as they are", async () => {
    const changes: [() => Promise<unknown>, string][] = [
      [() => reportMyKeyLost(), "report_my_key_lost"],
      [() => issueKey(14, "u1"), "admin_issue_key"],
      [() => setKeyStatus(14, "lost"), "admin_set_key_status"],
      [() => createEvent("First evening", "2026-12-19"), "admin_create_event"],
      [() => admitByCode("e1", "VK1"), "reception_admit"],
      [() => admitMember("e1", "u1"), "reception_admit_member"],
    ];
    for (const [change, fn] of changes) {
      h.answers[fn] = missing(fn);
      await expect(change(), fn).rejects.toThrow(KEYS_NOT_READY);
    }
    expect(errorMessage(new Error(KEYS_NOT_READY), "fallback")).toBe(KEYS_NOT_READY);
  });
});

describe("any other refusal", () => {
  it("is thrown as it came: a read, for the screen to say it could not load", async () => {
    const refusal = { code: "42501", message: "Admins only" };
    h.answers.admin_list_keys = { data: null, error: refusal };
    h.answers.my_key = { data: null, error: { code: "08006", message: "connection lost" } };
    h.answers.admin_list_events = { data: null, error: refusal };
    await expect(fetchKeys()).rejects.toBe(refusal);
    await expect(fetchMyKey()).rejects.toMatchObject({ code: "08006" });
    await expect(fetchEvents()).rejects.toBe(refusal);
    // Not taken for a missing function: asked again next time.
    await expect(fetchKeys()).rejects.toBe(refusal);
    expect(h.calls.filter(([fn]) => fn === "admin_list_keys")).toHaveLength(2);
  });

  it("and a change, in the database's own words (P0001), which the alert shows", async () => {
    const refusal = { code: "P0001", message: "Nº 014 is already issued." };
    h.answers.admin_issue_key = { data: null, error: refusal };
    let caught: unknown;
    await issueKey(14, "u1").catch((err) => (caught = err));
    expect(caught).toBe(refusal);
    expect(errorMessage(caught, "No key was issued. Try again in a moment.")).toBe("Nº 014 is already issued.");
  });
});

describe("issuing the first hundred at once, while it is under way", () => {
  it("is taken at the first tap, before anything is read, and a second tap starts nothing until it is over", () => {
    let told = 0;
    const stop = watchFoundingRun(() => (told += 1));
    expect(foundingRunNow()).toBeNull();
    expect(startFoundingRun()).toBe(true);
    expect(foundingRunNow()).toEqual({ phase: "reading" });
    // A second tap, or Admin → Keys opened again: nothing new, and the run is as it was.
    const reading = foundingRunNow();
    expect(startFoundingRun()).toBe(false);
    expect(foundingRunNow()).toBe(reading);
    expect(told).toBe(1);
    endFoundingRun();
    expect(foundingRunNow()).toBeNull();
    expect(told).toBe(2);
    expect(startFoundingRun()).toBe(true);
    expect(told).toBe(3);
    // No longer told once it has stopped asking.
    stop();
    endFoundingRun();
    expect(told).toBe(3);
  });

  it("issues each key in turn through admin_issue_key, counting how far it has come, keeping the first refusal", async () => {
    const taken = { code: "P0001", message: "Nº 005 is already issued." };
    const holds = { code: "P0001", message: "They already hold Nº 002." };
    h.answer = (fn, args) => {
      if (fn !== "admin_issue_key") return undefined;
      const keyNo = (args as { p_key_no: number }).p_key_no;
      if (keyNo === 5) return { data: null, error: taken };
      if (keyNo === 17) return { data: null, error: holds };
      return { data: { ...RECORD, key_no: keyNo }, error: null };
    };
    const todo = Array.from({ length: 23 }, (_, i) => ({ keyNo: i + 1, memberId: `m${i + 1}` }));
    expect(startFoundingRun()).toBe(true);
    const seen: unknown[] = [];
    const stop = watchFoundingRun(() => seen.push(foundingRunNow()));
    const rereadAt: unknown[] = [];
    const tally = await issueFoundingKeys(todo, () => rereadAt.push(foundingRunNow()));
    stop();

    expect(tally).toEqual({ issued: 21, refused: 2, first: { error: taken } });
    expect(errorMessage(tally.first?.error, "")).toBe("Nº 005 is already issued.");
    expect(h.calls).toEqual(todo.map((t) => ["admin_issue_key", { p_key_no: t.keyNo, p_member: t.memberId }]));
    expect(seen[0]).toEqual({ phase: "issuing", done: 0, total: 23 });
    expect(seen.slice(1)).toEqual(todo.map((_, i) => ({ phase: "issuing", done: i + 1, total: 23 })));
    // Read again after every ten, but not after the last: the page reads them itself at the end.
    expect(FOUNDING_REREAD_EVERY).toBe(10);
    expect(rereadAt).toEqual([
      { phase: "issuing", done: 10, total: 23 },
      { phase: "issuing", done: 20, total: 23 },
    ]);
    // Still under way until the page has read the keys and said so.
    expect(foundingRunNow()).toEqual({ phase: "issuing", done: 23, total: 23 });
    expect(startFoundingRun()).toBe(false);
    endFoundingRun();
    expect(foundingRunNow()).toBeNull();
  });

  it("goes on when a re-read cannot start, and with no re-read at all", async () => {
    h.answers.admin_issue_key = { data: RECORD, error: null };
    const todo = Array.from({ length: 12 }, (_, i) => ({ keyNo: i + 1, memberId: `m${i + 1}` }));
    const tally = await issueFoundingKeys(todo, () => {
      throw new Error("no");
    });
    expect(tally).toEqual({ issued: 12, refused: 0, first: null });
    expect(h.calls).toHaveLength(12);
    expect(await issueFoundingKeys(todo.slice(0, 2))).toEqual({ issued: 2, refused: 0, first: null });
  });
});

describe("what the Wallet card's function answers, as the key screen takes it", () => {
  /** A FunctionsHttpError as supabase-js hands it back: the response in `context`. */
  const httpError = (status: number, body: unknown) => {
    const err = new Error("Edge Function returned a non-2xx status code") as Error & { context: Response };
    err.name = "FunctionsHttpError";
    err.context = new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    return err;
  };

  it("a card: ready", async () => {
    expect(await walletAnswer({ pass: "UEsDBA==", serial: "k1" }, null)).toEqual({ kind: "ready", pass: "UEsDBA==", serial: "k1" });
  });

  it("an answer without a card: not ready", async () => {
    for (const data of [null, {}, { pass: "", serial: "k1" }, { pass: "UEsDBA==", serial: "" }, { pass: 7, serial: "k1" }, "text"]) {
      expect(await walletAnswer(data, null)).toEqual({ kind: "not_ready" });
    }
  });

  it("503 (no certificates yet, or no 0057) and 404 (not deployed): not ready", async () => {
    expect(await walletAnswer(null, httpError(503, { error: "wallet_not_ready" }))).toEqual({ kind: "not_ready" });
    expect(await walletAnswer(null, httpError(404, { code: "NOT_FOUND" }))).toEqual({ kind: "not_ready" });
  });

  it("403 no_key: no key; any other 403: not ready", async () => {
    expect(await walletAnswer(null, httpError(403, { error: "no_key" }))).toEqual({ kind: "no_key" });
    expect(await walletAnswer(null, httpError(403, { error: "something" }))).toEqual({ kind: "not_ready" });
    const unreadable = httpError(403, {});
    unreadable.context = new Response("<html>", { status: 403 });
    expect(await walletAnswer(null, unreadable)).toEqual({ kind: "not_ready" });
  });

  it("401 and any other status: thrown", async () => {
    const signedOut = httpError(401, { error: "not_signed_in" });
    await expect(walletAnswer(null, signedOut)).rejects.toBe(signedOut);
    const failed = httpError(500, { error: "failed" });
    await expect(walletAnswer(null, failed)).rejects.toBe(failed);
  });

  it("a request that never reached it (no status): thrown", async () => {
    const offline = Object.assign(new Error("Failed to send a request to the Edge Function"), {
      name: "FunctionsFetchError",
      context: new TypeError("Network request failed"),
    });
    await expect(walletAnswer(null, offline)).rejects.toBe(offline);
    const bare = new Error("boom");
    await expect(walletAnswer(null, bare)).rejects.toBe(bare);
  });

  it("through fetchWalletPass", async () => {
    h.invokeAnswer = { data: null, error: httpError(503, { error: "wallet_not_ready" }) };
    expect(await fetchWalletPass()).toEqual({ kind: "not_ready" });
    h.invokeAnswer = { data: null, error: httpError(403, { error: "no_key" }) };
    expect(await fetchWalletPass()).toEqual({ kind: "no_key" });
  });
});

describe("the demo", () => {
  beforeEach(() => {
    h.demo = true;
  });

  const signIn = (who: "admin" | "elena") => demo.demoSignIn(who === "admin" ? "admin@demo.test" : "elena@demo.test");

  it("asks nothing of the server, and has no Wallet card", async () => {
    signIn("elena");
    await fetchMyKey();
    expect(await fetchWalletPass()).toEqual({ kind: "not_ready" });
    expect(h.calls).toEqual([]);
    expect(h.invoked).toEqual([]);
  });

  it("holds four keys: Nº 001 to 003 issued, Nº 004 lost by June", async () => {
    signIn("admin");
    const keys = (await fetchKeys()) ?? [];
    expect(keys.map((k) => [k.key_no, k.status, k.holder?.id])).toEqual([
      [1, "issued", DEMO_IDS.admin],
      [2, "issued", DEMO_IDS.elena],
      [3, "issued", DEMO_IDS.tomas],
      [4, "lost", DEMO_IDS.june],
    ]);
    expect(keys[0].issued_by).toBe("vintage");
    // Never a door code: the app's records have none.
    expect(JSON.stringify(keys)).not.toMatch(/door|VK1/);
    for (const n of [1, 2, 3]) expect(demoDoorCode(n)).toMatch(DOOR_CODE);
    expect(new Set([1, 2, 3].map(demoDoorCode)).size).toBe(3);
    expect(demoDoorCode(4)).toBeNull();
  });

  it("gives Elena her own key and nobody else's, and lets her report it lost, once", async () => {
    signIn("elena");
    expect(await fetchMyKey()).toMatchObject({ key_no: 2 });
    expect(await reportMyKeyLost()).toBe(2);
    expect(await fetchMyKey()).toBeNull();
    await expect(reportMyKeyLost()).rejects.toThrow("You don’t hold a key.");
  });

  it("keeps Keys and Reception for admins", async () => {
    signIn("elena");
    await expect(fetchKeys()).rejects.toThrow("Admins only");
    await expect(issueKey(9, DEMO_IDS.arthur)).rejects.toThrow("Admins only");
    await expect(fetchEvents()).rejects.toThrow("Admins only");
    await expect(admitMember("demo-evening-1", DEMO_IDS.arthur)).rejects.toThrow("Admins only");
  });

  it("issues as the database does, and refuses in its words", async () => {
    signIn("admin");
    await expect(issueKey(0, DEMO_IDS.arthur)).rejects.toThrow("A key’s number is from 1 to 100.");
    await expect(issueKey(101, DEMO_IDS.arthur)).rejects.toThrow("A key’s number is from 1 to 100.");
    await expect(issueKey(2, DEMO_IDS.arthur)).rejects.toThrow("Nº 002 is already issued.");
    await expect(issueKey(9, DEMO_IDS.elena)).rejects.toThrow("They already hold Nº 002.");
    await expect(issueKey(9, DEMO_IDS.ruby)).rejects.toThrow("Only an approved member can hold a key.");
    demo.demoSetSuspension(DEMO_IDS.clara, true, "test");
    await expect(issueKey(9, DEMO_IDS.clara)).rejects.toThrow("Only an approved member can hold a key.");

    // Nº 004 was lost: it can be issued again, as a new key with a new code.
    const issued = await issueKey(4, DEMO_IDS.arthur);
    expect(issued).toMatchObject({ key_no: 4, status: "issued", holder: { id: DEMO_IDS.arthur }, issued_by: "vintage" });
    expect(demoDoorCode(4)).toMatch(DOOR_CODE);
    const keys = (await fetchKeys()) ?? [];
    expect(keys.filter((k) => k.key_no === 4).map((k) => k.status)).toEqual(["issued", "lost"]);
    expect(new Set(keys.map((k) => k.id)).size).toBe(keys.length);
  });

  it("marks a live key lost or revoked, and only a live one", async () => {
    signIn("admin");
    await expect(setKeyStatus(3, "issued" as "lost")).rejects.toThrow("A key is marked lost or revoked.");
    await expect(setKeyStatus(9, "lost")).rejects.toThrow("Nº 009 isn’t issued.");
    expect(await setKeyStatus(3, "revoked")).toMatchObject({ key_no: 3, status: "revoked", holder: { id: DEMO_IDS.tomas } });
    await expect(setKeyStatus(3, "lost")).rejects.toThrow("Nº 003 isn’t issued.");
  });

  it("makes evenings, today's first among them, and refuses a name too long or a day that is not one", async () => {
    signIn("admin");
    expect(((await fetchEvents()) ?? []).map((e) => [e.name, e.held_on, e.admitted])).toEqual([["First evening", todayIso(), 0]]);
    await expect(createEvent("  ", "2026-12-19")).rejects.toThrow("An evening’s name is 1 to 60 characters.");
    await expect(createEvent("x".repeat(61), "2026-12-19")).rejects.toThrow("An evening’s name is 1 to 60 characters.");
    await expect(createEvent("Winter", "2026-02-30")).rejects.toThrow("Choose the evening’s date.");
    const made = await createEvent("  The winter evening ", "2099-01-02");
    expect(made).toMatchObject({ name: "The winter evening", held_on: "2099-01-02", admitted: 0 });
    expect(((await fetchEvents()) ?? [])[0].id).toBe(made.id);
  });

  it("admits at Reception as the database does: once, then already in since then", async () => {
    signIn("admin");
    const evening = "demo-evening-1";
    await expect(admitByCode("nope", demoDoorCode(2) ?? "")).rejects.toThrow("No such evening.");
    const code = demoDoorCode(2) ?? "";
    const first = await admitByCode(evening, ` ${code.toLowerCase()} `);
    expect(first).toMatchObject({ outcome: "admitted", member: { id: DEMO_IDS.elena, username: "elena.marchetti" }, key_no: 2, key_status: "issued", admitted: 1 });
    expect(first.entered_at).toBeTruthy();
    const again = await admitByCode(evening, code);
    expect(again).toMatchObject({ outcome: "already_in", entered_at: first.entered_at, admitted: 1 });
    // By hand too: the same once.
    expect(await admitMember(evening, DEMO_IDS.elena)).toMatchObject({ outcome: "already_in", entered_at: first.entered_at });
    expect(((await fetchEvents()) ?? [])[0].admitted).toBe(1);
  });

  it("answers a card it does not know, a key lost, and a holder no longer a member, and records none of them", async () => {
    signIn("admin");
    const evening = "demo-evening-1";
    expect(await admitByCode(evening, "VK1" + "0".repeat(64))).toMatchObject({ outcome: "unknown_code", member: null, key_no: null, admitted: 0 });
    expect(await admitByCode(evening, "not a code")).toMatchObject({ outcome: "unknown_code" });
    const tomas = demoDoorCode(3) ?? "";
    await setKeyStatus(3, "lost");
    expect(await admitByCode(evening, tomas)).toMatchObject({
      outcome: "key_not_live",
      member: { id: DEMO_IDS.tomas },
      key_no: 3,
      key_status: "lost",
      entered_at: null,
      admitted: 0,
    });
    demo.demoSetSuspension(DEMO_IDS.elena, true, "test");
    expect(await admitByCode(evening, demoDoorCode(2) ?? "")).toMatchObject({ outcome: "not_a_member", member: { id: DEMO_IDS.elena }, key_no: 2 });
    expect(await admitMember(evening, DEMO_IDS.elena)).toMatchObject({ outcome: "not_a_member", key_no: 2 });
    await expect(admitMember(evening, "nobody")).rejects.toThrow("No such member.");
    expect(((await fetchEvents()) ?? [])[0].admitted).toBe(0);
  });

  it("admits a member without a key by hand, with no Nº", async () => {
    signIn("admin");
    expect(await admitMember("demo-evening-1", DEMO_IDS.arthur)).toMatchObject({ outcome: "admitted", member: { id: DEMO_IDS.arthur }, key_no: null, admitted: 1 });
  });

  it("is put back as it was by resetDemoKeys", async () => {
    signIn("admin");
    await setKeyStatus(1, "lost");
    await createEvent("Another", "2099-01-01");
    await admitMember("demo-evening-1", DEMO_IDS.arthur);
    resetDemoKeys();
    expect(((await fetchKeys()) ?? []).map((k) => k.status)).toEqual(["issued", "issued", "issued", "lost"]);
    expect(((await fetchEvents()) ?? []).map((e) => [e.name, e.admitted])).toEqual([["First evening", 0]]);
  });
});
