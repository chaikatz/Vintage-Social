import React from "react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

/**
 * A pinch on a photograph in the feed, as the owner put it on build 69:
 * "When u zoom into posts the page moves with it if you move I don't want
 * that. The feed should not move up and down. Also the date in the bottom
 * right also doesn't stay in its place when zooming, if possible to sort of
 * glue it so when you zoom it stays where it is ... like it's a part of the
 * post."
 *
 * The photograph (src/components/PostMedia.tsx) is drawn here with React in
 * node over React Native stand-ins (tests/helpers/rnStandIns.ts), with a
 * pinch's handlers and its spring back played by hand: the lists are held
 * from the second finger landing until both fingers have lifted and the
 * picture is back in its frame, and let go however the pinch ends, the card
 * leaving the screen or the app going into the background included. The
 * lists that carry photographs (src/components/FeedScroll.tsx) are drawn
 * beside it and read the hold. The stamp and the film are drawn on the
 * picture, inside the view the pinch moves, exactly where they were at rest.
 */

const h = vi.hoisted(() => ({
  /** Every pinch the photographs made, newest last. */
  responders: [] as Array<Record<string, (...args: unknown[]) => unknown>>,
  /** Every spring back started, newest last, with what it calls once it ends. */
  springs: [] as Array<{ done?: (result: { finished: boolean }) => void }>,
  /** What listens for the app going into the background. */
  appState: [] as Array<(state: string) => void>,
  oneFinger: [] as unknown[],
  /** The tags of the scroll views let go of the one-finger rule as they left. */
  letGo: [] as Array<number | null>,
}));

vi.mock("react-native", async () => {
  const { rn } = await import("./helpers/rnStandIns");
  /** A number the transform reads, as Animated.Value holds one. */
  class Num {
    constructor(public v: number) {}
    setValue(v: number) {
      this.v = v;
    }
    get(): number {
      return this.v;
    }
    interpolate() {
      return this;
    }
    stopAnimation() {}
    addListener() {
      return "";
    }
    removeListener() {}
  }
  class XY {
    x: Num;
    y: Num;
    constructor(v: { x: number; y: number }) {
      this.x = new Num(v.x);
      this.y = new Num(v.y);
    }
    setValue(v: { x: number; y: number }) {
      this.x.setValue(v.x);
      this.y.setValue(v.y);
    }
  }
  type Node = { get: () => number };
  const read = (n: Node | number) => (typeof n === "number" ? n : n.get());
  const animation = { start: (done?: () => void) => void done, stop: () => undefined };
  return {
    ...rn,
    Animated: {
      ...rn.Animated,
      Value: Num,
      ValueXY: XY,
      // The parts are kept, so a test can set where the pinch's focus is.
      add: (a: Node, b: Node) => ({ get: () => read(a) + read(b), parts: [a, b] }),
      multiply: (a: Node, b: Node | number) => ({ get: () => read(a) * read(b), parts: [a, b] }),
      spring: () => animation,
      timing: () => animation,
      delay: () => animation,
      sequence: () => animation,
      parallel: () => ({
        start: (done?: (result: { finished: boolean }) => void) => {
          h.springs.push({ done });
        },
        stop: () => undefined,
      }),
    },
    Easing: { linear: (t: number) => t, quad: (t: number) => t, out: (f: unknown) => f, in: (f: unknown) => f, back: () => (t: number) => t },
    PanResponder: {
      create: (config: Record<string, (...args: unknown[]) => unknown>) => {
        h.responders.push(config);
        return { panHandlers: {} };
      },
    },
    AppState: {
      currentState: "active",
      addEventListener: (_: string, listener: (state: string) => void) => {
        h.appState.push(listener);
        return { remove: () => undefined };
      },
    },
  };
});
vi.mock("expo", () => ({ useEvent: () => ({}) }));
vi.mock("expo-file-system", () => ({ File: class {} }));
vi.mock("expo-video", async () => ({ useVideoPlayer: () => ({}), VideoView: (await import("./helpers/rnStandIns")).standIn("VideoView") }));
vi.mock("expo-image", async () => ({ Image: (await import("./helpers/rnStandIns")).standIn("Picture") }));
vi.mock("@expo/vector-icons/MaterialCommunityIcons", async () => ({ default: (await import("./helpers/rnStandIns")).standIn("Heart") }));
vi.mock("@expo/vector-icons/Feather", async () => ({ default: (await import("./helpers/rnStandIns")).standIn("Feather") }));
vi.mock("@/components/DateStamp", async () => ({ DateStamp: (await import("./helpers/rnStandIns")).standIn("DateStamp") }));
vi.mock("@/components/FilterOverlay", async () => ({ FilterOverlay: (await import("./helpers/rnStandIns")).standIn("FilterOverlay") }));
vi.mock("@/api/media", () => ({
  mediaUrl: (bucket: string, p: string | null) => (p ? `media://${bucket}/${p}` : null),
  mediaUrlString: (bucket: string, p: string | null) => `media://${bucket}/${p}`,
}));
vi.mock("@/filters", () => ({ getFilter: (id: string) => ({ id }) }));
vi.mock("@/filters/cssFilter", () => ({ cssFilterFor: () => ({ filter: "sepia(0.4)" }) }));
vi.mock("@/utils/displayFilter", () => ({ needsDisplayFilter: (p: { filter_baked: boolean }) => !p.filter_baked }));
vi.mock("@/utils/videoSound", () => ({ useVideoMuted: () => true, toggleVideoMuted: () => undefined }));
vi.mock("@/utils/videoTiming", () => ({ clipTiming: null }));
vi.mock("@/media/imageRetry", () => ({ useImageRetry: () => ({ attempt: 0, onError: () => undefined }) }));
vi.mock("@/utils/pagerTouches", () => ({
  keepScrollToOneFinger: async (view: unknown) => {
    h.oneFinger.push(view);
    return true;
  },
  scrollTag: (view: { getScrollableNode?: () => number } | null) => view?.getScrollableNode?.() ?? null,
  letScrollGoOfOneFinger: (tag: number | null) => {
    h.letGo.push(tag);
  },
}));

