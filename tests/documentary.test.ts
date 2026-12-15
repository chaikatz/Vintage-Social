import React from "react";
import { describe, expect, it, vi } from "vitest";
import type { PostRow } from "@/types/db";

/**
 * The documentary, drawn: the owner's word on build 68 ("It's not clean
 * enough … too much going on … call it documentary in a simple font …
 * when u come out of the movie there's a gap at the bottom of the page").
 * The Movie view, its player and Year in Film are drawn here with React's
 * server renderer over React Native stand-ins (tests/helpers/rnStandIns.ts),
 * from their own component code, and what they asked to be drawn is read
 * back: the words, their fonts and colours, what lies over a photograph,
 * the progress line, how a story is put on the screen and what it does to
 * the status bar, and the room the list leaves at its foot.
 */

const h = vi.hoisted(() => ({ insets: { top: 59, bottom: 34, left: 0, right: 0 } }));

vi.mock("react-native", async () => (await import("./helpers/rnStandIns")).rn);
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => h.insets }));
vi.mock("@expo/vector-icons/Feather", async () => ({ default: (await import("./helpers/rnStandIns")).standIn("Feather") }));
vi.mock("expo-status-bar", async () => ({ StatusBar: (await import("./helpers/rnStandIns")).standIn("StatusBar") }));
vi.mock("expo-keep-awake", () => ({ activateKeepAwakeAsync: async () => undefined, deactivateKeepAwake: async () => undefined }));
vi.mock("expo-image", async () => ({ Image: (await import("./helpers/rnStandIns")).standIn("Picture") }));
vi.mock("@/media/prefetch", () => ({ prefetchAhead: () => undefined }));
vi.mock("@/utils/useReducedMotion", () => ({ useReducedMotion: () => false }));
vi.mock("@/utils/useRoomAccessibility", () => ({ useScreenReader: () => false }));
vi.mock("@/components/PhotoGrid", async () => ({ PhotoTile: (await import("./helpers/rnStandIns")).standIn("PhotoTile") }));
vi.mock("@/components/EmptyState", async () => ({ EmptyState: (await import("./helpers/rnStandIns")).standIn("EmptyState") }));
vi.mock("@/components/Skeleton", async () => ({ GridSkeleton: (await import("./helpers/rnStandIns")).standIn("GridSkeleton") }));
vi.mock("@/components/DateStamp", async () => ({ DateStamp: (await import("./helpers/rnStandIns")).standIn("DateStamp") }));
vi.mock("@/components/FilterOverlay", async () => ({ FilterOverlay: (await import("./helpers/rnStandIns")).standIn("FilterOverlay") }));
vi.mock("@/components/movie/SceneFilm", async () => ({ SceneFilm: (await import("./helpers/rnStandIns")).standIn("SceneFilm") }));
vi.mock("@/components/PostMedia", () => ({ aspectRatio: (w: number | null, ht: number | null) => (w && ht ? w / ht : 1) }));
vi.mock("@/api/media", () => ({
  mediaUrl: (bucket: string, path: string | null) => (path ? `media://${bucket}/${path}` : null),
  mediaUrlString: (bucket: string, path: string | null) => `media://${bucket}/${path}`,
}));
vi.mock("@/filters", () => ({ getFilter: (id: string) => ({ id }) }));
vi.mock("@/filters/cssFilter", () => ({ cssFilterFor: () => ({ filter: "sepia(0.4)" }) }));
vi.mock("@/utils/displayFilter", () => ({ needsDisplayFilter: (p: { filter_baked: boolean }) => !p.filter_baked }));
vi.mock("@/media/imageRetry", () => ({ useImageRetry: () => ({ attempt: 0, onError: () => undefined }) }));

const { clearDrawn, drawn, drawnOf, textNamed, textOf } = await import("./helpers/rnStandIns");
const { colors, dark, light, spacing, type } = await import("@/theme");
const { cardWords, composeReel } = await import("@/utils/movie");
const { yearInFilm } = await import("@/utils/yearInFilm");
const { AgainTabContext } = await import("@/navigation/tabAgain");
const { pageFoot } = await import("@/navigation/pageFoot");
const { Poster } = await import("@/components/movie/Poster");
const { MovieView } = await import("@/components/movie/MovieView");
const { MoviePlayer } = await import("@/components/movie/MoviePlayer");
const { EndCard, TitleCard } = await import("@/components/movie/MovieCards");
const { YearInFilm } = await import("@/components/movie/YearInFilm");
const { STORY_MODAL } = await import("@/components/movie/StoryChrome");
// React's own server renderer: react-dom ships no types of its own.
const server = "react-dom/server";
const { renderToStaticMarkup } = (await import(/* @vite-ignore */ server)) as { renderToStaticMarkup: (element: unknown) => string };

