import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { code, hooksAfterFirstReturn, root } from "./helpers/screenSource";

/**
 * The admins' Launch screen (app/admin/launch.tsx, admin_launch and the
 * circle functions of 0050): read for admins only, null before 0050 so
 * the screen says what it needs, circles written through the database's
 * own functions, and invitations given with the admins' existing one
 * (admin_set_invite_quota), quota plus the step, one tap. The demo answers
 * taps the way the database would.
 */

const h = vi.hoisted(() => ({
  demo: false,
  rpcs: [] as [string, Record<string, unknown> | undefined][],
  answer: (() => ({ data: null, error: null })) as (name: string, args?: Record<string, unknown>) => { data: unknown; error: unknown },
}));

vi.mock("@/lib/env", () => ({
  isDemoMode: () => h.demo,
  isSupabaseConfigured: () => true,
  requireEnv: () => ({ supabaseUrl: "https://proj.supabase.co", supabaseAnonKey: "anon-key" }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (name: string, args?: Record<string, unknown>) => {
      h.rpcs.push([name, args]);
      return Promise.resolve(h.answer(name, args));
    },
  },
}));

const launchApi = await import("@/api/launch");
const { fetchLaunch, saveCircle, markCircle, unmarkCircle, topUpInvitations, DEMO_LAUNCH, resetDemoLaunch } = launchApi;
const { forgetRpcMissing } = await import("@/api/rpcMissing");

beforeEach(() => {
  h.demo = false;
  h.rpcs = [];
  h.answer = () => ({ data: null, error: null });
  forgetRpcMissing();
  resetDemoLaunch();
});

describe("reading Launch", () => {
  it("asks admin_launch, and gives back what the database counted", async () => {
    h.answer = () => ({ data: DEMO_LAUNCH, error: null });
    expect(await fetchLaunch()).toEqual(DEMO_LAUNCH);
    expect(h.rpcs).toEqual([["admin_launch", undefined]]);
  });

  it("is null where the database has no such function yet (42883, PGRST202), and is not asked again for a while", async () => {
    for (const code of ["42883", "PGRST202"]) {
      forgetRpcMissing();
      h.rpcs = [];
      h.answer = () => ({ data: null, error: { code, message: "function public.admin_launch() does not exist" } });
      expect(await fetchLaunch()).toBeNull();
      expect(await fetchLaunch()).toBeNull();
      expect(h.rpcs).toHaveLength(1);
    }
  });

  it("throws any other refusal, for the screen to say it could not load", async () => {
    h.answer = () => ({ data: null, error: { code: "42501", message: "Admins only" } });
    await expect(fetchLaunch()).rejects.toMatchObject({ code: "42501" });
  });

  it("in the demo, reads its own copy and asks nothing", async () => {
    h.demo = true;
    const launch = await fetchLaunch();
    expect(launch).toEqual(DEMO_LAUNCH);
    expect(launch).not.toBe(DEMO_LAUNCH);
    expect(h.rpcs).toEqual([]);
    // Demo usernames, from the demo's own members.
    expect(DEMO_LAUNCH.circles[0].members.map((m) => m.username)).toContain("elena.marchetti");
  });
});

