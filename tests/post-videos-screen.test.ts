import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Print } from "@/darkroom/types";
import type { PickedParams } from "@/utils/pickForCompose";

/**
 * The Post tab with videos in its roll, drawn: the page itself
 * (app/(tabs)/create.tsx), its cells, its frame and the line under it,
 * through React's server renderer over React Native stand-ins
 * (tests/helpers/rnStandIns.ts), with a roll made up here of photographs
 * and clips. What is pressed is pressed: a clip's cell selects it, a tap
 * on it selected or POST opens it, and the editor is pushed with what
 * the roll's opener handed back. The roll's reading and the opener's work
 * are held in tests/post-videos-roll.test.ts.
 */

vi.mock("react-native", async () => (await import("./helpers/rnStandIns")).rn);
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
vi.mock("expo-image", async () => ({ Image: (await import("./helpers/rnStandIns")).standIn("ExpoImage") }));
vi.mock("@expo/vector-icons/Feather", async () => ({ default: (await import("./helpers/rnStandIns")).standIn("Feather") }));

const h = vi.hoisted(() => ({
  roll: null as unknown,
  pushed: [] as unknown[],
  picks: [] as string[],
  opened: [] as string[],
  selected: [] as string[],
  /** What the roll's opener hands back for a print. */
  open: null as null | ((print: { id: string; mediaType?: string; duration?: number }) => unknown),
}));

vi.mock("expo-router", () => ({ useRouter: () => ({ push: (to: unknown) => h.pushed.push(to) }) }));
vi.mock("@react-navigation/native", () => ({
  // In front: the page's own focus work runs as it is drawn, so a tap made after it finds the tab in front.
  useFocusEffect: (run: () => void) => {
    run();
  },
  useIsFocused: () => true,
  useNavigation: () => ({ getParent: () => null }),
}));
vi.mock("@/navigation/Recover", () => ({ RecoverPage: () => null }));
vi.mock("@/components/Screen", async () => ({ Screen: (await import("./helpers/rnStandIns")).standIn("Screen") }));
vi.mock("@/components/darkroom/useOnline", () => ({ useOnline: () => true }));
vi.mock("@/components/post/DoorPage", () => ({ DoorPage: () => null }));
vi.mock("@/components/post/MountPanel", async () => ({ MountPanel: (await import("./helpers/rnStandIns")).standIn("MountPanel") }));
vi.mock("@/components/post/PostPager", async () => {
  const React = await import("react");
  return { PostPager: React.forwardRef((props: { children?: React.ReactNode }, _ref) => React.createElement(React.Fragment, null, props.children)) };
});
vi.mock("@/post/pages", () => ({ onPageAsked: () => () => undefined, postPage: () => 0, setPostPage: () => undefined }));
vi.mock("@/darkroom/source", () => ({ darkroomAvailable: () => true }));
vi.mock("@/darkroom/printSource", () => ({ printSource: (uri: string) => ({ uri }) }));
vi.mock("@/utils/useReducedMotion", () => ({ useReducedMotion: () => false }));
vi.mock("@/utils/alert", () => ({ showAlert: () => undefined }));
vi.mock("@/post/useRoll", () => ({ useRoll: () => h.roll }));
vi.mock("@/post/openPrint", () => ({
  openPrint: async (print: { id: string; mediaType?: string; duration?: number }) => {
    h.opened.push(print.id);
    return h.open ? h.open(print) : null;
  },
  discardPrintCopy: () => undefined,
  postHaptic: () => undefined,
}));
vi.mock("@/utils/pickForCompose", () => ({
  pickFromLibrary: async (kind: string) => {
    h.picks.push(kind);
    return null;
  },
  takeForCompose: async () => null,
}));

const { clearDrawn, drawnOf, textOf } = await import("./helpers/rnStandIns");
const { colors, type } = await import("@/theme");
const { CLIP_MARK } = await import("@/post/roll");
const { stampDate } = await import("@/post/stamp");
const { dateStampText } = await import("@/utils/time");
const { RollCell } = await import("@/components/post/RollCell");
const { RollHero } = await import("@/components/post/RollHero");
const { WaysRow } = await import("@/components/post/WaysRow");
const { default: Create } = await import("../app/(tabs)/create");
const server = "react-dom/server";
const { renderToStaticMarkup } = (await import(/* @vite-ignore */ server)) as { renderToStaticMarkup: (element: unknown) => string };

