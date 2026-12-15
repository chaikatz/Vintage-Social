import React from "react";
import { describe, expect, it, vi } from "vitest";
import type { PostRow } from "@/types/db";

/**
 * Movie drawn, not read from the source: the poster's photograph carries
 * its own play mark and not the grid's beside it, while a square in the
 * grid keeps its marks; on the poster one word, "Documentary", and nothing
 * more (the years and the counts are said to VoiceOver); and the player's
 * Paused tag, up while the film waits, with the word in the middle of it.
 * The poster and the page are drawn with React's server renderer, the
 * player with react-dom in node, their views stood in for; what is on the
 * screen is read from what they draw.
 */

// What the player hands its chrome, each time it is drawn: the zones to tap and what lies over the stage.
const chrome = vi.hoisted(() => ({ drawn: [] as Record<string, unknown>[] }));

vi.mock("react-native", async () => {
  const { createElement, Fragment } = await import("react");
  const pass = ({ children }: { children?: React.ReactNode }) => createElement(Fragment, null, children);
  return {
    Platform: { OS: "ios", select: (choices: { ios?: unknown; default?: unknown }) => choices.ios ?? choices.default },
    StyleSheet: { create: <T,>(sheet: T) => sheet, absoluteFillObject: {}, absoluteFill: {}, hairlineWidth: 0.5 },
    Dimensions: { get: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }) },
    useWindowDimensions: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
    AppState: { currentState: "active", addEventListener: () => ({ remove: () => undefined }) },
    Animated: { Value: class {}, timing: () => ({ start: () => undefined, stop: () => undefined }), View: pass },
    Modal: pass,
    View: pass,
    // Each line of words is a paragraph, with what VoiceOver hears of it.
    Text: (props: { children?: React.ReactNode; accessibilityLabel?: string }) =>
      createElement("p", { "data-label": props.accessibilityLabel }, props.children),
    Pressable: (props: Record<string, unknown>) => {
      const children = props.children as React.ReactNode | ((s: { pressed: boolean }) => React.ReactNode);
      return createElement(
        "button",
        { role: props.accessibilityRole, "aria-label": props.accessibilityLabel, "data-hint": props.accessibilityHint },
        typeof children === "function" ? children({ pressed: false }) : children,
      );
    },
    // The list draws its header, then each item (or what it shows with none).
    FlatList: (props: {
      data: unknown[];
      renderItem: (row: { item: unknown; index: number }) => React.ReactNode;
      ListHeaderComponent?: React.ReactNode;
      ListEmptyComponent?: React.ReactNode;
    }) =>
      createElement(
        Fragment,
        null,
        props.ListHeaderComponent,
        props.data.length > 0
          ? props.data.map((item, index) => createElement(Fragment, { key: index }, props.renderItem({ item, index })))
          : props.ListEmptyComponent,
      ),
  };
});
vi.mock("expo-image", async () => {
  const { createElement } = await import("react");
  return { Image: (props: { source: unknown }) => createElement("img", { src: String(props.source) }) };
});
// Every mark drawn is an icon: its name and size.
vi.mock("@expo/vector-icons/Feather", async () => {
  const { createElement } = await import("react");
  return { default: (props: { name: string; size: number }) => createElement("i", { "data-icon": `${props.name}:${props.size}` }) };
});
vi.mock("@/theme", () => ({
  colors: new Proxy({}, { get: (_, name) => String(name) }),
  radii: { sm: 3, md: 6, lg: 10 },
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
  type: { serif: "serif", mono: "mono", body: { fontSize: 17, lineHeight: 22 } },
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) }));
vi.mock("@/api/media", () => ({ mediaUrl: (bucket: string, path: string | null) => (path ? `${bucket}/${path}` : null) }));
vi.mock("@/filters", () => ({ getFilter: () => ({}) }));
vi.mock("@/filters/cssFilter", () => ({ cssFilterFor: () => ({ filter: "" }) }));
vi.mock("@/utils/displayFilter", () => ({ needsDisplayFilter: () => false }));
vi.mock("@/media/imageRetry", () => ({ useImageRetry: () => ({ attempt: 0, onError: () => undefined }) }));
vi.mock("@/navigation/tabAgain", async () => {
  const { createContext } = await import("react");
  return { AgainTabContext: createContext<string | null>(null), useTopOnAgain: () => undefined };
});
vi.mock("@/components/movie/ChapterStrip", async () => {
  const { createElement } = await import("react");
  return { ChapterStrip: (props: { chapter: { key: string } }) => createElement("section", { "data-chapter": props.chapter.key }) };
});
vi.mock("@/components/EmptyState", () => ({ EmptyState: () => null }));
vi.mock("@/components/Skeleton", () => ({ GridSkeleton: () => null }));
// The player's own parts: the chrome keeps what it is handed; the stage's pictures and cards draw nothing here.
vi.mock("@/components/movie/StoryChrome", () => ({
  CHROME_TOP: 56,
  StoryChrome: (props: Record<string, unknown>) => {
    chrome.drawn.push(props);
    return null;
  },
}));
vi.mock("@/components/movie/MovieCards", () => ({ Leader: () => null, TitleCard: () => null }));
vi.mock("@/components/movie/MovieScene", () => ({ MovieScene: () => null }));
vi.mock("@/components/movie/useReelClock", () => ({ useReelClock: () => ({}) }));
vi.mock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.mock("expo-keep-awake", () => ({ activateKeepAwakeAsync: async () => undefined, deactivateKeepAwake: async () => undefined }));
vi.mock("@/media/prefetch", () => ({ prefetchAhead: () => undefined }));
vi.mock("@/utils/useReducedMotion", () => ({ useReducedMotion: () => false }));
vi.mock("@/utils/useRoomAccessibility", () => ({ useScreenReader: () => false }));

