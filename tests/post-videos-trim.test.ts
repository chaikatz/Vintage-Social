import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Print } from "@/darkroom/types";

/**
 * TRIM, from a clip of the Post tab's roll, with the app sent to the
 * background on the way, as a member does: "Too long" is up, they go to
 * Photos to look at the clip and come back, then tap TRIM; or they leave
 * for a moment while the trimmer is open. The tab stops a photograph of
 * the roll opening when the app goes to the background, but a picker
 * presented over the app is never stopped, and once TRIM is chosen the
 * trimmer is such a picker: the trimmed clip must still reach the editor.
 *
 * The page itself (app/(tabs)/create.tsx) is drawn with react-dom in node
 * over the React Native stand-ins (tests/helpers/rnStandIns.ts), so its
 * effects run and its AppState listener is the one iOS would call; the
 * roll's opener (src/post/openPrint.ts) and the picker
 * (src/utils/pickForCompose.ts) are the real ones, over fakes of Photos,
 * the iPhone's picker and its alert.
 */

const h = vi.hoisted(() => ({
  roll: null as unknown,
  pushed: [] as { pathname: string; params: Record<string, string> }[],
  /** The page's AppState listeners, called as iOS calls them. */
  appState: new Set<(state: string) => void>(),
  alerts: [] as string[],
  pickerOptions: [] as Record<string, unknown>[],
  /** What the iPhone's picker hands back. */
  picked: null as null | Record<string, unknown>,
  /** Photos' answer for a clip's file, held until given. */
  info: null as null | Promise<unknown>,
  /** What happens while "Too long" is up, before TRIM is tapped, and while the picker is open. */
  whileAlert: null as null | (() => void),
  whilePicking: null as null | (() => void),
}));

vi.mock("react-native", async () => {
  const { rn } = await import("./helpers/rnStandIns");
  // The page's words are not read here, and react-dom in node has no document to set them in.
  const wordless = () => null;
  return {
    ...rn,
    Text: wordless,
    Animated: { ...rn.Animated, Text: wordless },
    AppState: {
      currentState: "active",
      addEventListener: (_type: string, listener: (state: string) => void) => {
        h.appState.add(listener);
        return { remove: () => h.appState.delete(listener) };
      },
    },
  };
});
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
vi.mock("expo-image", async () => ({ Image: (await import("./helpers/rnStandIns")).standIn("ExpoImage") }));
vi.mock("@expo/vector-icons/Feather", async () => ({ default: (await import("./helpers/rnStandIns")).standIn("Feather") }));
vi.mock("expo-router", () => ({
  useRouter: () => ({ push: (to: { pathname: string; params: Record<string, string> }) => h.pushed.push(to) }),
}));
vi.mock("@react-navigation/native", async () => {
  const { useEffect } = await import("react");
  return {
    // In front from the first draw, as a tab is: the page's focus work runs as an effect, and is undone as one.
    useFocusEffect: (run: () => void | (() => void)) => useEffect(run, [run]),
    useIsFocused: () => true,
    useNavigation: () => ({ getParent: () => null }),
  };
});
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
vi.mock("@/post/useRoll", () => ({ useRoll: () => h.roll }));

// The iPhone's alert: noted, then what happens while it is up, then TRIM where it is offered.
vi.mock("@/utils/alert", () => ({
  showAlert: (title: string, _message?: string, buttons?: { text: string; style?: string; onPress?: () => void }[]) => {
    h.alerts.push(title);
    h.whileAlert?.();
    (buttons?.find((b) => b.text === "Trim") ?? buttons?.find((b) => b.style === "cancel"))?.onPress?.();
  },
}));
vi.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: async (options: Record<string, unknown>) => {
    h.pickerOptions.push(options);
    h.whilePicking?.();
    return h.picked ? { canceled: false, assets: [h.picked] } : { canceled: true, assets: [] };
  },
  launchCameraAsync: async () => ({ canceled: true, assets: [] }),
  requestCameraPermissionsAsync: async () => ({ granted: true }),
}));
// Photos: no fresher length for the long clip than the roll's, and a clip's file when it is given.
vi.mock("expo-media-library", () => ({
  getAssetsAsync: async () => ({ assets: [], endCursor: undefined, hasNextPage: false, totalCount: 0 }),
  getAssetInfoAsync: async () => h.info,
}));
vi.mock("expo-file-system", () => {
  class File {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = parts.map((p) => (typeof p === "string" ? p : (p as { uri: string }).uri)).join("/");
    }
    get exists() {
      return true;
    }
    copy() {}
    delete() {}
  }
  return { File, Directory: File, Paths: { cache: { uri: "file:///caches/" } } };
});
vi.mock("expo-haptics", () => ({ impactAsync: async () => undefined, ImpactFeedbackStyle: { Rigid: "rigid" } }));
vi.mock("@/darkroom/develop", () => ({
  connection: async () => "online",
  developLocal: async () => ({ status: "failed" }),
  discardDeveloped: () => undefined,
}));
vi.mock("@/darkroom/nativeLibrary", () => ({
  libraryModule: () => null,
  developImage: async () => ({ status: "failed" }),
  cancelDevelop: () => undefined,
  onDevelopProgress: () => () => undefined,
}));
vi.mock("@/media/nativeMedia", () => ({ prepareImage: async (uri: string) => ({ uri, width: 2048, height: 1536 }) }));
vi.mock("@/utils/captureDate", () => ({ captureDateForAsset: async () => null }));
vi.mock("@/filters/bakeVideo", () => ({ inspectVideo: async () => null }));

