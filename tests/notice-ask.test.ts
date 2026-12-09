import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Nothing is asked on arrival. The phone's question about notifications is
 * put only from the member's own tap: an offer's one button, Continue, or
 * Settings' link. An offer is a card with no way to put it away (App
 * Review, Guideline 5.1.1(iv)), so it is offered at most three times,
 * fourteen days apart, and stays up for the whole of the day it starts.
 */

const h = vi.hoisted(() => ({
  disk: new Map<string, unknown>(),
  permission: "undetermined" as string,
  canAskAgain: true,
  answer: "granted" as string,
  asked: 0,
  filed: [] as string[],
}));

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => undefined }) },
}));
vi.mock("expo-router", () => ({ useRouter: () => ({}), useNavigationContainerRef: () => ({}) }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));
vi.mock("expo-device", () => ({ isDevice: true, manufacturer: "Apple", modelName: "iPhone" }));
vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: { eas: { projectId: "project" } } } } }));
vi.mock("@/lib/env", () => ({ isDemoMode: () => false }));
vi.mock("expo-notifications", () => ({
  setNotificationHandler: () => undefined,
  getPermissionsAsync: async () => ({ status: h.permission, canAskAgain: h.canAskAgain }),
  requestPermissionsAsync: async () => {
    h.asked += 1;
    h.permission = h.answer;
    return { status: h.answer, canAskAgain: false };
  },
  getExpoPushTokenAsync: async () => ({ data: "ExponentPushToken[phone]" }),
}));
vi.mock("@/api/notifications", () => ({
  registerPushToken: async (_user: string, token: string) => void h.filed.push(token),
  unregisterPushToken: async () => 0,
  unregisterAllPushTokens: async () => [],
}));
// The app's own folder, by file: one file for every member on the phone.
vi.mock("@/utils/diskCache", () => ({
  readDiskCache: (file: string, _key: string, parse: (raw: unknown) => unknown) => {
    const raw = h.disk.get(file);
    return raw === undefined ? null : parse(JSON.parse(JSON.stringify(raw)));
  },
  writeDiskCache: (file: string, _key: string, value: unknown) => void h.disk.set(file, JSON.parse(JSON.stringify(value))),
  deleteDiskCache: (file: string) => void h.disk.delete(file),
}));

const ask = await import("@/utils/noticeAsk");
const push = await import("@/utils/push");
const { NO_OFFERS, localDay, offerState, onNoticesAsked, parseNoticeAsk, readNoticeAsk, recordOffer, writeNoticeAsk } = ask;

beforeEach(() => {
  h.disk.clear();
  h.permission = "undetermined";
  h.canAskAgain = true;
  h.answer = "granted";
  h.asked = 0;
  h.filed = [];
});

/** A local day so many days after 1 March 2027. */
const day = (n: number) => localDay(new Date(2027, 2, 1 + n));

describe("when an offer is up", () => {
  it("starts the first time, and stays up for the whole of that day", () => {
    expect(offerState(NO_OFFERS, "undetermined", true, day(0))).toBe("start");
    const once = recordOffer(NO_OFFERS, day(0));
    expect(once).toEqual({ v: 1, offers: 1, lastDay: day(0) });
    expect(offerState(once, "undetermined", true, day(0))).toBe("show");
  });

  it("waits fourteen days before the next, and stops after three", () => {
    let rec = recordOffer(NO_OFFERS, day(0));
    for (const n of [1, 7, 13]) expect(offerState(rec, "undetermined", true, day(n)), `day ${n}`).toBe("none");
    expect(offerState(rec, "undetermined", true, day(14))).toBe("start");
    rec = recordOffer(rec, day(14));
    expect(offerState(rec, "undetermined", true, day(27))).toBe("none");
    expect(offerState(rec, "undetermined", true, day(40))).toBe("start");
    rec = recordOffer(rec, day(40));
    expect(rec.offers).toBe(3);
    // The third is up for its own day, and there is never a fourth.
    expect(offerState(rec, "undetermined", true, day(40))).toBe("show");
    for (const n of [54, 100, 400]) expect(offerState(rec, "undetermined", true, day(n))).toBe("none");
  });

  it("counts calendar days, whatever the clocks did between them", () => {
    // Across the change to summer time in Europe and America.
    const rec = recordOffer(NO_OFFERS, "2027-03-20");
    expect(offerState(rec, "undetermined", true, "2027-04-02")).toBe("none");
    expect(offerState(rec, "undetermined", true, "2027-04-03")).toBe("start");
    // A last day after today (a clock put back) starts nothing.
    expect(offerState(recordOffer(NO_OFFERS, "2027-05-01"), "undetermined", true, "2027-04-03")).toBe("none");
  });

  it("is never up once the phone has an answer, or cannot be asked", () => {
    for (const status of ["granted", "denied", "unsupported"] as const) {
      expect(offerState(NO_OFFERS, status, true, day(0)), status).toBe("none");
      // Not even on the day an offer started.
      expect(offerState(recordOffer(NO_OFFERS, day(0)), status, true, day(0)), status).toBe("none");
    }
    expect(offerState(NO_OFFERS, "undetermined", false, day(0))).toBe("none");
  });

  it("writes the day as the phone's own calendar has it", () => {
    expect(localDay(new Date(2027, 0, 5, 23, 59))).toBe("2027-01-05");
    expect(localDay(new Date(2027, 11, 31, 0, 0))).toBe("2027-12-31");
  });
});

