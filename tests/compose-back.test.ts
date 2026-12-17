import React from "react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComposePhase, DevelopInput, ShareGuard, ShareState } from "@/utils/composeDraft";

/**
 * New post's way back, as the owner put it on builds 76 and 77: "when
 * you're in the post and you've selected a photo the back button doesn't
 * work, it gets stuck unless you post".
 *
 * The system's back button was what stuck. Once a caption or a place was
 * written, leaving asked "Discard this post?" first, by holding the
 * system's pop; on iOS 26, react-native-screens 4.16 turns that button's
 * touches off as a pop starts and on again only when a pop completes, and
 * a held pop never does. So after "Keep editing" it was dead, and with the
 * swipe back off on this screen, Share was the only way out.
 *
 * Now the header never shows the system's button on New post, and draws
 * the app's own (src/navigation/composeBack.tsx): React Navigation's own
 * chevron, whose tap is a navigation action from JS, never a native pop.
 * Here it is pressed on React Navigation's real core (the navigation
 * state, the stack's router, the guard on leaving that usePreventRemove
 * sets up), with the screen's header drawn over React Native stand-ins
 * (tests/helpers/rnStandIns.ts): it leaves at once with nothing written,
 * asks with words written, and goes on asking after "Keep editing"; it
 * asks once for the taps a busy JS thread hands over together, never
 * keeps an unanswered question in the way, and Discard takes away New post
 * alone, never a post Share has already taken; it
 * returns to the screen New post was opened over, the Darkroom among them;
 * it is hidden only while the film develops, which always ends, and no
 * state of the Share guard can keep the member on the screen. The rest of
 * the wiring is read from compose and the stack's layout.
 */

vi.mock("react-native", async () => (await import("./helpers/rnStandIns")).rn);
vi.mock("@react-navigation/elements", async () => ({ HeaderBackButton: (await import("./helpers/rnStandIns")).standIn("HeaderBackButton") }));
// What @react-navigation/native re-exports for the screen (useNavigation, usePreventRemove) is the core's, without React Native.
vi.mock("@react-navigation/native", async () => await import("@react-navigation/core"));

interface Asked {
  title: string;
  message?: string;
  buttons: { text: string; style?: string; onPress?: () => void }[];
}
const sent = vi.hoisted(() => ({
  alerts: [] as Asked[],
  replaced: [] as unknown[],
  /** What expo-router's replace does in the app: a REPLACE on the stack, which the guard hears like any way out. */
  onReplace: null as null | ((to: unknown) => void),
}));
vi.mock("@/utils/alert", () => ({
  showAlert: (title: string, message?: string, buttons?: Asked["buttons"]) => {
    sent.alerts.push({ title, message, buttons: buttons ?? [] });
  },
}));
vi.mock("expo-router", () => ({
  router: {
    replace: (to: unknown) => {
      sent.replaced.push(to);
      sent.onReplace?.(to);
    },
  },
}));

// react-dom in node, with nothing to draw into but a container it never writes to: the screens here
// draw nothing, so only the navigation state, the screen's effects and its header options are real.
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
const reactDomServer = "react-dom/server";
const { renderToStaticMarkup } = (await import(/* @vite-ignore */ reactDomServer)) as { renderToStaticMarkup: (element: unknown) => string };
const { act } = await import("react");

const core = await import("@react-navigation/core");
const { StackRouter, StackActions } = await import("@react-navigation/routers");
const { clearDrawn, drawnOf } = await import("./helpers/rnStandIns");
const { colors } = await import("@/theme");
const { ONE_QUESTION_MS, composeHeaderLeft, useComposeBack } = await import("@/navigation/composeBack");
const { DEVELOP_WAIT_MS, backOffered, createShareGuard, developForPost, hasWritten, leaving } = await import("@/utils/composeDraft");
const { BAKE_TIMEOUT_MS } = await import("@/filters/bakeSize");

const el = React.createElement;
const root = path.resolve(import.meta.dirname, "..");