// react-dom in node, with nothing to draw into but a container it never writes to: the stand-ins draw
// no elements of their own, so effects run and a card can leave the screen.
const g = globalThis as Record<string, unknown>;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.window ??= globalThis;
g.HTMLIFrameElement ??= class {};
const doc = { nodeType: 9, addEventListener() {}, removeEventListener() {} };
const container = () => ({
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
});
const reactDomClient = "react-dom/client";
const { createRoot } = (await import(/* @vite-ignore */ reactDomClient)) as {
  createRoot: (container: unknown) => { render: (node: React.ReactNode) => void; unmount: () => void };
};
const { act } = await import("react");

const { drawn, drawnOf, clearDrawn } = await import("./helpers/rnStandIns");
const { PostMedia } = await import("@/components/PostMedia");
const { FeedFlatList, FeedScrollView } = await import("@/components/FeedScroll");
const { feedGestureHold, feedScrollHolds, holdFeedScroll } = await import("@/utils/feedHold");
const { tabSwipeHolds } = await import("@/utils/tabSwipe");

const el = React.createElement;

type Post = React.ComponentProps<typeof PostMedia>["post"];
const photo: Post = {
  media_type: "photo",
  media_path: "a/1.jpg",
  thumb_path: "a/1.jpg",
  width: 1200,
  height: 1500,
  filter_id: "kodak",
  // Not baked, so the film is drawn over the picture live.
  filter_baked: false,
  show_date_stamp: true,
  taken_at: "2026-11-25T09:14:00.000Z",
  created_at: "2026-11-26T10:00:00.000Z",
};

const touches = (...points: Array<[number, number]>) => ({
  nativeEvent: { touches: points.map(([pageX, pageY]) => ({ pageX, pageY })) },
});
const twoDown = touches([100, 200], [200, 300]);
const twoApart = touches([60, 160], [260, 380]);
const oneLeft = touches([260, 380]);
const noneLeft = touches();