const el = React.createElement;

/** Draws an element afresh and gives back what was drawn. */
function draw(element: React.ReactElement) {
  clearDrawn();
  renderToStaticMarkup(element);
  return [...drawn];
}

let n = 0;
function row(taken: string | null, location: string | null, created: string, extra: Partial<PostRow> = {}): PostRow {
  n += 1;
  const id = extra.id ?? `d${n}`;
  return {
    id,
    author_id: "me",
    media_type: "photo",
    media_path: `m/${id}.jpg`,
    thumb_path: `t/${id}.jpg`,
    width: 1200,
    height: 1500,
    duration_seconds: null,
    filter_id: "none",
    filter_baked: true,
    show_date_stamp: false,
    caption: "",
    taken_at: taken,
    location,
    lat: null,
    lng: null,
    place_id: null,
    like_count: 0,
    comment_count: 0,
    created_at: created,
    removed_at: null,
    removed_by: null,
    ...extra,
  };
}

// Lisbon in June 2019 (three; one with a caption, its stamp and a filter played live), Kyoto in April 2021 (a film
// and a photograph), and one with no capture date posted this December, which no era holds.
const lisbon = [
  row("2019-06-14T09:00:00", "Lisbon", "2026-12-01T10:00:00", { id: "l1", caption: "The 28, before the heat.", show_date_stamp: true, filter_baked: false }),
  row("2019-06-15T09:00:00", "Lisbon", "2026-12-02T10:00:00", { id: "l2" }),
  row("2019-06-17T09:00:00", "Lisbon", "2026-12-03T10:00:00", { id: "l3" }),
];
const kyoto = [
  row("2021-04-02T07:00:00", "Kyoto", "2026-12-04T10:00:00", { id: "k1", media_type: "video", duration_seconds: 12 }),
  row("2021-04-03T07:00:00", "Kyoto", "2026-12-05T10:00:00", { id: "k2" }),
];
const undated = row(null, null, "2026-12-09T10:00:00", { id: "u1" });
const rows = [undated, ...kyoto, ...lisbon];
const reel = composeReel(rows);
const year = yearInFilm(rows, undefined, 2026);

/** The app's plain type: the platform's own face (no family named, as the profile's name and bio are set), upright, untracked. */
function expectPlain(style: Record<string, unknown>, what: string) {
  expect(style.fontFamily, what).toBeUndefined();
  expect(style.fontFamily, what).toBe((type.body as { fontFamily?: string }).fontFamily);
  expect(style.fontStyle ?? "normal", what).toBe("normal");
  expect(style.letterSpacing ?? 0, what).toBe(0);
  expect(style.textTransform ?? "none", what).toBe("none");
}

const play = () => undefined;

