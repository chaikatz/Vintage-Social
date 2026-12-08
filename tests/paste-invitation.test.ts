import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { code, root } from "./helpers/screenSource";

/**
 * Paste on the invitation card: the link copied in Safari before the app
 * was installed, put into the Invitation field with one tap.
 *
 * On the iPhone only. The same app runs on the website (the Expo web
 * export), where the clipboard calls read the clipboard itself and ask the
 * browser's permission (navigator.clipboard.read): there it is nothing and
 * calls nothing. On iOS, before the tap, the card asks only whether there
 * is text at all (UIPasteboard.hasStrings), which reads nothing and asks
 * nothing; the text is read in the tap, by the system's Paste control from
 * iOS 16, or by a printed Paste on iOS 15.
 *
 * Drawn with react-dom in node, over a react-native and an expo-clipboard
 * made up here, which note every call.
 */

const h = vi.hoisted(() => ({
  os: "web",
  hasText: true,
  pasteButton: true,
  pasteboard: "",
  calls: [] as string[],
  listeners: new Set<(state: string) => void>(),
  paste: null as null | Record<string, unknown>,
  word: null as null | Record<string, unknown>,
}));

vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return h.os;
    },
    select: (o: Record<string, unknown>) => o[h.os] ?? o.default,
  },
  DynamicColorIOS: (o: { light: string }) => o.light,
  StyleSheet: { create: <T,>(s: T) => s },
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      h.listeners.add(listener);
      return { remove: () => h.listeners.delete(listener) };
    },
  },
  View: ({ children }: { children?: React.ReactNode }) => children ?? null,
  Text: () => null,
  Pressable: (props: Record<string, unknown>) => {
    h.word = props;
    return null;
  },
}));

vi.mock("expo-clipboard", () => ({
  hasStringAsync: () => {
    h.calls.push("hasStringAsync");
    return Promise.resolve(h.hasText);
  },
  getStringAsync: () => {
    h.calls.push("getStringAsync");
    return Promise.resolve(h.pasteboard);
  },
  get isPasteButtonAvailable() {
    return h.pasteButton;
  },
  ClipboardPasteButton: (props: Record<string, unknown>) => {
    h.paste = props;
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
const { NOT_AN_INVITATION, PasteInvitation, pastedCode } = await import("@/components/gate/PasteInvitation");

type Said = { codes: string[]; refused: string[] };

async function draw(empty: boolean) {
  const said: Said = { codes: [], refused: [] };
  const props = { empty, onCode: (c: string) => said.codes.push(c), onRefused: (w: string) => said.refused.push(w) };
  const root = createRoot(container());
  await act(async () => {
    root.render(React.createElement(PasteInvitation, props));
  });
  return {
    said,
    redraw: (nextEmpty: boolean) =>
      act(async () => {
        root.render(React.createElement(PasteInvitation, { ...props, empty: nextEmpty }));
      }),
    unmount: () => act(async () => root.unmount()),
  };
}

beforeEach(() => {
  h.os = "web";
  h.hasText = true;
  h.pasteButton = true;
  h.pasteboard = "";
  h.calls = [];
  h.listeners.clear();
  h.paste = null;
  h.word = null;
});
afterEach(() => {
  h.listeners.clear();
});

describe("what is pasted", () => {
  it("is read as the field reads what is typed: the link, the app's scheme, or the ending alone", () => {
    expect(pastedCode("https://vintagesocial.app/i/june-nakamura")).toBe("june-nakamura");
    expect(pastedCode("  https://vintagesocial.app/i/June-Nakamura/  ")).toBe("june-nakamura");
    expect(pastedCode("vintage://invite/chai-katz")).toBe("chai-katz");
    expect(pastedCode("June sent you this: https://vintagesocial.app/i/june-nakamura")).toBe("june-nakamura");
    expect(pastedCode("applereview")).toBe("applereview");
    expect(pastedCode("Chai-Katz")).toBe("chai-katz");
  });

  it("is refused when it is not an invitation", () => {
    for (const junk of ["", "   ", "ab", "hello there", "a long sentence, with commas.", "https://vintagesocial.app/i/", "-edge-"]) {
      expect(pastedCode(junk), JSON.stringify(junk)).toBeNull();
    }
    expect(NOT_AN_INVITATION).toBe("That isn’t an invitation link or code.");
  });
});

describe("Paste on the web", () => {
  it("is nothing, and asks nothing of the clipboard", async () => {
    h.os = "web";
    expect(PasteInvitation({ empty: true, onCode: () => undefined, onRefused: () => undefined })).toBeNull();
    const { unmount } = await draw(true);
    expect(h.calls).toEqual([]);
    expect(h.listeners.size).toBe(0);
    expect(h.paste).toBeNull();
    expect(h.word).toBeNull();
    await unmount();
  });

  it("and on Android", async () => {
    h.os = "android";
    expect(PasteInvitation({ empty: true, onCode: () => undefined, onRefused: () => undefined })).toBeNull();
    const { unmount } = await draw(true);
    expect(h.calls).toEqual([]);
    await unmount();
  });
});

describe("Paste on the iPhone", () => {
  beforeEach(() => {
    h.os = "ios";
  });

  it("asks only whether there is text, as the card opens and each time the app comes back", async () => {
    const { unmount } = await draw(true);
    expect(h.calls).toEqual(["hasStringAsync"]);
    await act(async () => {
      for (const listener of h.listeners) listener("background");
    });
    expect(h.calls).toEqual(["hasStringAsync"]);
    await act(async () => {
      for (const listener of h.listeners) listener("active");
    });
    expect(h.calls).toEqual(["hasStringAsync", "hasStringAsync"]);
    await unmount();
    expect(h.listeners.size).toBe(0);
  });

  it("is shown only while the field is empty and there is text to paste", async () => {
    const typed = await draw(false);
    expect(h.paste).toBeNull();
    await typed.unmount();

    h.hasText = false;
    const nothing = await draw(true);
    expect(h.paste).toBeNull();
    // Back from Safari with the link copied: it appears.
    h.hasText = true;
    await act(async () => {
      for (const listener of h.listeners) listener("active");
    });
    expect(h.paste).not.toBeNull();
    await nothing.unmount();
  });

  it("from iOS 16 is the system's Paste control, for plain text, which reads the pasteboard only when tapped", async () => {
    h.pasteboard = "https://vintagesocial.app/i/june-nakamura";
    const { said, unmount } = await draw(true);
    expect(h.paste).toMatchObject({
      acceptedContentTypes: ["plain-text"],
      displayMode: "labelOnly",
      cornerStyle: "capsule",
      // As tall as the word on older phones (minHeight 44): the control is touched only within its bounds.
      style: { width: 120, height: 44 },
    });
    expect(h.word).toBeNull();
    expect(h.calls).not.toContain("getStringAsync");
    const press = h.paste!.onPress as (d: { type: string; text?: string }) => void;
    press({ type: "text", text: "https://vintagesocial.app/i/june-nakamura" });
    expect(said.codes).toEqual(["june-nakamura"]);
    press({ type: "text", text: "not an invitation at all" });
    expect(said.refused).toEqual([NOT_AN_INVITATION]);
    press({ type: "image" });
    expect(said.codes).toEqual(["june-nakamura"]);
    expect(h.calls).not.toContain("getStringAsync");
    await unmount();
  });

  it("on iOS 15 is a printed Paste, announced as a button, which reads the pasteboard in its tap", async () => {
    h.pasteButton = false;
    h.pasteboard = "vintage://invite/chai-katz";
    const { said, unmount } = await draw(true);
    expect(h.paste).toBeNull();
    expect(h.word).toMatchObject({ accessibilityRole: "button", accessibilityLabel: "Paste" });
    expect(h.calls).toEqual(["hasStringAsync"]);
    await act(async () => {
      (h.word!.onPress as () => void)();
    });
    expect(h.calls).toEqual(["hasStringAsync", "getStringAsync"]);
    expect(said.codes).toEqual(["chai-katz"]);

    h.pasteboard = "a shopping list";
    await act(async () => {
      (h.word!.onPress as () => void)();
    });
    expect(said.refused).toEqual([NOT_AN_INVITATION]);
    await unmount();
  });

  it("goes once the field has something in it", async () => {
    const drawn = await draw(true);
    expect(h.paste).not.toBeNull();
    h.paste = null;
    await drawn.redraw(false);
    expect(h.paste).toBeNull();
    await drawn.unmount();
  });
});

/** Every source file under app/ and src/. */
function sources(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(path.join(root, dir))) {
      const rel = `${dir}/${name}`;
      if (statSync(path.join(root, rel)).isDirectory()) walk(rel);
      else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name)) out.push(rel);
    }
  };
  walk("app");
  walk("src");
  return out;
}

