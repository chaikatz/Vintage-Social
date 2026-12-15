import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Changing a username (after 1.3, migration 0056; the owner's request:
 * "we need to allow users to change their usernames").
 *
 * The app's side: the three calls (what Settings shows, the change, and
 * an old name followed to its member), each with what it does where the
 * server has no such function yet; the demo, which keeps the server's
 * rules in the server's words; the words and the days the screens say;
 * what the phone forgets after a change, so nothing shows the old name;
 * what a member's page asked for by a name draws (askedPage: the member,
 * another name, a read that failed, or "Member not found"); who an
 * admin's removal lookup finds; and, read from the source, the Username
 * row in Settings, the page that changes it, the member's page, Search's
 * Recent, and the removal card. The server's own rules are tested against
 * PostgreSQL (supabase/tests/36_usernames_0056.sql).
 */

const h = vi.hoisted(() => ({
  demo: false,
  calls: [] as unknown[][],
  answers: {} as Record<string, { data: unknown; error: unknown }>,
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
      return h.answers[fn] ?? { data: null, error: { code: "PGRST202", message: `Could not find the function public.${fn}` } };
    },
  },
}));

const { USERNAME_NOT_READY, changeUsername, fetchMyUsername, usernameFree, usernameNow } = await import("@/api/profiles");
const { forgetRpcMissing } = await import("@/api/rpcMissing");
const { errorMessage } = await import("@/utils/errorMessage");
const { USERNAME_WAIT_DAYS } = await import("@/utils/validation");
const {
  REVIEW_NAME,
  USERNAME_REFUSALS,
  USERNAME_SCREEN,
  afterUsernameChange,
  askedPage,
  askedPageReads,
  bareName,
  canSendUsername,
  changeRefusalWords,
  confirmChangeWords,
  isReservedUsername,
  keptUntil,
  removalLookup,
  shownUsernameProblem,
  spokenUsernameProblem,
  statusAfterChange,
  typedUsernameProblem,
  usernameHint,
  usernameRefusal,
  waitRefusal,
} = await import("@/utils/usernameChange");
const demo = await import("@/demo/store");
const { DEMO_IDS } = await import("@/demo/fixtures");
const { QueryClient } = await import("@tanstack/react-query");

const root = path.resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
/** The source without its comments, so prose is not taken for code. */
const code = (file: string) =>
  read(file)
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

const DAY = 86_400_000;
const status = (over: Partial<Parameters<typeof usernameHint>[0]> = {}) => ({
  username: "ana",
  can_change: true,
  kept: false,
  next_change_at: null,
  held: null,
  held_until: null,
  ...over,
});

beforeEach(() => {
  h.demo = false;
  h.calls = [];
  h.answers = {};
  forgetRpcMissing();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the three calls", () => {
  it("what Settings shows: the server's row, and nothing (no Username row) where it has no such function, asked again later", async () => {
    expect(await fetchMyUsername()).toBeNull();
    expect(await fetchMyUsername()).toBeNull();
    // Found missing once, not asked again for a while.
    expect(h.calls).toEqual([["my_username"]]);
    forgetRpcMissing();
    h.answers.my_username = {
      data: { username: "ana", can_change: true, kept: false, next_change_at: "2026-12-29T10:00:00+00:00", held: "ana.old", held_until: "2026-12-29T10:00:00+00:00" },
      error: null,
    };
    expect(await fetchMyUsername()).toEqual({
      username: "ana",
      can_change: true,
      kept: false,
      next_change_at: "2026-12-29T10:00:00+00:00",
      held: "ana.old",
      held_until: "2026-12-29T10:00:00+00:00",
    });
    // No profile: nothing to show.
    h.answers.my_username = { data: null, error: null };
    expect(await fetchMyUsername()).toBeNull();
    // Any other refusal is thrown, for the screen to say.
    h.answers.my_username = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
    await expect(fetchMyUsername()).rejects.toMatchObject({ code: "57014" });
  });

  it("the change: what was typed, trimmed and lowercased; the server's own words when it refuses; not ready where it has none", async () => {
    await expect(changeUsername("  Ana.New ")).rejects.toThrow(USERNAME_NOT_READY);
    expect(h.calls).toEqual([["change_username", { p_username: "ana.new" }]]);
    const taken = { code: "P0001", message: "That username is taken.", details: null, hint: null };
    h.answers.change_username = { data: null, error: taken };
    const refused = await changeUsername("ana.new").catch((err: unknown) => err);
    expect(refused).toBe(taken);
    // Shown as the server wrote it.
    expect(errorMessage(refused, "Your username is as it was. Try again in a moment.")).toBe("That username is taken.");
    h.answers.change_username = {
      data: { username: "ana.new", held: "ana", held_until: "2026-12-29T10:00:00+00:00", next_change_at: "2026-12-29T10:00:00+00:00" },
      error: null,
    };
    expect(await changeUsername("ana.new")).toEqual({
      username: "ana.new",
      held: "ana",
      held_until: "2026-12-29T10:00:00+00:00",
      next_change_at: "2026-12-29T10:00:00+00:00",
    });
  });

  it("every one of the server's sentences reaches the member as written, never the fallback", () => {
    for (const words of [...Object.values(USERNAME_REFUSALS), waitRefusal("2026-12-29T10:00:00Z"), USERNAME_NOT_READY]) {
      expect(errorMessage({ code: "P0001", message: words }, "fallback"), words).toBe(words);
    }
  });

  it("an old name followed: its member's name now, nothing for nothing typed, and nothing where the server has no such function", async () => {
    expect(await usernameNow("   ")).toBeNull();
    expect(h.calls).toEqual([]);
    expect(await usernameNow("Ana")).toBeNull();
    expect(h.calls).toEqual([["username_now", { p_username: "ana" }]]);
    forgetRpcMissing();
    h.answers.username_now = { data: "ana.new", error: null };
    expect(await usernameNow(" ANA ")).toBe("ana.new");
    h.answers.username_now = { data: null, error: null };
    expect(await usernameNow("ana")).toBeNull();
  });
});

