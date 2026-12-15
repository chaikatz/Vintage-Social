import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Share outside VINTAGE never leaves its button dead. expo-sharing 14
 * settles the share sheet's promise only when something was shared or the
 * sheet was put away untouched; choose an app and back out of it and the
 * promise never settles. The print screen's Share button waited on it, so
 * it took no more taps until the screen was closed. The wait now ends when
 * the sheet closes or, at the latest, once the sheet is up
 * (src/utils/shareSheet.ts).
 */

const h = vi.hoisted(() => ({
  /** What expo-sharing's shareAsync gives back this time. */
  sheet: (() => new Promise<void>(() => undefined)) as () => Promise<void>,
  available: true,
  asked: [] as string[],
}));

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: () => null }));
vi.mock("expo-file-system", () => ({ Directory: class {}, File: class {}, Paths: { cache: "cache" } }));
vi.mock("react-native-view-shot", () => ({ captureRef: async () => "file:///print.jpg" }));
vi.mock("expo-asset", () => ({ Asset: { fromModule: () => ({ localUri: null, downloadAsync: async () => undefined }) } }));
vi.mock("@/components/ExportCard", () => ({ TAGLINE: "", EXPORT_ICON: 0, exportPalette: () => ({}) }));
vi.mock("expo-sharing", () => ({
  isAvailableAsync: async () => h.available,
  shareAsync: (uri: string) => {
    h.asked.push(uri);
    return h.sheet();
  },
}));

import { SHEET_UP_MS, waitForSheet } from "@/utils/shareSheet";
import { shareFile } from "@/utils/exportPost";

const root = path.resolve(import.meta.dirname, "..");
function code(file: string): string {
  return readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** Where a promise has got to, without waiting on it. */
function watch(p: Promise<unknown>) {
  const seen = { state: "pending" as "pending" | "resolved" | "rejected", error: undefined as unknown };
  p.then(
    () => {
      seen.state = "resolved";
    },
    (err: unknown) => {
      seen.state = "rejected";
      seen.error = err;
    },
  );
  return seen;
}

/** A promise settled from outside, as UIKit's completion handler does. */
function deferred() {
  let resolve!: () => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.useFakeTimers();
  h.sheet = () => new Promise<void>(() => undefined);
  h.available = true;
  h.asked = [];
});
afterEach(() => {
  vi.useRealTimers();
});

describe("waiting on a share sheet", () => {
  it("ends as soon as the sheet closes, without waiting out the time", async () => {
    const sheet = deferred();
    const wait = watch(waitForSheet(sheet.promise));
    await vi.advanceTimersByTimeAsync(300);
    expect(wait.state).toBe("pending");
    sheet.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(wait.state).toBe("resolved");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ends once the sheet is up when expo-sharing never answers (an app chosen, then backed out of)", async () => {
    const wait = watch(waitForSheet(new Promise(() => undefined)));
    await vi.advanceTimersByTimeAsync(SHEET_UP_MS - 1);
    expect(wait.state).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    expect(wait.state).toBe("resolved");
  });

  it("says so when the sheet will not open: a refusal before it is up is an error", async () => {
    const sheet = deferred();
    const wait = watch(waitForSheet(sheet.promise));
    sheet.reject(new Error("You don't have access to the provided file"));
    await vi.advanceTimersByTimeAsync(0);
    expect(wait.state).toBe("rejected");
    expect((wait.error as Error).message).toMatch(/access to the provided file/);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lets a late refusal go, and leaves nothing unhandled", async () => {
    const unhandled: unknown[] = [];
    const note = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", note);
    try {
      const sheet = deferred();
      const wait = watch(waitForSheet(sheet.promise));
      await vi.advanceTimersByTimeAsync(SHEET_UP_MS);
      expect(wait.state).toBe("resolved");
      sheet.reject(new Error("late"));
      // Twice through the event loop, where Node reports a rejection no one caught.
      vi.useRealTimers();
      await new Promise((r) => setTimeout(r, 0));
      await new Promise((r) => setTimeout(r, 0));
      expect(wait.state).toBe("resolved");
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", note);
    }
  });

  it("waits long enough to cover the sheet's rise, and not so long that a member would notice", () => {
    // The rise is about a third of a second; choosing an app and backing out takes several.
    expect(SHEET_UP_MS).toBeGreaterThanOrEqual(1000);
    expect(SHEET_UP_MS).toBeLessThanOrEqual(3000);
  });
});

