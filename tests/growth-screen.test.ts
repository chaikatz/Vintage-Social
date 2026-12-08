import { describe, expect, it, vi } from "vitest";
import type { Growth } from "@/api/growth";
import {
  ACTIVATION_PENDING,
  countWords,
  dayWords,
  growthFootnote,
  growthSections,
  rateWords,
  ratioWords,
} from "@/utils/growthWords";
import { code, hooksAfterFirstReturn } from "./helpers/screenSource";

/**
 * The admins' Growth screen (admin_growth, 0049): plain numbers, and a
 * count drawn from opening days that the database withheld below five
 * reads "fewer than 5", never a number. Before 0049 the screen says what
 * it needs; before release day, activation says when it starts.
 */

vi.mock("react-native", () => ({
  Platform: { OS: "ios", select: (choices: { ios?: unknown; default?: unknown }) => choices.ios ?? choices.default },
  DynamicColorIOS: (pair: { light: string; dark: string }) => pair.light,
  StyleSheet: { create: <T,>(sheet: T) => sheet },
  View: "View",
  Text: "Text",
}));

const { GrowthSections } = await import("@/components/admin/GrowthSections");
const { createElement } = await import("react");
// React's own server renderer draws the sections here, with nothing on screen: react-dom ships no types of its own.
const server = "react-dom/server";
const { renderToString } = (await import(/* @vite-ignore */ server)) as { renderToString: (element: unknown) => string };

/** A small club's growth, with some counts withheld. */
const GROWTH: Growth = {
  as_of: "2026-12-08T09:00:00.000Z",
  presence_since: "2026-11-09T00:00:00.000Z",
  members: { total: 48, joined_7d: 3, joined_30d: 11 },
  joins_by_route: {
    invitation: { d7: 2, d30: 8, all: 31 },
    application: { d7: 1, d30: 3, all: 15 },
    other: { d7: 0, d30: 0, all: 2 },
  },
  applications: { pending: 4, waitlisted: 6, rejected: 9, median_days_to_decision: 2.5 },
  invitations: {
    members_with_link: 40,
    members_who_invited: 17,
    allowance_left: 74,
    within_14d: { cohort: 11, redeemed: 7, per_new_member: 0.64 },
    top_inviters_30d: [
      { username: "elena.marchetti", joined: 3 },
      { username: "tomas.lindqvist", joined: 2 },
    ],
  },
  activation: { cohort: 11, activated: null, rate: null, mutual_5: 7, posts_3: 6, days_3: null },
  actives: {
    day: null,
    week: 21,
    month: 37,
    weekly: [
      { week_start: "2026-11-09", actives: null },
      { week_start: "2026-11-16", actives: 12 },
    ],
  },
  posting: { week_actives: 21, week_posted: 9, week_share: 0.43, month_actives: 37, month_posted: null, month_share: null },
};

const section = (g: Growth, title: string) => growthSections(g).find((s) => s.title === title)!;
const draw = (g: Growth) => renderToString(createElement(GrowthSections, { growth: g })).replace(/<!-- -->/g, "");

