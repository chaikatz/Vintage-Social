import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { code, root } from "./helpers/screenSource";

/**
 * Reception's camera: it reads the QR code on a member's Wallet card and
 * hands the text to the screen, once per card held up.
 *
 * It reads QR codes only, from the back camera, only while the screen says
 * so (not while a result is up or a check is on its way), and never
 * records: no video mode, no microphone. It asks for the camera from a
 * tap, says plainly when the camera is off, and off the iPhone it is
 * words alone: a host finds the member by name.
 *
 * Drawn with react-dom in node, over a react-native, an expo-camera and a
 * Button made up here, which note what they were given.
 */

const h = vi.hoisted(() => ({
  os: "ios",
  permission: null as null | { granted: boolean; canAskAgain: boolean },
  hookCalls: 0,
  requested: 0,
  settings: 0,
  texts: [] as string[],
  buttons: [] as Record<string, unknown>[],
  camera: null as null | Record<string, unknown>,
  boxes: [] as unknown[],
  focused: true,
}));

vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return h.os;
    },
    select: (o: Record<string, unknown>) => o[h.os] ?? o.default,
  },
  DynamicColorIOS: (o: { light: string }) => o.light,
  StyleSheet: { create: <T,>(s: T) => s, absoluteFill: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } },
  Linking: {
    openSettings: () => {
      h.settings++;
      return Promise.resolve();
    },
  },
  View: ({ children, style }: { children?: React.ReactNode; style?: unknown }) => {
    h.boxes.push(style);
    return children ?? null;
  },
  Text: ({ children }: { children?: React.ReactNode }) => {
    h.texts.push(String(children));
    return null;
  },
}));

vi.mock("expo-camera", () => ({
  useCameraPermissions: () => {
    h.hookCalls++;
    return [
      h.permission,
      () => {
        h.requested++;
        return Promise.resolve({ granted: true, canAskAgain: true });
      },
      () => Promise.resolve(h.permission),
    ];
  },
  CameraView: (props: Record<string, unknown>) => {
    h.camera = props;
    return null;
  },
}));

// Reception on top, or another screen over it (the Stack keeps Reception mounted underneath).
vi.mock("@react-navigation/native", () => ({
  useIsFocused: () => h.focused,
}));

vi.mock("@/components/Button", () => ({
  Button: (props: Record<string, unknown>) => {
    h.buttons.push(props);
    return null;
  },
}));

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
const { CardScanner } = await import("@/components/keys/CardScanner");
const { SCAN_REPEAT_MS, isRepeat } = await import("@/components/keys/scanRepeat");

const NOT_HERE = "Cards are read on the iPhone. Find the member by name.";
const ASK = "Reception reads a member’s card with the camera.";
const OFF = "The camera is off for VINTAGE. Turn it on in Settings, or find the member by name.";

async function draw(active: boolean) {
  const codes: string[] = [];
  const props = { active, onCode: (text: string) => codes.push(text) };
  const root = createRoot(container());
  await act(async () => {
    root.render(React.createElement(CardScanner, props));
  });
  return {
    codes,
    redraw: (nextActive: boolean) =>
      act(async () => {
        root.render(React.createElement(CardScanner, { ...props, active: nextActive }));
      }),
    unmount: () => act(async () => root.unmount()),
  };
}

/** The camera reading a code, as expo-camera calls back. */
const read = (data: string) =>
  act(async () => {
    (h.camera?.onBarcodeScanned as (r: { type: string; data: string; cornerPoints: unknown[] }) => void)({ type: "qr", data, cornerPoints: [] });
  });

const CODE = "VK1" + "A".repeat(64);