describe("the field's check, as one types", () => {
  it("asks the forms' own check, and says nothing it could not ask", async () => {
    expect(await usernameFree("  ")).toBeNull();
    expect(h.calls).toEqual([]);
    h.answers.username_available = { data: false, error: null };
    expect(await usernameFree(" Ana ")).toBe(false);
    expect(h.calls).toEqual([["username_available", { p_username: "ana" }]]);
    h.answers.username_available = { data: true, error: null };
    expect(await usernameFree("ana.new")).toBe(true);
    h.answers.username_available = { data: null, error: { code: "57014", message: "timeout" } };
    expect(await usernameFree("ana.new")).toBeNull();
  });
});

describe("the demo keeps the server's rules", () => {
  beforeEach(() => {
    h.demo = true;
    demo.demoReset();
    demo.demoSignIn("elena@demo.test");
  });
  afterEach(() => demo.demoSignOut());

  it("a change, the 14 days, and the old name held for its member", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-15T12:00:00Z"), toFake: ["Date"] });
    expect(await fetchMyUsername()).toEqual(status({ username: "elena.marchetti" }));
    expect(await changeUsername(" Elena.M ")).toEqual({
      username: "elena.m",
      held: "elena.marchetti",
      held_until: "2026-12-29T12:00:00.000Z",
      next_change_at: "2026-12-29T12:00:00.000Z",
    });
    expect(demo.demoCurrentProfile()?.username).toBe("elena.m");
    // At once again: the day, as the server says it.
    await expect(changeUsername("elena.again")).rejects.toThrow("You can change your username again on 29 December.");
    // Her old name is hers alone: taken to everyone else, free to her.
    expect(demo.demoUsernameAvailable("elena.marchetti")).toBe(true);
    demo.demoSignIn("admin@demo.test");
    expect(demo.demoUsernameAvailable("elena.marchetti")).toBe(false);
    // An admin follows it to her name now.
    expect(await usernameNow("elena.marchetti")).toBe("elena.m");
  });

  it("refuses as the server refuses: taken, held, reserved, an admin's, the rule, her own", async () => {
    await expect(changeUsername("tomas.lindqvist")).rejects.toThrow(USERNAME_REFUSALS.taken);
    await expect(changeUsername("Support")).rejects.toThrow(USERNAME_REFUSALS.reserved);
    await expect(changeUsername("app.review")).rejects.toThrow(USERNAME_REFUSALS.reserved);
    // With a dot or an underscore first, last or doubled.
    for (const name of ["_admin", "admin_", "_vintage_", "vintage__social", "app_review_", "a.pp_review"]) {
      await expect(changeUsername(name), name).rejects.toThrow(USERNAME_REFUSALS.reserved);
    }
    // An admin's name with its dot moved or taken out; not while he is a member.
    demo.demoUpdateProfile(DEMO_IDS.tomas, { role: "admin" });
    await expect(changeUsername("tomaslindqvist")).rejects.toThrow(USERNAME_REFUSALS.taken);
    await expect(changeUsername("tomas_lindqvist_")).rejects.toThrow(USERNAME_REFUSALS.taken);
    demo.demoUpdateProfile(DEMO_IDS.tomas, { role: "member" });
    expect((await fetchMyUsername())?.next_change_at).toBeNull();
    await expect(changeUsername(".elena")).rejects.toThrow(USERNAME_REFUSALS.format);
    await expect(changeUsername("el")).rejects.toThrow(USERNAME_REFUSALS.format);
    await expect(changeUsername("Elena.Marchetti")).rejects.toThrow(USERNAME_REFUSALS.same);
    // Nothing changed for any of them.
    expect(demo.demoCurrentProfile()?.username).toBe("elena.marchetti");
    expect((await fetchMyUsername())?.next_change_at).toBeNull();
  });

  it("going back: inside the 14 days, ends the hold, holds nothing, and the wait stays where it was", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-15T12:00:00Z"), toFake: ["Date"] });
    await changeUsername("elena.m");
    vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
    expect(await changeUsername("elena.marchetti")).toEqual({
      username: "elena.marchetti",
      held: null,
      held_until: null,
      next_change_at: "2026-12-29T12:00:00.000Z",
    });
    // The name she left is anyone's at once.
    expect(demo.demoUsernameAvailable("elena.m")).toBe(true);
    await expect(changeUsername("elena.n")).rejects.toThrow("You can change your username again on 29 December.");
    // Fifteen days on, she may change again.
    vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
    expect((await changeUsername("elena.n")).username).toBe("elena.n");
  });

  it("a name with a dot last, as sign-up keeps it from an email: hers to go back to, though the rule would refuse it as new", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-15T12:00:00Z"), toFake: ["Date"] });
    demo.demoUpdateProfile(DEMO_IDS.elena, { username: "elena." });
    await changeUsername("elena.m");
    expect(await fetchMyUsername()).toMatchObject({ username: "elena.m", held: "elena." });
    expect((await changeUsername("elena.")).username).toBe("elena.");
    // An admin's own name with its dot moved is his to take.
    demo.demoSignIn("admin@demo.test");
    demo.demoUpdateProfile(DEMO_IDS.admin, { username: "the.keeper" });
    expect((await changeUsername("the_keeper")).username).toBe("the_keeper");
  });

  it("an admin follows a name to the member who left it, even when another has it now; a member does not", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-15T12:00:00Z"), toFake: ["Date"] });
    await changeUsername("elena.m");
    vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
    // The hold over, another member takes the name: here the admin, the demo's one other account.
    demo.demoSignIn("admin@demo.test");
    expect((await changeUsername("elena.marchetti")).username).toBe("elena.marchetti");
    expect(await usernameNow("elena.marchetti")).toBe("elena.m");
    demo.demoSignIn("elena@demo.test");
    expect(await usernameNow("elena.marchetti")).toBeNull();
  });

  it("a member follows a held name to its member, until the 14 days are over; the App Review account's name is kept", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-15T12:00:00Z"), toFake: ["Date"] });
    await changeUsername("elena.m");
    demo.demoSignOut();
    expect(await usernameNow("elena.marchetti")).toBeNull();
    demo.demoSignIn("admin@demo.test");
    demo.demoUpdateProfile(DEMO_IDS.admin, { role: "member" });
    expect(await usernameNow("elena.marchetti")).toBe("elena.m");
    vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
    expect(await usernameNow("elena.marchetti")).toBeNull();
    demo.demoUpdateProfile(DEMO_IDS.admin, { role: "admin" });
    expect(await usernameNow("elena.marchetti")).toBe("elena.m");
    // The review account.
    demo.demoUpdateProfile(DEMO_IDS.admin, { username: "app_review" });
    expect(await fetchMyUsername()).toMatchObject({ username: "app_review", can_change: false, kept: true });
    await expect(changeUsername("reviewer")).rejects.toThrow(USERNAME_REFUSALS.kept);
  });
});

