import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { code, root } from "./helpers/screenSource";

/**
 * An invitation handed to the share sheet never leaves its button dead.
 * React Native 0.81's Share.share settles only when something was shared
 * or the sheet was put away untouched; choose an app (Messages, Print,
 * WhatsApp) and back out of it, and iOS's answer is dropped, so the
 * promise never settles. Send an invitation (app/invites.tsx) waited on
 * it, so the button stayed off, and the tag sheet's invitation
 * (src/components/TagPicker.tsx) waited on it with its one-tap guard set,
 * until the screen was closed. The wait now ends when the sheet settles
 * or, at the latest, once it is up (src/utils/inviteSheet.ts, on
 * waitForSheet, src/utils/shareSheet.ts); a sheet put away untouched
 * still cancels the invitation, and on Invitations one that went out
 * still offers the notice, whenever the sheet says so.
 */

import { SHEET_UP_MS } from "@/utils/shareSheet";
import { DISMISSED_ACTION, SHARED_ACTION, waitOnInviteSheet, type ShareSheetResult } from "@/utils/inviteSheet";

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

/** A sheet settled from outside, as UIKit's completion handler does. */
function deferred() {
  let resolve!: (r: ShareSheetResult) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<ShareSheetResult>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const never = () => new Promise<ShareSheetResult>(() => undefined);

/** Rejections nobody caught, from the time this is called until `stop`. */
function unhandledRejections() {
  const seen: unknown[] = [];
  const note = (reason: unknown) => seen.push(reason);
  process.on("unhandledRejection", note);
  return { seen, stop: () => process.off("unhandledRejection", note) };
}

/** Twice through the real event loop, where Node reports a rejection no one caught. */
async function settleForReal() {
  vi.useRealTimers();
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("waiting on the share sheet with an invitation", () => {
  it("ends once the sheet is up when React Native never answers (an app chosen, then backed out of), and cancels nothing", async () => {
    const dismissed = vi.fn();
    const shared = vi.fn();
    const wait = watch(waitOnInviteSheet(never(), { dismissed, shared }));
    await vi.advanceTimersByTimeAsync(SHEET_UP_MS - 1);
    expect(wait.state).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    expect(wait.state).toBe("resolved");
    expect(dismissed).not.toHaveBeenCalled();
    expect(shared).not.toHaveBeenCalled();
  });

  it("a sheet put away untouched cancels it, and ends the wait at once", async () => {
    const sheet = deferred();
    const dismissed = vi.fn();
    const wait = watch(waitOnInviteSheet(sheet.promise, { dismissed }));
    await vi.advanceTimersByTimeAsync(300);
    sheet.resolve({ action: DISMISSED_ACTION });
    await vi.advanceTimersByTimeAsync(0);
    expect(wait.state).toBe("resolved");
    expect(dismissed).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a sheet held up longer than the wait and then put away untouched still cancels it", async () => {
    const sheet = deferred();
    const dismissed = vi.fn();
    const wait = watch(waitOnInviteSheet(sheet.promise, { dismissed }));
    await vi.advanceTimersByTimeAsync(SHEET_UP_MS);
    expect(wait.state).toBe("resolved");
    expect(dismissed).not.toHaveBeenCalled();
    // The member reads the sheet for a while, then puts it away.
    await vi.advanceTimersByTimeAsync(10_000);
    sheet.resolve({ action: DISMISSED_ACTION });
    await vi.advanceTimersByTimeAsync(0);
    expect(dismissed).toHaveBeenCalledTimes(1);
  });

  it("one that went out is said to have, however late, and is never cancelled", async () => {
    const sheet = deferred();
    const dismissed = vi.fn();
    const shared = vi.fn();
    watch(waitOnInviteSheet(sheet.promise, { dismissed, shared }));
    await vi.advanceTimersByTimeAsync(SHEET_UP_MS + 20_000);
    sheet.resolve({ action: SHARED_ACTION });
    await vi.advanceTimersByTimeAsync(0);
    expect(shared).toHaveBeenCalledTimes(1);
    expect(dismissed).not.toHaveBeenCalled();
  });

  it("with nothing to do when it went out, does nothing", async () => {
    const dismissed = vi.fn();
    const wait = watch(waitOnInviteSheet(Promise.resolve({ action: SHARED_ACTION }), { dismissed }));
    await vi.advanceTimersByTimeAsync(0);
    expect(wait.state).toBe("resolved");
    expect(dismissed).not.toHaveBeenCalled();
  });

  it("says so when the sheet will not open: a refusal before it is up is an error, and nothing is said to have happened", async () => {
    const sheet = deferred();
    const dismissed = vi.fn();
    const shared = vi.fn();
    const wait = watch(waitOnInviteSheet(sheet.promise, { dismissed, shared }));
    sheet.reject(new Error("Cannot determine currently presented view controller"));
    await vi.advanceTimersByTimeAsync(0);
    expect(wait.state).toBe("rejected");
    expect((wait.error as Error).message).toMatch(/presented view controller/);
    expect(dismissed).not.toHaveBeenCalled();
    expect(shared).not.toHaveBeenCalled();
  });

  it("lets a late refusal go, and a cancel that fails, leaving nothing unhandled", async () => {
    const watcher = unhandledRejections();
    try {
      const late = deferred();
      const wait = watch(waitOnInviteSheet(late.promise, { dismissed: vi.fn() }));
      await vi.advanceTimersByTimeAsync(SHEET_UP_MS);
      expect(wait.state).toBe("resolved");
      late.reject(new Error("late"));
      // A cancel that throws, and one that rejects: neither escapes.
      waitOnInviteSheet(Promise.resolve({ action: DISMISSED_ACTION }), {
        dismissed: () => {
          throw new Error("cancel threw");
        },
      });
      waitOnInviteSheet(Promise.resolve({ action: DISMISSED_ACTION }), { dismissed: () => Promise.reject(new Error("cancel failed")) });
      waitOnInviteSheet(Promise.resolve({ action: SHARED_ACTION }), { dismissed: vi.fn(), shared: () => Promise.reject(new Error("no")) });
      await settleForReal();
      expect(watcher.seen).toEqual([]);
    } finally {
      watcher.stop();
    }
  });

  it("spells the two answers as React Native's Share does", () => {
    const rn = readFileSync(path.join(root, "node_modules/react-native/Libraries/Share/Share.js"), "utf8");
    expect(rn).toMatch(new RegExp(`static sharedAction: '${SHARED_ACTION}' = '${SHARED_ACTION}';`));
    expect(rn).toMatch(new RegExp(`static dismissedAction: '${DISMISSED_ACTION}' = '${DISMISSED_ACTION}';`));
  });
});

describe("the tag sheet's invitation after an app is backed out of (src/components/TagPicker.tsx)", () => {
  /** Its tap, as written there (pinned below): one at a time, let go in finally. */
  function picker(share: () => Promise<ShareSheetResult>) {
    const inviting = { current: false };
    const log: string[] = [];
    const made: string[] = [];
    const cancelled: string[] = [];
    const invite = async () => {
      if (inviting.current) {
        log.push("ignored");
        return;
      }
      inviting.current = true;
      try {
        const id = `inv-${made.length + 1}`;
        made.push(id);
        try {
          await waitOnInviteSheet(share(), {
            dismissed: () => Promise.resolve(cancelled.push(id)).catch(() => undefined),
          });
        } catch {
          log.push("alert");
        }
      } finally {
        inviting.current = false;
      }
    };
    return { invite, inviting, log, made, cancelled };
  }

  it("takes the next tap even though the sheet never answered the first, and that one's invitation is left, not cancelled", async () => {
    let sheets = 0;
    const p = picker(() => {
      sheets++;
      return never();
    });
    void p.invite();
    await vi.advanceTimersByTimeAsync(0);
    expect(sheets).toBe(1);
    // While the sheet is rising, a second tap is still refused: no second invitation, no second sheet.
    void p.invite();
    await vi.advanceTimersByTimeAsync(0);
    expect(p.log).toEqual(["ignored"]);
    expect(p.made).toEqual(["inv-1"]);
    // The member chooses Messages, backs out, and is back on Who was there.
    await vi.advanceTimersByTimeAsync(SHEET_UP_MS);
    expect(p.inviting.current).toBe(false);
    void p.invite();
    await vi.advanceTimersByTimeAsync(0);
    expect(sheets).toBe(2);
    expect(p.made).toEqual(["inv-1", "inv-2"]);
    await vi.advanceTimersByTimeAsync(SHEET_UP_MS);
    expect(p.inviting.current).toBe(false);
    // iOS said nothing of either, so neither is cancelled: they wait under Not used yet.
    expect(p.cancelled).toEqual([]);
  });

  it("is free again the moment a sheet put away untouched says so, and that invitation is cancelled", async () => {
    const sheet = deferred();
    const p = picker(() => sheet.promise);
    void p.invite();
    await vi.advanceTimersByTimeAsync(0);
    expect(p.inviting.current).toBe(true);
    sheet.resolve({ action: DISMISSED_ACTION });
    await vi.advanceTimersByTimeAsync(0);
    expect(p.inviting.current).toBe(false);
    expect(p.cancelled).toEqual(["inv-1"]);
  });

  it("cancels the one put away untouched after the tap was let go", async () => {
    const sheet = deferred();
    const p = picker(() => sheet.promise);
    void p.invite();
    await vi.advanceTimersByTimeAsync(SHEET_UP_MS);
    expect(p.inviting.current).toBe(false);
    expect(p.cancelled).toEqual([]);
    sheet.resolve({ action: DISMISSED_ACTION });
    await vi.advanceTimersByTimeAsync(0);
    expect(p.cancelled).toEqual(["inv-1"]);
  });

  it("still says so when the sheet cannot open", async () => {
    const p = picker(() => Promise.reject(new Error("Cannot determine currently presented view controller")));
    await p.invite();
    expect(p.log).toEqual(["alert"]);
    expect(p.inviting.current).toBe(false);
  });
});

describe("Send an invitation after an app is backed out of (app/invites.tsx)", () => {
  /** Its tap, as written there (pinned below): `making` set first, let go in finally. */
  function screen(share: () => Promise<ShareSheetResult>) {
    const state = { making: false, sent: false };
    const cancelled: string[] = [];
    let reads = 0;
    const refresh = () => {
      reads++;
    };
    const sendOne = async () => {
      if (state.making) return;
      state.making = true;
      try {
        const id = "inv-1";
        try {
          await waitOnInviteSheet(share(), {
            shared: () => {
              state.sent = true;
            },
            dismissed: () =>
              Promise.resolve(cancelled.push(id))
                .catch(() => undefined)
                .then(refresh),
          });
        } catch {
          // "Couldn't open sharing"
        }
      } finally {
        state.making = false;
        refresh();
      }
    };
    return { sendOne, state, cancelled, reads: () => reads };
  }

  it("Send an invitation takes a tap again once the sheet is up, though iOS never answered", async () => {
    const s = screen(never);
    void s.sendOne();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.state.making).toBe(true);
    await vi.advanceTimersByTimeAsync(SHEET_UP_MS);
    expect(s.state.making).toBe(false);
    expect(s.state.sent).toBe(false);
    expect(s.cancelled).toEqual([]);
  });

  it("offers the notice when the sheet says it went out, however long the member took to send it", async () => {
    const sheet = deferred();
    const s = screen(() => sheet.promise);
    void s.sendOne();
    await vi.advanceTimersByTimeAsync(SHEET_UP_MS);
    expect(s.state.making).toBe(false);
    expect(s.state.sent).toBe(false);
    // Messages open, a line typed, sent: iOS answers as the sheet goes.
    await vi.advanceTimersByTimeAsync(30_000);
    sheet.resolve({ action: SHARED_ACTION });
    await vi.advanceTimersByTimeAsync(0);
    expect(s.state.sent).toBe(true);
    expect(s.cancelled).toEqual([]);
  });

  it("cancels one put away untouched after the button was given back, and reads the list again", async () => {
    const sheet = deferred();
    const s = screen(() => sheet.promise);
    void s.sendOne();
    await vi.advanceTimersByTimeAsync(SHEET_UP_MS);
    expect(s.reads()).toBe(1);
    sheet.resolve({ action: DISMISSED_ACTION });
    await vi.advanceTimersByTimeAsync(0);
    expect(s.cancelled).toEqual(["inv-1"]);
    expect(s.reads()).toBe(2);
    expect(s.state.sent).toBe(false);
  });
});

/** Every source file the app is built from, under app/ and src/. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return /\.tsx?$/.test(e.name) ? [path.relative(root, p)] : [];
  });
}

describe("from the source", () => {
  it("React Native as shipped answers only an app that finished, or no app at all", () => {
    // If this changes (React Native answering every outcome), the bounded wait is no longer
    // needed for these taps, though it does no harm.
    const objc = readFileSync(path.join(root, "node_modules/react-native/React/CoreModules/RCTActionSheetManager.mm"), "utf8");
    const share = objc.slice(objc.indexOf("RCT_EXPORT_METHOD(showShareActionSheetWithOptions"));
    const handler = share.slice(share.indexOf("completionWithItemsHandler"), share.indexOf("shareController.view.tintColor"));
    expect(handler).toMatch(/if \(activityError\) \{\s*failureCallback\(/);
    expect(handler).toMatch(/\} else if \(completed \|\| activityType == nil\) \{\s*successCallback\(/);
    expect(handler.match(/(failure|success)Callback\(/g)).toHaveLength(2);
  });

  it("Invitations and the tag sheet wait on it the same way, and nothing anywhere waits on the sheet unbounded", () => {
    const invites = code("app/invites.tsx");
    const send = invites.slice(invites.indexOf("const sendOne = async () =>"), invites.indexOf("const copy = async"));
    expect(send).toMatch(
      /const id = made\.id;\s*try \{\s*await waitOnInviteSheet\(Share\.share\(inviteShareContent\(inviteUrl\(made\.code\), Platform\.OS\)\), \{\s*shared: \(\) => setSent\(true\),\s*dismissed: \(\) => cancelInvitation\(id\)\.catch\(\(\) => undefined\)\.then\(refresh\),\s*\}\);\s*\} catch \{/,
    );
    expect(send).toMatch(/finally \{\s*setMaking\(false\);\s*refresh\(\);\s*\}/);

    const picker = code("src/components/TagPicker.tsx");
    const invite = picker.slice(picker.indexOf("const invite = async () =>"), picker.indexOf("\n  return (", picker.indexOf("const invite = async () =>")));
    expect(invite).toMatch(
      /const id = made\.id;\s*try \{\s*await waitOnInviteSheet\(Share\.share\(tagInviteContent\(inviteUrl\(made\.code\), Platform\.OS\)\), \{\s*dismissed: \(\) => cancelInvitation\(id\)\.catch\(\(\) => undefined\),\s*\}\);\s*\} catch \{/,
    );
    expect(invite).toMatch(/finally \{\s*inviting\.current = false;\s*\}/);

    // Every share sheet the app opens with React Native's Share goes through the bounded wait:
    // in 1.3 these two are the only files that take Share from React Native.
    const opensShare = (src: string) => /import \{[^}]*\bShare\b[^}]*\} from "react-native"/.test(src) || /\bShare\.share\(/.test(src);
    const files = [...sources(path.join(root, "app")), ...sources(path.join(root, "src"))].filter((f) => opensShare(code(f))).sort();
    expect(files).toEqual(["app/invites.tsx", "src/components/TagPicker.tsx"]);
    for (const file of files) {
      const src = code(file);
      expect(src, file).toMatch(/^import \{ waitOnInviteSheet \} from "@\/utils\/inviteSheet";$/m);
      expect(src, file).not.toMatch(/await Share\.share\(/);
      expect(src, file).not.toMatch(/\.(dismissedAction|sharedAction)\b/);
      expect(src.match(/Share\.share\(/g), file).toHaveLength(1);
      expect(src, file).toMatch(/await waitOnInviteSheet\(Share\.share\(/);
    }
  });

  it("the wait is the one Share outside uses, unchanged", () => {
    const sheet = readFileSync(path.join(root, "src/utils/inviteSheet.ts"), "utf8");
    expect(sheet).toMatch(/^import \{ SHEET_UP_MS, waitForSheet \} from "\.\/shareSheet";$/m);
    expect(code("src/utils/inviteSheet.ts")).toMatch(/return waitForSheet\(sheet, ms\);/);
  });
});
