import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { emitTabAgain, onTabAgain, scrollToTop } from "@/navigation/tabAgain";

/**
 * Tapping Search, Activity or Profile while already on it takes the page
 * back to its top, smoothly, as tapping Home on Home takes the feed: the
 * owner's "whenever u click a button on the menu like the profile button
 * it should take u to the top of the page the way home does". Read from
 * the source: the tab bar's three new "again" listeners, beside Home's and
 * Post's (unchanged), and every list that answers one, whichever of the
 * profile's views is showing. What the hook those lists call does with a
 * tap (the scroll view to its top, and only on a tab) is drawn and tapped
 * in tests/tab-again-hook.test.ts.
 */

const root = path.resolve(import.meta.dirname, "..");

/** The source without its comments, so prose that names what is not done is not taken as doing it. */
function code(file: string): string {
  return readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const layout = code("app/(tabs)/_layout.tsx");
/** One tab's screen in the pager, from its name to the next tab's. */
function screen(name: string, next: string | null): string {
  const from = layout.indexOf(`name="${name}"`);
  return layout.slice(from, next ? layout.indexOf(`name="${next}"`) : layout.indexOf("</SwipeTabs>"));
}

describe("the tab tapped again", () => {
  it("reaches that tab's listeners, every one, and no other tab's, and no one who left", () => {
    const search = vi.fn();
    const searchToo = vi.fn();
    const profile = vi.fn();
    const offSearch = onTabAgain("search", search);
    onTabAgain("search", searchToo);
    const offProfile = onTabAgain("profile", profile);
    emitTabAgain("search");
    expect(search).toHaveBeenCalledTimes(1);
    expect(searchToo).toHaveBeenCalledTimes(1);
    expect(profile).not.toHaveBeenCalled();
    emitTabAgain("activity");
    expect(search).toHaveBeenCalledTimes(1);
    expect(profile).not.toHaveBeenCalled();
    offSearch();
    emitTabAgain("search");
    emitTabAgain("profile");
    expect(search).toHaveBeenCalledTimes(1);
    expect(searchToo).toHaveBeenCalledTimes(2);
    expect(profile).toHaveBeenCalledTimes(1);
    offProfile();
  });

  it("is a tap that did nothing when nothing listens", () => {
    expect(() => emitTabAgain("activity")).not.toThrow();
  });
});

describe("back to the top", () => {
  it("takes a list to offset 0, animated, as Home's feed goes", () => {
    const list = { scrollToOffset: vi.fn() };
    scrollToTop(list);
    expect(list.scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: true });
  });

  it("takes a plain scroll view to y 0, animated", () => {
    const view = { scrollTo: vi.fn() };
    scrollToTop(view);
    expect(view.scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
  });

  it("does nothing for a list not drawn yet", () => {
    expect(() => scrollToTop(null)).not.toThrow();
    expect(() => scrollToTop(undefined)).not.toThrow();
  });

  it("is Home's own way to the top", () => {
    const home = code("app/(tabs)/index.tsx");
    expect(home).toMatch(/listRef\.current\?\.scrollToOffset\(\{ offset: 0, animated: true \}\)/);
  });
});

describe("the tab bar", () => {
  it("says again for Search, Activity and Profile when tapped while in front, and nothing from another tab", () => {
    expect(layout).toMatch(/import \{ emitTabAgain \} from "@\/navigation\/tabAgain"/);
    for (const [name, next, tab] of [
      ["search", "create", "search"],
      ["activity", "profile", "activity"],
      ["profile", null, "profile"],
    ] as const) {
      expect(screen(name, next), name).toMatch(
        new RegExp(`listeners=\\{\\(\\{ navigation \\}\\) => \\(\\{\\s*tabPress: \\(\\) => \\{\\s*if \\(navigation\\.isFocused\\(\\)\\) emitTabAgain\\("${tab}"\\);\\s*\\},\\s*\\}\\)\\}`),
      );
    }
  });

  it("leaves Home's and Post's again as they were", () => {
    expect(screen("index", "search")).toMatch(/if \(navigation\.isFocused\(\)\) emitHomeAgain\(\);/);
    expect(screen("index", "search")).not.toMatch(/emitTabAgain/);
    expect(screen("create", "activity")).toMatch(/if \(navigation\.isFocused\(\)\) emitPostAgain\(\);/);
    expect(screen("create", "activity")).not.toMatch(/emitTabAgain/);
    // Every tap is heard only through isFocused: from another tab it is plain navigation.
    expect(layout.match(/tabPress: \(\) => \{\s*if \(navigation\.isFocused\(\)\) emit\w+\([^)]*\);\s*\}/g)).toHaveLength(5);
    expect(layout.match(/tabPress:/g)).toHaveLength(5);
  });
});