describe("the record on the phone", () => {
  it("is read back only in its own shape", () => {
    expect(parseNoticeAsk({ v: 1, offers: 2, lastDay: "2027-03-01" })).toEqual({ v: 1, offers: 2, lastDay: "2027-03-01" });
    expect(parseNoticeAsk({ v: 1, offers: 0, lastDay: null })).toEqual(NO_OFFERS);
    expect(parseNoticeAsk({ v: 2, offers: 1, lastDay: null })).toBeNull();
    expect(parseNoticeAsk({ v: 1, offers: -1, lastDay: null })).toBeNull();
    expect(parseNoticeAsk({ v: 1, offers: 1.5, lastDay: null })).toBeNull();
    expect(parseNoticeAsk({ v: 1, offers: 1, lastDay: "1 March" })).toBeNull();
    expect(parseNoticeAsk(null)).toBeNull();
    expect(parseNoticeAsk([1])).toBeNull();
  });

  it("is kept for each member who signs in on the phone, in one file", () => {
    expect(readNoticeAsk("a")).toEqual(NO_OFFERS);
    writeNoticeAsk("a", recordOffer(NO_OFFERS, day(0)));
    writeNoticeAsk("b", recordOffer(recordOffer(NO_OFFERS, day(0)), day(14)));
    expect(readNoticeAsk("a")).toEqual({ v: 1, offers: 1, lastDay: day(0) });
    expect(readNoticeAsk("b")).toEqual({ v: 1, offers: 2, lastDay: day(14) });
    expect([...h.disk.keys()]).toEqual(["notice-ask.json"]);
  });
});