/** A feed: one photograph, in a list that carries it, as Home draws it. */
async function drawFeed(post: Post = photo) {
  const root = createRoot(container());
  await act(async () =>
    root.render(
      el(FeedFlatList<number>, {
        data: [1],
        keyExtractor: (n: number) => String(n),
        renderItem: () => el(PostMedia, { post, onDoubleTap: () => undefined }),
      }),
    ),
  );
  const pinch = h.responders.at(-1)!;
  return {
    pinch,
    /** What the list was last drawn with. */
    scrolls: () => drawnOf("FlatList").at(-1)!.props.scrollEnabled as boolean,
    /** Whether the photograph's frame was last drawn unclipped, as it is while the picture is out of it. */
    unclipped: () => frames().at(-1)!.style.overflow === "visible",
    act: (fn: () => unknown) => act(async () => void fn()),
    unmount: () => act(async () => root.unmount()),
  };
}

const frames = () => drawnOf("View").filter((d) => d.style.aspectRatio != null);

/** Whether a drawn element holds, anywhere beneath it, a stand-in of this name. */
function holds(node: unknown, name: string): boolean {
  if (Array.isArray(node)) return node.some((n) => holds(n, name));
  if (!React.isValidElement(node)) return false;
  if ((node.type as { displayName?: string }).displayName === name) return true;
  return holds((node.props as { children?: unknown }).children, name);
}

describe("the lists' hold", () => {
  it("counts holds, and releasing one twice releases it once", () => {
    const before = feedScrollHolds();
    const a = holdFeedScroll();
    const b = holdFeedScroll();
    expect(feedScrollHolds()).toBe(before + 2);
    a();
    a();
    expect(feedScrollHolds()).toBe(before + 1);
    b();
    expect(feedScrollHolds()).toBe(before);
  });

  it("is one hold per pinch however often it is taken, and taken again for the next", () => {
    const before = feedScrollHolds();
    const hold = feedGestureHold();
    hold.take();
    hold.take();
    expect(feedScrollHolds()).toBe(before + 1);
    hold.release();
    hold.release();
    expect(feedScrollHolds()).toBe(before);
    hold.take();
    expect(feedScrollHolds()).toBe(before + 1);
    hold.release();
    expect(feedScrollHolds()).toBe(before);
  });

  it("is let go of entirely when the app goes into the background, and a late release then takes nothing from a newer hold", () => {
    const pinch = feedGestureHold();
    pinch.take();
    expect(feedScrollHolds()).toBeGreaterThan(0);
    expect(h.appState.length).toBe(1);
    // Inactive (Control Centre pulled down, the app switcher) is not the background.
    h.appState[0]("inactive");
    expect(feedScrollHolds()).toBeGreaterThan(0);
    h.appState[0]("background");
    expect(feedScrollHolds()).toBe(0);
    // Back in the app, another pinch holds; the cut-off one's spring back ends after.
    const next = holdFeedScroll();
    pinch.release();
    expect(feedScrollHolds()).toBe(1);
    next();
    expect(feedScrollHolds()).toBe(0);
    // One listener however many holds are taken.
    holdFeedScroll()();
    expect(h.appState.length).toBe(1);
  });

  it("is taken afresh after the background let go of it, though its pinch never said it was done", () => {
    const pinch = feedGestureHold();
    pinch.take();
    h.appState[0]("background");
    expect(feedScrollHolds()).toBe(0);
    // Back in the app before the cut-off pinch has let go: the same photograph pinched again holds the lists.
    pinch.take();
    expect(feedScrollHolds()).toBe(1);
    pinch.take();
    expect(feedScrollHolds()).toBe(1);
    pinch.release();
    expect(feedScrollHolds()).toBe(0);
  });
});