describe("the words and the days", () => {
  it("the rule, the hold, the reserved words, and the wait are the server's (14 days)", () => {
    expect(USERNAME_WAIT_DAYS).toBe(14);
    expect(USERNAME_SCREEN).toEqual({
      rule: "3 to 24 lowercase letters, numbers, dots and underscores, as when you joined.",
      hold: "You can change your username once every 14 days. For 14 days after a change your old one is kept for you: nobody else can take it, links to it still open your profile in an up-to-date app, and you can go back to it.",
      after: "After that anyone can take it, and @mentions of it in captions and comments lead to them.",
      // Invitations are codes since 1.3; an old link is only closed (app/invites.tsx), never changed.
      link: "The invitations you send are codes, never your name. An old link from before invitations were made one at a time keeps its address, whatever your username becomes; you can close it in Invitations.",
    });
    expect(USERNAME_SCREEN.link).not.toMatch(/change it/i);
    expect(REVIEW_NAME).toBe("app_review");
    expect(bareName("_a.pp__review-")).toBe("appreview");
    // Every dot and underscore taken out, wherever it stands: first, last, doubled, inside a word.
    for (const name of [
      "admin", "vintage_social", "vintage.social", "app.store", "sign_up", "sign_in", "app_review", "app.review", "appreview",
      "admin_", "_admin", "vintage_", "_vintage_", "support_", "staff_", "vintage__social", "app_review_", "_app_review", "app__review", "a.pp_review",
    ]) {
      expect(isReservedUsername(name), name).toBe(true);
    }
    // A name that only contains a reserved word is not reserved: the owner's choice (APP_STORE_LAUNCH.md).
    for (const name of ["ana", "admin.ana", "vintage2", "app.reviews", "vintage.admins", "vintage_admin", "official.vintage", "administrator", "moderator", "admins"]) {
      expect(isReservedUsername(name), name).toBe(false);
    }
  });

  it("the refusals in the server's order: her own name held first, whatever the rule says of it; then the rule, taken, held, reserved, a lookalike", () => {
    const rules = (over: Partial<Parameters<typeof usernameRefusal>[1]> = {}) => ({
      current: "ana.new",
      takenByAnother: (n: string) => n === "ben",
      heldForAnother: (n: string) => n === "cal.old",
      heldForMe: (n: string) => n === "ana.",
      lookalikeNames: ["jane.doe", "vintage.house"],
      ...over,
    });
    expect(usernameRefusal("ana.", rules())).toBeNull();
    expect(usernameRefusal("dee.", rules())).toBe(USERNAME_REFUSALS.format);
    expect(usernameRefusal("ana.new", rules())).toBe(USERNAME_REFUSALS.same);
    expect(usernameRefusal("ben", rules())).toBe(USERNAME_REFUSALS.taken);
    expect(usernameRefusal("cal.old", rules())).toBe(USERNAME_REFUSALS.taken);
    expect(usernameRefusal("_admin", rules())).toBe(USERNAME_REFUSALS.reserved);
    expect(usernameRefusal("janedoe", rules())).toBe(USERNAME_REFUSALS.taken);
    expect(usernameRefusal("jane_doe_", rules())).toBe(USERNAME_REFUSALS.taken);
    expect(usernameRefusal("vintagehouse", rules())).toBe(USERNAME_REFUSALS.taken);
    expect(usernameRefusal("jane.does", rules())).toBeNull();
  });

  it("a change too soon is said with the day in the member's own time, from the moment the server sends as its detail", () => {
    const at = new Date(2026, 11, 29, 0, 30);
    const refused = { code: "P0001", message: waitRefusal(at.toISOString()), details: at.toISOString(), hint: null };
    expect(changeRefusalWords(refused, "fallback")).toBe("You can change your username again on 29 December.");
    expect(changeRefusalWords(refused, "fallback")).toBe(waitRefusal(at.toISOString(), { local: true }));
    // Without the moment (the demo, an older server), as written; any other refusal as written; nothing, the fallback.
    expect(changeRefusalWords({ code: "P0001", message: waitRefusal("2026-12-29T10:00:00Z"), details: null }, "fallback")).toBe(
      "You can change your username again on 29 December.",
    );
    expect(changeRefusalWords({ code: "P0001", message: "That username is taken.", details: "2026-12-29T10:00:00Z" }, "fallback")).toBe(
      "That username is taken.",
    );
    expect(changeRefusalWords({ code: "57014", message: "canceling statement due to statement timeout" }, "fallback")).toBe("fallback");
  });

  it("Settings' line: the rule, the day the next change can be made (in the member's own time), or the review account's", () => {
    const now = Date.parse("2026-12-15T12:00:00Z");
    expect(usernameHint(status(), now)).toBe("Change it once every 14 days.");
    const at = new Date(2026, 11, 29, 12).toISOString();
    expect(usernameHint(status({ next_change_at: at }), now)).toBe("You can change it again on 29 December.");
    // A day passed is no wait.
    expect(usernameHint(status({ next_change_at: new Date(now - DAY).toISOString() }), now)).toBe("Change it once every 14 days.");
    expect(usernameHint(status({ kept: true, can_change: false, username: "app_review" }), now)).toBe("This account’s username is kept.");
    expect(keptUntil(at)).toBe("Kept for you until 29 December.");
    // The server's refusal says the day in UTC, as the server keeps it.
    expect(waitRefusal("2026-12-29T23:30:00Z")).toBe("You can change your username again on 29 December.");
  });

  it("the confirming question names the new name and says what the change does", () => {
    expect(confirmChangeWords("ana", "ana.new")).toBe(
      "Your username becomes ana.new. ana is kept for you for 14 days: nobody else can take it, and links to it still open your profile in an up-to-date app. After that anyone can take it, and links to it stop reaching you. Your next change can be made in 14 days.",
    );
  });

  it("the moment a change is made, Settings' row has what the change answered", () => {
    const changed = { username: "ana.new", held: "ana", held_until: "2026-12-29T10:00:00Z", next_change_at: "2026-12-29T10:00:00Z" };
    expect(statusAfterChange(status(), changed)).toEqual({ ...status(), ...changed });
    expect(statusAfterChange(undefined, changed)).toBeUndefined();
    expect(statusAfterChange(null, changed)).toBeNull();
  });

  it("the field: the rule's words as one types", () => {
    expect(typedUsernameProblem("")).toBeNull();
    expect(typedUsernameProblem("ab")).toBe("Usernames need at least 3 characters.");
    expect(typedUsernameProblem("ana!")).toBe("Use lowercase letters, numbers, dots and underscores only.");
    expect(typedUsernameProblem("ana.")).toBe("Usernames can’t start or end with a dot.");
    expect(typedUsernameProblem("ana.new")).toBeNull();
    // Too short is said once the typing stops (settled is what was typed); the rule's other words at once.
    expect(shownUsernameProblem("a", "")).toBeNull();
    expect(shownUsernameProblem("ab", "a")).toBeNull();
    expect(shownUsernameProblem("ab", "ab")).toBe("Usernames need at least 3 characters.");
    expect(shownUsernameProblem("ab", "a", null, { finished: true })).toBe("Usernames need at least 3 characters.");
    expect(shownUsernameProblem("an!", "an")).toBe("Use lowercase letters, numbers, dots and underscores only.");
    expect(shownUsernameProblem(".ana", ".an")).toBe("Usernames can’t start or end with a dot.");
  });

  it("the field: a dot last is held back while it is typed (elena. on the way to elena.m), and said aloud only once she leaves the field", () => {
    const dot = "Usernames can’t start or end with a dot.";
    // Typing elena.m: nothing is shown at the dot, nor once the m follows it.
    expect(shownUsernameProblem("elena.", "elena")).toBeNull();
    expect(shownUsernameProblem("elena.m", "elena.")).toBeNull();
    expect(shownUsernameProblem("elena.m", "elena.m")).toBeNull();
    expect(shownUsernameProblem("ab.", "ab")).toBeNull();
    // Shown once the typing stops there, or she leaves the field (or presses Done).
    expect(shownUsernameProblem("elena.", "elena.")).toBe(dot);
    expect(shownUsernameProblem("elena.", "elena", null, { finished: true })).toBe(dot);
    // A dot first is never on the way to a name: said at once, shown and spoken.
    expect(shownUsernameProblem(".elena", ".elen")).toBe(dot);
    expect(spokenUsernameProblem(dot, ".elena", false)).toBe(dot);
    // Shown after the pause, but not said aloud while she may still be typing; said once she leaves the field.
    expect(spokenUsernameProblem(dot, "elena.", false)).toBeNull();
    expect(spokenUsernameProblem(dot, "elena.", true)).toBe(dot);
    expect(spokenUsernameProblem(null, "elena.m", false)).toBeNull();
    // Every other word is said as it appears.
    expect(spokenUsernameProblem("Usernames need at least 3 characters.", "ab", false)).toBe("Usernames need at least 3 characters.");
    expect(spokenUsernameProblem(USERNAME_REFUSALS.taken, "elena", false)).toBe(USERNAME_REFUSALS.taken);
  });

  it("the field: Save only for a new name by the rule, with no wait on (but a way back)", () => {
    const now = Date.parse("2026-12-15T12:00:00Z");
    // The name held for her, a dot last and all, is hers to go back to: nothing said, and Save may send it.
    const dotty = status({ username: "dotty2", held: "dotty.", held_until: new Date(now + DAY).toISOString(), next_change_at: new Date(now + DAY).toISOString() });
    expect(typedUsernameProblem("dotty.", dotty.held)).toBeNull();
    expect(shownUsernameProblem("dotty.", "dotty.", dotty.held)).toBeNull();
    expect(canSendUsername("dotty.", dotty, now)).toBe(true);
    expect(canSendUsername("dotty2.", dotty, now)).toBe(false);
    expect(canSendUsername("ana.new", status(), now)).toBe(true);
    expect(canSendUsername(" ANA ", status(), now)).toBe(false);
    expect(canSendUsername("ana.", status(), now)).toBe(false);
    expect(canSendUsername("ana.new", null, now)).toBe(false);
    expect(canSendUsername("ana.new", status({ can_change: false, kept: true }), now)).toBe(false);
    const waitingNow = status({ username: "ana.new", next_change_at: new Date(now + DAY).toISOString(), held: "ana", held_until: new Date(now + DAY).toISOString() });
    expect(canSendUsername("ana.newer", waitingNow, now)).toBe(false);
    expect(canSendUsername("ana", waitingNow, now)).toBe(true);
  });
});