describe("writing circles, through the database's own functions", () => {
  it("adds, renames and resizes with admin_set_circle, marks with admin_mark_circle, takes out with admin_unmark_circle", async () => {
    h.answer = (name) =>
      name === "admin_set_circle"
        ? { data: 7, error: null }
        : name === "admin_mark_circle"
          ? { data: { marked: ["ana"], not_found: ["kim"] }, error: null }
          : { data: null, error: null };
    expect(await saveCircle(null, "Circle one", 120)).toBe(7);
    expect(await saveCircle(7, "Circle 1", 100)).toBe(7);
    expect(await markCircle(7, ["@ana", "kim"])).toEqual({ marked: ["ana"], not_found: ["kim"] });
    await unmarkCircle("member-id");
    expect(h.rpcs).toEqual([
      ["admin_set_circle", { p_circle: null, p_name: "Circle one", p_target: 120 }],
      ["admin_set_circle", { p_circle: 7, p_name: "Circle 1", p_target: 100 }],
      ["admin_mark_circle", { p_circle: 7, p_usernames: ["@ana", "kim"] }],
      ["admin_unmark_circle", { p_profile_id: "member-id" }],
    ]);
  });

  it("passes on the database's own words when it refuses", async () => {
    h.answer = () => ({ data: null, error: { code: "P0001", message: "There is a circle by that name." } });
    await expect(saveCircle(null, "Circle one", 5)).rejects.toMatchObject({ message: "There is a circle by that name." });
  });

  it("gives more invitations with the admins' existing function: the member's allowance plus the step", async () => {
    h.answer = (name, args) => (name === "admin_set_invite_quota" ? { data: args?.p_quota, error: null } : { data: null, error: null });
    expect(await topUpInvitations({ id: "member-id", invite_quota: 5 }, 5)).toBe(10);
    expect(h.rpcs).toEqual([["admin_set_invite_quota", { p_profile_id: "member-id", p_quota: 10 }]]);
  });
});

describe("the demo answers taps", () => {
  it("adds and renames a circle, refusing a name already used, as the database would", async () => {
    h.demo = true;
    const id = await saveCircle(null, "  Circle two  ", 30);
    expect((await fetchLaunch())!.circles.map((c) => [c.id, c.name, c.target])).toEqual([
      [1, "Circle one", 40],
      [id, "Circle two", 30],
    ]);
    await expect(saveCircle(null, "circle ONE", 5)).rejects.toThrow("There is a circle by that name.");
    await expect(saveCircle(null, "", 5)).rejects.toThrow("A circle’s name is 1 to 40 characters.");
    await expect(saveCircle(null, "Circle three", 0)).rejects.toThrow("A circle holds between 1 and 1000 people.");
  });

  it("marks only the demo's members, moving them from another circle, and hands back the rest", async () => {
    h.demo = true;
    const two = await saveCircle(null, "Circle two", 30);
    expect(await markCircle(two, ["@Elena.Marchetti", "ruby.calloway", "kim"])).toEqual({
      marked: ["elena.marchetti"],
      not_found: ["kim", "ruby.calloway"],
    });
    const launch = (await fetchLaunch())!;
    expect(launch.circles[0].members.map((m) => m.username)).not.toContain("elena.marchetti");
    expect(launch.circles[1].members.map((m) => m.username)).toEqual(["elena.marchetti"]);
    expect(launch.circles[1].marked).toBe(1);
  });

  it("gives more invitations, and the member leaves the list and its count", async () => {
    h.demo = true;
    const before = (await fetchLaunch())!;
    expect(before.invitations.out_total).toBe(2);
    const june = before.invitations.out.find((m) => m.username === "june.nakamura")!;
    expect(await topUpInvitations(june, before.invitations.step)).toBe(june.invite_quota + before.invitations.step);
    const after = (await fetchLaunch())!;
    expect(after.invitations.out.map((m) => m.username)).toEqual(["margot.dubois"]);
    expect(after.invitations.out_total).toBe(1);
  });

  it("holds nothing about a member out of invitations but what they were given and took up: not their followers, follows or posts", () => {
    const api = code("src/api/launch.ts");
    const shape = api.slice(api.indexOf("export interface LaunchOut {"), api.indexOf("}", api.indexOf("export interface LaunchOut {")));
    expect(shape).toContain("invite_quota: number;");
    expect(shape).toContain("used: number;");
    expect(shape).not.toMatch(/mutual|follow|posts/);
    for (const m of DEMO_LAUNCH.invitations.out) expect(Object.keys(m).sort()).toEqual(["avatar_url", "full_name", "id", "invite_quota", "used", "username"]);
  });
});