describe("the numbers", () => {
  it("say a withheld count as fewer than 5, never as a number, and a missing rate as a dash", () => {
    expect(countWords(null)).toBe("fewer than 5");
    expect(countWords(0)).toBe("0");
    expect(countWords(21)).toBe("21");
    expect(rateWords(null)).toBe("—");
    expect(rateWords(0.43)).toBe("43%");
    expect(rateWords(1)).toBe("100%");
    expect(ratioWords(0.64)).toBe("0.64");
    expect(ratioWords(null)).toBe("—");
    expect(dayWords("2026-11-09")).toBe("9 Nov 2026");
    expect(dayWords("2026-11-09T00:00:00.000Z", false)).toBe("9 Nov");
  });

  it("are laid out section by section, every withheld count reading fewer than 5", () => {
    expect(growthSections(GROWTH).map((s) => s.title)).toEqual(["Members", "Ways in", "Applications", "Invitations", "Activation", "Active", "Posting"]);
    expect(section(GROWTH, "Members").rows).toEqual([
      { label: "Members", values: ["48"] },
      { label: "Joined this week", values: ["3"] },
      { label: "Joined this month", values: ["11"] },
    ]);
    const ways = section(GROWTH, "Ways in");
    expect(ways.head).toEqual(["7 days", "30 days", "All"]);
    expect(ways.rows).toEqual([
      { label: "Invitation", values: ["2", "8", "31"] },
      { label: "Application", values: ["1", "3", "15"] },
      { label: "Other", values: ["0", "0", "2"] },
    ]);
    expect(section(GROWTH, "Applications").rows).toEqual([
      { label: "Waiting", values: ["4"] },
      { label: "Waitlisted", values: ["6"] },
      { label: "Declined", values: ["9"] },
      { label: "Median days to a decision", values: ["2.5"] },
    ]);
    const invitations = section(GROWTH, "Invitations");
    expect(invitations.rows.map((r) => r.label)).toEqual(["Members with a link", "Members who invited", "Invitations left"]);
    expect(invitations.lines).toEqual(["Joined within 14 days of their inviter: 7 from 11 new members (0.64)"]);
    expect(invitations.list?.rows).toEqual([
      { label: "elena.marchetti", values: ["3"] },
      { label: "tomas.lindqvist", values: ["2"] },
    ]);
    const activation = section(GROWTH, "Activation");
    expect(activation.lead).toBe("fewer than 5 of 11 (—)");
    expect(activation.rows).toEqual([
      { label: "5 mutual follows", values: ["7"] },
      { label: "3 posts", values: ["6"] },
      { label: "3 days in their first week", values: ["fewer than 5"] },
    ]);
    const active = section(GROWTH, "Active");
    expect(active.rows).toEqual([
      { label: "Today", values: ["fewer than 5"] },
      { label: "This week", values: ["21"] },
      { label: "This month", values: ["37"] },
    ]);
    expect(active.list?.rows).toEqual([
      { label: "Week of 9 Nov", values: ["fewer than 5"] },
      { label: "Week of 16 Nov", values: ["12"] },
    ]);
    expect(section(GROWTH, "Posting").lines).toEqual([
      "43% of this week’s active members posted",
      "— of this month’s active members posted",
    ]);
    expect(growthFootnote(GROWTH)).toBe("Counted from 9 Nov 2026. Counts under five are not shown, so no one member can be picked out.");
  });

  it("are drawn as plain words, with no withheld count drawn as a number", () => {
    const html = draw(GROWTH);
    for (const words of [
      "Members",
      "48",
      "Ways in",
      "7 days",
      "Median days to a decision",
      "2.5",
      "Joined within 14 days of their inviter: 7 from 11 new members (0.64)",
      "Top inviters this month",
      "elena.marchetti",
      "fewer than 5 of 11 (—)",
      "3 days in their first week",
      "Week of 9 Nov",
      "43% of this week’s active members posted",
      "Counted from 9 Nov 2026. Counts under five are not shown, so no one member can be picked out.",
    ]) {
      expect(html, words).toContain(words.replace(/'/g, "&#x27;"));
    }
    // Today, 3 days in their first week, the first week and the activated count: four withheld, four "fewer than 5".
    expect(html.match(/fewer than 5/g)).toHaveLength(4);
    expect(html).not.toMatch(/null|undefined|NaN/);
  });

  it("before release day, activation says when it starts, and nothing is counted from yet", () => {
    const before: Growth = { ...GROWTH, presence_since: null, activation: null };
    const activation = section(before, "Activation");
    expect(activation.rows).toEqual([]);
    expect(activation.lines).toEqual([ACTIVATION_PENDING]);
    expect(ACTIVATION_PENDING).toBe("Starts on release day.");
    const html = draw(before);
    expect(html).toContain("Starts on release day.");
    expect(html).not.toContain("Counted from");
    expect(growthFootnote(before)).toBe("Counts under five are not shown, so no one member can be picked out.");
  });

  it("an empty list says so", () => {
    const quiet: Growth = { ...GROWTH, invitations: { ...GROWTH.invitations, top_inviters_30d: [] } };
    expect(draw(quiet)).toContain("No one this month.");
  });
});

describe("the Growth screen", () => {
  const src = code("app/admin/growth.tsx");

  it("is for admins only, as every admin page is", () => {
    expect(src).toMatch(/const \{ isAdmin, profileLoaded \} = useSession\(\);/);
    const queries = src.match(/use(?:Infinite)?Query\(\{[\s\S]*?\n {2}\}\);/g) ?? [];
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatch(/\n {4}enabled: isAdmin,\n/);
    expect(src).toContain('if (profileLoaded && !isAdmin) return <Redirect href="/(tabs)" />;');
    expect(hooksAfterFirstReturn(src)).toEqual([]);
    expect(src).toMatch(/^export \{ RecoverPageWithBack as ErrorBoundary \} from "@\/navigation\/Recover";$/m);
    expect(src).toContain('import { errorMessage } from "@/utils/errorMessage";');
  });

  it("reads the club's growth under the key the dashboard reads it by", () => {
    expect(src).toMatch(/useQuery\(\{\s*queryKey: \["admin-growth"\],\s*queryFn: fetchGrowth,\s*enabled: isAdmin,\s*\}\);/);
    expect(code("app/admin/index.tsx")).toMatch(/useQuery\(\{\s*queryKey: \["admin-growth"\],\s*queryFn: fetchGrowth,\s*enabled: isAdmin,\s*\}\);/);
  });

  it("says what it needs before migration 0049, and a first read that failed says so with Try again", () => {
    expect(src).toMatch(/growth\.data === null \? \(\s*<Text style=\{styles\.missing\}>Growth needs migration 0049\.<\/Text>/);
    expect(src).toMatch(/growth\.isError \? \(\s*<LoadFailed what="Growth" onRetry=\{\(\) => growth\.refetch\(\)\} \/>/);
  });

  it("pulled down, reads again and says in the app's words if that failed", () => {
    expect(src).toMatch(/refreshControl=\{<RefreshControl refreshing=\{growth\.isRefetching\} onRefresh=\{refresh\}/);
    expect(src).toContain('.catch((err) => showAlert("Couldn’t refresh Growth", errorMessage(err, "Nothing changed. Try again in a moment.")));');
    expect(src).not.toMatch(/String\(err\)|\berr\.message\b/);
  });

  it("draws no chart: plain numbers in the theme's type", () => {
    const sections = code("src/components/admin/GrowthSections.tsx");
    expect(sections).not.toMatch(/chart|svg|victory/i);
    expect(sections).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});