describe("the pages that answer", () => {
  it("Search: the results, the recent searches and Explore's grid, whichever is showing", () => {
    const search = code("app/(tabs)/search.tsx");
    expect(search).toMatch(/const resultsList = useRef<FlatList<ProfileRow>>\(null\);/);
    expect(search).toMatch(/const recentList = useRef<FlatList<RecentSearch>>\(null\);/);
    expect(search).toMatch(/useTopOnAgain\(resultsList, \{ tab: "search" \}\);/);
    expect(search).toMatch(/useTopOnAgain\(recentList, \{ tab: "search" \}\);/);
    expect(search).toMatch(/<FlatList\s+ref=\{resultsList\}/);
    expect(search).toMatch(/<FlatList\s+ref=\{recentList\}/);
    expect(search).toMatch(/<AgainTabContext\.Provider value="search">\s*<PhotoGrid\b[\s\S]*?\/>\s*<\/AgainTabContext\.Provider>/);
  });

  it("Activity: its list", () => {
    const activity = code("app/(tabs)/activity.tsx");
    expect(activity).toMatch(/const list = useRef<FlatList<ActivityWithRefs>>\(null\);\s*useTopOnAgain\(list, \{ tab: "activity" \}\);/);
    expect(activity).toMatch(/<FlatList\s+ref=\{list\}/);
  });

  it("Profile: says which tab it is around every view it draws", () => {
    const profile = code("app/(tabs)/profile.tsx");
    expect(profile).toMatch(/import \{ AgainTabContext \} from "@\/navigation\/tabAgain"/);
    const page = profile.slice(profile.indexOf('<AgainTabContext.Provider value="profile">'), profile.indexOf("</AgainTabContext.Provider>"));
    expect(page.length).toBeGreaterThan(0);
    for (const view of ["<PostMap", "<PlaceGroups", "<Timeline", "<EraList", "<MovieView", "<PhotoGrid"]) {
      expect(page, view).toContain(view);
    }
    // The page's only scroll views are the views' own: none is drawn outside it.
    const after = profile.slice(profile.indexOf("</AgainTabContext.Provider>"));
    expect(after).not.toMatch(/<(PostMap|PlaceGroups|Timeline|EraList|MovieView|PhotoGrid)\b/);
  });

  it("each of the profile's views takes its own scroll view to the top, in its tab's name", () => {
    const views: [string, RegExp, RegExp][] = [
      ["src/components/PhotoGrid.tsx", /const list = useRef<FlatList<GridPost>>\(null\);\s*useTopOnAgain\(list\);/, /<FlatList\s+ref=\{list\}/],
      ["src/components/PlaceGroups.tsx", /const list = useRef<FlatList<PlaceLine<GridPost>>>\(null\);\s*useTopOnAgain\(list\);/, /<FlatList\s+ref=\{list\}/],
      ["src/components/movie/MovieView.tsx", /const list = useRef<FlatList<ReelChapter<PostRow>>>\(null\);\s*useTopOnAgain\(list\);/, /<FlatList\s+ref=\{list\}/],
      ["src/components/EraList.tsx", /const scroller = useRef<ScrollView>\(null\);\s*useTopOnAgain\(scroller\);/, /<ScrollView\s+ref=\{scroller\}/],
      ["src/components/Timeline.tsx", /useTopOnAgain\(scroll, \{/, /<ScrollView\s+ref=\{scroll\}/],
      // The map is the page and goes nowhere; a place's sheet over it is a list of its own.
      ["src/components/PlaceSheet.tsx", /const list = useRef<FlatList<GridPost>>\(null\);\s*useTopOnAgain\(list\);/, /<FlatList\s+ref=\{list\}/],
    ];
    for (const [file, hook, ref] of views) {
      const src = code(file);
      expect(src, file).toMatch(/import \{ (?:\w+, )*useTopOnAgain(?:, \w+)* \} from "@\/navigation\/tabAgain"/);
      expect(src, file).toMatch(hook);
      expect(src, file).toMatch(ref);
    }
  });

  it("the timeline brings a magnified line pulled up past its top back down to it, at the size it was", () => {
    const timeline = code("src/components/Timeline.tsx");
    const again = timeline.slice(timeline.indexOf("useTopOnAgain(scroll, {"), timeline.indexOf("const blockHeight"));
    expect(again).toMatch(/also: \(\) => \{\s*if \(live\.lift === 0\) return;\s*live\.lift = 0;\s*Animated\.timing\(lift, \{ toValue: 0, duration: 220, useNativeDriver: false \}\)\.start\(\);\s*reveal\(\);\s*\}/);
    // Neither its scale nor its sideways place is touched.
    expect(again).not.toMatch(/live\.scale =|live\.shift =|setZoomed|setMagnified/);
  });

  it("listens only where a tab says so: a member's page, drawn with the same views, is no tab", () => {
    const hook = code("src/navigation/tabAgain.ts");
    expect(hook).toMatch(/const scope = useContext\(AgainTabContext\);\s*const on = tab \?\? scope;/);
    expect(hook).toMatch(/if \(!on\) return;/);
    expect(hook).toMatch(/export const AgainTabContext = createContext<AgainTab \| null>\(null\);/);
    for (const file of ["app/user/[username].tsx", "app/gallery.tsx", "app/(tabs)/index.tsx", "app/(tabs)/create.tsx"]) {
      expect(code(file), file).not.toMatch(/AgainTabContext/);
    }
  });
});