describe("after a change", () => {
  it("forgets the pages kept under the old name and what an old name led to, then reads everything again", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["profile", "ana"], { id: "u1", username: "ana" });
    client.setQueryData(["profile", "ben"], { id: "u2", username: "ben" });
    client.setQueryData(["username-now", "ana"], null);
    client.setQueryData(["my-username", "u1"], status());
    client.setQueryData(["feed", "u1"], [{ id: "p1", author: { username: "ana" } }]);
    await afterUsernameChange(client, "ana");
    expect(client.getQueryState(["profile", "ana"])).toBeUndefined();
    expect(client.getQueryState(["username-now", "ana"])).toBeUndefined();
    // Every other page is read again: a row that names her reads her new name, Settings its row.
    expect(client.getQueryState(["my-username", "u1"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["profile", "ben"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["feed", "u1"])?.isInvalidated).toBe(true);
    client.clear();
    // And the photographs a thread keeps outside the pages, with their authors' names, before the pages are read
    // again (tests/api-query-shapes.test.ts: a thread has the new name at once).
    expect(code("src/utils/usernameChange.ts")).toMatch(
      /removeQueries\(\{ queryKey: \["username-now"\] \}\);\s*forgetSharedPosts\(\);\s*await queryClient\.invalidateQueries\(\);/,
    );
    // From the kept photographs' own module, which loads no client: this file stays light for what imports it.
    expect(code("src/utils/usernameChange.ts")).toMatch(/^import \{ forgetSharedPosts \} from "@\/api\/sharedPosts";$/m);
    expect(code("src/api/sharedPosts.ts")).toMatch(/^import type \{ PostWithAuthor \} from "@\/types\/db";$/m);
    expect(code("src/api/sharedPosts.ts").match(/^import /gm)).toHaveLength(1);
  });
});