describe("the Launch screen", () => {
  const src = code("app/admin/launch.tsx");

  it("is for admins only, as every admin page is", () => {
    expect(src).toMatch(/const \{ isAdmin, profileLoaded \} = useSession\(\);/);
    const queries = src.match(/use(?:Infinite)?Query\(\{[\s\S]*?\n {2}\}\);/g) ?? [];
    expect(queries).toEqual(['useQuery({\n    queryKey: ["admin-launch"],\n    queryFn: fetchLaunch,\n    enabled: isAdmin,\n  });']);
    expect(src).toContain('if (profileLoaded && !isAdmin) return <Redirect href="/(tabs)" />;');
    expect(hooksAfterFirstReturn(src)).toEqual([]);
    expect(src).toMatch(/^export \{ RecoverPageWithBack as ErrorBoundary \} from "@\/navigation\/Recover";$/m);
  });

  it("says what it needs before 0050, a first read that failed says so with Try again, and a pull says what did not happen", () => {
    expect(src).toMatch(/data === null \? \(\s*<Text style=\{styles\.missing\}>Launch needs migration 0050\.<\/Text>/);
    expect(src).toMatch(/launch\.isError \? \(\s*<LoadFailed what="Launch" onRetry=\{\(\) => launch\.refetch\(\)\} \/>/);
    expect(src).toContain('.catch((err) => showAlert("Couldn’t refresh Launch", errorMessage(err, "Nothing changed. Try again in a moment.")));');
  });

  it("draws its four sections, in their words", () => {
    const titles = [...src.matchAll(/<Text style=\{styles\.title\} accessibilityRole="header">\s*([^<]+?)\s*<\/Text>/g)].map((m) => m[1]);
    expect(titles).toEqual(["Circles", "Out of invitations", "Applications", "New members"]);
    for (const words of [
      "Mark the members who belong to each circle. Only admins see a mark, and nothing is kept about anyone who is not a member.",
      "Members who have taken up every invitation they were given, the latest first. Anyone whose invitations an admin took down is left out.",
      "Their first seven days: members they follow who follow them back (${SETTLED.mutual}), photographs from the members they follow (${SETTLED.friends}), and their own (${SETTLED.posts}). Nothing they open or look at is counted.",
      "No circles yet.",
      "Nobody has run out.",
      "Nobody has joined in the last 30 days.",
      'title="Mark members"',
      'title="Size"',
      'title="Rename"',
      '"Hide members" : "Show members"',
      'title="Take out"',
      'title="Add a circle"',
      "{foundingLine(data.founding.limit, data.founding.last_number)}",
      "{applicationsLine(data.applications)}",
      'router.push("/admin/applications")',
      "subtitle={outLine(m)}",
      "const cut = data ? outCutLine(data.invitations.out.length, data.invitations.out_total) : null;",
      "{cut ? <Text style={[styles.line, styles.cut]}>{cut}</Text> : null}",
      "subtitle={newcomerLine(n, now)}",
    ]) {
      expect(src, words).toContain(words);
    }
    for (const words of [
      'showPrompt("A new circle", "Its name, as only admins will see it.",',
      'showPrompt(`How many people does ${typed} hold?`, "The number you are aiming for. It can change.",',
      'showPrompt(`Mark members of ${c.name}`, "Their usernames, separated by spaces or commas. Only members are marked.",',
      'showAlert(`Take ${member.username} out of ${c.name}?`, undefined, [',
      'showAlert("Marked", markedLine(result));',
    ]) {
      expect(src, words).toContain(words);
    }
  });

  it("gives more invitations in one tap, quota plus the step, and reads Launch and Members again", () => {
    expect(src).toContain("title={`Give ${data.invitations.step} more`}");
    expect(src).toContain("data.invitations.step > 0 ? (");
    expect(src).toContain("onPress={() => topUp.mutate({ member: m, step: data.invitations.step })}");
    expect(src).toContain("mutationFn: ({ member, step }: { member: LaunchOut; step: number }) => topUpInvitations(member, step),");
    expect(src).toContain('queryClient.invalidateQueries({ queryKey: ["admin-launch"] }),');
    expect(src).toContain('queryClient.invalidateQueries({ queryKey: ["admin-members"] }),');
    const api = code("src/api/launch.ts");
    expect(api).toContain("const quota = await setInviteQuota(member.id, member.invite_quota + step);");
    // No new write function for it: the existing one tells the member.
    expect(api.match(/\.rpc\("([a-z_]+)"/g)).toEqual(['.rpc("admin_launch"', '.rpc("admin_set_circle"', '.rpc("admin_mark_circle"', '.rpc("admin_unmark_circle"']);
  });

  it("says what did not happen, in the app's words", () => {
    for (const what of ["Couldn’t save the circle", "Couldn’t mark them", "Couldn’t take them out", "Couldn’t give more invitations"]) {
      expect(src, what).toContain(`showAlert("${what}", errorMessage(err, "Nothing changed. Try again in a moment."))`);
    }
  });

  it("writes no allowance and no exclamation mark", () => {
    expect(src).not.toMatch(/\b\d+ invitations?\b/);
    expect(src).not.toMatch(/[A-Za-z’.)]!(\s|"|$)/);
    expect(src).not.toMatch(/exclusive/i);
  });
});

describe("the dashboard, the stack and the types", () => {
  it("has a fifth row, Launch, read under Launch's own key, with its words while it cannot say more", () => {
    const src = code("app/admin/index.tsx");
    expect(src).toMatch(/const launch = useQuery\(\{\s*queryKey: \["admin-launch"\],\s*queryFn: fetchLaunch,\s*enabled: isAdmin,\s*\}\);/);
    expect(src).toContain('{ icon: "target" as const, title: "Launch", sub: launchLine, href: "/admin/launch" },');
    expect(src).toMatch(
      /const launchLine =\s*launch\.data === null\s*\? "Launch needs migration 0050"\s*: launch\.data\s*\? launchDashboardLine\(launch\.data\)\s*: launch\.isError\s*\? "Couldn’t read it just now"\s*: "\\u00a0";/,
    );
    // The default's prompt no longer names production's number.
    expect(readFileSync(path.join(root, "app/admin/index.tsx"), "utf8")).not.toMatch(/Production's default is \d+/);
  });

  it("declares Launch in the stack after Growth", () => {
    const layout = readFileSync(path.join(root, "app/_layout.tsx"), "utf8");
    expect(layout).toContain(
      '<Stack.Screen name="admin/growth" options={{ title: "Growth" }} />\n          <Stack.Screen name="admin/launch" options={{ title: "Launch" }} />',
    );
  });

  it("types every function Launch calls, as the client is typed", () => {
    const types = readFileSync(path.join(root, "src/types/db.ts"), "utf8");
    expect(types).toContain("admin_launch: { Args: Record<string, never>; Returns: unknown };");
    expect(types).toContain("admin_set_circle: { Args: { p_circle: number | null; p_name: string; p_target: number }; Returns: number };");
    expect(types).toContain("admin_mark_circle: { Args: { p_circle: number; p_usernames: string[] }; Returns: unknown };");
    expect(types).toContain("admin_unmark_circle: { Args: { p_profile_id: string }; Returns: undefined };");
  });

  it("holds the read among the read-only functions, and the writes out of it", async () => {
    const { READ_ONLY_RPCS } = await import("@/lib/unsignedRead");
    expect(READ_ONLY_RPCS).toContain("admin_launch");
    for (const write of ["admin_set_circle", "admin_mark_circle", "admin_unmark_circle"]) expect(READ_ONLY_RPCS).not.toContain(write);
  });
});
