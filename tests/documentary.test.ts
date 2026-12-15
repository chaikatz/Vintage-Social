import React from "react";
import { describe, expect, it, vi } from "vitest";
import type { PostRow } from "@/types/db";

/**
 * The documentary, drawn. The owner on build 68 asked for the name
 * "documentary" in a simple font and no gap after the film; on build 69:
 * "u went too far a little with the movie edits I liked the way it was by
 * the year with film design earlier … only the movie at the top needed the
 * changing also the movie show case lost our vintage style of posts like
 * the editorial the new font for the movie page is great … Where it says
 * documentary should be in white writing at the bottom left of the cover
 * of the movie overlaid."
 *
 * So: the cover is the photograph with "Documentary" written on it in
 * white, in the app's plain type, at its foot on the left, and a small play
 * mark; under it one plain line into the year. The chapters are build
 * 68's strips of film by the year (the serif name, the typewriter's span
 * and count, sprocket holes, a rule over each, an amber edge on this
 * week's frames), and the player is build 68's editorial page (the
 * tracked typewriter dateline, the serif's italic caption, a bar a
 * chapter, the title card in the serif). Kept from after 68: the stories
 * come up over the page, the status bar is never hidden, and the list
 * leaves no second gap at its foot.
 *
 * Drawn with React's server renderer over React Native stand-ins
 * (tests/helpers/rnStandIns.ts), from the components' own code, and what
 * they asked to be drawn is read back: the words, their fonts and
 * colours, what lies over a photograph, the bars, how a story is put on
 * the screen and what it does to the status bar, and the room the list
 * leaves at its foot.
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
const { colors, spacing, type } = await import("@/theme");
const { cardWords, composeReel } = await import("@/utils/movie");
const { yearInFilm } = await import("@/utils/yearInFilm");
const { AgainTabContext } = await import("@/navigation/tabAgain");
const { pageFoot } = await import("@/navigation/pageFoot");
const { Poster } = await import("@/components/movie/Poster");
const { MovieView } = await import("@/components/movie/MovieView");
const { MoviePlayer } = await import("@/components/movie/MoviePlayer");
const { TitleCard } = await import("@/components/movie/MovieCards");
const { YearInFilm } = await import("@/components/movie/YearInFilm");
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

/** The editorial page's typewriter: the mono face, tracked, in capitals. */
function expectTypewriter(style: Record<string, unknown>, what: string) {
  expect(style.fontFamily, what).toBe(type.mono);
  expect(style.letterSpacing as number, what).toBeGreaterThan(0);
  expect(style.textTransform, what).toBe("uppercase");
}

const play = () => undefined;

/** Draws at a fixed moment, so what counts as posted this week does not move with the machine's clock. */
function at<T>(iso: string, run: () => T): T {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
  try {
    return run();
  } finally {
    vi.useRealTimers();
  }
}