describe("a pinch on a photograph in the feed", () => {
  it("holds the list from the second finger until the last has lifted, and not through the spring back", async () => {
    const feed = await drawFeed();
    const before = { list: feedScrollHolds(), tabs: tabSwipeHolds() };
    expect(feed.scrolls()).toBe(true);
    // One finger is the list's: a scroll, a tap, a double tap.
    expect(feed.pinch.onStartShouldSetPanResponderCapture(touches([100, 200]))).toBe(false);
    expect(feed.pinch.onMoveShouldSetPanResponderCapture(touches([100, 260]))).toBe(false);
    // Two are the photograph's, claimed as they land, before the list can move with them.
    expect(feed.pinch.onStartShouldSetPanResponderCapture(twoDown)).toBe(true);
    expect(feed.pinch.onMoveShouldSetPanResponderCapture(twoDown)).toBe(true);
    await feed.act(() => feed.pinch.onPanResponderGrant(twoDown));
    expect(feedScrollHolds()).toBe(before.list + 1);
    expect(tabSwipeHolds()).toBe(before.tabs + 1);
    expect(feed.scrolls()).toBe(false);

    // Moved about, apart and up and down: the list stays where it is.
    await feed.act(() => feed.pinch.onPanResponderMove(twoApart));
    expect(feed.scrolls()).toBe(false);
    // One finger lifts and the other moves on: still not a scroll.
    await feed.act(() => feed.pinch.onPanResponderMove(oneLeft));
    expect(feed.scrolls()).toBe(false);

    // Both lifted: the pager and the list go at once. The list cannot take over a touch begun while it
    // was held, so a flick as the picture springs back must find it free, or it would be read as a tap.
    await feed.act(() => feed.pinch.onPanResponderRelease(noneLeft));
    expect(tabSwipeHolds()).toBe(before.tabs);
    expect(feedScrollHolds()).toBe(before.list);
    expect(feed.scrolls()).toBe(true);
    // The picture is still on its way back, out of its frame, and is clipped again once it is in.
    expect(feed.unclipped()).toBe(true);
    await feed.act(() => h.springs.at(-1)!.done?.({ finished: true }));
    expect(feedScrollHolds()).toBe(before.list);
    expect(feed.scrolls()).toBe(true);
    expect(feed.unclipped()).toBe(false);
    await feed.unmount();
  });

  it("lets go the same way when the pinch is cut off", async () => {
    const feed = await drawFeed();
    const before = { list: feedScrollHolds(), tabs: tabSwipeHolds() };
    await feed.act(() => feed.pinch.onPanResponderGrant(twoDown));
    expect(feed.scrolls()).toBe(false);
    await feed.act(() => feed.pinch.onPanResponderTerminate(noneLeft));
    expect(tabSwipeHolds()).toBe(before.tabs);
    expect(feedScrollHolds()).toBe(before.list);
    expect(feed.scrolls()).toBe(true);
    expect(feed.unclipped()).toBe(true);
    await feed.act(() => h.springs.at(-1)!.done?.({ finished: true }));
    expect(feedScrollHolds()).toBe(before.list);
    expect(feed.scrolls()).toBe(true);
    expect(feed.unclipped()).toBe(false);
    await feed.unmount();
  });

  it("holds again for the next pinch begun while the last is still springing back, which ends leaving it be", async () => {
    const feed = await drawFeed();
    const before = feedScrollHolds();
    await feed.act(() => feed.pinch.onPanResponderGrant(twoDown));
    await feed.act(() => feed.pinch.onPanResponderRelease(noneLeft));
    expect(feedScrollHolds()).toBe(before);
    const first = h.springs.at(-1)!;
    // Fingers down again before it settles: the new pinch holds, and stops the old spring, which ends unfinished.
    await feed.act(() => feed.pinch.onPanResponderGrant(twoDown));
    expect(feedScrollHolds()).toBe(before + 1);
    await feed.act(() => first.done?.({ finished: false }));
    expect(feedScrollHolds()).toBe(before + 1);
    expect(feed.scrolls()).toBe(false);
    expect(feed.unclipped()).toBe(true);
    await feed.act(() => feed.pinch.onPanResponderRelease(noneLeft));
    expect(feedScrollHolds()).toBe(before);
    expect(feed.scrolls()).toBe(true);
    expect(feed.unclipped()).toBe(true);
    await feed.act(() => h.springs.at(-1)!.done?.({ finished: true }));
    expect(feedScrollHolds()).toBe(before);
    expect(feed.scrolls()).toBe(true);
    expect(feed.unclipped()).toBe(false);
    await feed.unmount();
  });

  it("is let go as the card leaves the screen mid-pinch, and the fingers lifting after take nothing more", async () => {
    const feed = await drawFeed();
    const before = { list: feedScrollHolds(), tabs: tabSwipeHolds() };
    await feed.act(() => feed.pinch.onPanResponderGrant(twoDown));
    expect(feedScrollHolds()).toBe(before.list + 1);
    await feed.unmount();
    expect(feedScrollHolds()).toBe(before.list);
    expect(tabSwipeHolds()).toBe(before.tabs);
    feed.pinch.onPanResponderRelease(noneLeft);
    h.springs.at(-1)!.done?.({ finished: true });
    expect(feedScrollHolds()).toBe(before.list);
    expect(tabSwipeHolds()).toBe(before.tabs);
  });

  it("is let go if the app goes into the background mid-pinch", async () => {
    const feed = await drawFeed();
    await feed.act(() => feed.pinch.onPanResponderGrant(twoDown));
    expect(feed.scrolls()).toBe(false);
    await feed.act(() => h.appState[0]("background"));
    expect(feedScrollHolds()).toBe(0);
    expect(feed.scrolls()).toBe(true);
    // The phone cancels the touches; the spring back ends later and lets go of nothing more.
    await feed.act(() => feed.pinch.onPanResponderTerminate(noneLeft));
    await feed.act(() => h.springs.at(-1)!.done?.({ finished: true }));
    expect(feedScrollHolds()).toBe(0);
    await feed.unmount();
  });

  it("holds the list for a pinch on the same photograph made back in the app before the cut-off one has sprung back", async () => {
    const feed = await drawFeed();
    await feed.act(() => feed.pinch.onPanResponderGrant(twoDown));
    await feed.act(() => h.appState[0]("background"));
    await feed.act(() => feed.pinch.onPanResponderTerminate(noneLeft));
    const cutOff = h.springs.at(-1)!;
    // Back in the app, its spring back still running (it was paused with the app): pinched again at once.
    await feed.act(() => feed.pinch.onPanResponderGrant(twoDown));
    expect(feedScrollHolds()).toBe(1);
    expect(feed.scrolls()).toBe(false);
    await feed.act(() => feed.pinch.onPanResponderMove(twoApart));
    expect(feed.scrolls()).toBe(false);
    await feed.act(() => cutOff.done?.({ finished: false }));
    expect(feed.scrolls()).toBe(false);
    await feed.act(() => feed.pinch.onPanResponderRelease(noneLeft));
    expect(feedScrollHolds()).toBe(0);
    expect(feed.scrolls()).toBe(true);
    await feed.unmount();
  });
});