describe("the print's Share button after an app is backed out of", () => {
  /** The print screen's tap, as written there (pinned below): one at a time, let go in finally. */
  function screen() {
    const sharing = { current: false };
    const taps: string[] = [];
    const share = async () => {
      if (sharing.current) {
        taps.push("ignored");
        return;
      }
      sharing.current = true;
      try {
        await shareFile("file:///print.jpg", "image");
        taps.push("shared");
      } catch {
        taps.push("alert");
      } finally {
        sharing.current = false;
      }
    };
    return { share, taps, sharing };
  }

  it("takes the next tap even though expo-sharing never answered the first", async () => {
    const s = screen();
    void s.share();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.asked).toHaveLength(1);
    // While the sheet is rising, a second tap is still refused: no second sheet.
    void s.share();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.taps).toEqual(["ignored"]);
    expect(h.asked).toHaveLength(1);
    // The member chooses an app, backs out, and is back on the screen.
    await vi.advanceTimersByTimeAsync(SHEET_UP_MS);
    expect(s.sharing.current).toBe(false);
    void s.share();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.asked).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(SHEET_UP_MS);
    expect(s.sharing.current).toBe(false);
  });

  it("is free again the moment a sheet put away untouched says so", async () => {
    const sheet = deferred();
    h.sheet = () => sheet.promise;
    const s = screen();
    void s.share();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.sharing.current).toBe(true);
    sheet.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.sharing.current).toBe(false);
    expect(s.taps).toEqual(["shared"]);
  });

  it("still shows Couldn't export when the sheet cannot open", async () => {
    h.sheet = () => Promise.reject(new Error("Cannot determine currently presented view controller"));
    const s = screen();
    await s.share();
    expect(s.taps).toEqual(["alert"]);
    expect(s.sharing.current).toBe(false);
    h.available = false;
    await s.share();
    expect(s.taps).toEqual(["alert", "alert"]);
    expect(h.asked).toHaveLength(1);
  });
});

describe("from the source", () => {
  it("expo-sharing as shipped answers only two of the four ways the sheet can end", () => {
    // If this changes (expo-sharing 56.0.7 resolves on every outcome), the wait is no longer
    // needed for the button, though it does no harm.
    const swift = readFileSync(path.join(root, "node_modules/expo-sharing/ios/SharingModule.swift"), "utf8");
    const handler = swift.slice(swift.indexOf("completionWithItemsHandler"), swift.indexOf("guard let currentViewcontroller"));
    expect(handler).toMatch(/if type != nil && completed \{\s*promise\.resolve\(nil\)\s*\}/);
    expect(handler).toMatch(/if type == nil && !completed \{\s*promise\.resolve\(nil\)\s*\}/);
    expect(handler.match(/promise\.(resolve|reject)/g)).toHaveLength(2);
  });

  it("the only wait on the share sheet is a bounded one", () => {
    const post = code("src/utils/exportPost.ts");
    expect(post).toMatch(/await waitForSheet\(\s*Sharing\.shareAsync\(/);
    expect(post.match(/Sharing\.shareAsync\(/g)).toHaveLength(1);
    expect(post).not.toMatch(/await Sharing\.shareAsync\(/);
  });

  it("the print screen clears its spinner before the sheet, and lets the tap go once shareFile ends", () => {
    const exp = code("app/export.tsx");
    const share = exp.slice(exp.indexOf("const share = async"), exp.indexOf("\n  };", exp.indexOf("const share = async")));
    const calls = share.match(/setStage\(null\);\s*await shareFile\(uri, "(image|video)"\);/g) ?? [];
    expect(calls).toHaveLength(2);
    expect(share.match(/await shareFile\(/g)).toHaveLength(2);
    // The sheet is the last thing either way: nothing else is waited on before the tap is let go.
    expect(share).toMatch(/await shareFile\(uri, "video"\);\s*\} else \{/);
    expect(share).toMatch(/await shareFile\(uri, "image"\);\s*\}\s*\} catch \(err\) \{/);
    expect(share).toMatch(/finally \{\s*sharing\.current = false;\s*\}/);
  });

  it("nothing clears a shared file once the bounded wait returns, and both waits say so", () => {
    // shareFile can return while the sheet is still reading the file. A share that cleans up
    // afterwards needs a sheet that settles on every outcome, not this wait.
    const exp = code("app/export.tsx");
    const share = exp.slice(exp.indexOf("const share = async"), exp.indexOf("\n  };", exp.indexOf("const share = async")));
    expect(share).not.toMatch(/\.delete\(|clear\w*Files?\(|deleteAsync\(/);
    const warning = /May return while the sheet is still up: never delete or overwrite/;
    expect(readFileSync(path.join(root, "src/utils/exportPost.ts"), "utf8")).toMatch(warning);
    expect(readFileSync(path.join(root, "src/utils/shareSheet.ts"), "utf8")).toMatch(warning);
  });
});