// react-dom in node, with nothing to draw into but a container it never writes to.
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
const { clearDrawn, drawnOf } = await import("./helpers/rnStandIns");
const { default: Create } = await import("../app/(tabs)/create");

const TAKEN = new Date(2026, 6, 4, 18, 32).getTime();
const LONG: Print = { id: "V-long", uri: "ph://V-long", width: 1080, height: 1920, takenAt: TAKEN, subtypes: [], mediaType: "video", duration: 95 };
const SHORT: Print = { id: "V-short", uri: "ph://V-short", width: 1080, height: 1920, takenAt: TAKEN, subtypes: [], mediaType: "video", duration: 12 };
const TRIMMED = { uri: "file:///caches/ImagePicker/TRIMMED.mov", type: "video", width: 1080, height: 1920, duration: 59_800 };

/** What the roll's hook would hold: this clip alone, selected. */
function rollOf(print: Print) {
  return {
    phase: "ready",
    access: "full",
    prints: [print],
    selected: print,
    end: "done",
    loadingMore: false,
    asking: false,
    release: "none",
    heroReleased: false,
    selection: () => ({ id: print.id, at: 0 }),
    select: () => undefined,
    selectNewest: () => undefined,
    ask: () => undefined,
    shareMore: () => undefined,
    openSettings: () => undefined,
    retry: () => undefined,
    loadMore: () => undefined,
    refresh: () => undefined,
  };
}

/** The app goes to the background, and comes back, as iOS says so. */
function awayAndBack() {
  for (const listener of [...h.appState]) listener("background");
  for (const listener of [...h.appState]) listener("active");
}

const settle = () => act(async () => new Promise<void>((r) => setTimeout(r, 5)));

/** The page, drawn with this clip selected, and POST tapped. */
async function postClip(print: Print) {
  h.roll = rollOf(print);
  clearDrawn();
  const root = createRoot(container());
  await act(async () => root.render(React.createElement(Create)));
  const post = drawnOf("Pressable").filter((d) => d.props.testID === "post-post").at(-1);
  expect(post).toBeTruthy();
  await act(async () => (post!.props.onPress as () => void)());
  await settle();
  await settle();
  return () => act(async () => root.unmount());
}

beforeEach(() => {
  h.pushed.length = 0;
  h.appState.clear();
  h.alerts.length = 0;
  h.pickerOptions.length = 0;
  h.picked = TRIMMED;
  h.info = null;
  h.whileAlert = null;
  h.whilePicking = null;
});

describe("TRIM from a clip of the roll, with the app sent to the background on the way", () => {
  it("opens the trimmer, and the trimmed clip goes to the editor, though the member left while \"Too long\" was up", async () => {
    h.whileAlert = awayAndBack;
    const unmount = await postClip(LONG);
    expect(h.alerts).toEqual(["Too long"]);
    expect(h.pickerOptions).toEqual([expect.objectContaining({ mediaTypes: ["videos"], allowsEditing: true, videoMaxDuration: 60 })]);
    expect(h.pushed).toHaveLength(1);
    expect(h.pushed[0]).toMatchObject({ pathname: "/compose", params: { uri: TRIMMED.uri, mediaType: "video", duration: "60" } });
    await unmount();
  });

  it("hands the trimmed clip to the editor though the member left while the trimmer was open", async () => {
    h.whilePicking = awayAndBack;
    const unmount = await postClip(LONG);
    expect(h.pickerOptions).toHaveLength(1);
    expect(h.pushed).toHaveLength(1);
    expect(h.pushed[0]).toMatchObject({ pathname: "/compose", params: { uri: TRIMMED.uri, mediaType: "video" } });
    await unmount();
  });

  it("still stops a clip of the roll itself opening when the app goes to the background", async () => {
    let give: (v: unknown) => void = () => undefined;
    h.info = new Promise((resolve) => (give = resolve));
    const unmount = await postClip(SHORT);
    awayAndBack();
    give({ localUri: "file:///var/mobile/Media/DCIM/100APPLE/IMG_0042.MOV" });
    await settle();
    await settle();
    expect(h.alerts).toEqual([]);
    expect(h.pushed).toEqual([]);
    await unmount();
  });
});