describe("the date stamp on a pinched photograph", () => {
  /** The view the pinch moves and grows: the one carrying the five-step transform about the fingers. */
  async function print() {
    clearDrawn();
    const feed = await drawFeed();
    const zoomed = drawn.filter((d) => d.type === "Animated.View" && Array.isArray(d.style.transform) && (d.style.transform as unknown[]).length === 5);
    return { feed, zoomed };
  }

  it("is drawn on the picture, inside the view the pinch moves, with the film; the heart is not", async () => {
    const { feed, zoomed } = await print();
    expect(zoomed).toHaveLength(1);
    const children = zoomed[0].props.children;
    expect(holds(children, "Picture")).toBe(true);
    expect(holds(children, "DateStamp")).toBe(true);
    expect(holds(children, "FilterOverlay")).toBe(true);
    // The heart is a reaction, not the print: beside the print, and not moved by the pinch.
    expect(holds(children, "Heart")).toBe(false);
    const press = drawnOf("Pressable").at(-1)!;
    expect(holds(press.props.children, "Heart")).toBe(true);
    // Drawn once: nothing left behind in the frame's corner.
    expect(drawnOf("DateStamp")).toHaveLength(1);
    expect(drawnOf("FilterOverlay")).toHaveLength(1);
    await feed.unmount();
  });

  it("sits exactly where it did at rest, and is carried with the picture under the fingers", async () => {
    const { feed, zoomed } = await print();
    const view = zoomed[0];
    // The same box the press fills, so the stamp's own corner (right 14, bottom 12) is measured from where it always was.
    const fill = { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 };
    expect(view.style).toMatchObject(fill);
    expect(drawnOf("Pressable").at(-1)!.style).toMatchObject(fill);
    expect(readFileSync(path.join(root, "src/components/DateStamp.tsx"), "utf8")).toMatch(
      /wrap: \{ position: "absolute", right: 14, bottom: 12 \}/,
    );

    type Step = Record<string, { get: () => number; parts?: Array<{ setValue: (v: number) => void }> }>;
    const steps = view.style.transform as Step[];
    // Where a point of the print lands, from the middle of the frame (React Native's transform origin).
    const place = (p: { x: number; y: number }) => {
      let { x, y } = p;
      for (const step of [...steps].reverse()) {
        if (step.translateX) x += step.translateX.get();
        else if (step.translateY) y += step.translateY.get();
        else if (step.scale) {
          x *= step.scale.get();
          y *= step.scale.get();
        }
      }
      return { x, y };
    };
    // The stamp's corner on a 390-point frame of 4:5, from its middle.
    const corner = { x: 195 - 14, y: 243.75 - 12 };
    expect(place(corner)).toEqual(corner);
    // A pinch somewhere off the middle, let go: back exactly where it was.
    steps[0].translateX.parts![0].setValue(-80);
    steps[1].translateY.parts![0].setValue(55);
    expect(place(corner)).toEqual(corner);
    // Twice the size about that point, the fingers moved: the stamp goes with the picture.
    (steps[2].scale as unknown as { setValue: (v: number) => void }).setValue(2);
    steps[0].translateX.parts![1].setValue(30);
    const moved = place(corner);
    expect(moved).toEqual({ x: -80 + 30 + 2 * (corner.x + 80), y: 55 + 2 * (corner.y - 55) });
    await feed.unmount();
  });

  it("is on the print with no picture in the frame yet as well", async () => {
    clearDrawn();
    const root = createRoot(container());
    await act(async () => root.render(el(PostMedia, { post: photo, frameOnly: true })));
    const zoomed = drawn.filter((d) => d.type === "Animated.View" && Array.isArray(d.style.transform) && (d.style.transform as unknown[]).length === 5);
    expect(zoomed).toHaveLength(1);
    expect(holds(zoomed[0].props.children, "Picture")).toBe(false);
    expect(holds(zoomed[0].props.children, "DateStamp")).toBe(true);
    await act(async () => root.unmount());
  });
});

