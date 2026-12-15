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
 * where a page asked for by an old name goes; and, read from the source,
 * the Username row in Settings, the page that changes it, the member's
 * page, Search's Recent, and an admin's removal lookup. The server's own
 * rules are tested against PostgreSQL (supabase/tests/36_usernames_0056.sql).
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
  REVIEW_NAMES,
  USERNAME_REFUSALS,
  USERNAME_SCREEN,
  afterUsernameChange,
  canSendUsername,
  confirmChangeWords,
  isReservedUsername,
  keptUntil,
  movedTo,
  typedUsernameProblem,
  usernameHint,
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

  it("refuses as the server refuses: taken, held, reserved, a house account's, the rule, her own", async () => {
    await expect(changeUsername("tomas.lindqvist")).rejects.toThrow(USERNAME_REFUSALS.taken);
    await expect(changeUsername("Support")).rejects.toThrow(USERNAME_REFUSALS.reserved);
    await expect(changeUsername("app.review")).rejects.toThrow(USERNAME_REFUSALS.reserved);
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
      hold: "You can change your username once every 14 days. For 14 days after a change your old one is kept for you: nobody else can take it, links to it still open your profile, and you can go back to it.",
      after: "After that anyone can take it, and @mentions of it in captions and comments lead to them.",
      link: "Your invitation link stays as it is. You can change it in Invitations.",
    });
    expect([...REVIEW_NAMES]).toEqual(["app_review", "app.review", "appreview"]);
    for (const name of ["admin", "vintage_social", "vintage.social", "app.store", "sign_up", "app_review", "appreview"]) {
      expect(isReservedUsername(name), name).toBe(true);
    }
    for (const name of ["ana", "admin.ana", "vintage2", "app.reviews"]) expect(isReservedUsername(name), name).toBe(false);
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

  it("the confirming question says what the change does", () => {
    expect(confirmChangeWords("ana")).toBe(
      "ana is kept for you for 14 days: nobody else can take it, and links to it still open your profile. After that anyone can take it, and links to it stop reaching you. Your next change can be made in 14 days.",
    );
  });

  it("the field: the rule's words as one types, and Save only for a new name by the rule, with no wait on (but a way back)", () => {
    const now = Date.parse("2026-12-15T12:00:00Z");
    expect(typedUsernameProblem("")).toBeNull();
    expect(typedUsernameProblem("ab")).toBe("Usernames need at least 3 characters.");
    expect(typedUsernameProblem("ana!")).toBe("Use lowercase letters, numbers, dots and underscores only.");
    expect(typedUsernameProblem("ana.")).toBe("Usernames can’t start or end with a dot.");
    expect(typedUsernameProblem("ana.new")).toBeNull();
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
  });
});