const TAKEN = new Date(2026, 6, 4, 18, 32).getTime();
const CLIP: Print = { id: "V-beach", uri: "ph://V-beach", width: 1080, height: 1920, takenAt: TAKEN, subtypes: [], mediaType: "video", duration: 12.4 };
const LONG: Print = { id: "V-long", uri: "ph://V-long", width: 1920, height: 1080, takenAt: TAKEN - 3_600_000, subtypes: [], mediaType: "video", duration: 65 };
const PHOTO: Print = { id: "P-lunch", uri: "ph://P-lunch", width: 4032, height: 3024, takenAt: TAKEN - 7_200_000, subtypes: [] };
const FRAME = { left: 27, top: 0, width: 336, height: 420 };

/** What the roll's hook would hold: these prints, newest first, this one selected a while ago. */
function rollOf(prints: Print[], selected: Print | null) {
  return {
    phase: "ready",
    access: "full",
    prints,
    selected,
    end: "done",
    loadingMore: false,
    asking: false,
    release: "none",
    heroReleased: false,
    selection: () => (selected ? { id: selected.id, at: 0 } : null),
    select: (id: string) => h.selected.push(id),
    selectNewest: () => undefined,
    ask: () => undefined,
    shareMore: () => undefined,
    openSettings: () => undefined,
    retry: () => undefined,
    loadMore: () => undefined,
    refresh: () => undefined,
  };
}

const press = (testID: string, nth = 0) => {
  const found = drawnOf("Pressable").filter((d) => d.props.testID === testID)[nth];
  expect(found, testID).toBeTruthy();
  (found!.props.onPress as () => void)();
};
const flush = () => new Promise((r) => setTimeout(r, 0));

function drawPage(prints: Print[], selected: Print | null) {
  h.roll = rollOf(prints, selected);
  clearDrawn();
  return renderToStaticMarkup(React.createElement(Create));
}

beforeEach(() => {
  h.pushed.length = 0;
  h.picks.length = 0;
  h.opened.length = 0;
  h.selected.length = 0;
  h.open = null;
});

// ---------------------------------------------------------------------------
// A clip's cell
// ---------------------------------------------------------------------------

function drawCell(print: Print, opts: { selected?: boolean; released?: boolean } = {}) {
  clearDrawn();
  renderToStaticMarkup(
    React.createElement(RollCell, {
      print,
      size: 96,
      selected: opts.selected ?? false,
      busy: false,
      released: opts.released ?? false,
      held: false,
      reduceMotion: false,
      onPress: () => undefined,
      onOpen: () => undefined,
    }),
  );
  return { length: drawnOf("Text").find((t) => t.props.testID === "post-cell-length"), cell: drawnOf("Pressable")[0] };
}