beforeEach(() => {
  h.os = "ios";
  h.permission = null;
  h.hookCalls = 0;
  h.requested = 0;
  h.settings = 0;
  h.texts = [];
  h.buttons = [];
  h.camera = null;
  h.boxes = [];
  h.focused = true;
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("the same card held in the frame", () => {
  it("is passed on once, and again only after SCAN_REPEAT_MS", () => {
    expect(SCAN_REPEAT_MS).toBe(2500);
    const last = { text: CODE, at: 10_000 };
    expect(isRepeat(null, CODE, 10_000)).toBe(false);
    expect(isRepeat(last, CODE, 10_000)).toBe(true);
    expect(isRepeat(last, CODE, 12_499)).toBe(true);
    expect(isRepeat(last, CODE, 12_500)).toBe(false);
    expect(isRepeat(last, CODE, 20_000)).toBe(false);
  });

  it("never holds back a different card, nor anything after the clock went back", () => {
    const last = { text: CODE, at: 10_000 };
    expect(isRepeat(last, "VK1" + "B".repeat(64), 10_001)).toBe(false);
    expect(isRepeat(last, CODE, 9_000)).toBe(false);
  });
});

describe("off the iPhone", () => {
  it("is words alone: no camera, and nothing asked of it", async () => {
    for (const os of ["web", "android"]) {
      h.os = os;
      h.texts = [];
      const { unmount } = await draw(true);
      expect(h.texts).toEqual([NOT_HERE]);
      expect(h.hookCalls).toBe(0);
      expect(h.camera).toBeNull();
      expect(h.buttons).toEqual([]);
      await unmount();
    }
  });
});

describe("on the iPhone", () => {
  it("holds the camera's place, saying nothing, while iOS is asked what it allows", async () => {
    const { unmount } = await draw(true);
    expect(h.hookCalls).toBeGreaterThan(0);
    expect(h.texts).toEqual([]);
    expect(h.buttons).toEqual([]);
    expect(h.camera).toBeNull();
    expect(h.boxes.at(-1)).toEqual([expect.objectContaining({ height: 240 }), undefined]);
    await unmount();
  });

  it("asks for the camera only from a tap on Allow the camera", async () => {
    h.permission = { granted: false, canAskAgain: true };
    const { unmount } = await draw(true);
    expect(h.texts).toEqual([ASK]);
    expect(h.requested).toBe(0);
    expect(h.buttons).toHaveLength(1);
    expect(h.buttons[0]).toMatchObject({ title: "Allow the camera", variant: "secondary", small: true });
    await act(async () => (h.buttons[0].onPress as () => void)());
    expect(h.requested).toBe(1);
    expect(h.camera).toBeNull();
    await unmount();
  });

  it("says plainly when the camera is off, and opens Settings from a tap", async () => {
    h.permission = { granted: false, canAskAgain: false };
    const { unmount } = await draw(true);
    expect(h.texts).toEqual([OFF]);
    expect(h.buttons).toHaveLength(1);
    expect(h.buttons[0]).toMatchObject({ title: "Open Settings", variant: "secondary", small: true });
    expect(h.settings).toBe(0);
    await act(async () => (h.buttons[0].onPress as () => void)());
    expect(h.settings).toBe(1);
    expect(h.requested).toBe(0);
    await unmount();
  });

  it("shows the back camera, reading QR codes alone, and never records", async () => {
    h.permission = { granted: true, canAskAgain: true };
    const { unmount } = await draw(true);
    expect(h.texts).toEqual([]);
    expect(h.camera).toMatchObject({ facing: "back", active: true, barcodeScannerSettings: { barcodeTypes: ["qr"] } });
    expect(typeof h.camera?.onBarcodeScanned).toBe("function");
    expect(h.camera).not.toHaveProperty("mode");
    expect(h.camera).not.toHaveProperty("mute");
    await unmount();
  });

  it("passes each card on once, the same card again only after SCAN_REPEAT_MS, a new card at once", async () => {
    h.permission = { granted: true, canAskAgain: true };
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const { codes, unmount } = await draw(true);
    await read(CODE);
    await read(CODE);
    now += SCAN_REPEAT_MS - 1;
    await read(CODE);
    expect(codes).toEqual([CODE]);
    const other = "VK1" + "C".repeat(64);
    await read(other);
    expect(codes).toEqual([CODE, other]);
    now += SCAN_REPEAT_MS;
    await read(CODE);
    expect(codes).toEqual([CODE, other, CODE]);
    await read("");
    expect(codes).toEqual([CODE, other, CODE]);
    await unmount();
  });

  it("reads nothing while it is not active", async () => {
    h.permission = { granted: true, canAskAgain: true };
    const { codes, redraw, unmount } = await draw(false);
    expect(h.camera).toBeTruthy();
    expect(h.camera?.onBarcodeScanned).toBeUndefined();
    await redraw(true);
    expect(typeof h.camera?.onBarcodeScanned).toBe("function");
    await read(CODE);
    await redraw(false);
    expect(h.camera?.onBarcodeScanned).toBeUndefined();
    expect(codes).toEqual([CODE]);
    await unmount();
  });

  it("stops the camera and reads nothing while another screen covers Reception, and starts again on its return", async () => {
    h.permission = { granted: true, canAskAgain: true };
    const { codes, redraw, unmount } = await draw(true);
    expect(h.camera?.active).toBe(true);
    h.focused = false;
    await redraw(true);
    expect(h.camera?.active).toBe(false);
    expect(h.camera?.onBarcodeScanned).toBeUndefined();
    expect(codes).toEqual([]);
    h.focused = true;
    await redraw(true);
    expect(h.camera?.active).toBe(true);
    await read(CODE);
    expect(codes).toEqual([CODE]);
    await unmount();
  });
});

describe("the scanner's source", () => {
  const src = code("src/components/keys/CardScanner.tsx");
  const raw = readFileSync(path.join(root, "src/components/keys/CardScanner.tsx"), "utf8");

  it("reads QR codes from the back camera, only while active, and drops repeats", () => {
    expect(src).toMatch(/barcodeTypes: \["qr"\]/);
    expect(src).toMatch(/onBarcodeScanned=\{active && focused \? handle : undefined\}/);
    // Covered by another screen: the camera's session stops (expo-camera's own active), and nothing is read.
    expect(src).toContain('import { useIsFocused } from "@react-navigation/native";');
    expect(src).toMatch(/const focused = useIsFocused\(\);/);
    expect(src).toMatch(/active=\{focused\}/);
    expect(src).toMatch(/facing="back"/);
    expect(src).toMatch(/if \(isRepeat\(lastScan\.current, text, now\)\) return;/);
    expect(src).toMatch(/useRef<LastScan \| null>\(null\)/);
  });

  it("never records: no video mode, no microphone", () => {
    expect(src).not.toMatch(/mode="video"|mode=\{/);
    expect(src).not.toMatch(/useMicrophonePermissions|requestMicrophonePermissionsAsync/);
    expect(src).not.toMatch(/record/i);
  });

  it("says the four sentences exactly, in the app's type, with the app's buttons", () => {
    for (const sentence of [NOT_HERE, ASK, OFF]) expect(raw).toContain(`"${sentence}"`);
    expect(src).toMatch(/title="Allow the camera"/);
    expect(src).toMatch(/title="Open Settings"/);
    expect(src).toMatch(/Linking\.openSettings\(\)/);
    expect(src.match(/variant="secondary"/g)).toHaveLength(2);
    expect(src).toMatch(/text: \{ \.\.\.type\.body/);
    expect(src).toMatch(/box: \{ height: 240, borderRadius: radii\.md, overflow: "hidden" \}/);
    expect(src).toMatch(/camera: \{ backgroundColor: colors\.camera \}/);
  });
});

describe("the camera in the build", () => {
  const app = JSON.parse(readFileSync(path.join(root, "app.json"), "utf8")).expo;
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  const lock = JSON.parse(readFileSync(path.join(root, "package-lock.json"), "utf8"));

  it("asks in one sentence, the expo-camera plugin's, and adds no microphone on Android", () => {
    const entry = (app.plugins as unknown[]).find((p) => Array.isArray(p) && p[0] === "expo-camera") as [string, Record<string, unknown>];
    expect(entry).toEqual([
      "expo-camera",
      {
        cameraPermission:
          "VINTAGE needs camera access so you can take photographs to share and, if you host an evening, scan a member’s card at Reception.",
        recordAudioAndroid: false,
      },
    ]);
    expect(app.ios.infoPlist).not.toHaveProperty("NSCameraUsageDescription");
    expect((app.plugins as unknown[]).filter((p) => p === "expo-camera" || (Array.isArray(p) && p[0] === "expo-camera"))).toHaveLength(1);
  });

  it("is the expo-camera SDK 54 bundles, and node-forge stays at the version the pass signer is tested with", () => {
    const bundled = JSON.parse(readFileSync(path.join(root, "node_modules/expo/bundledNativeModules.json"), "utf8"));
    expect(pkg.dependencies["expo-camera"]).toBe(bundled["expo-camera"]);
    expect(pkg.dependencies["expo-camera"]).toBe("~17.0.10");
    expect(pkg.devDependencies["node-forge"]).toBe("1.4.0");
    expect(lock.packages[""].dependencies["expo-camera"]).toBe("~17.0.10");
    expect(lock.packages[""].devDependencies["node-forge"]).toBe("1.4.0");
    expect(lock.packages["node_modules/expo-camera"].version).toMatch(/^17\.0\.[1-9]\d+$/);
    expect(lock.packages["node_modules/node-forge"].version).toBe("1.4.0");
  });
});
