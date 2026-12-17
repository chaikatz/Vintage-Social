import { execFileSync } from "node:child_process";
import { inflateSync } from "node:zlib";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { code, root } from "./helpers/screenSource";

/**
 * The member's gold key in 3D (build 78): the page the key screen's web
 * view shows (assets/key3d/key.html, bundled with three.js r128 as
 * KEY3D_HTML by scripts/key3d-html.mjs), and the component that shows it
 * (src/components/keys/Key3D.tsx), drawn over React Native stand-ins with
 * the web view as a stand-in too, so its props are read back as the app
 * hands them over. The scene itself needs WebGL and is looked at in a
 * browser, not here.
 */

vi.mock("react-native", async () => (await import("./helpers/rnStandIns")).rn);
vi.mock("expo-image", async () => ({ Image: (await import("./helpers/rnStandIns")).standIn("Image") }));
vi.mock("react-native-webview", async () => ({ WebView: (await import("./helpers/rnStandIns")).standIn("WebView") }));

// The component requires its still as the app's bundler does; here Node's own require loads it, so a picture is
// read as its file's name rather than as code.
type Loader = (module: { exports: unknown }, file: string) => void;
const loaders = (createRequire(import.meta.url)("node:module") as { _extensions: Record<string, Loader> })._extensions;
loaders[".png"] = (module, file) => {
  module.exports = { testUri: path.basename(file) };
};

const { rn, clearDrawn, drawn, drawnOf } = await import("./helpers/rnStandIns");
const { KEY3D_HTML } = await import("@/components/keys/key3dHtml.generated");
const { Key3D, KEY3D_ASPECT, KEY_IN_FRAME, KEY_IN_STILL, stillFrame } = await import("@/components/keys/Key3D");
const server = "react-dom/server";
const { renderToStaticMarkup } = (await import(/* @vite-ignore */ server)) as { renderToStaticMarkup: (element: unknown) => string };

const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const PAGE = read("assets/key3d/key.html");
const THREE = read("vendor/three/three.min.js");

interface Cut {
  no: number;
  digits: string;
  steps: number[];
  depths: number[];
  ring: string;
}

/** The page's own reading of the key's number, run as the page runs it, with what the app set on window. */
const CUT_SCRIPT = /<script id="key-cut">([\s\S]*?)<\/script>/.exec(KEY3D_HTML)?.[1] ?? "";
function cutFor(window: Record<string, unknown>): Cut {
  vm.runInNewContext(CUT_SCRIPT, { window });
  return JSON.parse(JSON.stringify(window.keyCut)) as Cut;
}
const cutOf = (keyNo?: unknown) => cutFor(keyNo === undefined ? {} : { KEY_NO: keyNo });