describe("a clip's cell in the roll", () => {
  it("wears its length in the bottom-right corner, in small figures, white lifted by a shadow, in the theme's tokens", () => {
    const { length } = drawCell(CLIP);
    expect(length).toBeTruthy();
    expect(textOf(length!.props.children)).toBe("0:12");
    expect(length!.style).toMatchObject({
      position: "absolute",
      right: CLIP_MARK.cell.inset,
      bottom: CLIP_MARK.cell.inset,
      fontFamily: type.mono,
      fontSize: CLIP_MARK.cell.size,
      color: colors.onPhotoWord,
      textShadowColor: colors.onPhotoWordShadow,
    });
    expect(CLIP_MARK.cell).toEqual({ size: 11, inset: 5 });
    // Larger Text lifts it a little, never the bar's 1.8 times: 13 points at most in a 96-point cell.
    expect(length!.props.maxFontSizeMultiplier).toBe(CLIP_MARK.typeCap);
    expect(CLIP_MARK.cell.size * CLIP_MARK.typeCap).toBeLessThanOrEqual(13.5);
    // Nothing laid over the picture: no band, no scrim, behind the figures.
    expect(length!.style).not.toHaveProperty("backgroundColor");
    // For the eye only: VoiceOver hears the length in the cell's own name.
    expect(length!.props.accessibilityElementsHidden).toBe(true);
  });

  it("is named for VoiceOver as a video, by its length, then its date and time", () => {
    const { cell } = drawCell(CLIP);
    expect(cell.props.accessibilityLabel).toBe("Video, 12 seconds, July 4, 2026, 6:32 PM");
    expect(cell.props.accessibilityHint).toBe("Selects it.");
    expect(drawCell(CLIP, { selected: true }).cell.props.accessibilityHint).toBe("Opens it in the editor.");
  });

  it("is selected with the same rust border, and draws its first frame as a photograph's cell draws it", () => {
    clearDrawn();
    const { cell } = drawCell(CLIP, { selected: true });
    expect(cell.props.accessibilityState).toMatchObject({ selected: true });
    expect(drawnOf("View").some((v) => v.props.testID === "post-cell-box")).toBe(true);
    const picture = drawnOf("ExpoImage")[0];
    expect(picture.props.source).toEqual({ uri: "ph://V-beach" });
  });

  it("shows no length on a photograph, nor on a clip the tab has let go", () => {
    expect(drawCell(PHOTO).length).toBeUndefined();
    expect(drawCell(PHOTO).cell.props.accessibilityLabel).toMatch(/^Photograph, /);
    expect(drawCell(CLIP, { released: true }).length).toBeUndefined();
  });

  it("shows a clip over the minute as long as it is", () => {
    expect(textOf(drawCell(LONG).length!.props.children)).toBe("1:05");
  });
});

// ---------------------------------------------------------------------------
// A clip in the frame
// ---------------------------------------------------------------------------

describe("a clip in the frame", () => {
  function drawHero(print: Print) {
    clearDrawn();
    renderToStaticMarkup(
      React.createElement(RollHero, {
        print,
        frame: FRAME,
        held: false,
        released: false,
        heroReleased: false,
        reduceMotion: false,
        focused: true,
        online: true,
        onPost: () => undefined,
      }),
    );
    return {
      length: drawnOf("Text").find((t) => t.props.testID === "post-hero-length"),
      photo: drawnOf("Pressable").find((p) => p.props.testID === "post-hero-photo")!,
    };
  }

  it("stands as its first frame, stamped, with its length in the corner the stamp leaves free", () => {
    const { length, photo } = drawHero(CLIP);
    expect(textOf(length!.props.children)).toBe("0:12");
    expect(length!.style).toMatchObject({ position: "absolute", right: CLIP_MARK.hero.inset, top: CLIP_MARK.hero.inset, color: colors.onPhotoWord });
    expect(length!.style).not.toHaveProperty("bottom");
    expect(length!.props.maxFontSizeMultiplier).toBe(CLIP_MARK.typeCap);
    expect(photo.props.accessibilityLabel).toMatch(/^Selected video, 12 seconds: July 4, 2026\. /);
    expect(photo.props.accessibilityHint).toBe("Opens it in the editor.");
    // The same date stamp a photograph wears in the frame, as its post will carry it.
    const stamp = dateStampText(stampDate(CLIP)!);
    expect(stamp).toBeTruthy();
    expect(drawnOf("Text").map((t) => textOf(t.props.children))).toContain(stamp);
  });

  it("is a photograph, as before, when a photograph is selected", () => {
    const { length, photo } = drawHero(PHOTO);
    expect(length).toBeUndefined();
    expect(photo.props.accessibilityLabel).toMatch(/^Selected: /);
  });
});

// ---------------------------------------------------------------------------
// The line under the frame
// ---------------------------------------------------------------------------

