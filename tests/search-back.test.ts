import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { emitSearchBack, onSearchBack, searchBackStep, tabTrail } from "@/navigation/searchBack";

/**
 * Search's back arrow, the owner's "there needs to be a back arrow from
 * the search page": at the top left, drawn as the app's other drawn back
 * arrows are; from a search under way back to Search's start, and from
 * the start back to the tab the member came from (Home where that is not
 * known). The decisions are read as logic, the arrow and its wiring from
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
    const trail = tabTrail();
    trail.shown("profile");
    trail.shown("search");
    trail.shown("search");
    trail.shown("search");
    expect(trail.cameFrom("search")).toBe("profile");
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
  const arrow = layout.slice(layout.indexOf('{tab === "search" ? ('), layout.indexOf(") : null}", layout.indexOf('{tab === "search" ? (')));

  it("is drawn on Search alone, in the tabs' header, at the top left", () => {
    expect(arrow.length).toBeGreaterThan(0);
    expect(layout.match(/accessibilityLabel="Back"/g)).toHaveLength(1);
    expect(arrow).toMatch(/style=\{\[styles\.headerBack, \{ top: insets\.top \+ spacing\.sm \}\]\}/);
    expect(layout).toMatch(/headerBack: \{ position: "absolute", left: spacing\.md, bottom: spacing\.sm, justifyContent: "center" \}/);
  });

  it("is the door's arrow: the same chevron, size, colour, hit area, role and name", () => {
    const door = code("src/components/gate/GateLayout.tsx");
    const chevron = '<Feather name="chevron-left" size={22} color={colors.ink as unknown as string} />';
    expect(door).toContain(chevron);
    expect(arrow).toContain(chevron);
    for (const prop of ["hitSlop={14}", 'accessibilityRole="button"', 'accessibilityLabel="Back"']) {
      expect(door, prop).toContain(prop);
      expect(arrow, prop).toContain(prop);
    }
  });

  it("stays clear of the status bar and the search field", () => {
    // Its box runs from under the status bar to the header's own padding at its foot: the field is
    // under the header, a margin further down than the arrow's hit area reaches below it.
    expect(layout).toMatch(/<View style=\{\[styles\.header, tab === "index" && paper, \{ paddingTop: insets\.top \+ spacing\.sm \}\]\}>/);
    expect(layout).toMatch(/paddingBottom: spacing\.sm,/);
    expect(search).toMatch(/marginVertical: spacing\.sm,/);
  });

  it("asks the page, and goes Home itself only when no page answers", () => {
    expect(layout).toMatch(/import \{ emitSearchBack, tabs \} from "@\/navigation\/searchBack"/);
    expect(arrow).toMatch(/onPress=\{\(\) => \{\s*if \(!emitSearchBack\(\)\) router\.navigate\("\/\(tabs\)"\);\s*\}\}/);
  });

  it("knows the tab before, told by the pager each time a tab comes into focus", () => {
    expect(layout).toMatch(/screenListeners=\{\(\{ route \}\) => \(\{\s*focus: \(\) => tabs\.shown\(route\.name\),\s*\}\)\}/);
  });
});

describe("the page's answer", () => {
  it("puts a search under way away: the field emptied, the keyboard down, Search as it opened", () => {
    expect(search).toMatch(/import \{ onSearchBack, searchBackStep, tabs \} from "@\/navigation\/searchBack"/);
    expect(search).toMatch(/const input = useRef<TextInput>\(null\);/);
    expect(search).toMatch(/<TextInput\s+ref=\{input\}/);
    expect(search).toMatch(
      /onSearchBack\(\(\) => \{\s*if \(searchBackStep\(where\.current\) === "start"\) \{\s*setQ\(""\);\s*input\.current\?\.blur\(\);\s*Keyboard\.dismiss\(\);\s*return;\s*\}\s*navigation\.navigate\(tabs\.cameFrom\("search"\)\);\s*\}\)/,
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
    // A member's page, by name, with the id Recent keeps beside it (0056).
    expect(search).toMatch(/router\.push\(\{ pathname: "\/user\/\[username\]", params: \{ username, id \} \}\)/);
    expect(search).toMatch(/router\.push\(\{ pathname: "\/gallery"/);
    expect(stack).toMatch(/<Stack\.Screen name="user\/\[username\]" options=\{\{ title: "", fullScreenGestureEnabled: false \}\} \/>/);
    expect(stack).toMatch(/<Stack\.Screen name="gallery" options=\{\{ title: "", fullScreenGestureEnabled: false \}\} \/>/);
    expect(stack).toMatch(/headerBackButtonDisplayMode: "minimal",/);
    expect(search.match(/router\.(push|navigate|replace)\(/g)).toHaveLength(2);
  });
});
