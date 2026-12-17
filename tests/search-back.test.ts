import React from "react";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Search's back arrow, as the owner put it after build 68: "the back arrow
 * was only to get out of actual search it shouldn't be there on the
 * explore page". The arrow is drawn while a search is under way (letters
 * typed, results up, or the field in hand) and at no other time; on
 * Explore the header is the title alone, as before 1.3.1. Back clears the
 * search, puts the keyboard away and leaves Search at its start, where the
 * arrow goes again; it never goes to another tab. VoiceOver's escape (the
 * two-finger scrub) does the same while a search is under way on Search,
 * wherever VoiceOver is: the tabs' outermost view (the header, the page
 * and the bar) takes it then, and at no other time.
 *
 * The arrow and the tabs' layout are drawn here (React's server renderer
 * over React Native stand-ins, tests/helpers/rnStandIns.ts), to press the
 * arrow and the escape and see where they go; the store that joins the
 * page and the header is drawn with react-dom in node; the rest of the
 * wiring in the header and the page is read from the source.
 */

vi.mock("react-native", async () => (await import("./helpers/rnStandIns")).rn);
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
vi.mock("@react-navigation/elements", async () => ({ HeaderBackButton: (await import("./helpers/rnStandIns")).standIn("HeaderBackButton") }));

// What the tabs' layout is drawn with besides React Native: the route in front is set per drawing, and
// where the router is sent is kept, so a back that left Search for another tab would be seen.
const route = vi.hoisted(() => ({ segments: [] as string[], navigated: [] as unknown[] }));
vi.mock("expo-router", () => ({
  Redirect: () => null,
  useRouter: () => ({ navigate: (to: unknown) => route.navigated.push(to), push: (to: unknown) => route.navigated.push(to), replace: () => undefined }),
  useSegments: () => route.segments,
}));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: 0 }) }));
vi.mock("@expo/vector-icons/Feather", () => ({ default: () => null }));
vi.mock("@/api/messages", () => ({ fetchUnreadMessageCount: async () => 0 }));
vi.mock("@/components/post/PostHeader", () => ({ PostHeader: () => null }));
vi.mock("@/darkroom/source", () => ({ darkroomAvailable: () => false }));
vi.mock("@/navigation/SwipeTabs", () => ({ SwipeTabs: Object.assign(() => null, { Screen: () => null }) }));
vi.mock("@/utils/tabSwipe", () => ({ useTabSwipeEnabled: () => true }));
vi.mock("@/utils/pagerTouches", () => ({ keepPagerToOneFinger: async () => true }));
vi.mock("@/providers/SessionProvider", () => ({
  useSession: () => ({ session: { user: { id: "member-1" } }, profile: { status: "approved", username: "ada" }, profileLoaded: true }),
}));
vi.mock("@/utils/homeRefresh", () => ({ emitHomeAgain: () => undefined }));
vi.mock("@/post/again", () => ({ emitPostAgain: () => undefined }));
vi.mock("@/navigation/tabAgain", () => ({ emitTabAgain: () => undefined }));
vi.mock("@/utils/push", () => ({ usePushRegistration: () => undefined }));
vi.mock("@/utils/presence", () => ({ usePresence: () => undefined }));
vi.mock("@/memories/dayNotices", () => ({ useDayNotices: () => undefined }));
vi.mock("@/memories/postReminders", () => ({ usePostReminders: () => undefined }));
vi.mock("@/utils/feedPaper", () => ({ useFeedBackground: () => null }));
vi.mock("@/utils/nameFace", () => ({ useNameTitleStyle: () => ({ fontSize: 17 }) }));

const { clearDrawn, drawnOf } = await import("./helpers/rnStandIns");
const { colors } = await import("@/theme");
const { backOutOfSearch, emitSearchBack, onSearchBack, searchUnderWay, tellSearching, useSearchUnderWay } = await import("@/navigation/searchBack");
const { SearchArrow } = await import("@/navigation/SearchArrow");
const { default: TabsLayout } = await import("../app/(tabs)/_layout");
const server = "react-dom/server";
const { renderToStaticMarkup } = (await import(/* @vite-ignore */ server)) as { renderToStaticMarkup: (element: unknown) => string };

const root = path.resolve(import.meta.dirname, "..");