describe("the line under the frame", () => {
  function drawLine(camera: boolean) {
    const calls: string[] = [];
    clearDrawn();
    renderToStaticMarkup(
      React.createElement(WaysRow, {
        frame: FRAME,
        camera,
        canPost: true,
        posting: false,
        busy: null,
        held: false,
        onLibrary: () => calls.push("library"),
        onCamera: () => calls.push("camera"),
        onPost: () => calls.push("post"),
      }),
    );
    return { calls, buttons: drawnOf("Pressable"), words: drawnOf("Text").map((t) => textOf(t.props.children)) };
  }

  it("has LIBRARY and POST, and no VIDEO", () => {
    const { buttons, words } = drawLine(false);
    expect(buttons.map((b) => b.props.testID)).toEqual(["post-way-library", "post-post"]);
    expect(words).toEqual(["Library", "Post"]);
    expect(buttons.map((b) => b.props.accessibilityLabel)).not.toContain("Video");
  });

  it("says in LIBRARY's hint that it holds the videos too, and their minute", () => {
    const library = drawLine(false).buttons[0];
    expect(library.props.accessibilityLabel).toBe("Library");
    expect(library.props.accessibilityHint).toBe(
      "Opens your photo library: photographs, and videos up to 60 seconds. Nothing is shared until you choose Share to VINTAGE.",
    );
  });

  it("keeps the camera as a word where there is no roll, beside LIBRARY, and still no VIDEO", () => {
    const { buttons } = drawLine(true);
    expect(buttons.map((b) => b.props.testID)).toEqual(["post-way-library", "post-way-camera", "post-post"]);
  });
});

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

describe("the Post tab with clips in its roll", () => {
  it("draws the clips among the photographs, in the roll's order, each with its length, and no VIDEO on the line", () => {
    drawPage([CLIP, PHOTO, LONG], PHOTO);
    const cells = drawnOf("Pressable").filter((d) => d.props.testID === "post-cell");
    expect(cells.map((c) => (c.props.accessibilityLabel as string).split(",")[0])).toEqual(["Video", "Photograph", "Video"]);
    const lengths = drawnOf("Text")
      .filter((t) => t.props.testID === "post-cell-length")
      .map((t) => textOf(t.props.children));
    expect(lengths).toEqual(["0:12", "1:05"]);
    const ways = drawnOf("Pressable")
      .map((d) => d.props.testID as string)
      .filter((id) => id?.startsWith("post-way-"));
    expect(ways).toEqual(["post-way-library"]);
    expect(drawnOf("Text").map((t) => textOf(t.props.children))).not.toContain("Video");
  });

  it("opens the iPhone's picker for photographs and videos together from LIBRARY", async () => {
    drawPage([CLIP, PHOTO], CLIP);
    press("post-way-library");
    await flush();
    expect(h.picks).toEqual(["any"]);
  });

  it("selects a clip at a tap, as it selects a photograph, and opens nothing", async () => {
    drawPage([CLIP, PHOTO], PHOTO);
    press("post-cell", 0);
    await flush();
    expect(h.selected).toEqual(["V-beach"]);
    expect(h.opened).toEqual([]);
    expect(h.pushed).toEqual([]);
  });

  it("opens the selected clip in the editor as a video, stamped as the frame showed it, at a second tap", async () => {
    h.open = (print) => ({
      uri: "file:///caches/roll-clips/beach.mov",
      mediaType: print.mediaType === "video" ? "video" : "photo",
      width: "1080",
      height: "1920",
      duration: "12",
      takenAt: "2026-07-04T17:32:00.000Z",
    });
    drawPage([CLIP, PHOTO], CLIP);
    press("post-cell", 0);
    await flush();
    expect(h.opened).toEqual(["V-beach"]);
    expect(h.pushed).toEqual([
      {
        pathname: "/compose",
        params: {
          uri: "file:///caches/roll-clips/beach.mov",
          mediaType: "video",
          width: "1080",
          height: "1920",
          duration: "12",
          takenAt: "2026-07-04T17:32:00.000Z",
          stamp: "on",
        },
      },
    ]);
  });

  it("opens the selected clip from POST, and from the frame, the same way", async () => {
    h.open = (): PickedParams => ({ uri: "file:///c.mov", mediaType: "video", width: "1080", height: "1920", duration: "12", takenAt: "" });
    drawPage([CLIP, PHOTO], CLIP);
    press("post-post");
    await flush();
    drawPage([CLIP, PHOTO], CLIP);
    press("post-hero-photo");
    await flush();
    expect(h.opened).toEqual(["V-beach", "V-beach"]);
    expect(h.pushed.map((p) => (p as { params: PickedParams }).params.mediaType)).toEqual(["video", "video"]);
  });

  it("pushes nothing when the opener refuses a clip (over the minute, or not to be had)", async () => {
    h.open = () => null;
    drawPage([LONG, PHOTO], LONG);
    press("post-post");
    await flush();
    expect(h.opened).toEqual(["V-long"]);
    expect(h.pushed).toEqual([]);
  });
});