describe("the poster", () => {
  it("is the photograph, a small play mark, and one word under it, Documentary: no stats, no re-cut line, nothing over the picture", () => {
    const out = draw(el(Poster, { reel, name: "Mara Chen", own: true, onPlay: play }));
    // In the order drawn: the button, the photograph's frame, the photograph, the play mark's disc and glyph, the word.
    expect(out.map((d) => d.type)).toEqual(["Pressable", "View", "PhotoTile", "View", "Feather", "Text"]);
    expect(drawnOf("Text").map((d) => textOf(d.props.children))).toEqual(["Documentary"]);
    // The photograph is the newest post, the feed's copy, clean.
    const tile = drawnOf("PhotoTile")[0];
    expect((tile.props.post as PostRow).id).toBe("u1");
    expect(tile.props.full).toBe(true);
    // The play mark is small and quiet: a disc of 36 points at most, a glyph of 16 at most, part see-through.
    const disc = out[3];
    expect(disc.style.width).toBeLessThanOrEqual(36);
    expect(disc.style.height).toBe(disc.style.width);
    expect(disc.style.opacity).toBeLessThan(1);
    expect(drawnOf("Feather")[0].props).toMatchObject({ name: "play" });
    expect(drawnOf("Feather")[0].props.size as number).toBeLessThanOrEqual(16);
  });

  it("sets the word in the app's plain type, at a modest size, in ink on either print", () => {
    draw(el(Poster, { reel, name: "Mara Chen", own: true, onPlay: play }));
    const word = textNamed("Documentary")!;
    expectPlain(word.style, "Documentary");
    expect(word.style.fontSize).toBeGreaterThanOrEqual(17);
    expect(word.style.fontSize).toBeLessThanOrEqual(20);
    expect(["400", "500"]).toContain(word.style.fontWeight);
    expect(word.style.color).toBe(colors.ink);
    // Ink on paper in the light print, white on black in the dark.
    expect(word.style.color).toEqual({ dynamic: { light: light.ink, dark: dark.ink } });
    expect(colors.paper).toEqual({ dynamic: { light: light.paper, dark: dark.paper } });
  });

  it("is one button named for the word it shows, with the rest said in words", () => {
    draw(el(Poster, { reel, name: "Mara Chen", own: true, onPlay: play }));
    const button = drawnOf("Pressable")[0];
    expect(button.props.accessibilityLabel).toBe("Documentary. Play your documentary");
    expect(button.props.accessibilityHint).toBe("Mara Chen. 2019 to 2026, 2 chapters, 5 photographs, 1 film.");
    expect(drawnOf("Pressable")).toHaveLength(1);
    draw(el(Poster, { reel, name: "Mara Chen", own: false, member: "mara", onPlay: play }));
    expect(drawnOf("Pressable")[0].props.accessibilityLabel).toBe("Documentary. Play mara’s documentary");
  });
});