describe("a page asked for by a name", () => {
  it("goes to the member who left it while it is held, or to the member a recent search kept, and otherwise stays", () => {
    // Nobody has the name; the server follows it to its member.
    expect(movedTo("Ana", null, "ana.new")).toBe("ana.new");
    // Still being read, or nobody to follow it to: stays (Member not found once read).
    expect(movedTo("ana", undefined, "ana.new")).toBeNull();
    expect(movedTo("ana", null, null)).toBeNull();
    expect(movedTo("ana", null, "ana")).toBeNull();
    // Someone has it: stays, unless a recent search kept another member with it.
    expect(movedTo("ana", { id: "u9", username: "ana" }, null)).toBeNull();
    expect(movedTo("ana", { id: "u9", username: "ana" }, null, "u1", { id: "u1", username: "ana.new" })).toBe("ana.new");
    expect(movedTo("ana", { id: "u1", username: "ana" }, null, "u1", null)).toBeNull();
    // The member kept cannot be read (a block, an account gone): who has the name now.
    expect(movedTo("ana", { id: "u9", username: "ana" }, null, "u1", null)).toBeNull();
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
    expect(page).toMatch(/error=\{typedUsernameProblem\(typed\) \?\? \(taken \? USERNAME_REFUSALS\.taken : null\)\}/);
    // Whether it is free, once the typing stops, and only for a new name by the rule.
    expect(page).toMatch(/const settled = useDebounced\(name, 400\);/);
    expect(page).toMatch(/queryKey: \["username-free", settled\],\s*queryFn: \(\) => usernameFree\(settled\),\s*enabled: askFree,/);
    expect(page).toMatch(/const sendable = status != null && canSendUsername\(typed, status\) && !taken && !busy;/);
    expect(page).toMatch(/accessibilityLabel="New username"/);
    expect(page).toMatch(/<Button title="Save" onPress=\{ask\} disabled=\{!sendable\} loading=\{busy\} \/>/);
    expect(page).toMatch(/showAlert\("Change your username\?", confirmChangeWords\(status\.username\), \[/);
    expect(page).toMatch(/showAlert\("Couldn’t change it", errorMessage\(err, "Your username is as it was\. Try again in a moment\."\)\);/);
    // Changed: the old name's pages forgotten, the session's profile read again, then back to Settings.
    expect(page).toMatch(/await changeUsername\(next\);[\s\S]*?void afterUsernameChange\(queryClient, old\);\s*await refreshProfile\(\)\.catch\(\(\) => false\);[\s\S]*?router\.back\(\);/);
    // The way back to a name kept, with until when.
    expect(page).toMatch(/\{status\.held && status\.held_until \? \(/);
    expect(page).toMatch(/<Text style=\{styles\.hint\}>\{keptUntil\(status\.held_until\)\}<\/Text>/);
    for (const words of ["USERNAME_SCREEN.hold", "USERNAME_SCREEN.after", "USERNAME_SCREEN.link"]) expect(page).toContain(`{${words}}`);
    // The server not ready: said, and nothing to fill in.
    expect(page).toMatch(/<Text style=\{styles\.body\}>\{USERNAME_NOT_READY\}<\/Text>/);
  });

  it("a member's page: follows a name left to its member, and a recent search's name to the member it kept", () => {
    const page = code("app/user/[username].tsx");
    expect(page).toMatch(/const \{ username, id: keptId \} = useLocalSearchParams<\{ username: string; id\?: string \}>\(\);/);
    expect(page).toMatch(/queryKey: \["username-now", username\],\s*queryFn: \(\) => usernameNow\(username \?\? ""\),\s*enabled: Boolean\(username\) && profileQ\.isFetched && profileQ\.data === null,/);
    expect(page).toMatch(/queryKey: \["profile-by-id", keptId\],\s*queryFn: \(\) => fetchProfileById\(keptId \?\? ""\),\s*enabled: Boolean\(keptId\) && profile != null && profile\.id !== keptId,/);
    expect(page).toMatch(/if \(moved\) router\.setParams\(\{ username: moved \}\);/);
    // "Member not found" waits for the server's answer.
    expect(page).toMatch(/profileQ\.isFetched && !movedQ\.isLoading && !moved \? \(\s*<EmptyState title="Member not found" \/>/);
  });

  it("Search opens a member with their id beside their name; an admin finds a member by a name they left", () => {
    expect(code("app/(tabs)/search.tsx")).toMatch(/router\.push\(\{ pathname: "\/user\/\[username\]", params: \{ username, id \} \}\);/);
    const card = code("src/components/admin/RemovalCard.tsx");
    expect(card).toMatch(/let member = await fetchProfileByUsername\(asked\);\s*if \(!member\) \{\s*const now = await usernameNow\(asked\);\s*if \(now\) member = await fetchProfileByUsername\(now\);\s*\}/);
  });

  it("the push function and the website are left as they are: they read the name a member has now", () => {
    expect(read("supabase/functions/push/index.ts")).not.toMatch(/username_now|username_changes/);
    expect(read("api/invite.ts")).not.toMatch(/username_now|username_changes/);
    // A notice opens a member's page by name; a name left still opens it while held (above).
    expect(code("src/utils/pushRoute.ts")).toMatch(/\/user\/\$\{/);
  });
});