/** The source without its comments, so prose that names what is not done is not taken as doing it. */
function code(file: string): string {
  return readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

// ---------------------------------------------------------------------------
// The decision
// ---------------------------------------------------------------------------

const PHASES: ComposePhase[] = ["editing", "developing", "posted"];
const SHARES: ShareState[] = ["idle", "sharing", "shared"];

describe("what leaving New post does", () => {
  it("leaves at once with nothing written, and asks first with a caption or a place", () => {
    expect(leaving({ phase: "editing", share: "idle", written: false })).toBe("leave");
    expect(leaving({ phase: "editing", share: "idle", written: true })).toBe("ask");
    expect(hasWritten("", "")).toBe(false);
    expect(hasWritten("  \n ", " ")).toBe(false);
    expect(hasWritten("a night out", "")).toBe(true);
    expect(hasWritten("", "Café de Flore")).toBe(true);
  });

  it("holds only while the film is developed, and lets a post the outbox has go at once", () => {
    expect(leaving({ phase: "developing", share: "sharing", written: true })).toBe("hold");
    expect(leaving({ phase: "developing", share: "sharing", written: false })).toBe("hold");
    // Share's tap has handed the post over; the render that says so is still to come.
    expect(leaving({ phase: "developing", share: "shared", written: true })).toBe("leave");
    for (const share of SHARES) {
      for (const written of [false, true]) {
        expect(leaving({ phase: "posted", share, written })).toBe("leave");
      }
    }
  });

  it("is never held by the guard alone: while the post can be edited, no state of the guard keeps the member", () => {
    for (const share of SHARES) {
      for (const written of [false, true]) {
        const now = leaving({ phase: "editing", share, written });
        expect(now, `${share}, ${written ? "written" : "nothing written"}`).not.toBe("hold");
        expect(now).toBe(share === "shared" || !written ? "leave" : "ask");
      }
    }
    // Every state holds in one phase only, and that phase ends (posted, or editing again).
    for (const phase of PHASES) {
      for (const share of SHARES) {
        for (const written of [false, true]) {
          if (leaving({ phase, share, written }) === "hold") expect(phase).toBe("developing");
        }
      }
    }
  });

  it("offers the way back whenever the post can be edited, and not while it develops or once it is posted", () => {
    expect(backOffered("editing")).toBe(true);
    expect(backOffered("developing")).toBe(false);
    expect(backOffered("posted")).toBe(false);
  });

  it("is left by every path through the guard: a failed Share opens it again, a kept one lets the screen go", () => {
    const failed = createShareGuard();
    expect(failed.begin()).toBe(true);
    failed.fail();
    expect(leaving({ phase: "editing", share: failed.state, written: true })).toBe("ask");
    expect(leaving({ phase: "editing", share: failed.state, written: false })).toBe("leave");
    const kept = createShareGuard();
    kept.begin();
    kept.succeed();
    expect(leaving({ phase: "developing", share: kept.state, written: true })).toBe("leave");
  });
});

// ---------------------------------------------------------------------------
// Developing always ends
// ---------------------------------------------------------------------------

const PHOTO: DevelopInput = {
  kind: "photo",
  uri: "file:///editor/photo.jpg",
  width: 2048,
  height: 1536,
  filterId: "kodak",
  renderFailed: false,
  canBakeVideo: true,
  demo: false,
};

describe("developing a photograph for Share", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("ends even when the renderer never answers: the photograph goes unbaked, rather than the screen staying held", async () => {
    vi.useFakeTimers();
    let answered = false;
    const developing = developForPost(PHOTO, () => new Promise(() => undefined)).then((out) => {
      answered = true;
      return out;
    });
    await vi.advanceTimersByTimeAsync(DEVELOP_WAIT_MS - 1);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await developing).toEqual({ sourceUri: PHOTO.uri, sourceWidth: 2048, sourceHeight: 1536, filterBaked: false, bakeVideo: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits well past the renderer's own two seconds, so a slow phone's bake still makes it", () => {
    expect(DEVELOP_WAIT_MS).toBeGreaterThanOrEqual(5 * BAKE_TIMEOUT_MS);
    expect(DEVELOP_WAIT_MS).toBeLessThanOrEqual(30_000);
  });

  it("takes a bake that answers in time, and leaves no timer running", async () => {
    vi.useFakeTimers();
    const developing = developForPost(PHOTO, async () => ({ uri: "file:///cache/bake.jpg", width: 1440, height: 1080 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(await developing).toEqual({ sourceUri: "file:///cache/bake.jpg", sourceWidth: 1440, sourceHeight: 1080, filterBaked: true, bakeVideo: false });
    expect(vi.getTimerCount()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// The header's back, pressed
// ---------------------------------------------------------------------------

type Options = { headerBackVisible?: boolean; headerLeft?: (props: { tintColor?: string }) => React.ReactNode };

/** A native stack's state and screens, without its views: every route stays mounted, as on the phone. */
function StackNav(props: { initialRouteName?: string; children: React.ReactNode }) {
  const { state, descriptors, NavigationContent } = core.useNavigationBuilder(StackRouter, props);
  return el(
    NavigationContent,
    null,
    state.routes.map((r) => el(React.Fragment, { key: r.key }, descriptors[r.key].render())),
  );
}
const Stack = core.createNavigatorFactory(StackNav)() as {
  Navigator: React.ComponentType<{ initialRouteName?: string; children?: React.ReactNode }>;
  Screen: React.ComponentType<Record<string, unknown>>;
};

/** New post as far as its way back goes: the phase, the words and the guard, which a test sets. */
interface NewPostNow {
  setPhase: (phase: ComposePhase) => void;
  setWritten: (written: boolean) => void;
  guard: ShareGuard;
}
let screen: NewPostNow | null = null;
function NewPost() {
  const [phase, setPhase] = React.useState<ComposePhase>("editing");
  const [written, setWritten] = React.useState(false);
  const [guard] = React.useState(createShareGuard);
  screen = { setPhase, setWritten, guard };
  useComposeBack({ phase, written, guard });
  return null;
}
/** New post after its page broke: the error page stands in, and the screen sets nothing on its header. */
function BrokenNewPost() {
  return null;
}
const Elsewhere = () => null;

/** The compose route's options as the stack's layout gives them (app/_layout.tsx, read below). */
const composeOptions = ({ navigation }: { navigation: { isFocused(): boolean; canGoBack(): boolean; goBack(): void } }) => ({
  title: "New post",
  gestureEnabled: false,
  fullScreenGestureEnabled: false,
  headerBackVisible: false,
  headerLeft: composeHeaderLeft(navigation),
});

async function openApp(first: string, page: React.ComponentType = NewPost) {
  const navRef = core.createNavigationContainerRef<Record<string, object | undefined>>();
  const app = createRoot(container());
  await act(async () =>
    app.render(
      el(core.BaseNavigationContainer, {
        ref: navRef,
        children: el(
          Stack.Navigator,
          { initialRouteName: first },
          el(Stack.Screen, { name: "(tabs)", component: Elsewhere }),
          el(Stack.Screen, { name: "darkroom", component: Elsewhere }),
          el(Stack.Screen, { name: "library-picker", component: Elsewhere }),
          el(Stack.Screen, { name: "memories", component: Elsewhere }),
          el(Stack.Screen, { name: "compose", component: page, options: composeOptions }),
        ),
      }),
    ),
  );
  const routes = () => navRef.getRootState()!.routes.map((r) => r.name);
  return {
    navRef,
    routes,
    async open(params?: object) {
      await act(async () => navRef.dispatch(StackActions.push("compose", params)));
      expect(routes().at(-1)).toBe("compose");
    },
    /** The header as the stack draws it for the screen in front: the system's button, and what is on its left. */
    header() {
      const options = navRef.getCurrentOptions() as Options;
      clearDrawn();
      const left = options.headerLeft?.({ tintColor: colors.ink as unknown as string });
      if (left != null) renderToStaticMarkup(left);
      return {
        systemBack: options.headerBackVisible !== false,
        hasLeft: typeof options.headerLeft === "function",
        back: drawnOf("Pressable").find((p) => p.props.accessibilityLabel === "Back"),
        chevron: drawnOf("HeaderBackButton")[0],
      };
    },
    async tapBack() {
      const { back } = this.header();
      expect(back, "the header's back button").toBeDefined();
      await act(async () => (back!.props.onPress as () => void)());
    },
    /** Another way out than the header's button (Android's back, a link): a removal of the screen from the stack. */
    async removeOtherwise() {
      const state = navRef.getRootState()!;
      const top = state.routes[state.index];
      await act(async () => navRef.dispatch({ ...StackActions.pop(), source: top.key, target: state.key }));
    },
    async now(change: () => void) {
      await act(async () => change());
    },
    unmount: () => act(async () => app.unmount()),
  };
}

/** Taps a button of the last question asked, by its words. A cancel button does nothing but close it. */
async function answer(text: string) {
  const asked = sent.alerts.at(-1)!;
  const button = asked.buttons.find((b) => b.text === text);
  expect(button, text).toBeDefined();
  await act(async () => button!.onPress?.());
}

beforeEach(() => {
  sent.alerts = [];
  sent.replaced = [];
  sent.onReplace = null;
  screen = null;
});

describe("New post's back button", () => {
  it("is the app's own chevron, never the system's: React Navigation's bare chevron in the header's ink, named Back", async () => {
    const app = await openApp("(tabs)");
    await app.open();
    const { systemBack, back, chevron } = app.header();
    expect(systemBack).toBe(false);
    expect(back?.props.accessibilityRole).toBe("button");
    expect(chevron?.props.displayMode).toBe("minimal");
    expect(chevron?.props.tintColor).toBe(colors.ink);
    // The picture only: the press, and what VoiceOver reads, are the button's.
    const picture = drawnOf("View").find((v) => v.props.pointerEvents === "none");
    expect(picture?.props.accessibilityElementsHidden).toBe(true);
    await app.unmount();
  });

  it("leaves at once with nothing written", async () => {
    const app = await openApp("(tabs)");
    await app.open();
    await app.tapBack();
    expect(sent.alerts).toEqual([]);
    expect(app.routes()).toEqual(["(tabs)"]);
    await app.unmount();
  });

  it("asks first with words written, and still works after Keep editing, as often as it is tapped", async () => {
    const app = await openApp("(tabs)");
    await app.open();
    await app.now(() => screen!.setWritten(true));
    for (let tap = 1; tap <= 3; tap++) {
      await app.tapBack();
      expect(sent.alerts).toHaveLength(tap);
      expect(sent.alerts.at(-1)!.title).toBe("Discard this post?");
      expect(sent.alerts.at(-1)!.message).toBe("Your caption and location will be lost.");
      expect(sent.alerts.at(-1)!.buttons.map((b) => [b.text, b.style])).toEqual([
        ["Keep editing", "cancel"],
        ["Discard", "destructive"],
      ]);
      await answer("Keep editing");
      expect(app.routes()).toEqual(["(tabs)", "compose"]);
      expect(app.header().back).toBeDefined();
    }
    await app.tapBack();
    await answer("Discard");
    expect(app.routes()).toEqual(["(tabs)"]);
    await app.unmount();
  });

  it("takes away New post alone, however fast it is tapped twice", async () => {
    const app = await openApp("(tabs)");
    await app.now(() => app.navRef.dispatch(StackActions.push("darkroom")));
    await app.open({ from: "darkroom" });
    const { back } = app.header();
    await act(async () => {
      (back!.props.onPress as () => void)();
      (back!.props.onPress as () => void)();
    });
    // The second tap lands on a screen already on its way out (the header is still drawn as it goes).
    await act(async () => (back!.props.onPress as () => void)());
    expect(app.routes()).toEqual(["(tabs)", "darkroom"]);
    await app.unmount();
  });

  it("asks once however many taps reach it before the question shows, and Discard takes away New post alone", async () => {
    const app = await openApp("(tabs)");
    await app.now(() => app.navRef.dispatch(StackActions.push("darkroom")));
    await app.open({ from: "darkroom" });
    await app.now(() => screen!.setWritten(true));
    const { back } = app.header();
    // A busy JS thread hands over every tap made while it was busy, one after another, before the question is drawn.
    await act(async () => {
      (back!.props.onPress as () => void)();
      (back!.props.onPress as () => void)();
      (back!.props.onPress as () => void)();
    });
    expect(sent.alerts).toHaveLength(1);
    await answer("Keep editing");
    expect(app.routes()).toEqual(["(tabs)", "darkroom", "compose"]);
    // Answered, so the next tap asks again.
    await app.tapBack();
    expect(sent.alerts).toHaveLength(2);
    await answer("Discard");
    expect(app.routes()).toEqual(["(tabs)", "darkroom"]);
    await app.unmount();
  });

  it("asks again once a question has gone unanswered for long enough, and a late answer to it takes nothing else away", async () => {
    let clock = 1_000_000;
    const now = vi.spyOn(Date, "now").mockImplementation(() => clock);
    try {
      const app = await openApp("(tabs)");
      await app.now(() => app.navRef.dispatch(StackActions.push("library-picker")));
      await app.open();
      await app.now(() => screen!.setWritten(true));
      await app.tapBack();
      // Its dialog went without an answer reaching the screen.
      const unanswered = sent.alerts[0];
      clock += ONE_QUESTION_MS - 1;
      await app.tapBack();
      expect(sent.alerts).toHaveLength(1);
      clock += 1;
      await app.tapBack();
      expect(sent.alerts).toHaveLength(2);
      await answer("Discard");
      expect(app.routes()).toEqual(["(tabs)", "library-picker"]);
      await act(async () => unanswered.buttons.find((b) => b.text === "Discard")!.onPress?.());
      expect(app.routes()).toEqual(["(tabs)", "library-picker"]);
      await app.unmount();
    } finally {
      now.mockRestore();
    }
  });

  it("does not leave on Discard once Share has taken the post: it goes out, and the screen goes Home with it", async () => {
    const app = await openApp("(tabs)");
    await app.now(() => app.navRef.dispatch(StackActions.push("darkroom")));
    await app.open({ from: "darkroom" });
    await app.now(() => screen!.setWritten(true));
    await app.tapBack();
    expect(sent.alerts).toHaveLength(1);
    // Share's tap reached JS before the question was answered.
    await app.now(() => {
      screen!.guard.begin();
      screen!.setPhase("developing");
    });
    await answer("Discard");
    expect(app.routes()).toEqual(["(tabs)", "darkroom", "compose"]);
    await app.now(() => {
      screen!.guard.succeed();
      screen!.setPhase("posted");
    });
    await answer("Discard");
    expect(app.routes()).toEqual(["(tabs)", "darkroom", "compose"]);
    await app.unmount();
  });

  it("leaves at once again once the words are taken out", async () => {
    const app = await openApp("(tabs)");
    await app.open();
    await app.now(() => screen!.setWritten(true));
    await app.tapBack();
    await answer("Keep editing");
    await app.now(() => screen!.setWritten(false));
    await app.tapBack();
    expect(sent.alerts).toHaveLength(1);
    expect(app.routes()).toEqual(["(tabs)"]);
    await app.unmount();
  });

  for (const way of ["darkroom", "library-picker", "memories"]) {
    it(`returns to the screen it was opened over (${way}), with or without words written`, async () => {
      const app = await openApp("(tabs)");
      await app.now(() => app.navRef.dispatch(StackActions.push(way)));
      await app.open(way === "darkroom" ? { from: "darkroom" } : undefined);
      await app.tapBack();
      expect(app.routes()).toEqual(["(tabs)", way]);
      await app.open(way === "darkroom" ? { from: "darkroom" } : undefined);
      await app.now(() => screen!.setWritten(true));
      await app.tapBack();
      await answer("Discard");
      expect(app.routes()).toEqual(["(tabs)", way]);
      await app.unmount();
    });
  }

  it("is hidden while the film develops, which holds every other way out without a word, and comes back when Share fails", async () => {
    const app = await openApp("(tabs)");
    await app.open();
    await app.now(() => {
      screen!.setWritten(true);
      screen!.guard.begin();
      screen!.setPhase("developing");
    });
    const developing = app.header();
    expect(developing.systemBack).toBe(false);
    expect(developing.hasLeft).toBe(true);
    expect(developing.back).toBeUndefined();
    await app.removeOtherwise();
    expect(app.routes()).toEqual(["(tabs)", "compose"]);
    expect(sent.alerts).toEqual([]);
    // Share could not keep the post: the member is back at editing, with the way back.
    await app.now(() => {
      screen!.guard.fail();
      screen!.setPhase("editing");
    });
    expect(app.header().systemBack).toBe(false);
    await app.tapBack();
    await answer("Discard");
    expect(app.routes()).toEqual(["(tabs)"]);
    await app.unmount();
  });

  it("lets the screen go once the outbox has the post, even before the render that says so", async () => {
    const app = await openApp("(tabs)");
    await app.open();
    await app.now(() => {
      screen!.setWritten(true);
      screen!.guard.begin();
      screen!.setPhase("developing");
    });
    screen!.guard.succeed();
    await app.removeOtherwise();
    expect(sent.alerts).toEqual([]);
    expect(app.routes()).toEqual(["(tabs)"]);
    await app.unmount();
  });

  it("is hidden once posted, with nothing holding the screen on its way Home", async () => {
    const app = await openApp("(tabs)");
    await app.open();
    await app.now(() => {
      screen!.setWritten(true);
      screen!.guard.begin();
      screen!.guard.succeed();
      screen!.setPhase("posted");
    });
    expect(app.header().back).toBeUndefined();
    expect(app.header().systemBack).toBe(false);
    await app.removeOtherwise();
    expect(sent.alerts).toEqual([]);
    expect(app.routes()).toEqual(["(tabs)"]);
    await app.unmount();
  });

  it("is never stranded by a guard left mid-share while the post is still being edited", async () => {
    const app = await openApp("(tabs)");
    await app.open();
    await app.now(() => {
      screen!.guard.begin();
      screen!.setWritten(true);
    });
    await app.tapBack();
    expect(sent.alerts.map((a) => a.title)).toEqual(["Discard this post?"]);
    await answer("Discard");
    expect(app.routes()).toEqual(["(tabs)"]);
    await app.open();
    await app.now(() => screen!.guard.begin());
    await app.tapBack();
    expect(app.routes()).toEqual(["(tabs)"]);
    await app.unmount();
  });

  it("is on the header from the stack's own options, even for a screen that set nothing (its page broke)", async () => {
    const app = await openApp("(tabs)", BrokenNewPost);
    await app.open();
    expect(app.header().systemBack).toBe(false);
    await app.tapBack();
    expect(sent.alerts).toEqual([]);
    expect(app.routes()).toEqual(["(tabs)"]);
    await app.unmount();
  });

  it("goes Home when New post is the first screen, asking first with words written", async () => {
    const app = await openApp("compose");
    sent.onReplace = () => app.navRef.dispatch(StackActions.replace("(tabs)"));
    await app.now(() => screen!.setWritten(true));
    await app.tapBack();
    expect(sent.replaced).toEqual(["/(tabs)"]);
    expect(sent.alerts.map((a) => a.title)).toEqual(["Discard this post?"]);
    await answer("Keep editing");
    expect(app.routes()).toEqual(["compose"]);
    await app.tapBack();
    await answer("Discard");
    expect(app.routes()).toEqual(["(tabs)"]);
    await app.unmount();
  });

  it("goes Home at once from a first screen with nothing written", async () => {
    const app = await openApp("compose");
    sent.onReplace = () => app.navRef.dispatch(StackActions.replace("(tabs)"));
    await app.tapBack();
    expect(sent.alerts).toEqual([]);
    expect(app.routes()).toEqual(["(tabs)"]);
    await app.unmount();
  });
});

// ---------------------------------------------------------------------------
// The wiring
// ---------------------------------------------------------------------------

describe("the wiring", () => {
  const compose = code("app/compose.tsx");
  const layout = code("app/_layout.tsx");
  const back = code("src/navigation/composeBack.tsx");

  it("compose takes its way back from the one hook, with the words that would be lost and the Share guard", () => {
    expect(compose).toMatch(/useComposeBack\(\{ phase, written: hasWritten\(caption, location\), guard \}\);/);
    // Nothing of its own on the header's left, and no second guard on leaving.
    expect(compose).not.toMatch(/usePreventRemove|headerBackVisible|headerLeft|Discard this post\?/);
  });

  it("the stack never shows the system's back button on New post, and has the app's from its first frame", () => {
    const options = layout.slice(layout.indexOf('name="compose"'), layout.indexOf('name="darkroom"'));
    expect(options).toMatch(/options=\{\(\{ route, navigation \}\) => \(\{/);
    expect(options).toMatch(/headerBackVisible: false,/);
    expect(options).toMatch(/headerLeft: composeHeaderLeft\(navigation\),/);
    // The swipe back stays off: leaving is a deliberate tap.
    expect(options).toMatch(/gestureEnabled: false,\s*fullScreenGestureEnabled: false,/);
  });

  it("the screen keeps the system's button off in every phase, and always says what is on the left", () => {
    expect(back).toMatch(/headerBackVisible: false,\s*headerLeft: backOffered\(phase\) \? composeHeaderLeft\(navigation\) : noHeaderLeft,/);
    expect(back).not.toMatch(/headerBackVisible: (true|phase|!)/);
    expect(back).toMatch(/useLayoutEffect\(\(\) => \{\s*navigation\.setOptions\(/);
  });

  it("goes back from JS, never by a native pop held and cancelled", () => {
    expect(back).toMatch(/if \(!navigation\.isFocused\(\)\) return;\s*if \(navigation\.canGoBack\(\)\) navigation\.goBack\(\);\s*else router\.replace\("\/\(tabs\)"\);/);
    expect(back).not.toMatch(/preventNativeDismiss|onNativeDismissCancelled/);
  });

  it("Share opens the guard again however it fails, so it can never be left half shared", () => {
    const share = compose.slice(compose.indexOf("const share = async"), compose.indexOf("const stampLabel"));
    const begin = share.indexOf("guard.begin()");
    const tryAt = share.indexOf("try {");
    expect(begin).toBeGreaterThan(-1);
    expect(tryAt).toBeGreaterThan(begin);
    // Between the guard and the try, nothing that could throw: the timing, and the bake's slot.
    expect(share.slice(share.indexOf("\n", begin), tryAt).trim().split(/\n\s*/)).toEqual([
      'const toHome = perfStart("post.tap→home");',
      "let developed: Developed | null = null;",
    ]);
    expect(share.indexOf('setPhase("developing")')).toBeGreaterThan(tryAt);
    const caught = share.slice(share.indexOf("} catch {"), share.indexOf("} finally {"));
    expect(caught).toMatch(/guard\.fail\(\);[\s\S]*setPhase\("editing"\);/);
  });

  it("still goes Home by popping back to the tabs once the outbox has the post", () => {
    expect(compose).toMatch(/if \(phase !== "posted"\) return;/);
    expect(compose).toMatch(/router\.dismissTo\("\/\(tabs\)"\)/);
  });
});