/** The bounds of a PNG's ink (alpha over 40 of 255), as fractions of the picture: an 8-bit RGBA PNG, not interlaced. */
function inkOf(png: Buffer) {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  expect([png[24], png[25], png[28]]).toEqual([8, 6, 0]);
  const parts: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    if (png.toString("ascii", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * 4;
  const rows: Buffer[] = [];
  let left = width, right = -1, top = height, bottom = -1;
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    const up = rows[y - 1];
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? line[i - 4] : 0;
      const b = up ? up[i] : 0;
      const c = up && i >= 4 ? up[i - 4] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const add = [0, a, b, (a + b) >> 1, paeth][filter];
      line[i] = (line[i] + add) & 0xff;
    }
    rows.push(line);
    for (let x = 0; x < width; x++) {
      if (line[x * 4 + 3] > 40) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  return { width, height, left: left / width, right: (right + 1) / width, top: top / height, bottom: (bottom + 1) / height };
}

describe("the key's page is up to date and self-contained", () => {
  it("is exactly what scripts/key3d-html.mjs makes from the page and the vendored three.js (--check)", () => {
    expect(() => execFileSync(process.execPath, ["scripts/key3d-html.mjs", "--check"], { cwd: root, stdio: "pipe" })).not.toThrow();
    expect(KEY3D_HTML).toContain(THREE.trim());
    expect(KEY3D_HTML).not.toContain('data-inline="vendor/three/three.min.js"');
  });

  it("--check fails on a stale copy, and the script then writes the committed one", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "key3d-"));
    try {
      for (const file of ["scripts/key3d-html.mjs", "assets/key3d/key.html", "vendor/three/three.min.js"]) {
        mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
        copyFileSync(path.join(root, file), path.join(dir, file));
      }
      const out = path.join(dir, "src/components/keys/key3dHtml.generated.ts");
      mkdirSync(path.dirname(out), { recursive: true });
      writeFileSync(out, 'export const KEY3D_HTML: string = "";\n');
      const run = (...args: string[]) => execFileSync(process.execPath, ["scripts/key3d-html.mjs", ...args], { cwd: dir, stdio: "pipe" });
      expect(() => run("--check")).toThrow();
      run();
      expect(() => run("--check")).not.toThrow();
      expect(readFileSync(out, "utf8")).toBe(read("src/components/keys/key3dHtml.generated.ts"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fetches nothing: no script, style sheet, font or picture by URL, and a policy that forbids it", () => {
    expect(KEY3D_HTML.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(KEY3D_HTML).not.toMatch(/<(script|link|img|iframe|source|video|audio)\b[^>]*\s(src|href)\s*=/i);
    // No style sheet imported and no picture or font named in the page's style (three.js's own toDataURL is not one).
    expect(PAGE).not.toMatch(/@import|@font-face|\burl\(/i);
    expect(KEY3D_HTML).not.toMatch(/googleapis|gstatic|cdnjs|unpkg|jsdelivr|Gelasio/);
    expect(KEY3D_HTML).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">`,
    );
    // The one URL in it is XHTML's namespace, a name three.js gives document.createElementNS: never fetched.
    const urls = new Set(KEY3D_HTML.match(/https?:\/\/[^\s"'`)<>]+/g) ?? []);
    expect([...urls]).toEqual(["http://www.w3.org/1999/xhtml"]);
  });

  it("asks for nothing at run time: the page's own code makes no request and uses none of three.js's loaders", () => {
    const own = PAGE.replace(/<!--[\s\S]*?-->/g, "");
    expect(own).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|import\s*\(|\bLoader\b|location\b|window\.open|\.href\b/);
  });

  it("carries three.js r128 with its MIT licence, and the licence text beside the vendored file", () => {
    expect(THREE).toMatch(/const e="128"/);
    expect(KEY3D_HTML).toContain("@license");
    expect(KEY3D_HTML).toContain("Copyright 2010-2021 Three.js Authors");
    expect(KEY3D_HTML).toContain("SPDX-License-Identifier: MIT");
    const licence = read("vendor/three/LICENSE");
    expect(licence).toMatch(/^The MIT License/);
    expect(licence).toContain("Copyright © 2010-2021 three.js authors");
  });

  it("is one line of ASCII in the bundle, and a reasonable weight for it to carry", () => {
    const literal = read("src/components/keys/key3dHtml.generated.ts").split("\n").find((l) => l.startsWith("export const KEY3D_HTML"));
    expect(literal).toMatch(/^[\x20-\x7e]+$/);
    expect(KEY3D_HTML.length).toBeLessThan(700_000);
  });
});

describe("the key is cut from the member's number", () => {
  it("reads the number the app sets on window.KEY_NO, any whole number from 1", () => {
    expect(cutOf(14)).toMatchObject({ no: 14, digits: "014" });
    expect(cutOf(1)).toMatchObject({ no: 1, digits: "001" });
    expect(cutOf(100)).toMatchObject({ no: 100, digits: "100" });
    expect(cutOf(250)).toMatchObject({ no: 250, digits: "250" });
    expect(cutOf(1234)).toMatchObject({ no: 1234, digits: "1234" });
  });

  it("is Nº 001 when the app sets nothing, or anything but a whole number from 1", () => {
    for (const odd of [undefined, 0, -3, 2.5, Number.NaN, Number.POSITIVE_INFINITY, "14", null, 2 ** 60, true]) {
      expect(cutOf(odd)).toMatchObject({ no: 1, digits: "001" });
    }
  });

  it("cuts the bit's three slots from (Nº × 37) mod 125, in base five, least figure first, as the design does", () => {
    for (let n = 1; n <= 2000; n++) {
      let code = (n * 37) % 125;
      const steps = [0, 1, 2].map(() => {
        const d = code % 5;
        code = (code - d) / 5;
        return d;
      });
      const cut = cutOf(n);
      expect(cut.steps).toEqual(steps);
      cut.depths.forEach((depth, i) => expect(depth).toBeCloseTo(0.04 + steps[i] * 0.05, 12));
    }
    expect(cutOf(1).steps).toEqual([2, 2, 1]);
    expect(cutOf(14).steps).toEqual([3, 3, 0]);
    // The page cuts the bit from these depths, slot by slot.
    expect(PAGE).toMatch(/cut\.depths\.forEach\(function \(d, j\) \{\n\s+var yc = TOP - LEN \* \(j \+ 1\) \/ 4;/);
  });

  it("cuts every key from 1 to 125 differently, the first hundred among them", () => {
    const cuts = new Set(Array.from({ length: 125 }, (_, i) => cutOf(i + 1).steps.join("")));
    expect(cuts.size).toBe(125);
  });

  it("engraves the Nº on the caseback, and round the back of the bow the first hundred's line only on theirs", () => {
    expect(cutOf(1).ring).toBe("ONE OF THE FIRST HUNDRED");
    expect(cutOf(100).ring).toBe("ONE OF THE FIRST HUNDRED");
    expect(cutOf(101).ring).toBe("VINTAGE · MEMBERS ONLY");
    expect(cutOf(250).ring).toBe("VINTAGE · MEMBERS ONLY");
    expect(PAGE).toContain("arcText(g, cut.ring, RMID, true, 34, 8);");
    expect(PAGE).toContain("arcText(g, 'MMXXVI', RMID, false, 34, 11);");
    expect(PAGE).toContain("g.fillText('N\\u00ba', 512, 400);");
    expect(PAGE).toContain("g.fillText(cut.digits, 512, 590);");
  });
});

describe("the key's page", () => {
  it("is transparent, so the app's own page shows round the key, with no words, no picture and no web font", () => {
    expect(PAGE).toContain("html,body{height:100%;margin:0;padding:0;background:transparent;overflow:hidden}");
    expect(PAGE).toContain("new THREE.WebGLRenderer({ antialias: true, alpha: true })");
    expect(PAGE).toContain("renderer.setClearColor(0x000000, 0);");
    expect(PAGE).not.toMatch(/class="words"|<img|data:image/);
    expect(PAGE).toContain(`var SERIF = "Georgia, 'Times New Roman', serif";`);
  });

  it("tells the app when the key is drawn, and when WebGL is not there or is lost", () => {
    expect(PAGE).toMatch(/if \(window\.ReactNativeWebView\) window\.ReactNativeWebView\.postMessage\(msg\);/);
    expect(PAGE).toMatch(/renderer\.render\(scene, camera\);\n\s+tell\('ready'\);/);
    expect(PAGE.match(/tell\('nogl'\)/g)?.length).toBe(3);
    expect(PAGE).toContain("addEventListener('webglcontextlost'");
  });

  it("turns under a finger with inertia, slowly by itself, and keeps still with Reduce Motion", () => {
    expect(PAGE).toContain("#stage{position:fixed;inset:0;touch-action:none}");
    for (const event of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) expect(PAGE).toContain(`host.addEventListener('${event}'`);
    expect(PAGE).toContain("spin *= 0.95;");
    expect(PAGE).toContain("angle += reduce.matches ? spin : 0.005 + spin;");
    expect(PAGE).toContain("window.matchMedia('(prefers-reduced-motion: reduce)')");
    expect(PAGE).toContain("if (document.hidden || (reduce.matches && !dragging && Math.abs(spin) < 0.0005)) {");
  });

  it("draws at no more than twice the screen's scale, and cannot be zoomed", () => {
    expect(PAGE).toContain("renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));");
    expect(PAGE).toContain("maximum-scale=1, user-scalable=no");
  });

  it("draws the soft shadow on paper and none when the app says the page is black", () => {
    expect(PAGE).toContain("if (window.KEY_SHADOW !== false) {");
  });
});

describe("Key3D, the key in the app", () => {
  beforeEach(() => clearDrawn());
  afterEach(() => {
    rn.useColorScheme = () => "light";
  });

  const draw = (keyNo: number) => {
    clearDrawn();
    renderToStaticMarkup(React.createElement(Key3D, { keyNo }));
    return { web: drawnOf("WebView")[0], still: drawnOf("Image")[0], box: drawnOf("View")[0] };
  };

  it("shows the page in a web view that can go nowhere else", () => {
    const { web } = draw(14);
    expect(web.props.source).toEqual({ html: KEY3D_HTML });
    expect(web.props.originWhitelist).toEqual(["about:blank"]);
    const stays = web.props.onShouldStartLoadWithRequest as (r: { url: string }) => boolean;
    expect(stays({ url: "about:blank" })).toBe(true);
    for (const url of ["https://example.com/", "http://localhost/", "file:///etc/hosts", "about:srcdoc", "tel:123", "data:text/html,x"]) {
      expect(stays({ url })).toBe(false);
    }
    expect(web.props).toMatchObject({
      javaScriptCanOpenWindowsAutomatically: false,
      setSupportMultipleWindows: false,
      allowsLinkPreview: false,
      allowFileAccess: false,
      dataDetectorTypes: "none",
    });
  });

  it("is transparent, does not scroll, bounce or zoom", () => {
    const { web } = draw(14);
    expect(web.style.backgroundColor).toBe("transparent");
    expect(web.props).toMatchObject({
      scrollEnabled: false,
      bounces: false,
      overScrollMode: "never",
      scalesPageToFit: false,
      setBuiltInZoomControls: false,
      setDisplayZoomControls: false,
    });
  });

  it("sets the member's number before the page loads, and the page reads it", () => {
    const { web } = draw(14);
    const injected = web.props.injectedJavaScriptBeforeContentLoaded as string;
    expect(injected).toBe("window.KEY_NO = 14; window.KEY_SHADOW = true; true;");
    const window: Record<string, unknown> = {};
    vm.runInNewContext(injected, { window });
    expect(cutFor(window)).toMatchObject({ no: 14, digits: "014" });
    expect(draw(250).web.props.injectedJavaScriptBeforeContentLoaded).toBe("window.KEY_NO = 250; window.KEY_SHADOW = true; true;");
  });

  it("leaves the shadow out on the black page", () => {
    rn.useColorScheme = () => "dark";
    expect(draw(14).web.props.injectedJavaScriptBeforeContentLoaded).toBe("window.KEY_NO = 14; window.KEY_SHADOW = false; true;");
  });

  it("is one picture to VoiceOver, named with the key's number", () => {
    const { box } = draw(14);
    expect(box.props).toMatchObject({ accessible: true, accessibilityRole: "image", accessibilityLabel: "Your key, number 14" });
    // The still and the page inside it are both hidden: one picture, said once.
    const layers = drawnOf("Animated.View");
    expect(layers).toHaveLength(2);
    for (const layer of layers) {
      expect(layer.props).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" });
    }
  });

  it("holds the still in the key's place while the page draws, under the web view, so the key is never an empty space (build 79)", () => {
    const { web, still } = draw(14);
    expect(web).toBeDefined();
    expect(still).toBeDefined();
    expect(still.props.source).toEqual({ testUri: "key.png" });
    expect(still.props.contentFit).toBe("contain");
    // Set where the turning key will stand, not across the whole box.
    const frame = stillFrame();
    const pct = (f: number) => `${Math.round(f * 10000) / 100}%`;
    expect(still.style).toEqual({ position: "absolute", left: pct(frame.left), top: pct(frame.top), width: pct(frame.width), height: pct(frame.height) });
    // Drawn first, so the page lies over it; it takes no touch, so a finger on the key reaches the page.
    const order = drawn.map((d) => d.type);
    expect(order.indexOf("Image")).toBeLessThan(order.indexOf("WebView"));
    const [stillLayer, webLayer] = drawnOf("Animated.View");
    expect(stillLayer.props.pointerEvents).toBe("none");
    expect(webLayer.props.pointerEvents).toBeUndefined();
    // Both fill the key's box, each under an opacity that moves, the page's from nothing as it reports the key drawn.
    expect(stillLayer.style).toMatchObject({ position: "absolute", top: 0, bottom: 0 });
    expect(webLayer.style).toMatchObject({ position: "absolute", top: 0, bottom: 0 });
    expect(typeof stillLayer.style.opacity).toBe("object");
    expect(typeof webLayer.style.opacity).toBe("object");
  });

  it("fades the turning key in over the still, which stays whole under it and goes once the key is fully there; a new page brings it back", () => {
    const stage = code("src/components/keys/Key3D.tsx");
    // Whole while the key comes up (no dimming midway, as two halves over each other would), gone once it is up.
    expect(stage).toContain("const opacity = useRef(new Animated.Value(0)).current;");
    expect(stage).toContain("const stillOpacity = useMemo(() => opacity.interpolate({ inputRange: [0, 0.99, 1], outputRange: [1, 1, 0] }), [opacity]);");
    expect(stage).toContain("style={[StyleSheet.absoluteFill, { opacity: onlyStill ? 1 : stillOpacity }]}");
    expect(stage).toContain("style={[StyleSheet.absoluteFill, { opacity }]}");
    // Up only once the page says "ready"; a new number or appearance sets it back to nothing, so the still shows again.
    expect(stage).toMatch(/if \(!ready\) \{\s*opacity\.setValue\(0\);\s*return;\s*\}\s*Animated\.timing\(opacity, \{ toValue: 1, duration: 400, useNativeDriver: true \}\)\.start\(\);/);
    // One still, in one place, whichever way the page goes: no second picture to blink in when the page fails.
    expect(stage.match(/<Image /g)).toHaveLength(1);
    expect(stage).toMatch(/\{onlyStill \? null : \(\n\s+<Animated\.View/);
  });

  it("lays the still's key exactly on the turning key's first frame, in the still's own shape", () => {
    const f = stillFrame();
    const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-9);
    near(f.left + KEY_IN_STILL.left * f.width, KEY_IN_FRAME.left);
    near(f.left + KEY_IN_STILL.right * f.width, KEY_IN_FRAME.right);
    near(f.top + KEY_IN_STILL.top * f.height, KEY_IN_FRAME.top);
    near(f.top + KEY_IN_STILL.bottom * f.height, KEY_IN_FRAME.bottom);
    // Neither stretched nor squeezed: in the key's box the still keeps its own 1320 by 400 to within a hair.
    expect(Math.abs((f.width * KEY3D_ASPECT) / f.height - 1320 / 400)).toBeLessThan(0.01);
    // Inside the box, and the size the page draws the key: about three quarters of the box's width.
    expect(f.left).toBeGreaterThanOrEqual(0);
    expect(f.top).toBeGreaterThanOrEqual(0);
    expect(f.left + f.width).toBeLessThanOrEqual(1);
    expect(f.top + f.height).toBeLessThanOrEqual(1);
    expect(KEY_IN_FRAME.right - KEY_IN_FRAME.left).toBeCloseTo(0.73, 2);
  });

  it("knows where the key's ink is in the still, read from the picture itself", () => {
    const ink = inkOf(readFileSync(path.join(root, "assets/brand/key.png")));
    expect(ink.width).toBe(1320);
    expect(ink.height).toBe(400);
    for (const side of ["left", "right", "top", "bottom"] as const) expect(Math.abs(ink[side] - KEY_IN_STILL[side]), side).toBeLessThan(0.004);
  });

  it("was measured against the page's framing as it is: re-measure KEY_IN_FRAME if the page frames the key otherwise", () => {
    expect(PAGE).toContain("var FRAME_W = 4.9, FRAME_H = 2.9, DIST = 9;");
    expect(PAGE).toContain("var visible = Math.max(FRAME_H, FRAME_W / camera.aspect);");
    expect(PAGE).toContain("var angle = -0.3, spin = 0,");
    expect(PAGE).toContain("camera.position.set(0, 0.15, 9);");
  });

  it("shows the still alone, fully, where the page cannot draw", () => {
    const { web, still } = draw(0);
    expect(web).toBeUndefined();
    expect(still).toBeDefined();
    const layers = drawnOf("Animated.View");
    expect(layers).toHaveLength(1);
    expect(layers[0].style.opacity).toBe(1);
  });

  it("shows the still, never another member's number, for anything but a whole number from 1", () => {
    for (const odd of [0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY, "14" as unknown as number]) {
      const { web, still, box } = draw(odd);
      expect(web).toBeUndefined();
      expect(still).toBeDefined();
      expect(box.props.accessibilityLabel).toBe("Your key");
    }
  });

  it("settles for the still when the page says there is no WebGL, or the web view fails", () => {
    const stage = code("src/components/keys/Key3D.tsx");
    expect(stage).toMatch(/const STILL = require\("\.\.\/\.\.\/\.\.\/assets\/brand\/key\.png"\);/);
    expect(stage).toContain('if (said === "ready") setReadyFor(page);');
    expect(stage).toContain('else if (said === "nogl") setFailed(true);');
    expect(stage).toContain("onError={() => setFailed(true)}");
    expect(stage).toContain("onContentProcessDidTerminate={() => setFailed(true)}");
    expect(stage).toContain("const t = setTimeout(() => setFailed(true), GIVE_UP_MS);");
    expect(stage).toContain("const onlyStill = page === null || failed;");
    expect(stage).toMatch(/<Image source=\{STILL\} style=\{styles\.still\} contentFit="contain" transition=\{200\} \/>/);
    // A checked whole number is the only thing written into the injected script.
    expect(stage).toContain("return Number.isSafeInteger(keyNo) && keyNo >= 1 ? keyNo : null;");
    expect(stage).toContain("injectedJavaScriptBeforeContentLoaded={`window.KEY_NO = ${n}; window.KEY_SHADOW = ${!onBlack}; true;`}");
  });

  it("fills the width in the design's shape unless the screen says otherwise", () => {
    expect(KEY3D_ASPECT).toBe(1.7);
    expect(draw(14).box.style).toMatchObject({ width: "100%", aspectRatio: KEY3D_ASPECT });
  });

  it("is the still on the web build, which carries no three.js", () => {
    const web = code("src/components/keys/Key3D.web.tsx");
    expect(web).not.toMatch(/key3dHtml|react-native-webview/);
    expect(web).toMatch(/const STILL = require\("\.\.\/\.\.\/\.\.\/assets\/brand\/key\.png"\);/);
    expect(web).toContain("export function Key3D({ keyNo, style }: { keyNo: number; style?: StyleProp<ViewStyle> })");
    expect(web).toContain("export const KEY3D_ASPECT = 1.7;");
    expect(web).toContain("accessibilityLabel={n === null ? \"Your key\" : `Your key, number ${n}`}");
  });
});
