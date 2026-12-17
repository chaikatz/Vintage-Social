import { execFileSync } from "node:child_process";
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

const { rn, clearDrawn, drawnOf } = await import("./helpers/rnStandIns");
const { KEY3D_HTML } = await import("@/components/keys/key3dHtml.generated");
const { Key3D, KEY3D_ASPECT } = await import("@/components/keys/Key3D");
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
    expect(drawnOf("Animated.View")[0].props).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" });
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
    expect(stage).toMatch(/\{showStill \? \(\n\s+<Image source=\{STILL\}/);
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