describe("the poster", () => {
  const poster = () => draw(el(Poster, { reel, name: "Mara Chen", own: true, onPlay: play }));

  it("is the photograph with one word written on it, Documentary, and a small play mark: nothing under it, no shade over it", () => {
    const out = poster();
    // In the order drawn: the button, the photograph's frame, the photograph, the word on it, the play mark's disc and glyph.
    expect(out.map((d) => d.type)).toEqual(["Pressable", "View", "PhotoTile", "Text", "View", "Feather"]);
    expect(drawnOf("Text").map((d) => textOf(d.props.children))).toEqual(["Documentary"]);
    // The photograph is the newest post, the feed's copy, without the grid's small marks (its own play mark only).
    const tile = drawnOf("PhotoTile")[0];
    expect((tile.props.post as PostRow).id).toBe("u1");
    expect(tile.props.full).toBe(true);
    expect(tile.props.marks).toBe(false);
    // The play mark is small and quiet: a disc of 36 points at most, a glyph of 16 at most, part see-through.
    const disc = out[4];
    expect(disc.style.width).toBeLessThanOrEqual(36);
    expect(disc.style.height).toBe(disc.style.width);
    expect(disc.style.opacity).toBeLessThan(1);
    expect(drawnOf("Feather")).toHaveLength(1);
    expect(drawnOf("Feather")[0].props).toMatchObject({ name: "play" });
    expect(drawnOf("Feather")[0].props.size as number).toBeLessThanOrEqual(16);
    // No shade, bar or band: the only views are the photograph's frame and the play mark's disc.
    expect(drawnOf("View")).toEqual([out[1], disc]);
    expect(out.map((d) => d.type).join(" ")).not.toMatch(/Gradient|Blur/);
  });

  it("writes the word in white, in the app's plain type, at the foot of the photograph on its left, with a soft shadow and nothing behind it", () => {
    const out = poster();
    const frame = out[1];
    const disc = out[4];
    const word = textNamed("Documentary")!;
    expectPlain(word.style, "Documentary");
    expect(word.style.fontSize as number).toBeGreaterThanOrEqual(17);
    expect(word.style.fontSize as number).toBeLessThanOrEqual(22);
    expect(["500", "600"]).toContain(word.style.fontWeight);
    // White on either print: a plain white, not a pair that turns to ink on paper.
    expect(word.style.color).toBe(colors.onPhotoWord);
    expect(colors.onPhotoWord).toBe("#FFFFFF");
    // Laid on the photograph, inside its frame, at its foot on the left, with room round it.
    expect(frame.style.overflow).toBe("hidden");
    expect(word.style.position).toBe("absolute");
    expect(word.style.top).toBeUndefined();
    expect(word.style.left as number).toBeGreaterThanOrEqual(spacing.md);
    expect(word.style.left as number).toBeLessThanOrEqual(spacing.xl);
    expect(word.style.bottom as number).toBeGreaterThanOrEqual(spacing.md);
    expect((word.style.bottom as number) + (word.style.lineHeight as number)).toBeLessThan(frame.style.height as number);
    // Level with the play mark across from it, and clear of it.
    expect((word.style.bottom as number) + (word.style.lineHeight as number) / 2).toBe((disc.style.bottom as number) + (disc.style.height as number) / 2);
    expect(word.style.right as number).toBeGreaterThanOrEqual((disc.style.right as number) + (disc.style.width as number));
    expect(word.props.numberOfLines).toBe(1);
    // Legible on a light picture by a soft shadow under its letters only: plain black, part see-through, blurred, and
    // strong enough to hold the white on a very pale print (0.7, 10), still never a bar, a gradient or a scrim.
    expect(word.style.textShadowColor).toBe(colors.onPhotoWordShadow);
    const alpha = Number(String(colors.onPhotoWordShadow).match(/^rgba\(0, 0, 0, (0?\.\d+)\)$/)?.[1]);
    expect(alpha).toBeGreaterThanOrEqual(0.65);
    expect(alpha).toBeLessThanOrEqual(0.75);
    expect(word.style.textShadowRadius as number).toBeGreaterThanOrEqual(9);
    expect(word.style.textShadowRadius as number).toBeLessThanOrEqual(12);
    expect(word.style.backgroundColor).toBeUndefined();
    expect(word.style.opacity).toBeUndefined();
  });

  it("is one button named for the word it shows, with the rest said in words", () => {
    poster();
    const button = drawnOf("Pressable")[0];
    expect(button.props.accessibilityLabel).toBe("Documentary. Play your documentary");
    expect(button.props.accessibilityHint).toBe("Mara Chen. 2019 to 2026, 2 chapters, 6 scenes.");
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
  // A week after the Lisbon photographs went up: the Kyoto two and the undated one are this week's.
  const NOW = "2026-12-10T12:00:00";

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

  it("says the cover's word and the year's line, then each chapter by the year as build 68 did: no stats line, no re-cut line", () => {
    at(NOW, () => draw(onTab(view())));
    const words = drawnOf("Text").map((d) => textOf(d.props.children));
    expect(words).toEqual([
      "Documentary",
      "Your 2026 in film",
      "Lisbon 2019",
      "Jun 2019 · 3 scenes",
      "Kyoto 2021",
      "Apr 2021 · 2 scenes",
      "2026",
      "Interlude · 1 scene",
    ]);
    // The top in the plain type; nothing between the cover and the year's line.
    expectPlain(textNamed("Documentary")!.style, "Documentary");
    expectPlain(textNamed("Your 2026 in film")!.style, "Your 2026 in film");
    // The 1.3.1 name, spelled so that a search of the tree for it finds none; and no line of years and counts at the top.
    expect(words.join(" ")).not.toMatch(/R[e]wind|Re-cut|newest|chapters\b/i);
  });

  it("draws each chapter as a strip of film: its name in the serif, its span and count in the typewriter, a rule over it, sprocket holes either side", () => {
    at(NOW, () => draw(onTab(view())));
    const headings = drawnOf("Text").filter((d) => d.props.accessibilityRole === "header");
    expect(headings.map((d) => d.props.accessibilityLabel)).toEqual([
      "Lisbon 2019, June 2019, 3 scenes",
      "Kyoto 2021, April 2021, 2 scenes",
      "Interlude, 2026, 1 scene",
    ]);
    for (const d of headings) {
      expect(d.style.fontFamily).toBe(type.serif);
      expect(d.style.fontSize).toBe(19);
      expect(d.style.color).toBe(colors.ink);
    }
    for (const meta of ["Jun 2019 · 3 scenes", "Apr 2021 · 2 scenes", "Interlude · 1 scene"]) {
      const line = textNamed(meta)!;
      expectTypewriter(line.style, meta);
      expect(line.style.fontSize).toBe(11);
      expect(line.style.color).toBe(colors.inkSoft);
      // VoiceOver hears it in the heading's own name.
      expect(line.props.accessibilityElementsHidden).toBe(true);
    }
    // A hairline rule over each chapter.
    const rules = drawnOf("View").filter((d) => d.style.borderTopWidth === 0.5 && d.style.borderTopColor === colors.border);
    expect(rules).toHaveLength(3);
    // Two rows of sprocket holes a chapter, small blocks of ink across the screen's width (390 points, one every 12).
    const holes = drawnOf("View").filter((d) => d.style.backgroundColor === colors.ink && d.style.width === 6 && d.style.height === 4);
    expect(holes).toHaveLength(3 * 2 * Math.ceil(390 / 12));
    const rows = drawnOf("View").filter((d) => d.props.accessibilityElementsHidden === true && d.style.flexDirection === "row");
    expect(rows).toHaveLength(6);
    for (const r of rows) expect(r.props.pointerEvents).toBe("none");
    // One small frame a photograph, the grid's copy, oldest first.
    const frames = drawnOf("PhotoTile").filter((d) => d.props.size === 64);
    expect(frames.map((d) => (d.props.post as PostRow).id)).toEqual(["l1", "l2", "l3", "k1", "k2", "u1"]);
    for (const f of frames) expect(f.props.full).toBeUndefined();
    // This week's frames are edged in the date stamp's amber, and VoiceOver hears that they are new.
    const edges = drawnOf("View").filter((d) => d.style.borderColor === colors.stamp);
    expect(edges).toHaveLength(3);
    for (const e of edges) expect(e.style.borderWidth).toBe(2);
    expect(frames.map((f) => String(f.props.accessibilityLabel).endsWith("New"))).toEqual([false, false, false, true, true, true]);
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

  it("calls an empty page a documentary too", () => {
    draw(onTab(view({ reel: composeReel([]), year: null })));
    expect(drawnOf("EmptyState")[0].props.title).toBe("No documentary yet");
  });
});

describe("the player", () => {
  const player = (from: string | null) => el(MoviePlayer, { reel, visible: true, from, name: "Mara Chen", own: true, onClose: play });

  it("comes up over the page, which stays where it is, and leaves the status bar showing: nothing for the page to come back short from", () => {
    const out = draw(player("l1"));
    const modal = out.find((d) => d.type === "Modal")!;
    // Over full screen, faded in: the page under it never leaves the window (tests/modal-presentation.test.ts).
    expect(modal.props.presentationStyle).toBe("overFullScreen");
    expect(modal.props.animationType).toBe("fade");
    // The status bar is never hidden (hiding it is app-wide here): its words go light over the dark.
    const bars = drawnOf("StatusBar");
    expect(bars.length).toBeGreaterThan(0);
    for (const b of bars) {
      expect(b.props.hidden).not.toBe(true);
      expect(b.props.style).toBe("light");
    }
  });

  it("shows the story bars across the top, one a chapter, filled as far as it has played", () => {
    draw(player("k2"));
    const tracks = drawnOf("View").filter((d) => d.style.overflow === "hidden" && d.style.height === 2);
    expect(tracks).toHaveLength(reel.chapters.length);
    // Set a little apart, in a row across the top.
    const row = drawnOf("View").find((d) => d.style.flexDirection === "row" && d.style.height === 2)!;
    expect(row.style.gap).toBe(4);
    // Each track is the room's own light at a quarter strength, a theme token, not a colour of its own.
    const rails = drawnOf("View").filter((d) => d.style.backgroundColor === colors.onCamera && d.style.opacity === 0.25);
    expect(rails).toHaveLength(reel.chapters.length);
    // And a close control.
    expect(drawnOf("Feather").map((d) => d.props.name)).toContain("x");
  });

  it("sets the place and the date in the typewriter's tracked capitals, in gold, and the caption in the serif's italic", () => {
    draw(player("l1"));
    expect(drawnOf("Text").map((d) => textOf(d.props.children))).toEqual(["Lisbon · June 2019", "The 28, before the heat."]);
    const dateline = textNamed("Lisbon · June 2019")!;
    expectTypewriter(dateline.style, "dateline");
    expect(dateline.style.fontSize).toBe(11);
    expect(dateline.style.letterSpacing).toBe(1.6);
    expect(dateline.style.color).toBe(colors.gold);
    expect(dateline.style.opacity).toBeUndefined();
    const caption = textNamed("The 28, before the heat.")!;
    expect(caption.style.fontFamily).toBe(type.serif);
    expect(caption.style.fontStyle).toBe("italic");
    expect(caption.style.fontSize).toBe(19);
    expect(caption.style.letterSpacing ?? 0).toBe(0);
    expect(caption.style.color).toBe(colors.onCamera);
  });

  it("shows the photograph as it was posted: its own stamp and its own live filter, and nothing else laid over it", () => {
    draw(player("l1"));
    expect(drawnOf("Picture")[0].props.source).toBe("media://media/m/l1.jpg");
    expect(drawnOf("Picture")[0].style.filter).toBe("sepia(0.4)");
    expect(drawnOf("DateStamp")).toHaveLength(1);
    expect(drawnOf("FilterOverlay")).toHaveLength(1);
    // No grain, noise or haze drawn anywhere on the stage.
    expect(drawn.map((d) => d.type).join(" ")).not.toMatch(/Grain|Noise|Haze|Gradient|Blur/i);
    // A photograph posted without a stamp, its filter baked in: none of either.
    draw(player("l2"));
    expect(drawnOf("DateStamp")).toHaveLength(0);
    expect(drawnOf("FilterOverlay")).toHaveLength(0);
    expect(drawnOf("Picture")[0].style.filter).toBeUndefined();
    // Over the stage while it plays: no words but the scene's own (Paused comes only when it waits); a scene with no
    // caption keeps its line's room with a blank.
    expect(drawnOf("Text").map((d) => textOf(d.props.children).trim())).toEqual(["Lisbon · June 2019", ""]);
  });

  it("sets its title card as build 68 did, the kicker in the typewriter, the name in the serif, and says Documentary", () => {
    const words = cardWords(reel.items[1], reel, { name: "Mara Chen", own: true });
    expect(words).toMatchObject({ kicker: "VINTAGE presents", heading: "Mara Chen", sub: "Documentary, 2019 – 2026" });
    draw(el(TitleCard, { kicker: words.kicker, heading: words.heading, sub: words.sub }));
    expect(drawnOf("Text").map((d) => textOf(d.props.children))).toEqual(["VINTAGE presents", "Mara Chen", "Documentary, 2019 – 2026"]);
    const [kicker, heading, sub] = drawnOf("Text");
    expectTypewriter(kicker.style, "kicker");
    expect(kicker.style.color).toBe(colors.gold);
    expect(heading.style.fontFamily).toBe(type.serif);
    expect(heading.style.fontSize).toBe(36);
    expect(heading.style.color).toBe(colors.onCamera);
    expect(sub.style.fontFamily).toBe(type.serif);
    expect(sub.style.fontStyle).toBe("italic");
    expect(sub.style.color).toBe(colors.onCamera);
    // The photographs no era holds have their own card, as in 68.
    const interlude = reel.items.find((i) => i.kind === "chapter" && reel.chapters[i.chapter].kind === "interlude")!;
    expect(cardWords(interlude, reel, { name: "Mara Chen", own: true })).toMatchObject({ kicker: "Interlude", heading: "2026" });
    for (const it of reel.items) expect(JSON.stringify(cardWords(it, reel, { name: "Mara Chen", own: true }))).not.toMatch(/R[e]wind/);
  });
});

describe("Year in Film", () => {
  it("comes up over the page as the film does, and leaves the status bar showing too", () => {
    const out = draw(el(YearInFilm, { data: year, visible: true, onClose: play }));
    const modal = out.find((d) => d.type === "Modal")!;
    expect(modal.props.presentationStyle).toBe("overFullScreen");
    expect(modal.props.animationType).toBe("fade");
    const bars = drawnOf("StatusBar");
    expect(bars.length).toBeGreaterThan(0);
    for (const b of bars) expect(b.props.hidden).not.toBe(true);
  });
});