describe("Movie under the poster", () => {
  const view = (extra: Record<string, unknown> = {}) =>
    el(MovieView, {
      reel,
      name: "Mara Chen",
      own: true,
      header: el("header"),
      loading: false,
      year,
      onOpenYear: play,
      onPlay: play,
      refreshing: false,
      onRefresh: play,
      ...extra,
    });
  const onTab = (element: React.ReactElement) => el(AgainTabContext.Provider, { value: "profile" }, element);

  it("opens your year with one plain line and a small chevron: no card, no border, no OPEN", () => {
    expect(year).not.toBeNull();
    draw(onTab(view()));
    const line = drawnOf("Pressable").find((d) => d.props.accessibilityLabel === "Your 2026 in film")!;
    expect(line).toBeTruthy();
    expect(line.props.accessibilityRole).toBe("button");
    expect(line.style.borderWidth ?? 0).toBe(0);
    expect(line.style.backgroundColor).toBeUndefined();
    // A finger's 44 points to press, with the line itself no taller than its words need.
    const slop = line.props.hitSlop as { top: number; bottom: number };
    expect((line.style.minHeight as number) + slop.top + slop.bottom).toBeGreaterThanOrEqual(44);
    expect(line.style.minHeight as number).toBeLessThan(44);
    const words = textNamed("Your 2026 in film")!;
    expectPlain(words.style, "Your 2026 in film");
    expect(words.style.color).toBe(colors.ink);
    expect(drawnOf("Feather").map((d) => d.props.name)).toContain("chevron-right");
    expect(drawnOf("Text").map((d) => textOf(d.props.children))).not.toContain("Open");
  });

  it("says nothing but the word, the year's line, and each chapter's name and count: every word plain, none in capitals", () => {
    draw(onTab(view()));
    const words = drawnOf("Text").map((d) => textOf(d.props.children));
    expect(words).toEqual([
      "Documentary",
      "Your 2026 in film",
      "Lisbon 2019",
      "3 photographs",
      "Kyoto 2021",
      "1 photograph · 1 film",
      "2026",
      "1 photograph",
    ]);
    for (const d of drawnOf("Text")) expectPlain(d.style, textOf(d.props.children));
    expect(words.join(" ")).not.toMatch(/Rewind|Re-cut|newest|scenes?\b|chapters?\b|Interlude/i);
  });

  it("draws each chapter as its name and a quiet count over a clean row: no rules, no sprocket holes, nothing round a frame", () => {
    draw(onTab(view()));
    const headings = drawnOf("Text").filter((d) => d.props.accessibilityRole === "header");
    expect(headings.map((d) => d.props.accessibilityLabel)).toEqual([
      "Lisbon 2019, June 2019, 3 photographs",
      "Kyoto 2021, April 2021, 1 photograph, 1 film",
      "2026, 1 photograph",
    ]);
    for (const d of headings) {
      expect(d.style.color).toBe(colors.ink);
      expect(d.style.fontSize).toBeLessThanOrEqual(17);
    }
    const count = textNamed("3 photographs")!;
    expect(count.style.color).toBe(colors.inkSoft);
    expect(count.props.accessibilityElementsHidden).toBe(true);
    // One small frame a photograph, the grid's copy, and nothing else drawn in a row.
    const frames = drawnOf("PhotoTile").filter((d) => d.props.size === 64);
    expect(frames.map((d) => (d.props.post as PostRow).id)).toEqual(["l1", "l2", "l3", "k1", "k2", "u1"]);
    for (const f of frames) expect(f.props.full).toBeUndefined();
    for (const d of drawnOf("View")) {
      // The sprocket holes were small blocks of ink; the rule a hairline over each chapter; a new frame an amber edge.
      expect(d.style.backgroundColor, JSON.stringify(d.style)).not.toBe(colors.ink);
      expect(d.style.borderTopWidth ?? 0).toBe(0);
      expect(d.style.borderColor).not.toBe(colors.stamp);
      if (d.style.paddingTop != null) expect(d.style.paddingTop as number).toBeLessThanOrEqual(spacing.md);
    }
  });

  it("leaves no second home-indicator gap at its foot on the Profile tab, where the tab bar already clears it", () => {
    // On the tab: the tab bar under the page pads the home indicator (app/(tabs)/_layout.tsx), so only the list's margin.
    draw(onTab(view()));
    const tabList = drawnOf("FlatList")[0];
    expect((tabList.props.contentContainerStyle as { paddingBottom: number }).paddingBottom).toBe(spacing.xxl);
    // On a member's page, pushed over the tabs, the list runs to the foot of the screen and clears it itself.
    draw(view({ own: false, member: "mara" }));
    const pageList = drawnOf("FlatList")[0];
    expect((pageList.props.contentContainerStyle as { paddingBottom: number }).paddingBottom).toBe(h.insets.bottom + spacing.xl);
    // The rule itself.
    expect(pageFoot(34, true, spacing.xl, spacing.xxl)).toBe(32);
    expect(pageFoot(34, false, spacing.xl, spacing.xxl)).toBe(58);
    expect(pageFoot(0, false, spacing.xl, spacing.xxl)).toBe(32);
    expect(pageFoot(Number.NaN, false, spacing.xl, spacing.xxl)).toBe(32);
  });

  it("calls each frame's hint the documentary too", () => {
    draw(onTab(view()));
    const frames = drawnOf("PhotoTile").filter((d) => d.props.size === 64);
    expect(frames.length).toBeGreaterThan(0);
    for (const f of frames) expect(f.props.accessibilityHint).toBe("Plays the documentary from here.");
  });

  it("is out of VoiceOver's way while a story is up over it, and back in its way once the story has gone", () => {
    // The film or Year in Film is up: the list, the profile's header and the poster in it, is hidden from VoiceOver
    // (iOS) and TalkBack (Android), so a swipe past the story's × cannot land on the page under it.
    draw(onTab(view({ covered: true })));
    const hidden = drawnOf("FlatList")[0];
    expect(hidden.props.accessibilityElementsHidden).toBe(true);
    expect(hidden.props.importantForAccessibility).toBe("no-hide-descendants");
    // Nothing up over it (the default): the page is read as ever.
    draw(onTab(view()));
    const shown = drawnOf("FlatList")[0];
    expect(shown.props.accessibilityElementsHidden).toBe(false);
    expect(shown.props.importantForAccessibility).toBe("auto");
    // And on a member's page, where only the film comes up over it.
    draw(view({ own: false, member: "mara", covered: true }));
    expect(drawnOf("FlatList")[0].props.accessibilityElementsHidden).toBe(true);
  });

  it("calls an empty page a documentary too", () => {
    draw(onTab(view({ reel: composeReel([]), year: null })));
    expect(drawnOf("EmptyState")[0].props.title).toBe("No documentary yet");
  });
});