const { createElement } = await import("react");
const { PhotoTile } = await import("@/components/PhotoGrid");
const { Poster } = await import("@/components/movie/Poster");
const { MovieView } = await import("@/components/movie/MovieView");
const { MoviePlayer } = await import("@/components/movie/MoviePlayer");
const { cardWords, composeReel } = await import("@/utils/movie");
// React's own server renderer draws the poster and the page here, with nothing on screen: react-dom ships no types of its own.
const server = "react-dom/server";
const { renderToString } = (await import(/* @vite-ignore */ server)) as { renderToString: (element: unknown) => string };

function row(id: string, taken: string | null, location: string | null, created: string, extra: Partial<PostRow> = {}): PostRow {
  return {
    id,
    author_id: "member-1",
    taken_at: taken,
    created_at: created,
    location,
    media_type: "photo",
    duration_seconds: null,
    caption: "",
    media_path: `${id}.jpg`,
    thumb_path: `${id}-small.jpg`,
    filter_id: "none",
    show_date_stamp: false,
    width: 1440,
    height: 1080,
    ...extra,
  } as unknown as PostRow;
}

// Two photographs of Lisbon in June 2019, an era; and, posted last, a film of this month, alone in its year.
const film = row("f1", "2026-12-01T10:00:00", null, "2026-12-08T10:00:00", { media_type: "video", duration_seconds: 12 });
const rows = [film, row("l2", "2019-06-15T09:00:00", "Lisbon", "2025-03-02T10:00:00"), row("l1", "2019-06-14T09:00:00", "Lisbon", "2025-03-01T10:00:00")];
const reel = composeReel(rows);

/** The marks drawn, as `name:size`, in order. */
const icons = (html: string) => [...html.matchAll(/data-icon="([^"]+)"/g)].map((m) => m[1]);
/** The lines of words drawn, in order. */
const lines = (html: string) => [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => m[1].replace(/<!-- -->/g, ""));

describe("a square in the grid", () => {
  it("keeps its marks: a film's play mark, and the tag's on a photograph you were tagged in", () => {
    const square = renderToString(createElement(PhotoTile, { post: film, size: 128, onPress: () => undefined }));
    expect(icons(square)).toEqual(["play:11"]);
    const tagged = renderToString(createElement(PhotoTile, { post: { ...rows[1], tagged_in: true }, size: 128, onPress: () => undefined }));
    expect(icons(tagged)).toEqual(["user:10"]);
  });

  it("drawn without its marks, is the picture alone", () => {
    const bare = renderToString(createElement(PhotoTile, { post: { ...film, tagged_in: true }, size: 128, marks: false, onPress: () => undefined }));
    expect(icons(bare)).toEqual([]);
    expect(bare).toContain('src="thumbnails/f1-small.jpg"');
  });
});