/** The source without its comments, so prose that names what is not done is not taken as doing it. */
function code(file: string): string {
  return readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const layout = code("app/(tabs)/_layout.tsx");
const search = code("app/(tabs)/search.tsx");

/** The arrow, drawn as the header draws it on Search. */
function drawArrow() {
  clearDrawn();
  const html = renderToStaticMarkup(React.createElement(SearchArrow, { top: 67 }));
  return { html, buttons: drawnOf("Pressable"), chevrons: drawnOf("HeaderBackButton") };
}

/**
 * The tabs' layout drawn with the route given in front: its outermost view (which holds the header,
 * the pages and the bar), every view and button inside it, and Search's arrow where there is one.
 */
function drawTabs(segments: string[]) {
  route.segments = segments;
  clearDrawn();
  renderToStaticMarkup(React.createElement(TabsLayout));
  const views = drawnOf("View");
  return {
    root: views[0],
    inside: [...views.slice(1), ...drawnOf("Pressable")],
    back: drawnOf("Pressable").find((b) => b.props.accessibilityLabel === "Back"),
  };
}

afterEach(() => {
  tellSearching(false);
  route.navigated = [];
});

describe("whether a search is under way", () => {
  it("is: letters typed (a space too), or the field in hand with the keyboard out", () => {
    expect(searchUnderWay({ query: "ada", focused: false })).toBe(true);
    expect(searchUnderWay({ query: "ada", focused: true })).toBe(true);
    expect(searchUnderWay({ query: " ", focused: false })).toBe(true);
    expect(searchUnderWay({ query: "", focused: true })).toBe(true);
  });

  it("is not on Explore: nothing typed, the field put down", () => {
    expect(searchUnderWay({ query: "", focused: false })).toBe(false);
  });
});

describe("the arrow, drawn", () => {
  it("is not there on Explore: the header is the title alone", () => {
    tellSearching(false);
    const { html, buttons, chevrons } = drawArrow();
    expect(html).toBe("");
    expect(buttons).toHaveLength(0);
    expect(chevrons).toHaveLength(0);
  });

  it("is there while a search is under way: the stack's own chevron, in ink, one button named Back that says it clears the search", () => {
    tellSearching(true);
    const { buttons, chevrons } = drawArrow();
    expect(buttons).toHaveLength(1);
    expect(buttons[0].props).toMatchObject({ accessibilityRole: "button", accessibilityLabel: "Back", accessibilityHint: "Clears the search.", hitSlop: 14 });
    expect(buttons[0].style).toMatchObject({ position: "absolute", top: 67, left: 0 });
    // Its box is the chevron's own, with no size of its own set over it, at rest or pressed: only where it stands.
    for (const pressed of [false, true]) {
      const parts = (buttons[0].props.style as (s: { pressed: boolean }) => unknown[])({ pressed }).filter(Boolean);
      for (const part of parts) {
        expect(part).not.toHaveProperty("width");
        expect(part).not.toHaveProperty("height");
      }
    }
    expect(buttons[0].props.onPress).toBe(backOutOfSearch);
    expect(chevrons).toHaveLength(1);
    expect(chevrons[0].props).toMatchObject({ displayMode: "minimal", tintColor: colors.ink });
    // The chevron is the picture only: no second press inside the button.
    expect(chevrons[0].props.onPress).toBeUndefined();
  });

  it("goes as the search ends", () => {
    tellSearching(true);
    expect(drawArrow().buttons).toHaveLength(1);
    tellSearching(false);
    expect(drawArrow().buttons).toHaveLength(0);
  });

  it("hands a tap to the page, which puts the search away; with no page to answer, it takes itself away", () => {
    tellSearching(true);
    const page = vi.fn(() => tellSearching(false));
    const off = onSearchBack(page);
    const press = drawArrow().buttons[0].props.onPress as () => void;
    press();
    expect(page).toHaveBeenCalledTimes(1);
    expect(drawArrow().buttons).toHaveLength(0);
    off();
    // No page (Search broken into its error page): the arrow does not stay up doing nothing.
    tellSearching(true);
    const lonely = drawArrow().buttons[0].props.onPress as () => void;
    expect(emitSearchBack()).toBe(false);
    lonely();
    expect(drawArrow().buttons).toHaveLength(0);
  });
});

describe("the store between the page and the header, drawn with react-dom", () => {
  it("tells the header each time a search starts or ends, and nothing once it has gone", async () => {
    const g = globalThis as Record<string, unknown>;
    g.IS_REACT_ACT_ENVIRONMENT = true;
    g.window ??= globalThis;
    g.HTMLIFrameElement ??= class {};
    const doc = { nodeType: 9, addEventListener() {}, removeEventListener() {} };
    const container = {
      nodeType: 1,
      nodeName: "DIV",
      tagName: "DIV",
      namespaceURI: "http://www.w3.org/1999/xhtml",
      ownerDocument: doc,
      addEventListener() {},
      removeEventListener() {},
      textContent: "",
      firstChild: null,
      removeChild() {},
      appendChild() {},
    };
    const reactDomClient = "react-dom/client";
    const { createRoot } = (await import(/* @vite-ignore */ reactDomClient)) as {
      createRoot: (container: unknown) => { render: (node: React.ReactNode) => void; unmount: () => void };
    };
    const { act } = await import("react");
    const heard: boolean[] = [];
    function Header() {
      heard.push(useSearchUnderWay());
      return null;
    }
    const drawn = createRoot(container);
    await act(async () => drawn.render(React.createElement(Header)));
    expect(heard[heard.length - 1]).toBe(false);
    await act(async () => tellSearching(true));
    expect(heard[heard.length - 1]).toBe(true);
    // Said again, nothing changes and nothing is drawn again.
    const count = heard.length;
    await act(async () => tellSearching(true));
    expect(heard).toHaveLength(count);
    await act(async () => tellSearching(false));
    expect(heard[heard.length - 1]).toBe(false);
    await act(async () => drawn.unmount());
    const after = heard.length;
    tellSearching(true);
    expect(heard).toHaveLength(after);
  });
});

describe("VoiceOver's escape (the two-finger scrub), the tabs' layout drawn", () => {
  it("is taken by the whole of the tabs while a search is under way on Search: the header, the page and the bar are all in that view", () => {
    tellSearching(true);
    const { root, inside, back } = drawTabs(["(tabs)", "search"]);
    expect(root.style).toMatchObject({ flex: 1, backgroundColor: colors.paper });
    expect(root.props.onAccessibilityEscape).toBe(backOutOfSearch);
    // The arrow is up with it, in the header inside that view.
    expect(back).toBeDefined();
    // The one view that takes it: none inside it does, so it reaches this one from wherever VoiceOver is.
    expect(inside.filter((d) => d.props.onAccessibilityEscape != null)).toEqual([]);
  });

  it("is not taken on Explore, where there is no arrow either: the header is the title alone", () => {
    tellSearching(false);
    const { root, back } = drawTabs(["(tabs)", "search"]);
    expect(root.props.onAccessibilityEscape).toBeUndefined();
    expect(back).toBeUndefined();
  });

  it("does what the arrow does: the page puts the search away; with no page to answer, the search is over and the escape goes", () => {
    tellSearching(true);
    const escape = drawTabs(["(tabs)", "search"]).root.props.onAccessibilityEscape as () => void;
    const page = vi.fn(() => tellSearching(false));
    const off = onSearchBack(page);
    escape();
    expect(page).toHaveBeenCalledTimes(1);
    // Back at Explore: neither the escape nor the arrow is there any more.
    expect(drawTabs(["(tabs)", "search"]).root.props.onAccessibilityEscape).toBeUndefined();
    off();
    // No page (Search broken into its error page): the escape does not stay taken doing nothing.
    tellSearching(true);
    const lonely = drawTabs(["(tabs)", "search"]).root.props.onAccessibilityEscape as () => void;
    lonely();
    expect(page).toHaveBeenCalledTimes(1);
    const after = drawTabs(["(tabs)", "search"]);
    expect(after.root.props.onAccessibilityEscape).toBeUndefined();
    expect(after.back).toBeUndefined();
    // And it never left Search for another tab.
    expect(route.navigated).toEqual([]);
  });

  it("is not taken on any other tab, nor while a screen is pushed over Search, even with a search left under way in Search", () => {
    tellSearching(true);
    for (const segments of [["(tabs)"], ["(tabs)", "index"], ["(tabs)", "create"], ["(tabs)", "activity"], ["(tabs)", "profile"], ["user", "[username]"], ["gallery"]]) {
      const { root, back } = drawTabs(segments);
      expect(root.props.onAccessibilityEscape, segments.join("/")).toBeUndefined();
      expect(back, segments.join("/")).toBeUndefined();
    }
    expect(route.navigated).toEqual([]);
  });
});

describe("the wiring", () => {
  it("draws the arrow in the tabs' header on Search alone, and only as the arrow decides", () => {
    expect(layout).toMatch(/import \{ SearchArrow \} from "@\/navigation\/SearchArrow";/);
    expect(layout).toMatch(/\{tab === "search" \? <SearchArrow top=\{insets\.top \+ spacing\.sm\} \/> : null\}/);
    expect(layout.match(/<SearchArrow\b/g)).toHaveLength(1);
    expect(layout.match(/accessibilityLabel="Back"/g)).toBeNull();
    // No trail of tabs is kept any more: back never leaves Search for the tab before it.
    expect(layout).not.toMatch(/screenListeners|tabs\.shown|HeaderBackButton|emitSearchBack|cameFrom/);
  });

  it("stays clear of the status bar and the search field", () => {
    // The arrow's box runs from under the status bar to the header's own padding at its foot: the field is
    // under the header, a margin further down than the arrow's hit area reaches below it.
    expect(layout).toMatch(/<View style=\{\[styles\.header, tab === "index" && paper, \{ paddingTop: insets\.top \+ spacing\.sm \}\]\}>/);
    expect(layout).toMatch(/paddingBottom: spacing\.sm,/);
    expect(code("src/navigation/SearchArrow.tsx")).toMatch(/back: \{ position: "absolute", bottom: spacing\.sm, justifyContent: "center" \}/);
    expect(search).toMatch(/marginVertical: spacing\.sm,/);
  });

  it("is the stack header's chevron, as on the member's page and the gallery Search opens: one mark, in one place", () => {
    const stack = code("app/_layout.tsx");
    // Every signed-in header: the bare chevron, in ink; Search's arrow is React Navigation's drawing of it.
    expect(stack).toMatch(/headerTintColor: colors\.ink as unknown as string,/);
    expect(stack).toMatch(/headerBackButtonDisplayMode: "minimal",/);
    const arrow = code("src/navigation/SearchArrow.tsx");
    expect(arrow).toMatch(/import \{ HeaderBackButton \} from "@react-navigation\/elements";/);
    expect(arrow).not.toMatch(/Feather|chevron-left|arrow-left/);
  });

  it("has the page say whether a search is under way, and answer back by clearing it, never by going to another tab", () => {
    expect(search).toMatch(/import \{ onSearchBack, searchUnderWay, tellSearching \} from "@\/navigation\/searchBack";/);
    expect(search).toMatch(
      /const backToStart = useCallback\(\(\) => \{\s*setQ\(""\);\s*input\.current\?\.blur\(\);\s*Keyboard\.dismiss\(\);\s*\}, \[\]\);\s*useEffect\(\(\) => onSearchBack\(backToStart\), \[backToStart\]\);/,
    );
    expect(search).toMatch(
      /const underWay = searchUnderWay\(\{ query: q, focused \}\);\s*useEffect\(\(\) => tellSearching\(underWay\), \[underWay\]\);\s*useEffect\(\(\) => \(\) => tellSearching\(false\), \[\]\);/,
    );
    expect(search).not.toMatch(/useNavigation|navigation\.navigate|cameFrom|tabs\./);
  });

  it("gives VoiceOver's escape the arrow's own back, taken by the tabs' outermost view while a search is under way on Search", () => {
    expect(layout).toMatch(/import \{ backOutOfSearch, useSearchUnderWay \} from "@\/navigation\/searchBack";/);
    expect(layout).toMatch(/const searchInFront = segments\[0\] === "\(tabs\)" && segments\[1\] === "search";\s*const searching = useSearchUnderWay\(\);/);
    expect(layout).toMatch(/onAccessibilityEscape=\{searchInFront && searching \? backOutOfSearch : undefined\}/);
    expect(layout.match(/onAccessibilityEscape=/g)).toHaveLength(1);
    // The page takes none of its own: the one view above it answers from wherever VoiceOver is.
    expect(search).not.toMatch(/onAccessibilityEscape/);
    expect(search.match(/<Screen\b[^>]*>/g)).toEqual(Array(3).fill("<Screen padded={false}>"));
  });

  it("opens no screen of its own without a way back: a member's page and the gallery keep the header's chevron", () => {
    const stack = code("app/_layout.tsx");
    // A member's page, by name, with the id Recent keeps beside it (0056).
    expect(search).toMatch(/router\.push\(\{ pathname: "\/user\/\[username\]", params: \{ username, id \} \}\)/);
    expect(search).toMatch(/router\.push\(\{ pathname: "\/gallery"/);
    expect(stack).toMatch(/<Stack\.Screen name="user\/\[username\]" options=\{\{ title: "", fullScreenGestureEnabled: false \}\} \/>/);
    expect(stack).toMatch(/<Stack\.Screen name="gallery" options=\{\{ title: "", fullScreenGestureEnabled: false \}\} \/>/);
    expect(search.match(/router\.(push|navigate|replace)\(/g)).toHaveLength(2);
  });

  it("keeps the arrow's file apart from the store's by more than letter case (an iPhone's build machine may not tell them apart)", () => {
    // "./searchBack" and "./SearchBack" would be one module on a disk that does not tell case apart.
    const names = readdirSync(path.join(root, "src/navigation")).map((f) => f.replace(/\.tsx?$/, "").toLowerCase());
    expect(names).toEqual(expect.arrayContaining(["searchback", "searcharrow"]));
    expect(new Set(names).size).toBe(names.length);
  });
});
