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
 * arrow goes again; it never goes to another tab. VoiceOver's escape does
 * the same while a search is under way.
 *
 * The arrow and the page's Screen are drawn here (React's server renderer
 * over React Native stand-ins, tests/helpers/rnStandIns.ts); the store that
 * joins them is drawn with react-dom in node; the wiring in the header and
 * the page is read from the source.
 */

vi.mock("react-native", async () => (await import("./helpers/rnStandIns")).rn);
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
vi.mock("@react-navigation/elements", async () => ({ HeaderBackButton: (await import("./helpers/rnStandIns")).standIn("HeaderBackButton") }));

const { clearDrawn, drawnOf } = await import("./helpers/rnStandIns");
const { colors } = await import("@/theme");
const { emitSearchBack, onSearchBack, searchUnderWay, tellSearching, useSearchUnderWay } = await import("@/navigation/searchBack");
const { SearchArrow } = await import("@/navigation/SearchArrow");
const { Screen } = await import("@/components/Screen");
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

afterEach(() => tellSearching(false));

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

describe("VoiceOver's escape", () => {
  it("reaches the page's own root, whichever way the page is drawn", () => {
    const escape = vi.fn();
    clearDrawn();
    renderToStaticMarkup(React.createElement(Screen, { padded: false, onAccessibilityEscape: escape }));
    expect(drawnOf("View")[0].props.onAccessibilityEscape).toBe(escape);
    clearDrawn();
    renderToStaticMarkup(React.createElement(Screen, { scroll: true, onAccessibilityEscape: escape }));
    expect(drawnOf("KeyboardAvoidingView")[0].props.onAccessibilityEscape).toBe(escape);
    // Without one, nothing is there for VoiceOver to call.
    clearDrawn();
    renderToStaticMarkup(React.createElement(Screen, { padded: false }));
    expect(drawnOf("View")[0].props.onAccessibilityEscape).toBeUndefined();
  });
});

describe("the wiring", () => {
  it("draws the arrow in the tabs' header on Search alone, and only as the arrow decides", () => {
    expect(layout).toMatch(/import \{ SearchArrow \} from "@\/navigation\/SearchArrow";/);
    expect(layout).toMatch(/\{tab === "search" \? <SearchArrow top=\{insets\.top \+ spacing\.sm\} \/> : null\}/);
    expect(layout.match(/<SearchArrow\b/g)).toHaveLength(1);
    // No trail of tabs is kept any more: back never leaves Search for the tab before it.
    expect(layout).not.toMatch(/screenListeners|tabs\.shown|HeaderBackButton|emitSearchBack/);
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

  it("gives VoiceOver's escape the same back while a search is under way, on every way Search is drawn", () => {
    expect(search).toMatch(/const escape = underWay \? backToStart : undefined;/);
    expect(search.match(/<Screen\b[^>]*>/g)).toEqual(Array(3).fill("<Screen padded={false} onAccessibilityEscape={escape}>"));
  });

  it("keeps the arrow's file apart from the store's by more than letter case (an iPhone's build machine may not tell them apart)", () => {
    // "./searchBack" and "./SearchBack" would be one module on a disk that does not tell case apart.
    const names = readdirSync(path.join(root, "src/navigation")).map((f) => f.replace(/\.tsx?$/, "").toLowerCase());
    expect(names).toEqual(expect.arrayContaining(["searchback", "searcharrow"]));
    expect(new Set(names).size).toBe(names.length);
  });
});