describe("the poster", () => {
  const draw = (own: boolean) => renderToString(createElement(Poster, { reel, name: "Ada Lovelace", own, member: own ? undefined : "ada", onPlay: () => undefined }));

  it("is the newest post, a film here, with one play mark, its own: not the grid's small one beside it", () => {
    expect(reel.newest?.id).toBe("f1");
    const poster = draw(true);
    expect(poster).toContain('src="thumbnails/f1-small.jpg"');
    expect(icons(poster)).toEqual(["play:14"]);
  });

  it("says one word, Documentary, and nothing more", () => {
    expect(lines(draw(true))).toEqual(["Documentary"]);
    expect(lines(draw(false))).toEqual(["Documentary"]);
  });

  it("is one button, named first by the word it shows, the years and counts said in words", () => {
    const poster = draw(false);
    // The photograph's own square is no button VoiceOver finds: no role, no name.
    expect(poster.match(/role="[^"]+"/g)).toEqual(['role="button"']);
    expect(poster.match(/aria-label=/g)).toHaveLength(1);
    expect(poster).toContain('aria-label="Documentary. Play ada’s documentary"');
    expect(poster).toContain('data-hint="Ada Lovelace. 2019 to 2026, 1 chapter, 3 scenes."');
  });
});

describe("Movie's page", () => {
  const page = (own: boolean) =>
    renderToString(
      createElement(MovieView, {
        reel,
        name: "Ada Lovelace",
        own,
        member: own ? undefined : "ada",
        header: createElement("header", null, "ada"),
        loading: false,
        year: null,
        onPlay: () => undefined,
        refreshing: false,
        onRefresh: () => undefined,
      }),
    );

  it("has at the top only the poster and its one word, then the chapters: no line about the re-cut or the newest", () => {
    for (const own of [true, false]) {
      const html = page(own);
      expect(lines(html)).toEqual(["Documentary"]);
      expect(html).not.toMatch(/re-cut|newest/i);
      // The poster, then the chapters, oldest first.
      expect(html.indexOf("Documentary")).toBeLessThan(html.indexOf("data-chapter"));
      expect([...html.matchAll(/data-chapter="([^"]+)"/g)].map((m) => m[1])).toEqual(reel.chapters.map((c) => c.key));
    }
  });

  it("leaves the re-cut where the film already says it, on its last card", () => {
    const end = reel.items[reel.items.length - 1];
    expect(cardWords(end, reel, { name: "Ada Lovelace", own: true }).sub).toBe("Re-cut every time you post.");
    expect(cardWords(end, reel, { name: "Ada Lovelace", own: false }).sub).toBe("Re-cut every time Ada Lovelace posts.");
  });
});

describe("the player's Paused tag", () => {
  /** How far the word's ink sits from the middle of its tag, for any width of its six letters: the tracking is set after each. */
  function offCentre(tag: Record<string, number>, glyphs: number) {
    const tracking = tag.letterSpacing;
    const left = tag.paddingLeft ?? tag.paddingHorizontal;
    const right = tag.paddingRight ?? tag.paddingHorizontal;
    const width = left + glyphs + 6 * tracking + right;
    const ink = left + (glyphs + 5 * tracking) / 2;
    return ink - width / 2;
  }

  it("is up while the film waits, alone over the stage, and the word sits in the middle of it", async () => {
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

    chrome.drawn = [];
    const last = () => chrome.drawn[chrome.drawn.length - 1] as { zones: { label: string; onPress: () => void }[]; overlay: React.ReactElement | null };
    const root = createRoot(container);
    await act(async () => root.render(createElement(MoviePlayer, { reel, visible: true, from: null, name: "Ada Lovelace", own: true, onClose: () => undefined })));

    // Playing: nothing over the stage.
    expect(last().overlay).toBeNull();
    expect(last().zones.map((z) => z.label)).toEqual(["Previous", "Pause", "Next"]);

    // The middle tapped: Paused, on its tag, and nothing else.
    await act(async () => last().zones[1].onPress());
    expect(last().zones[1].label).toBe("Play");
    const overlay = last().overlay as React.ReactElement<{ pointerEvents: string; children: React.ReactElement<{ style: Record<string, number>; children: string }> }>;
    expect(overlay.props.pointerEvents).toBe("none");
    const word = overlay.props.children;
    expect(word.props.children).toBe("Paused");
    const tag = word.props.style;
    // The editorial page's word: the typewriter's tracked capitals, gold on the room's own dark.
    expect(tag).toMatchObject({ fontFamily: "mono", textTransform: "uppercase", color: "gold", backgroundColor: "camera", letterSpacing: 3.6 });
    // Centred by the tag's own padding, not by moving the tag: no margin to pull it aside.
    expect(tag).not.toHaveProperty("marginLeft");
    expect(tag).not.toHaveProperty("marginRight");
    for (const glyphs of [40, 47.5, 60]) expect(offCentre(tag, glyphs)).toBeCloseTo(0, 9);
    // Still a tag round the word: at least the room's own padding on each side of the ink.
    expect(tag.paddingRight + tag.letterSpacing).toBeGreaterThanOrEqual(12);
    // The tracking after the last letter given back on the tag's left.
    expect(tag.paddingLeft).toBe(tag.paddingRight + tag.letterSpacing);
    expect(tag.fontSize).toBe(12);

    // Tapped again: it goes on, and the tag goes.
    await act(async () => last().zones[1].onPress());
    expect(last().overlay).toBeNull();
    expect(last().zones[1].label).toBe("Pause");

    await act(async () => root.unmount());
  });
});