describe("the clipboard, in the source", () => {
  const FILE = "src/components/gate/PasteInvitation.tsx";

  it("is asked about and read in one file only", () => {
    const readers = sources().filter((f) => /hasStringAsync|getStringAsync|ClipboardPasteButton/.test(readFileSync(path.join(root, f), "utf8")));
    expect(readers).toEqual([FILE]);
  });

  it("is read only in a tap: the system's control, or the printed Paste's onPress", () => {
    const src = code(FILE);
    expect(src.match(/getStringAsync\(/g)).toHaveLength(1);
    expect(src).toMatch(/onPress=\{\(\) => void Clipboard\.getStringAsync\(\)\.then\(take, \(\) => undefined\)\}/);
    expect(src.match(/hasStringAsync\(/g)).toHaveLength(1);
  });

  it("is not touched before the platform is known to be iOS", () => {
    const src = code(FILE);
    const check = src.indexOf('if (Platform.OS !== "ios") return null;');
    expect(check).toBeGreaterThan(0);
    // The first line of the component.
    expect(src).toMatch(/export function PasteInvitation\(props: Props\) \{\s*if \(Platform\.OS !== "ios"\) return null;/);
    for (const call of ["hasStringAsync", "getStringAsync", "ClipboardPasteButton", "isPasteButtonAvailable"]) {
      expect(src.indexOf(call), call).toBeGreaterThan(check);
    }
  });

  it("is 44 points tall to the finger either way: the system's control and the printed word", () => {
    const paste = code("src/components/gate/PasteInvitation.tsx");
    const control = paste.slice(paste.indexOf("<Clipboard.ClipboardPasteButton"), paste.indexOf("/>", paste.indexOf("<Clipboard.ClipboardPasteButton")));
    const height = Number(/style=\{\{ width: \d+, height: (\d+) \}\}/.exec(control)?.[1]);
    expect(height).toBeGreaterThanOrEqual(44);
    expect(paste).toMatch(/word: \{ minHeight: 44,/);
  });

  it("is offered under the Invitation field of the card, and nowhere else", () => {
    const users = sources().filter((f) => /<PasteInvitation\b/.test(code(f)));
    expect(users).toEqual(["app/(gate)/invite.tsx"]);
    const invite = code("app/(gate)/invite.tsx");
    expect(invite).toMatch(/<GateField\s+label="Invitation"[^/]*\/>\s*<PasteInvitation\b/);
    expect(invite).toMatch(/<PasteInvitation\s+empty=\{!code\.trim\(\)\}/);
  });
});