describe("the lists that carry photographs", () => {
  it("stop scrolling while a photograph holds them, and only then; one turned off by its screen stays off", async () => {
    const root = createRoot(container());
    const page = () =>
      el(
        React.Fragment,
        null,
        el(FeedFlatList<number>, { data: [], renderItem: () => null }),
        el(FeedScrollView, null),
        el(FeedFlatList<number>, { data: [], renderItem: () => null, scrollEnabled: false, testID: "off" }),
      );
    clearDrawn();
    await act(async () => root.render(page()));
    const lists = () => drawnOf("FlatList").slice(-2);
    const scroll = () => drawnOf("ScrollView").at(-1)!;
    expect(lists().map((l) => l.props.scrollEnabled)).toEqual([true, false]);
    expect(scroll().props.scrollEnabled).toBe(true);
    let release: () => void = () => undefined;
    await act(async () => {
      release = holdFeedScroll();
    });
    expect(lists().map((l) => l.props.scrollEnabled)).toEqual([false, false]);
    expect(scroll().props.scrollEnabled).toBe(false);
    await act(async () => release());
    expect(lists().map((l) => l.props.scrollEnabled)).toEqual([true, false]);
    expect(scroll().props.scrollEnabled).toBe(true);
    await act(async () => root.unmount());
  });

  it("keep their pan to one finger, told once, and hand the list to the screen's ref and layout as before", async () => {
    const root = createRoot(container());
    const ref = { current: null as unknown };
    const laidOut = vi.fn();
    clearDrawn();
    h.oneFinger.length = 0;
    await act(async () => root.render(el(FeedFlatList<number>, { ref: ref as never, data: [], renderItem: () => null, onLayout: laidOut })));
    const list = drawnOf("FlatList").at(-1)!;
    const native = { getScrollableNode: () => 7 };
    (list.props.ref as (node: unknown) => void)(native);
    expect(ref.current).toBe(native);
    const layout = { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 700 } } };
    (list.props.onLayout as (e: unknown) => void)(layout);
    (list.props.onLayout as (e: unknown) => void)(layout);
    expect(laidOut).toHaveBeenCalledTimes(2);
    expect(h.oneFinger).toEqual([native]);
    // Leaving the screen, it lets its native scroll view go of the rule, by the tag it was told under:
    // React Native hands that view to the next scroll view drawn anywhere.
    h.letGo.length = 0;
    await act(async () => root.unmount());
    expect(h.letGo).toEqual([7]);

    // The single post's scroll view, the same.
    const again = createRoot(container());
    clearDrawn();
    h.oneFinger.length = 0;
    await act(async () => again.render(el(FeedScrollView, null)));
    const scroll = drawnOf("ScrollView").at(-1)!;
    (scroll.props.ref as { current: unknown }).current = native;
    (scroll.props.onLayout as (e: unknown) => void)(layout);
    (scroll.props.onLayout as (e: unknown) => void)(layout);
    expect(h.oneFinger).toEqual([native]);
    h.letGo.length = 0;
    await act(async () => again.unmount());
    expect(h.letGo).toEqual([7]);
  });

  it("are every list a photograph is drawn in: Home, a member's gallery and the single post", () => {
    // Every screen that draws a photograph, or a card that draws one, outside the cards themselves.
    const cards = /<(PostMedia|PostCard|EditorialPostCard|FeedCard|PendingPostCard|EditorialPendingCard|PendingCard)\b/;
    const theCards = new Set([
      "src/components/PostMedia.tsx",
      "src/components/PostCard.tsx",
      "src/components/PendingPostCard.tsx",
      "src/components/feed/EditorialPostCard.tsx",
      "src/components/feed/EditorialPendingCard.tsx",
    ]);
    const screens = [...files("app"), ...files("src")].filter((f) => !theCards.has(f) && cards.test(code(f))).sort();
    expect(screens).toEqual(["app/(tabs)/index.tsx", "app/gallery.tsx", "app/post/[id].tsx"]);
    for (const file of screens) {
      const source = code(file);
      expect(source, file).toMatch(/<Feed(FlatList|ScrollView)\b/);
      // No plain list or scroll view of their own to carry a photograph that will not hold.
      expect(source, file).not.toMatch(/<(FlatList|ScrollView)[\s>]/);
    }
    expect(code("app/(tabs)/index.tsx")).toMatch(/<FeedFlatList\s+ref=\{listRef\}/);
    expect(code("app/gallery.tsx")).toMatch(/<FeedFlatList\s+ref=\{list\}/);
    expect(code("app/post/[id].tsx")).toMatch(/<FeedScrollView style=\{styles\.root\} contentContainerStyle=\{styles\.content\}>/);
  });
});

const root = path.resolve(import.meta.dirname, "..");

/** The source without its comments, so prose that names what is not done is not taken as doing it. */
function code(file: string): string {
  return readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** Every .tsx file under a folder of the app, relative to the root. */
function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(path.join(root, dir))) {
    const rel = path.join(dir, name);
    if (statSync(path.join(root, rel)).isDirectory()) out.push(...files(rel));
    else if (rel.endsWith(".tsx")) out.push(rel);
  }
  return out;
}