describe("the player", () => {
  const player = (from: string | null) => el(MoviePlayer, { reel, visible: true, from, name: "Mara Chen", onClose: play });

  it("comes up over the page, which stays where it is, and leaves the status bar showing: nothing for the page to come back short from", () => {
    const out = draw(player("l1"));
    const modal = out.find((d) => d.type === "Modal")!;
    expect(modal.props.presentationStyle).toBe("overFullScreen");
    expect(modal.props.animationType).toBe("fade");
    expect(STORY_MODAL).toEqual({ animationType: "fade", presentationStyle: "overFullScreen" });
    // The status bar is never hidden (hiding it is app-wide here): its words go light over the dark.
    const bars = drawnOf("StatusBar");
    expect(bars.length).toBeGreaterThan(0);
    for (const b of bars) {
      expect(b.props.hidden).not.toBe(true);
      expect(b.props.style).toBe("light");
    }
  });

  it("is the whole screen to VoiceOver while it is up: its root is marked modal", () => {
    const out = draw(player("l1"));
    // Inside the Modal: the player's dark, then the story's root, which is modal.
    const roots = drawnOf("View").filter((d) => d.props.accessibilityViewIsModal === true);
    expect(roots).toHaveLength(1);
    expect(out.indexOf(roots[0])).toBe(out.findIndex((d) => d.type === "View") + 1);
    expect(roots[0].style).toMatchObject({ flex: 1, backgroundColor: colors.camera });
  });

  it("calls itself a documentary to VoiceOver: the stage, its hint and the ×", () => {
    draw(player("l1"));
    const stage = drawnOf("View").find((d) => d.props.accessibilityRole === "adjustable")!;
    expect(stage.props.accessibilityLabel).toBe("Documentary");
    expect(stage.props.accessibilityHint).toBe("Swipe up or down to move through the documentary.");
    const close = drawnOf("Pressable").find((d) => drawn.indexOf(d) > 0 && d.props.accessibilityLabel?.toString().startsWith("Close"))!;
    expect(close.props.accessibilityLabel).toBe("Close the documentary");
    const said = drawn.flatMap((d) => [d.props.accessibilityLabel, d.props.accessibilityHint]).filter((w): w is string => typeof w === "string");
    expect(said.join(" ")).not.toMatch(/movie/i);
  });

  it("ends on three words and nothing else: To be continued.", () => {
    const end = reel.items[reel.items.length - 1];
    expect(end.kind).toBe("end");
    const words = cardWords(end, reel, { name: "Mara Chen" });
    expect(words.spoken).toBe("To be continued.");
    draw(el(EndCard, { kicker: words.kicker, heading: words.heading, sub: words.sub }));
    expect(drawnOf("Text").map((d) => textOf(d.props.children))).toEqual(["To be continued."]);
    expectPlain(drawnOf("Text")[0].style, "To be continued.");
  });

  it("shows how far it is through on one thin line across the top, not a mark a chapter or a scene", () => {
    draw(player("k2"));
    const tracks = drawnOf("View").filter((d) => d.style.overflow === "hidden" && d.style.height === 2);
    expect(tracks).toHaveLength(1);
    // Its track is the room's own light at a quarter strength, a theme token, not a colour of its own.
    const rail = drawnOf("View").find((d) => d.style.backgroundColor === colors.onCamera && d.style.opacity === 0.25);
    expect(rail).toBeTruthy();
    // And a close control.
    expect(drawnOf("Feather").map((d) => d.props.name)).toContain("x");
  });

  it("sets the place and the date small and soft, and the caption at a calm size, in the plain type", () => {
    draw(player("l1"));
    expect(drawnOf("Text").map((d) => textOf(d.props.children))).toEqual(["Lisbon · June 2019", "The 28, before the heat."]);
    const dateline = textNamed("Lisbon · June 2019")!;
    expectPlain(dateline.style, "dateline");
    expect(dateline.style.fontSize).toBeLessThanOrEqual(13);
    expect(dateline.style.color).toBe(colors.onCamera);
    expect(dateline.style.opacity).toBeLessThan(1);
    const caption = textNamed("The 28, before the heat.")!;
    expectPlain(caption.style, "caption");
    expect(caption.style.fontSize).toBeLessThanOrEqual(17);
    expect(caption.style.color).toBe(colors.onCamera);
  });

  it("shows the photograph as it was posted: its own stamp and its own live filter, and nothing else laid over it", () => {
    draw(player("l1"));
    expect(drawnOf("Picture")[0].props.source).toBe("media://media/m/l1.jpg");
    expect(drawnOf("Picture")[0].style.filter).toBe("sepia(0.4)");
    expect(drawnOf("DateStamp")).toHaveLength(1);
    expect(drawnOf("FilterOverlay")).toHaveLength(1);
    // A photograph posted without a stamp, its filter baked in: none of either.
    draw(player("l2"));
    expect(drawnOf("DateStamp")).toHaveLength(0);
    expect(drawnOf("FilterOverlay")).toHaveLength(0);
    expect(drawnOf("Picture")[0].style.filter).toBeUndefined();
    // Over the stage while it plays: no words but the scene's own (Paused comes only when it waits); a scene with no
    // caption keeps its line's room with a blank.
    expect(drawnOf("Text").map((d) => textOf(d.props.children).trim())).toEqual(["Lisbon · June 2019", ""]);
  });

  it("sets its cards in the same plain type: the title card says Documentary", () => {
    const words = cardWords(reel.items[1], reel, { name: "Mara Chen" });
    expect(words).toMatchObject({ kicker: "VINTAGE presents", heading: "Mara Chen", sub: "Documentary · 2019 – 2026" });
    draw(el(TitleCard, { kicker: words.kicker, heading: words.heading, sub: words.sub }));
    expect(drawnOf("Text").map((d) => textOf(d.props.children))).toEqual(["VINTAGE presents", "Mara Chen", "Documentary · 2019 – 2026"]);
    for (const d of drawnOf("Text")) {
      expectPlain(d.style, textOf(d.props.children));
      expect(d.style.color).toBe(colors.onCamera);
      expect(d.style.fontSize as number).toBeLessThanOrEqual(24);
    }
  });
});

