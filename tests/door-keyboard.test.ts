import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Tapping Email or Password on Sign in sent the page to its bottom on the
 * owner's iPhone (build 61), with the fields gone off the top: the
 * keyboard avoider shrank the scrolling page a frame late, the page (built
 * to fill the screen exactly, Sign in's flexible gap) reflowed mid-keyboard
 * and became scrollable for the first time, and nothing put it back.
 *
 * The door's scrolling pages now meet the keyboard natively: the keyboard
 * adds room under the page (a bottom inset) instead of shrinking it, so
 * nothing reflows; a field it would cover is lifted just above it. One
 * compensation only, never an avoider and insets together. Read from the
 * source: the keyboard itself is iOS's, and only a phone can show it.
 */
const root = path.resolve(import.meta.dirname, "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

describe("the door and the keyboard", () => {
  const layout = read("src/components/gate/GateLayout.tsx");
  const invite = read("app/(gate)/invite.tsx");

  it("the scrolling door page takes the keyboard as an inset", () => {
    expect(layout).toMatch(/<ScrollView[^>]*?\bautomaticallyAdjustKeyboardInsets\b[\s\S]*?>\s*\{body\}/);
  });

  it("the avoider stands aside for the scrolling page, and lifts only the fixed one", () => {
    expect(layout).toMatch(/<KeyboardAvoidingView[\s\S]*?enabled=\{!scroll\}[\s\S]*?>/);
  });

  it("the invitation card does the same, with no avoider of its own", () => {
    expect(invite).not.toMatch(/KeyboardAvoidingView/);
    expect(invite).toMatch(/<ScrollView[^>]*?\bautomaticallyAdjustKeyboardInsets\b/);
  });

  it("Sign in and Apply stand on that page", () => {
    expect(read("app/(gate)/sign-in.tsx")).toMatch(/<GateLayout>/);
    expect(read("app/(gate)/apply.tsx")).toMatch(/<GateLayout\b/);
  });
});