describe("the phone's question", () => {
  it("is not put by filing the token: a phone not yet asked files nothing and is asked nothing", async () => {
    expect(await push.registerForPush("u1")).toBeNull();
    expect(h.asked).toBe(0);
    expect(h.filed).toEqual([]);
    h.permission = "denied";
    expect(await push.registerForPush("u1")).toBeNull();
    expect(h.asked).toBe(0);
  });

  it("files a phone that already said yes, as before", async () => {
    h.permission = "granted";
    expect(await push.registerForPush("u1")).toBe("ExponentPushToken[phone]");
    expect(h.asked).toBe(0);
    expect(h.filed).toEqual(["ExponentPushToken[phone]"]);
  });

  it("is put by askForNotices, which files the token on yes and tells every offer", async () => {
    const told = vi.fn();
    const stop = onNoticesAsked(told);
    expect(await push.noticePermission()).toEqual({ status: "undetermined", canAskAgain: true });
    expect(await push.askForNotices("u1")).toBe("granted");
    expect(h.asked).toBe(1);
    expect(h.filed).toEqual(["ExponentPushToken[phone]"]);
    expect(told).toHaveBeenCalledTimes(1);
    h.permission = "undetermined";
    h.answer = "denied";
    expect(await push.askForNotices("u1")).toBe("denied");
    expect(h.filed).toHaveLength(1);
    expect(told).toHaveBeenCalledTimes(2);
    stop();
    await push.askForNotices("u1");
    expect(told).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------------------
// In the source
// ---------------------------------------------------------------------------

const root = path.resolve(import.meta.dirname, "..");
function code(file: string): string {
  return readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}
function sources(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(path.join(root, dir))) {
      const rel = path.join(dir, name);
      if (statSync(path.join(root, rel)).isDirectory()) walk(rel);
      else if (/\.tsx?$/.test(name)) out.push(rel);
    }
  };
  walk("app");
  walk("src");
  return out;
}

describe("the one place the phone is asked about notifications", () => {
  it("is askForNotices, in src/utils/push.ts", () => {
    const found: string[] = [];
    for (const file of sources()) {
      const src = code(file);
      // The photo library's own question (MediaLibrary) is another question, asked from its own panels.
      for (const m of src.matchAll(/(\w+\.)?requestPermissionsAsync\b/g)) {
        if (m[1] === "MediaLibrary.") continue;
        found.push(`${file}: ${m[0]}`);
      }
    }
    expect(found).toEqual(["src/utils/push.ts: Notifications.requestPermissionsAsync"]);
    const src = code("src/utils/push.ts");
    const asking = src.slice(src.indexOf("export async function askForNotices("), src.indexOf("export async function forgetPushToken("));
    expect(asking).toContain("Notifications.requestPermissionsAsync()");
    // Filing the token reads what the phone says, and asks nothing.
    const filing = src.slice(src.indexOf("export async function registerForPush("), src.indexOf("export type NoticeStatus"));
    expect(filing).toMatch(/const \{ status \} = await Notifications\.getPermissionsAsync\(\);\s*if \(status !== "granted"\) return null;/);
  });

  it("is asked from Settings only from the member's own tap, and never for the photo library", () => {
    const settings = code("app/settings.tsx");
    expect(settings).toMatch(/onPress=\{\(\) => void turnOnNotices\(\)\}/);
    expect(settings).toContain("Turn on notifications");
    expect(settings).toContain("Notifications are off for VINTAGE in iPhone Settings.");
    expect(settings).toMatch(/onPress=\{\(\) => void Linking\.openSettings\(\)\}/);
    expect(settings).not.toMatch(/requestAccess|askLibrary|libraryGranted\(true\)/);
    // The prefs writer still files the token after a save: now only where the phone already allows it.
    expect(settings).toMatch(/if \(registerAfterSave\.current && pushSupported\(\)\) registerForPush\(userIdRef\.current\);/);
  });
});

describe("the offer's card", () => {
  const offer = code("src/components/NoticeOffer.tsx");
  const card = offer.slice(offer.indexOf("export function NoticeOffer("), offer.indexOf("export function NoticeCard("));

  it("has one button, Continue, which asks, and no way to put it away", () => {
    expect(card.match(/<CardButton\b/g)).toHaveLength(1);
    expect(card).toMatch(/<CardButton title="Continue" hint="Asks to send you notifications\."/);
    expect(card).toContain("await askForNotices(userId);");
    expect(offer).not.toMatch(/Not now|Close|Dismiss|Later|Cancel/);
    expect(card).toContain('showAlert("Couldn’t turn on notifications", errorMessage(err, "Nothing changed. Try again in a moment."));');
  });

  it("says what would be heard, at each of its three moments", () => {
    expect(offer).toContain('eyebrow="NOTICES"');
    for (const words of [
      '"Hear when someone likes it."',
      '"Hear about this as it happens."',
      '"Hear when they join."',
      '"A name and what happened, nothing more. Likes arrive at most once every half hour."',
      '"One notice when someone joins with your invitation. A name and what happened, nothing more."',
    ]) {
      expect(offer).toContain(words);
    }
    expect(offer).toMatch(/export function NoticeOffer\(\{ userId, moment \}: \{ userId: string; moment: "first-post" \| "invitation" \| "activity" \}\)/);
  });

  it("draws nothing unless an offer is up, and writes an offer down as it starts", () => {
    expect(card).toMatch(/const up = useNoticeOffer\(userId\);[\s\S]*?if \(!up\) return null;/);
    expect(offer).toMatch(/if \(state === "start"\) writeNoticeAsk\(userId, recordOffer\(rec, today\)\);/);
    // Out of view, none starts: the start is turned away before it is written.
    expect(offer).toMatch(/if \(state === "start" && !mayStart\) \{[\s\S]*?return;\s*\}\s*if \(state === "start"\) writeNoticeAsk/);
    expect(offer).toMatch(/\}, \[userId, wanted, mayStart\]\);/);
  });

  it("is said quietly", () => {
    expect(offer).not.toMatch(/!["'`]/);
    expect(offer).not.toMatch(/Darkroom/);
  });
});

describe("Home's one note", () => {
  const home = code("app/(tabs)/index.tsx");

  it("is the policy's news, then the offer once something is posted, then Your first three", () => {
    expect(home).toMatch(
      /const note = policyDue \? \(\s*<PolicyNews approvedAt=\{profile\?\.approved_at\} \/>\s*\) : offerUp \? \(\s*<NoticeOffer userId=\{userId\} moment="first-post" \/>\s*\) : firstThreeShown \? \(\s*<FirstThree userId=\{userId\} done=\{firstThree\.done\} \/>\s*\) : null;/,
    );
    // An offer is never started behind the policy's news, only after a first post, and only while Home is in view.
    expect(home).toMatch(/const offerUp = useNoticeOffer\(userId, !policyDue && \(profile\?\.post_count \?\? 0\) >= 1, focused\);/);
    expect(home.indexOf("const focused = useIsFocused();")).toBeGreaterThan(-1);
    expect(home.indexOf("const focused = useIsFocused();")).toBeLessThan(home.indexOf("const offerUp = useNoticeOffer("));
    // Under the posts on their way up.
    const header = home.slice(home.indexOf("const header ="), home.indexOf("<Screen padded={false}"));
    expect(header.indexOf("{pending.map(")).toBeGreaterThan(-1);
    expect(header.indexOf("{note}")).toBeGreaterThan(header.indexOf("{pending.map("));
    expect(header).toMatch(/pending\.length > 0 \|\| note \? \(/);
  });

  it("puts Your first three in place of A quiet start while it is shown, and keeps that otherwise", () => {
    expect(home).toMatch(/\) : pending\.length > 0 \|\| firstThreeShown \? null : \(\s*<EmptyState\s+title="A quiet start"/);
  });
});