describe("a page asked for by a name", () => {
  type Member = { id: string; username: string } | null;
  const read = <T,>(data: T | undefined, { isError = false, isFetched = data !== undefined } = {}) => ({ data, isError, isFetched });
  const unread = read<never>(undefined);
  const page = (asked: string, found: ReturnType<typeof read<Member>>, now = unread as ReturnType<typeof read<string | null>>, kept = unread as ReturnType<typeof read<Member>>, keptId?: string) =>
    askedPage(asked, { found, now, kept }, keptId);
  const ana = { id: "u1", username: "ana.new" };
  const other = { id: "u9", username: "ana" };

  it("asks username_now once nobody has the name, and the member a recent search kept once the name is not theirs", () => {
    expect(askedPageReads(unread)).toEqual({ now: false, kept: false });
    expect(askedPageReads(read<Member>(null))).toEqual({ now: true, kept: false });
    expect(askedPageReads(read<Member>(null), "u1")).toEqual({ now: true, kept: true });
    expect(askedPageReads(read<Member>(other))).toEqual({ now: false, kept: false });
    expect(askedPageReads(read<Member>(other), "u1")).toEqual({ now: false, kept: true });
    expect(askedPageReads(read<Member>({ id: "u1", username: "ana" }), "u1")).toEqual({ now: false, kept: false });
    expect(askedPageReads(unread, "u1")).toEqual({ now: false, kept: false });
  });

  it("the member who has the name, unless a recent search kept another", () => {
    expect(page("ana", read<Member>(other))).toEqual({ draw: "member" });
    expect(page("ana", read<Member>({ id: "u1", username: "ana" }), unread, unread, "u1")).toEqual({ draw: "member" });
    // Someone else has it now: the member it was kept for, under their name now, once read; never the other first.
    expect(page("ana", read<Member>(other), unread, unread, "u1")).toEqual({ draw: "waiting" });
    expect(page("ana", read<Member>(other), unread, read<Member>(ana), "u1")).toEqual({ draw: "go", to: "ana.new" });
    // The member kept cannot be read (a block, an account gone): who has the name now.
    expect(page("ana", read<Member>(other), unread, read<Member>(null), "u1")).toEqual({ draw: "member" });
  });

  it("nobody has the name: the member a recent search kept, else whoever it is held for, else not found once all have answered", () => {
    // The server follows it to its member.
    expect(page("Ana", read<Member>(null), read<string | null>("ana.new"))).toEqual({ draw: "go", to: "ana.new" });
    expect(page("ana", read<Member>(null))).toEqual({ draw: "waiting" });
    expect(page("ana", read<Member>(null), read<string | null>(null))).toEqual({ draw: "not found" });
    expect(page("ana", read<Member>(null), read<string | null>("ana"))).toEqual({ draw: "not found" });
    // The hold is over and nobody has taken the name, but Search handed over her id: her page all the same.
    expect(page("ana", read<Member>(null), read<string | null>(null), read<Member>(ana), "u1")).toEqual({ draw: "go", to: "ana.new" });
    expect(page("ana", read<Member>(null), read<string | null>(null), unread, "u1")).toEqual({ draw: "waiting" });
    // The member kept comes before whoever left the name since.
    expect(page("ana", read<Member>(null), read<string | null>("someone.else"), read<Member>(ana), "u1")).toEqual({ draw: "go", to: "ana.new" });
    // The member kept cannot be read: whoever it is held for, or not found.
    expect(page("ana", read<Member>(null), read<string | null>("someone.else"), read<Member>(null), "u1")).toEqual({ draw: "go", to: "someone.else" });
    expect(page("ana", read<Member>(null), read<string | null>(null), read<Member>(null), "u1")).toEqual({ draw: "not found" });
  });

  it("a read that failed says so, with the one to try again, never \"Member not found\"", () => {
    const failed = { data: undefined, isError: true, isFetched: true };
    expect(page("ana", failed)).toEqual({ draw: "failed", read: "found" });
    expect(page("ana", read<Member>(null), failed)).toEqual({ draw: "failed", read: "now" });
    expect(page("ana", read<Member>(null), read<string | null>(null), failed, "u1")).toEqual({ draw: "failed", read: "kept" });
    expect(page("ana", read<Member>(other), unread, failed, "u1")).toEqual({ draw: "failed", read: "kept" });
    // A read that answered once and fails again keeps its answer.
    expect(page("ana", { data: other, isError: true, isFetched: true })).toEqual({ draw: "member" });
  });
});

