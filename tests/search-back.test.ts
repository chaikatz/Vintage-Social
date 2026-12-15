import React from "react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  emitSearchBack,
  onSearchBack,
  searchBackHint,
  searchBackStep,
  tabTrail,
  tabs,
  tellSearchStep,
  useSearchBackHint,
} from "@/navigation/searchBack";

/**
 * Search's back arrow, the owner's "there needs to be a back arrow from
 * the search page": at the top left, drawn as every other back arrow a
 * signed-in member sees is (the stack header's chevron); from a search
 * under way back to Search's start, and from the start back to the tab
 * the member came from (Home where that is not known), with a hint that
 * says which before it is tapped. The decisions are read as logic, the
 * hint drawn with react-dom in node, the arrow and its wiring read from
 * the source.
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
const search = code("app/(tabs)/search.tsx");

describe("what back does from where Search stands", () => {
  it("puts a search under way away: letters typed, results up, or the field in hand", () => {
    expect(searchBackStep({ query: "ada", focused: false })).toBe("start");
    expect(searchBackStep({ query: "ada", focused: true })).toBe("start");
    expect(searchBackStep({ query: "a", focused: false })).toBe("start");
    // The field in hand, nothing typed: the keyboard is out, and the recent searches may be up.
    expect(searchBackStep({ query: "", focused: true })).toBe("start");
    // A space is the member's too.
    expect(searchBackStep({ query: " ", focused: false })).toBe("start");
  });

  it("leaves Search when it is at its start already", () => {
    expect(searchBackStep({ query: "", focused: false })).toBe("leave");
  });
});

describe("the tab the member came from", () => {
  it("is Home when nothing is known", () => {
    expect(tabTrail().cameFrom("search")).toBe("index");
  });

  it("is the tab in front before Search", () => {
    const trail = tabTrail();
    trail.shown("search");
    expect(trail.cameFrom("search")).toBe("index");
    trail.shown("activity");
    trail.shown("search");
    expect(trail.cameFrom("search")).toBe("activity");
    trail.shown("profile");
    trail.shown("search");
    expect(trail.cameFrom("search")).toBe("profile");
    trail.shown("create");
    trail.shown("search");
    expect(trail.cameFrom("search")).toBe("create");
  });

  it("is not changed by the same tab coming back into focus (a screen pushed over it put away)", () => {
    const changed = vi.fn();
    const trail = tabTrail(changed);
    trail.shown("profile");
    trail.shown("search");
    expect(changed).toHaveBeenCalledTimes(2);
    trail.shown("search");
    trail.shown("search");
    expect(trail.cameFrom("search")).toBe("profile");
    // Nothing changed, and nothing is told so.
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("ignores a name that is no tab, and never sends Search back to Search", () => {
    const trail = tabTrail();
    trail.shown("activity");
    trail.shown("(tabs)");
    trail.shown("settings");
    trail.shown("search");
    expect(trail.cameFrom("search")).toBe("activity");
    const fresh = tabTrail();
    fresh.shown("search");
    fresh.shown("activity");
    // From Activity, Search was before it; asked for Search itself, it is never Search.
    expect(fresh.cameFrom("activity")).toBe("search");
    expect(fresh.cameFrom("search")).toBe("index");
  });
});

describe("the arrow tapped", () => {
  it("reaches the page, and says whether anything heard it", () => {
    expect(emitSearchBack()).toBe(false);
    const page = vi.fn();
    const off = onSearchBack(page);
    expect(emitSearchBack()).toBe(true);
    expect(page).toHaveBeenCalledTimes(1);
    off();
    expect(emitSearchBack()).toBe(false);
    expect(page).toHaveBeenCalledTimes(1);
  });
});

describe("the arrow", () => {
  const arrow = layout.slice(layout.indexOf("function SearchBack("), layout.indexOf("const styles = StyleSheet.create("));

  it("is drawn on Search alone, in the tabs' header, at the top left", () => {
    expect(arrow.length).toBeGreaterThan(0);
    expect(layout).toMatch(/\{tab === "search" \? <SearchBack top=\{insets\.top \+ spacing\.sm\} \/> : null\}/);
    expect(layout.match(/<SearchBack\b/g)).toHaveLength(1);
    expect(layout.match(/accessibilityLabel="Back"/g)).toHaveLength(1);
    expect(arrow).toMatch(/style=\{\(\{ pressed \}\) => \[styles\.headerBack, \{ top, left: insets\.left \}, pressed && styles\.headerBackPressed\]\}/);
    expect(layout).toMatch(/headerBack: \{ position: "absolute", bottom: spacing\.sm, justifyContent: "center" \}/);
  });

  it("is the stack header's chevron, as on the member's page and the gallery Search opens: one mark, in one place", () => {
    const stack = code("app/_layout.tsx");
    // Every signed-in header: the bare chevron, in ink.
    expect(stack).toMatch(/headerTintColor: colors\.ink as unknown as string,/);
    expect(stack).toMatch(/headerBackButtonDisplayMode: "minimal",/);
    // Search's: React Navigation's drawing of that chevron, bare, in the same ink, at the header's own
    // place (its own 8 points in, past the safe area), not a glyph of the app's own at a place of its own.
    expect(layout).toMatch(/import \{ HeaderBackButton \} from "@react-navigation\/elements";/);
    expect(arrow).toContain('<HeaderBackButton displayMode="minimal" tintColor={colors.ink as unknown as string} />');
    expect(arrow).not.toMatch(/Feather|chevron-left|arrow-left/);
    expect(layout).not.toMatch(/headerBack: \{[^}]*left: spacing/);
  });

  it("is one button, with the chevron its picture: no second button inside it for a finger or VoiceOver to find", () => {
    expect(arrow).toMatch(
      /<View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">\s*<HeaderBackButton [^>]*\/>\s*<\/View>/,
    );
    expect(arrow).not.toMatch(/<HeaderBackButton[^>]*onPress/);
  });

  it("is a button named Back, with the door's hit area, a hint that says what it will do, and dims when pressed", () => {
    for (const prop of ["hitSlop={14}", 'accessibilityRole="button"', 'accessibilityLabel="Back"', "accessibilityHint={hint}"]) {
      expect(arrow, prop).toContain(prop);
    }
    expect(code("src/components/gate/GateLayout.tsx")).toContain("hitSlop={14}");
    expect(arrow).toMatch(/const hint = useSearchBackHint\(\);/);
    expect(layout).toMatch(/headerBackPressed: \{ opacity: 0\.3 \},/);
  });

  it("stays clear of the status bar and the search field", () => {
    // Its box runs from under the status bar to the header's own padding at its foot: the field is
    // under the header, a margin further down than the arrow's hit area reaches below it.
    expect(layout).toMatch(/<View style=\{\[styles\.header, tab === "index" && paper, \{ paddingTop: insets\.top \+ spacing\.sm \}\]\}>/);
    expect(layout).toMatch(/paddingBottom: spacing\.sm,/);
    expect(search).toMatch(/marginVertical: spacing\.sm,/);
  });

  it("asks the page, and goes Home itself only when no page answers", () => {
    expect(layout).toMatch(/import \{ emitSearchBack, tabs, useSearchBackHint \} from "@\/navigation\/searchBack"/);
    expect(arrow).toMatch(/onPress=\{\(\) => \{\s*if \(!emitSearchBack\(\)\) router\.navigate\("\/\(tabs\)"\);\s*\}\}/);
  });

  it("knows the tab before, told by the pager each time a tab comes into focus", () => {
    expect(layout).toMatch(/screenListeners=\{\(\{ route \}\) => \(\{\s*focus: \(\) => tabs\.shown\(route\.name\),\s*\}\)\}/);
  });
});

describe("what the arrow says it will do (its hint, for VoiceOver)", () => {
  it("clears a search under way", () => {
    expect(searchBackHint("start", "profile")).toBe("Clears the search.");
    expect(searchBackHint("start", "index")).toBe("Clears the search.");
  });

  it("names the tab back goes to, as the bar names it, when Search is at its start", () => {
    expect(searchBackHint("leave", "index")).toBe("Goes back to Home.");
    expect(searchBackHint("leave", "create")).toBe("Goes back to Post.");
    expect(searchBackHint("leave", "activity")).toBe("Goes back to Activity.");
    expect(searchBackHint("leave", "profile")).toBe("Goes back to Profile.");
  });

  it("says Home when no page is there to answer, where the header goes itself", () => {
    expect(searchBackHint(null, "profile")).toBe("Goes back to Home.");
  });
});

describe("the hint, drawn", () => {
  it("follows where Search stands and the tab the member came from, as each changes", async () => {
    // react-dom in node, with nothing to draw into but a container it never writes to.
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

    const heard: string[] = [];
    function Arrow() {
      heard.push(useSearchBackHint());
      return null;
    }
    const last = () => heard[heard.length - 1];
    const drawn = createRoot(container);
    await act(async () => drawn.render(React.createElement(Arrow)));
    // No page yet: the header would go Home itself.
    expect(last()).toBe("Goes back to Home.");

    // Profile, then Search; Search at its start.
    await act(async () => {
      tabs.shown("profile");
      tabs.shown("search");
      tellSearchStep("leave");
    });
    expect(last()).toBe("Goes back to Profile.");

    // A letter typed, and taken away again.
    await act(async () => tellSearchStep("start"));
    expect(last()).toBe("Clears the search.");
    await act(async () => tellSearchStep("leave"));
    expect(last()).toBe("Goes back to Profile.");

    // Over to Activity and back to Search: the trail alone changes, and the hint with it.
    await act(async () => {
      tabs.shown("activity");
      tabs.shown("search");
    });
    expect(last()).toBe("Goes back to Activity.");

    // The page gone: Home again.
    await act(async () => tellSearchStep(null));
    expect(last()).toBe("Goes back to Home.");

    // The arrow gone itself: it hears nothing more.
    await act(async () => drawn.unmount());
    const count = heard.length;
    tellSearchStep("start");
    tellSearchStep(null);
    expect(heard).toHaveLength(count);
  });
});

describe("the page's answer", () => {
  it("puts a search under way away: the field emptied, the keyboard down, Search as it opened", () => {
    expect(search).toMatch(/import \{ onSearchBack, searchBackStep, tabs, tellSearchStep \} from "@\/navigation\/searchBack"/);
    expect(search).toMatch(/const input = useRef<TextInput>\(null\);/);
    expect(search).toMatch(/<TextInput\s+ref=\{input\}/);
    expect(search).toMatch(
      /onSearchBack\(\(\) => \{\s*if \(searchBackStep\(where\.current\) === "start"\) \{\s*setQ\(""\);\s*input\.current\?\.blur\(\);\s*Keyboard\.dismiss\(\);\s*return;\s*\}\s*navigation\.navigate\(tabs\.cameFrom\("search"\)\);\s*\}\)/,
    );
  });

  it("tells the arrow where it stands each time that changes, and that it has gone as it goes", () => {
    expect(search).toMatch(
      /const step = searchBackStep\(\{ query: q, focused \}\);\s*useEffect\(\(\) => tellSearchStep\(step\), \[step\]\);\s*useEffect\(\(\) => \(\) => tellSearchStep\(null\), \[\]\);/,
    );
  });

  it("reads where Search stands as the arrow is tapped, not as it stood when it was set up", () => {
    expect(search).toMatch(/const where = useRef\(\{ query: q, focused \}\);\s*where\.current = \{ query: q, focused \};/);
  });

  it("goes back to the tab within the pager, by its name", () => {
    expect(search).toMatch(/const navigation = useNavigation<NavigationProp<ParamListBase>>\(\);/);
    expect(layout).toMatch(/<SwipeTabs\.Screen\s+name="index"/);
  });

  it("opens no screen of its own without a way back: a member's page and the gallery keep the header's chevron", () => {
    const stack = code("app/_layout.tsx");
    expect(search).toMatch(/router\.push\(`\/user\/\$\{username\}`\)/);
    expect(search).toMatch(/router\.push\(\{ pathname: "\/gallery"/);
    expect(stack).toMatch(/<Stack\.Screen name="user\/\[username\]" options=\{\{ title: "", fullScreenGestureEnabled: false \}\} \/>/);
    expect(stack).toMatch(/<Stack\.Screen name="gallery" options=\{\{ title: "", fullScreenGestureEnabled: false \}\} \/>/);
    expect(stack).toMatch(/headerBackButtonDisplayMode: "minimal",/);
    expect(search.match(/router\.(push|navigate|replace)\(/g)).toHaveLength(2);
  });
});