describe("Year in Film", () => {
  it("is the whole screen to VoiceOver while it is up, as the film is", () => {
    draw(el(YearInFilm, { data: year, visible: true, onClose: play }));
    expect(drawnOf("View").filter((d) => d.props.accessibilityViewIsModal === true)).toHaveLength(1);
  });

  it("sets every card as the film's cards are: plain type, light on the dark, no capitals, rules, sheet or mount", () => {
    expect(year!.cards.length).toBeGreaterThan(1);
    for (let i = 0; i < year!.cards.length; i++) {
      // Each card drawn first in turn (the cards start at the first).
      draw(el(YearInFilm, { data: { ...year!, cards: year!.cards.slice(i) }, visible: true, onClose: play }));
      const texts = drawnOf("Text");
      expect(texts.length).toBeGreaterThanOrEqual(2);
      for (const t of texts) {
        const words = textOf(t.props.children);
        expectPlain(t.style, words);
        expect(t.style.color, words).toBe(colors.onCamera);
        expect(t.style.fontSize as number, words).toBeLessThanOrEqual(24);
      }
      // The kicker small and soft, the heading no bigger than the film's title card's.
      expect(texts[0].style.fontSize).toBe(type.caption.fontSize);
      expect(texts[0].style.opacity as number).toBeLessThan(1);
      for (const v of drawnOf("View")) {
        // No sheet of paper, no hairline between rows, no frame round the picture.
        expect(v.style.backgroundColor, JSON.stringify(v.style)).not.toBe(colors.paperRaised);
        expect(v.style.borderTopWidth ?? 0).toBe(0);
        expect(v.style.borderWidth ?? 0).toBe(0);
      }
    }
  });

  it("puts Share your year under the last card as the film's Watch again is: a plain solid button, in sentence case", () => {
    const share = { label: "Share your year", hint: "Opens a preview.", onPress: play };
    draw(el(YearInFilm, { data: { ...year!, cards: year!.cards.slice(-1) }, visible: true, onClose: play, action: share }));
    const words = textNamed("Share your year")!;
    expectPlain(words.style, "Share your year");
    expect(words.style.color).toBe(colors.camera);
    const button = drawnOf("Pressable").find((d) => d.props.accessibilityLabel === "Share your year")!;
    expect(button.style.backgroundColor).toBe(colors.onCamera);
    expect(button.style.borderWidth ?? 0).toBe(0);
    expect((button.style.minHeight as number) + 2 * ((button.props.hitSlop as number) ?? 0)).toBeGreaterThanOrEqual(44);
  });

  it("comes up over the page as the film does, and leaves the status bar showing too", () => {
    const out = draw(el(YearInFilm, { data: year, visible: true, onClose: play }));
    expect(out.find((d) => d.type === "Modal")!.props.presentationStyle).toBe("overFullScreen");
    const bars = drawnOf("StatusBar");
    expect(bars.length).toBeGreaterThan(0);
    for (const b of bars) expect(b.props.hidden).not.toBe(true);
  });
});