describe("an admin's removal lookup by a username", () => {
  const holder = { id: "u9", username: "ana" };
  const ana = { id: "u1", username: "ana.new" };

  it("finds who has the name, who left it, or both, and names them", () => {
    expect(removalLookup("ana", null, null)).toEqual({ found: "nobody" });
    expect(removalLookup("ana", holder, null)).toEqual({ found: "one", member: holder, formerly: null });
    expect(removalLookup("ana", null, ana)).toEqual({ found: "one", member: ana, formerly: "ana" });
    // Someone has it now and another member had it before: both, for the admin to choose.
    expect(removalLookup("ana", holder, ana)).toEqual({ found: "two", now: holder, before: ana });
    // The same member (she left it and went back): one.
    expect(removalLookup("ana", holder, holder)).toEqual({ found: "one", member: holder, formerly: null });
  });
});

describe("the screens", () => {
  it("Settings: a Username row under the portrait, from my_username, only once the server says, with its line under it", () => {
    const settings = code("app/settings.tsx");
    expect(settings).toMatch(/const usernameQ = useQuery\(\{\s*queryKey: \["my-username", userId\],\s*queryFn: fetchMyUsername,\s*enabled: Boolean\(userId\),\s*\}\);/);
    expect(settings).toMatch(/\{usernameQ\.data && \(usernameQ\.data\.can_change \|\| usernameQ\.data\.kept\) \? \(/);
    expect(settings).toMatch(/onPress=\{\(\) => router\.push\("\/username"\)\}\s*disabled=\{!usernameQ\.data\.can_change\}\s*accessibilityRole="button"/);
    expect(settings).toMatch(/<Text style=\{styles\.settingLabel\}>Username<\/Text>/);
    expect(settings).toMatch(/\{usernameQ\.data\.can_change \? <Feather name="chevron-right" size=\{16\} color=\{colors\.inkFaint\} \/> : null\}/);
    expect(settings).toMatch(/<Text style=\{styles\.settingHint\}>\{usernameHint\(usernameQ\.data\)\}<\/Text>/);
    // Under Change photograph, before Name.
    expect(settings.indexOf("Change photograph")).toBeLessThan(settings.indexOf('router.push("/username")'));
    expect(settings.indexOf('router.push("/username")')).toBeLessThan(settings.indexOf('<TextField label="Name"'));
    // In the theme's own inks, light and dark alike.
    expect(settings).toMatch(/\n {2}usernameValue: \{ flexShrink: 1, fontSize: 15, color: colors\.inkSoft \},/);
  });

  it("the page: its own screen, a field like the others, Save asked first, and everything read again after", () => {
    expect(code("app/_layout.tsx")).toMatch(/<Stack\.Screen name="username" options=\{\{ title: "Username" \}\} \/>/);
    const page = code("app/username.tsx");
    expect(page).toMatch(/^export \{ RecoverPageWithBack as ErrorBoundary \} from "@\/navigation\/Recover";$/m);
    expect(page).toMatch(/queryKey: \["my-username", userId\],\s*queryFn: fetchMyUsername,/);
    // Lowercased as typed, never capitalised or corrected, never offered a saved login's name.
    expect(page).toMatch(/onChangeText=\{\(text\) => setTyped\(text\.toLowerCase\(\)\)\}/);
    for (const prop of ['autoCapitalize="none"', "autoCorrect={false}", 'autoComplete="off"', "spellCheck={false}", "maxLength={24}"]) {
      expect(page, prop).toContain(prop);
    }
    expect(page).not.toMatch(/textContentType/);
    expect(page).toMatch(
      /const problem = status\s*\? \(shownUsernameProblem\(typed, settled, status\.held, \{ finished \}\) \?\? \(taken \? USERNAME_REFUSALS\.taken : null\)\)\s*: null;/,
    );
    expect(page).toMatch(/error=\{problem\}/);
    // Finished with the field once she leaves it (Done leaves it too), and not while she is in it.
    expect(page).toMatch(/const \[finished, setFinished\] = useState\(false\);/);
    expect(page).toMatch(/onFocus=\{\(\) => setFinished\(false\)\}\s*onBlur=\{\(\) => setFinished\(true\)\}/);
    // Said aloud as it appears, a dot last only once she has left the field.
    expect(page).toMatch(/const spoken = spokenUsernameProblem\(problem, typed, finished\);/);
    expect(page).toMatch(/useEffect\(\(\) => \{\s*if \(spoken\) AccessibilityInfo\.announceForAccessibility\(spoken\);\s*\}, \[spoken\]\);/);
    expect(page.match(/announceForAccessibility\(/g)).toHaveLength(1);
    // Whether it is free, once the typing stops, and only for a new name by the rule.
    expect(page).toMatch(/const settled = useDebounced\(name, 400\);/);
    expect(page).toMatch(/queryKey: \["username-free", settled\],\s*queryFn: \(\) => usernameFree\(settled\),\s*enabled: askFree,/);
    expect(page).toMatch(/const sendable = status != null && canSendUsername\(typed, status\) && !taken && !busy;/);
    expect(page).toMatch(/accessibilityLabel="New username"/);
    expect(page).toMatch(/<Button title="Save" onPress=\{ask\} disabled=\{!sendable\} loading=\{busy\} \/>/);
    expect(page).toMatch(/showAlert\("Change your username\?", confirmChangeWords\(status\.username, name\), \[/);
    expect(page).toMatch(/showAlert\("Couldn’t change it", changeRefusalWords\(err, "Your username is as it was\. Try again in a moment\."\)\);/);
    // Changed: Settings' row has the answer at once, the old name's pages forgotten, the session's profile read
    // afresh (not joined to a read from before the change), then back to Settings only while the page is in front.
    expect(page).toMatch(
      /changed = await changeUsername\(next\);[\s\S]*?queryClient\.setQueryData<UsernameStatus \| null>\(\["my-username", userId\], \(prev\) => statusAfterChange\(prev, changed\)\);\s*void afterUsernameChange\(queryClient, old\);\s*await refreshProfile\(\{ fresh: true \}\)\.catch\(\(\) => false\);[\s\S]*?if \(!front\.current\) return;\s*if \(router\.canGoBack\(\)\) router\.back\(\);\s*else router\.replace\("\/settings"\);/,
    );
    expect(page).toMatch(/useFocusEffect\(\s*useCallback\(\(\) => \{\s*front\.current = true;\s*return \(\) => \{\s*front\.current = false;\s*\};\s*\}, \[\]\),\s*\);/);
    // While the 14 days run, no field and no Save: the line above says the day; the way back stays.
    expect(page).toMatch(/\{waiting\(status\) \? null : \(\s*<>\s*<TextField/);
    // The way back to a name kept, with until when, and its state said.
    expect(page).toMatch(/\{status\.held && status\.held_until \? \(/);
    expect(page).toMatch(/accessibilityRole="button"\s*accessibilityState=\{\{ disabled: busy \}\}/);
    // While the username is read: the page's shape.
    expect(page).toMatch(/<Bone style=\{styles\.boneNow\} \/>/);
    expect(page).toMatch(/<Text style=\{styles\.hint\}>\{keptUntil\(status\.held_until\)\}<\/Text>/);
    for (const words of ["USERNAME_SCREEN.hold", "USERNAME_SCREEN.after", "USERNAME_SCREEN.link"]) expect(page).toContain(`{${words}}`);
    // The server not ready: said, and nothing to fill in.
    expect(page).toMatch(/<Text style=\{styles\.body\}>\{USERNAME_NOT_READY\}<\/Text>/);
  });

  it("a member's page: draws what askedPage decides, follows a name left to its member, and a recent search's name to the member it kept", () => {
    const page = code("app/user/[username].tsx");
    expect(page).toMatch(/const \{ username, id: keptId \} = useLocalSearchParams<\{ username: string; id\?: string \}>\(\);/);
    expect(page).toMatch(/const next = askedPageReads\(profileQ, keptId\);/);
    expect(page).toMatch(/queryKey: \["username-now", username\],\s*queryFn: \(\) => usernameNow\(username \?\? ""\),\s*enabled: Boolean\(username\) && next\.now,/);
    expect(page).toMatch(/queryKey: \["profile-by-id", keptId\],\s*queryFn: \(\) => fetchProfileById\(keptId \?\? ""\),\s*enabled: next\.kept,/);
    expect(page).toMatch(/const page = askedPage\(username \?\? "", \{ found: profileQ, now: movedQ, kept: keptQ \}, keptId\);/);
    expect(page).toMatch(/if \(moved\) router\.setParams\(\{ username: moved \}\);/);
    // Nothing of the member is read or drawn until askedPage says it is theirs.
    expect(page).toMatch(/const profile = page\.draw === "member" \? profileQ\.data : undefined;/);
    // A failed read says so, with that read tried again; "Member not found" only once askedPage says so.
    expect(page).toMatch(/const retry = page\.draw === "failed" \? \{ found: profileQ, now: movedQ, kept: keptQ \}\[page\.read\] : null;/);
    expect(page).toMatch(/\{retry \? \(\s*<LoadFailed what="this member" onRetry=\{\(\) => retry\.refetch\(\)\} \/>\s*\) : page\.draw === "not found" \? \(\s*<EmptyState title="Member not found" \/>/);
    // Recent says the name the member it kept has now.
    expect(page).toMatch(/if \(keptId && profile && profile\.id === keptId\) renameRecent\(keptId, profile\.username\);/);
  });

  it("Search opens a member with their id beside their name; an admin finds a member by a name they left", () => {
    expect(code("app/(tabs)/search.tsx")).toMatch(/router\.push\(\{ pathname: "\/user\/\[username\]", params: \{ username, id \} \}\);/);
    const card = code("src/components/admin/RemovalCard.tsx");
    expect(card).toMatch(/const \[holder, before\] = await Promise\.all\(\[fetchProfileByUsername\(asked\), usernameNow\(asked\)\]\);/);
    expect(card).toMatch(/const found = removalLookup\(asked, holder, leaver\);/);
    expect(card).toMatch(/showAlert\("Not found", "No member has or had that username\."\);/);
    expect(card).toMatch(/showAlert\(\s*"Two members",/);
    // The sheet names the member whose photographs it shows, and the name typed when it is one they have left.
    expect(card).toMatch(
      /<Text style=\{styles\.sheetWho\}>\s*<NamedWords words=\{\(name\) => `\$\{name\}’s photographs\.`\} name=\{sheet\.member\} size=\{15\} \/>\s*\{sheet\.formerly \? " " : null\}\s*\{sheet\.formerly \? <NamedWords words=\{\(name\) => `They had the username \$\{name\}\.`\} name=\{sheet\.formerly\} size=\{15\} \/> : null\}\s*<\/Text>/,
    );
  });

  it("the push function and the website are left as they are: they read the name a member has now", () => {
    expect(read("supabase/functions/push/index.ts")).not.toMatch(/username_now|username_changes/);
    expect(read("api/invite.ts")).not.toMatch(/username_now|username_changes/);
    // A notice opens a member's page by name; a name left still opens it while held (above).
    expect(code("src/utils/pushRoute.ts")).toMatch(/\/user\/\$\{/);
  });
});
