import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Videos in the Post tab's roll, as the owner asked after build 69: "can
 * we merge videos into library and just like with the camera roll I don't
 * like that they're separate buttons when u post ppl don't realize I can
 * post videos". The roll shows the member's clips among their photographs,
 * newest first, as the iPhone's camera roll does; a clip opens in the
 * editor as a video, held to the minute as a picked one is; LIBRARY's
 * picker offers both. The Memory Room stays a room of photographs.
 *
 * Here, without a phone: the library faked as Photos answers it (a date
 * predicate strict at both ends, a sort by capture time, pages of `first`,
 * and each kind asked by its own word), read by the roll's own source and
 * by the roll's hook, drawn with react-dom in node; a clip opened from the
 * roll, over a fake of Photos' answer and of the app's files; and the
 * picker, over a fake of the iPhone's. The page itself is drawn in
 * tests/post-videos-screen.test.ts.
 */

interface FakeAsset {
  id: string;
  creationTime: number;
  mediaType: "photo" | "video" | "audio";
  width: number;
  height: number;
  /** Seconds; 0 for a photograph, as Photos reports it. */
  duration: number;
  mediaSubtypes: string[];
}

const phone = vi.hoisted(() => ({
  assets: [] as FakeAsset[],
  calls: [] as Record<string, unknown>[],
  /** What Photos answers when asked for one asset's details; a function is called, an Error thrown. */
  info: null as unknown,
  infoAsked: [] as { id: string; options: unknown }[],
  /** Files on the phone: copies made, and those deleted. */
  copies: [] as { from: string; to: string }[],
  deleted: [] as string[],
  /** A copy that fails, as one into a full disk does. */
  copyFails: false,
  alerts: [] as { title: string; message?: string }[],
  /** The buttons each alert offered, by their words; and which the member taps (none: the cancel one). */
  alertButtons: [] as string[][],
  alertTap: null as string | null,
  picked: null as null | Record<string, unknown>,
  /** Picks after the first, in order (the trimmer's, after a TRIM); once empty, `picked` again. */
  nextPicks: [] as Record<string, unknown>[],
  pickerOptions: [] as Record<string, unknown>[],
  access: "full" as string,
  /** Photos' answers to the roll's and the room's questions held until let go, to see how many are outstanding. */
  holdAssets: false,
  heldAssets: [] as (() => void)[],
  /** How long a clip's file itself plays, as the video module reads it; null where there is no module to read it. */
  fileSeconds: null as number | null,
  inspected: [] as string[],
  /** What happens while an alert is up, before it is answered, and while the picker is open: the app sent to the background, say. */
  whileAlert: null as null | (() => void),
  whilePicking: null as null | (() => void),
}));

const CACHES = "file:///var/mobile/Containers/Data/Application/APP/Library/Caches/";

vi.mock("react-native", () => ({
  Platform: { OS: "ios", select: (o: Record<string, unknown>) => o.ios ?? o.default },
  AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) },
  Linking: { openSettings: async () => undefined },
  Alert: { alert: () => undefined },
}));
vi.mock("@/lib/env", () => ({ isDemoMode: () => false }));

function ms(v: unknown): number {
  return v instanceof Date ? v.getTime() : (v as number);
}

vi.mock("expo-media-library", () => ({
  getAssetsAsync: async (options: Record<string, unknown>) => {
    phone.calls.push(options);
    if (phone.holdAssets) await new Promise<void>((resolve) => phone.heldAssets.push(resolve));
    const types = ([] as unknown[]).concat(options.mediaType ?? "photo");
    let list = phone.assets.filter((a) => types.includes(a.mediaType));
    if (options.createdAfter != null) list = list.filter((a) => a.creationTime > ms(options.createdAfter));
    if (options.createdBefore != null) list = list.filter((a) => a.creationTime < ms(options.createdBefore));
    const sortBy = options.sortBy as [string, boolean][] | undefined;
    const ascending = sortBy?.[0]?.[1] === true;
    list.sort((a, b) => (ascending ? a.creationTime - b.creationTime : b.creationTime - a.creationTime) || a.id.localeCompare(b.id));
    const first = (options.first as number) ?? 20;
    const page = list.slice(0, first);
    return {
      assets: page.map((a) => ({ ...a, uri: `ph://${a.id}`, filename: `${a.id}.${a.mediaType === "video" ? "MOV" : "HEIC"}` })),
      endCursor: page[page.length - 1]?.id,
      hasNextPage: first < list.length,
      totalCount: list.length,
    };
  },
  getAssetInfoAsync: async (id: string, options: unknown) => {
    phone.infoAsked.push({ id, options });
    const answer = typeof phone.info === "function" ? await (phone.info as () => unknown)() : phone.info;
    if (answer instanceof Error) throw answer;
    return answer;
  },
  getPermissionsAsync: async () => ({ granted: true, status: "granted", accessPrivileges: phone.access === "limited" ? "limited" : "all" }),
  addListener: () => ({ remove() {} }),
}));

vi.mock("expo-file-system", () => {
  const join = (parts: unknown[]) =>
    parts
      .map((p) => (typeof p === "string" ? p : (p as { uri: string }).uri))
      .map((p, i) => (i === 0 ? p.replace(/\/+$/, "") : p.replace(/^\/+|\/+$/g, "")))
      .join("/");
  class File {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(parts);
    }
    get exists() {
      return true;
    }
    copy(to: { uri: string }) {
      if (phone.copyFails) throw new Error("No space left on device");
      phone.copies.push({ from: this.uri, to: to.uri });
    }
    delete() {
      phone.deleted.push(this.uri);
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(parts);
    }
    get exists() {
      return true;
    }
    create() {}
  }
  return { File, Directory, Paths: { cache: { uri: CACHES }, document: { uri: "file:///docs/" } } };
});

vi.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: async (options: Record<string, unknown>) => {
    const picked = phone.pickerOptions.length > 0 && phone.nextPicks.length > 0 ? phone.nextPicks.shift()! : phone.picked;
    phone.pickerOptions.push(options);
    phone.whilePicking?.();
    return picked ? { canceled: false, assets: [picked] } : { canceled: true, assets: [] };
  },
  launchCameraAsync: async () => ({ canceled: true, assets: [] }),
  requestCameraPermissionsAsync: async () => ({ granted: true }),
}));
vi.mock("expo-haptics", () => ({ impactAsync: async () => undefined, ImpactFeedbackStyle: { Rigid: "rigid" } }));
vi.mock("@/darkroom/nativeLibrary", () => ({
  libraryModule: () => null,
  developImage: async () => ({ status: "failed" }),
  cancelDevelop: () => undefined,
  onDevelopProgress: () => () => undefined,
}));
vi.mock("@/media/nativeMedia", () => ({
  prepareImage: async (uri: string) => ({ uri: `${uri}.prepared.jpg`, width: 2048, height: 1536 }),
}));
vi.mock("@/darkroom/develop", () => ({
  connection: async () => "online",
  developLocal: async () => ({ status: "failed" }),
  discardDeveloped: () => undefined,
}));
vi.mock("@/utils/captureDate", () => ({ captureDateForAsset: async () => null }));
// The video module, reading a file: how long the file itself plays, which a slow-motion clip's does not share with Photos.
vi.mock("@/filters/bakeVideo", () => ({
  inspectVideo: async (uri: string) => {
    phone.inspected.push(uri);
    if (phone.fileSeconds == null) return null;
    return { width: 1080, height: 1920, duration: phone.fileSeconds, frameRate: 30, bitrate: 10_000_000, codec: "avc1", hdr: false, bytes: 1 };
  },
}));
vi.mock("@/utils/alert", () => ({
  showAlert: (title: string, message?: string, buttons?: { text: string; style?: string; onPress?: () => void }[]) => {
    phone.alerts.push({ title, message });
    phone.alertButtons.push((buttons ?? []).map((b) => b.text));
    phone.whileAlert?.();
    // iOS closes an alert only by one of its buttons: the one tapped, or the cancel one.
    const tapped = buttons?.find((b) => b.text === phone.alertTap) ?? buttons?.find((b) => b.style === "cancel");
    tapped?.onPress?.();
  },
}));
// What the roll's hook reads besides the library: the access iOS gave, the room's history, the tab's slide.
vi.mock("@/darkroom/access", () => ({
  readAccess: async () => phone.access,
  requestAccess: async () => phone.access,
  chooseMorePhotographs: async () => undefined,
  selectionSheetsOpened: () => 0,
  openPhotoSettings: () => undefined,
}));
vi.mock("@/darkroom/history", () => ({ developedAt: () => null }));
vi.mock("@/utils/appReturn", () => ({ onReturnFromBackground: () => () => undefined }));
vi.mock("@/post/settle", () => ({
  TAB_SETTLE_MS: 0,
  afterTabSettles: (run: () => void) => {
    const t = setTimeout(run, 0);
    return () => clearTimeout(t);
  },
  tabSettled: async () => undefined,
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

const { nativeRollSource, nativeSource } = await import("@/darkroom/nativeSource");
const { darkroomSource, rollSource } = await import("@/darkroom/source");
const { cellLabel, clipLength, clipWords, firstRange, isClip, mergeNewest, mergeOlder, nextRange, ROLL_FIRST, ROLL_PAGE } = await import("@/post/roll");
const { useRoll } = await import("@/post/useRoll");
const { openPrint, discardPrintCopy } = await import("@/post/openPrint");
const { pickFromLibrary } = await import("@/utils/pickForCompose");
const { clipTooLong } = await import("@/utils/composeDraft");
const { CLIP_OPEN_LONGEST_MS } = await import("@/utils/library");
const { gated, gatedWith } = await import("@/darkroom/discovery");
const { clipPostedAt, forgetPostedClips, noteClipPosted } = await import("@/darkroom/postedClips");
import type { Print } from "@/darkroom/types";

const HOUR = 3_600_000;
const NOW = new Date(2026, 11, 15, 12, 0).getTime();

function photo(id: string, hoursAgo: number, subtypes: string[] = []): FakeAsset {
  return { id, creationTime: NOW - hoursAgo * HOUR, mediaType: "photo", width: 4032, height: 3024, duration: 0, mediaSubtypes: subtypes };
}
function video(id: string, hoursAgo: number, seconds: number): FakeAsset {
  return { id, creationTime: NOW - hoursAgo * HOUR, mediaType: "video", width: 1080, height: 1920, duration: seconds, mediaSubtypes: [] };
}

/** The camera roll of the owner's example: photographs, and clips taken among them. */
function cameraRoll(): FakeAsset[] {
  return [
    photo("P-older", 30),
    video("V-beach", 5, 12.4),
    photo("P-lunch", 3),
    video("V-long", 8, 95),
    photo("P-screenshot", 2, ["screenshot"]),
    photo("P-newest", 1),
    video("V-newest-clip", 0.5, 7),
    photo("P-between", 6),
    // A voice memo is not a photograph or a clip, and the camera roll does not show it.
    { id: "A-memo", creationTime: NOW - 4 * HOUR, mediaType: "audio", width: 0, height: 0, duration: 30, mediaSubtypes: [] },
  ];
}

beforeEach(() => {
  phone.assets = cameraRoll();
  phone.calls.length = 0;
  phone.info = null;
  phone.infoAsked.length = 0;
  phone.copies.length = 0;
  phone.deleted.length = 0;
  phone.copyFails = false;
  phone.alerts.length = 0;
  phone.alertButtons.length = 0;
  phone.alertTap = null;
  phone.picked = null;
  phone.nextPicks.length = 0;
  phone.pickerOptions.length = 0;
  phone.access = "full";
  phone.holdAssets = false;
  phone.heldAssets.length = 0;
  phone.fileSeconds = null;
  phone.inspected.length = 0;
  phone.whileAlert = null;
  phone.whilePicking = null;
  forgetPostedClips();
});
afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// The roll's source
// ---------------------------------------------------------------------------

describe("the roll's source", () => {
  it("asks Photos for photographs and videos together, newest first, in one page", async () => {
    const page = await nativeRollSource.page({ range: firstRange(NOW), first: ROLL_FIRST, order: "desc" });
    expect(phone.calls).toHaveLength(1);
    expect(phone.calls[0]).toMatchObject({ mediaType: ["photo", "video"], sortBy: [["creationTime", false]], first: ROLL_FIRST });
    expect(page.prints.map((p) => p.id)).toEqual([
      "V-newest-clip",
      "P-newest",
      "P-screenshot",
      "P-lunch",
      "V-beach",
      "P-between",
      "V-long",
      "P-older",
    ]);
  });

  it("carries a clip's length with it, and nothing new on a photograph", async () => {
    const page = await nativeRollSource.page({ range: firstRange(NOW), first: ROLL_FIRST, order: "desc" });
    const byId = new Map(page.prints.map((p) => [p.id, p]));
    expect(byId.get("V-beach")).toMatchObject({ mediaType: "video", duration: 12.4, width: 1080, height: 1920, uri: "ph://V-beach" });
    expect(isClip(byId.get("V-beach")!)).toBe(true);
    const still = byId.get("P-lunch")!;
    expect(isClip(still)).toBe(false);
    expect("mediaType" in still).toBe(false);
    expect("duration" in still).toBe(false);
  });

  it("leaves the Memory Room's own source to photographs, asked by their own word", async () => {
    const page = await nativeSource.page({ range: firstRange(NOW), first: ROLL_FIRST, order: "desc" });
    expect(phone.calls[0]).toMatchObject({ mediaType: "photo" });
    expect(page.prints.every((p) => !isClip(p))).toBe(true);
    expect(page.prints.map((p) => p.id)).not.toContain("V-beach");
    // Five photographs; the roll counts its three clips with them, and never the voice memo.
    expect(await nativeSource.count(firstRange(NOW))).toBe(5);
    expect(await nativeRollSource.count(firstRange(NOW))).toBe(8);
  });

  it("is the roll's on the iPhone, and the room's is not", () => {
    expect(rollSource()).toBe(nativeRollSource);
    expect(darkroomSource()).toBe(nativeSource);
  });

  it("reads on past a page by time, the clips kept in their places among the photographs", async () => {
    // Pages of three: the merge keeps every clip and photograph once, newest first, however the pages cut.
    let prints: Print[] = [];
    const first = await nativeRollSource.page({ range: firstRange(NOW), first: 3, order: "desc" });
    prints = mergeNewest([], first);
    for (let guard = 0; guard < 10; guard++) {
      const range = nextRange(prints);
      if (!range) break;
      const page = await nativeRollSource.page({ range, first: 3, order: "desc" });
      const merged = mergeOlder(prints, page.prints);
      prints = merged.prints;
      if (!page.hasNextPage) break;
    }
    expect(prints.map((p) => p.id)).toEqual(["V-newest-clip", "P-newest", "P-screenshot", "P-lunch", "V-beach", "P-between", "V-long", "P-older"]);
    for (let i = 1; i < prints.length; i++) expect(prints[i - 1].takenAt).toBeGreaterThanOrEqual(prints[i].takenAt);
    expect(ROLL_PAGE).toBeGreaterThan(3);
  });
});

// ---------------------------------------------------------------------------
// The roll, as the tab holds it
// ---------------------------------------------------------------------------

type Roll = ReturnType<typeof useRoll>;
const settle = () => act(async () => new Promise<void>((r) => setTimeout(r, 5)));

async function drawRoll() {
  let roll: Roll | null = null;
  function Probe() {
    roll = useRoll(true);
    return null;
  }
  const root = createRoot(container());
  await act(async () => root.render(React.createElement(Probe)));
  await settle();
  await settle();
  return { roll: () => roll!, unmount: () => act(async () => root.unmount()) };
}

describe("the roll, as the tab holds it", () => {
  it("shows the clips among the photographs, newest first, screenshots left out under full access", async () => {
    const view = await drawRoll();
    const roll = view.roll();
    expect(roll.phase).toBe("ready");
    expect(roll.prints.map((p) => p.id)).toEqual(["V-newest-clip", "P-newest", "P-lunch", "V-beach", "P-between", "V-long", "P-older"]);
    // Only the roll's question was asked: photographs and videos together.
    expect(phone.calls.every((c) => JSON.stringify(c.mediaType) === JSON.stringify(["photo", "video"]))).toBe(true);
    await view.unmount();
  });

  it("selects the newest, a clip or a photograph, as it selects a photograph", async () => {
    const view = await drawRoll();
    expect(view.roll().selected?.id).toBe("V-newest-clip");
    await act(async () => view.roll().select("P-lunch"));
    expect(view.roll().selected?.id).toBe("P-lunch");
    // Post tapped again: the newest, which is the clip.
    await act(async () => view.roll().selectNewest());
    expect(view.roll().selected?.id).toBe("V-newest-clip");
    await view.unmount();
  });

  it("keeps a limited selection's clips too, as the member chose each one", async () => {
    phone.access = "limited";
    phone.assets = [video("V-chosen", 2, 20), photo("P-chosen", 3, ["screenshot"])];
    const view = await drawRoll();
    expect(view.roll().access).toBe("limited");
    expect(view.roll().prints.map((p) => p.id)).toEqual(["V-chosen", "P-chosen"]);
    await view.unmount();
  });

  it("asks through the Memory Room's own gate: never more than two questions of Photos outstanding between them", async () => {
    phone.holdAssets = true;
    // The room asks two things (its prints, and On this day's counting), and Photos has not answered.
    const room = gated(nativeSource);
    const dealt = room.page({ range: firstRange(NOW), first: 3, order: "desc" });
    const counted = room.count(firstRange(NOW));
    await new Promise((r) => setTimeout(r, 0));
    expect(phone.calls.map((c) => c.mediaType)).toEqual(["photo", "photo"]);
    // The roll's first page waits behind them: a third question is not put to Photos.
    const view = await drawRoll();
    expect(phone.calls).toHaveLength(2);
    expect(view.roll().prints).toEqual([]);
    // One answer comes, and the roll's page goes in its place.
    phone.heldAssets.shift()!();
    await settle();
    expect(phone.calls).toHaveLength(3);
    expect(phone.calls[2]).toMatchObject({ mediaType: ["photo", "video"] });
    phone.holdAssets = false;
    for (const go of phone.heldAssets.splice(0)) go();
    await dealt;
    await counted;
    await settle();
    await settle();
    expect(view.roll().prints.map((p) => p.id)[0]).toBe("V-newest-clip");
    // The roll's gate is the room's, found again as it was made.
    expect(gatedWith(nativeRollSource, nativeSource)).toBe(gatedWith(nativeRollSource, nativeSource));
    expect(gatedWith(nativeSource, nativeSource)).toBe(room);
    await view.unmount();
  });

  it("moves the selection off a clip once its post is confirmed, as off a photograph, in memory only", async () => {
    let roll: Roll | null = null;
    function Probe({ focused }: { focused: boolean }) {
      roll = useRoll(focused);
      return null;
    }
    const root = createRoot(container());
    const draw = async (focused: boolean) => {
      await act(async () => root.render(React.createElement(Probe, { focused })));
      await settle();
      await settle();
    };
    await draw(true);
    expect(roll!.selected?.id).toBe("V-newest-clip");
    // POST: the clip opens into the app's copy, and the editor takes it.
    phone.info = { localUri: LIBRARY_FILE };
    const params = await openPrint(roll!.selected!);
    expect(params?.mediaType).toBe("video");
    await draw(false);
    // The outbox, once the server has the post, names the file that went up.
    noteClipPosted(params!.uri, Date.now() + 1_000);
    await draw(true);
    // Back in front: the newest not yet posted.
    expect(roll!.selected?.id).toBe("P-newest");
    await act(async () => root.unmount());
  });
});

// ---------------------------------------------------------------------------
// A clip's length, in figures and in words
// ---------------------------------------------------------------------------

describe("a clip's length", () => {
  it("is written as the camera roll writes it, to the nearest second", () => {
    expect(clipLength(12.4)).toBe("0:12");
    expect(clipLength(7)).toBe("0:07");
    expect(clipLength(59.6)).toBe("1:00");
    expect(clipLength(65)).toBe("1:05");
    expect(clipLength(95)).toBe("1:35");
    expect(clipLength(754)).toBe("12:34");
    expect(clipLength(3723)).toBe("1:02:03");
    expect(clipLength(0)).toBe("0:00");
    expect(clipLength(undefined)).toBe("0:00");
    expect(clipLength(Number.NaN)).toBe("0:00");
  });

  it("shows 1:00 for every clip the editor takes, and 1:01 for the first it refuses", () => {
    for (const seconds of [59.5, 60, 60.4, 60.499]) {
      expect(clipLength(seconds), String(seconds)).toBe("1:00");
      expect(clipTooLong(seconds * 1000), String(seconds)).toBe(false);
    }
    expect(clipLength(60.5)).toBe("1:01");
    expect(clipTooLong(60.5 * 1000)).toBe(true);
  });

  it("is said in words to VoiceOver, its length before its date", () => {
    expect(clipWords(12.4)).toBe("12 seconds");
    expect(clipWords(1)).toBe("1 second");
    expect(clipWords(60)).toBe("1 minute");
    expect(clipWords(65)).toBe("1 minute 5 seconds");
    expect(clipWords(3723)).toBe("1 hour 2 minutes 3 seconds");
    expect(clipWords(0)).toBe("0 seconds");
    const at = new Date(2019, 9, 14, 18, 42).getTime();
    expect(cellLabel({ takenAt: at, mediaType: "video", duration: 12 })).toBe("Video, 12 seconds, October 14, 2019, 6:42 PM");
    expect(cellLabel({ takenAt: at })).toBe("Photograph, October 14, 2019, 6:42 PM");
  });
});

// ---------------------------------------------------------------------------
// A clip of the roll, opened
// ---------------------------------------------------------------------------

function clipPrint(seconds: number, id = "V-beach"): Print {
  return { id, uri: `ph://${id}`, width: 1080, height: 1920, takenAt: new Date(2026, 6, 4, 18, 32).getTime(), subtypes: [], mediaType: "video", duration: seconds };
}

const LIBRARY_FILE = "file:///var/mobile/Media/DCIM/100APPLE/IMG_0042.MOV";

describe("a clip of the roll, opened", () => {
  it("goes to the editor as a video, in a file of the app's own, with its size, length and date", async () => {
    phone.info = { localUri: LIBRARY_FILE, location: { latitude: 51.5, longitude: -0.12 }, exif: { GPSLatitude: 51.5 } };
    const params = await openPrint(clipPrint(12.4));
    expect(params).not.toBeNull();
    expect(params!.mediaType).toBe("video");
    expect(params).toMatchObject({ width: "1080", height: "1920", duration: "12", takenAt: new Date(2026, 6, 4, 18, 32).toISOString() });
    // Photos is asked once, and may bring the clip down from iCloud.
    expect(phone.infoAsked).toEqual([{ id: "V-beach", options: { shouldDownloadFromNetwork: true } }]);
    // The library's file is copied into the app's caches, and the editor is handed the copy.
    expect(phone.copies).toHaveLength(1);
    expect(phone.copies[0].from).toBe(LIBRARY_FILE);
    expect(phone.copies[0].to.startsWith(`${CACHES}roll-clips/`)).toBe(true);
    expect(phone.copies[0].to.endsWith(".mov")).toBe(true);
    expect(params!.uri).toBe(phone.copies[0].to);
  });

  it("hands on nothing of Photos' answer but the file, and no identifier to read its place by", async () => {
    phone.info = { localUri: LIBRARY_FILE, location: { latitude: 51.5, longitude: -0.12 }, exif: { GPSLatitude: 51.5 } };
    const params = await openPrint(clipPrint(12));
    expect(Object.keys(params!).sort()).toEqual(["duration", "height", "mediaType", "takenAt", "uri", "width"]);
    expect(JSON.stringify(params)).not.toMatch(/latitude|longitude|GPS|V-beach/i);
  });

  it("takes a clip of the full minute, as the picker does", async () => {
    phone.info = { localUri: LIBRARY_FILE };
    const params = await openPrint(clipPrint(60.4));
    expect(params?.duration).toBe("60");
    expect(phone.alerts).toEqual([]);
  });

  it("refuses a clip over the minute in VIDEO's own words, with TRIM, before its file is asked for", async () => {
    phone.info = { localUri: LIBRARY_FILE };
    expect(await openPrint(clipPrint(95))).toBeNull();
    expect(phone.alerts).toEqual([{ title: "Too long", message: "Videos on VINTAGE are at most 60 seconds. Trim this one and try again." }]);
    expect(phone.alertButtons).toEqual([["Cancel", "Trim"]]);
    // Photos was asked once how long it is now, over its own millisecond; never for its file.
    const at = clipPrint(95).takenAt;
    expect(phone.calls).toEqual([{ mediaType: "video", createdAfter: at - 1, createdBefore: at + 1, first: expect.any(Number) }]);
    expect(phone.infoAsked).toEqual([]);
    expect(phone.copies).toEqual([]);
    // CANCEL opens nothing.
    expect(phone.pickerOptions).toEqual([]);
    // The same words LIBRARY's picker says for one.
    phone.alerts.length = 0;
    phone.picked = { uri: "file:///picked/long.mov", type: "video", width: 1080, height: 1920, duration: 95_000 };
    expect(await pickFromLibrary("any")).toBeNull();
    expect(phone.alerts).toEqual([{ title: "Too long", message: "Videos on VINTAGE are at most 60 seconds. Trim this one and try again." }]);
  });

  it("opens a clip the member has trimmed in Photos since the roll read its length", async () => {
    // The roll read 1:35 further down, and kept it; in Photos it is 42 seconds now. Another clip of the same
    // millisecond (a burst of two) is told apart by its identifier.
    const print = clipPrint(95);
    phone.assets = [
      { ...video("V-beach", 0, 42), creationTime: print.takenAt },
      { ...video("V-twin", 0, 300), creationTime: print.takenAt },
    ];
    phone.info = { localUri: LIBRARY_FILE };
    const params = await openPrint(print);
    expect(phone.alerts).toEqual([]);
    expect(params).toMatchObject({ mediaType: "video", duration: "42" });
    expect(phone.infoAsked).toHaveLength(1);
  });

  it("still refuses one Photos says is over the minute, and one Photos no longer has", async () => {
    const print = clipPrint(95);
    phone.assets = [{ ...video("V-beach", 0, 95), creationTime: print.takenAt }];
    expect(await openPrint(print)).toBeNull();
    expect(phone.alerts.map((a) => a.title)).toEqual(["Too long"]);
    phone.assets = [];
    expect(await openPrint(print)).toBeNull();
    expect(phone.alerts.map((a) => a.title)).toEqual(["Too long", "Too long"]);
    expect(phone.infoAsked).toEqual([]);
  });

  it("opens the iPhone's trimmer from TRIM, and the trimmed clip goes to the editor instead", async () => {
    phone.alertTap = "Trim";
    phone.picked = { uri: "file:///picked/trimmed.mov", type: "video", width: 1080, height: 1920, duration: 59_800 };
    const params = await openPrint(clipPrint(95));
    expect(phone.pickerOptions).toEqual([{ mediaTypes: ["videos"], allowsEditing: true, quality: 1, videoMaxDuration: 60, exif: false }]);
    expect(params).toMatchObject({ uri: "file:///picked/trimmed.mov", mediaType: "video", duration: "60" });
    // The roll's clip itself was never asked for.
    expect(phone.infoAsked).toEqual([]);
  });

  it("opens the trimmer from TRIM though the app went to the background while \"Too long\" was up, and says first it is a picker", async () => {
    // The member reads "Too long", goes to Photos and back: the tab's stop has fired by the time TRIM is tapped.
    const stop = new AbortController();
    const told: string[] = [];
    phone.alertTap = "Trim";
    phone.whileAlert = () => stop.abort();
    phone.whilePicking = () => told.push("the trimmer opens");
    phone.picked = { uri: "file:///picked/trimmed.mov", type: "video", width: 1080, height: 1920, duration: 59_800 };
    const params = await openPrint(clipPrint(95), stop.signal, () => told.push("a picker from here"));
    expect(params).toMatchObject({ uri: "file:///picked/trimmed.mov", mediaType: "video", duration: "60" });
    // The tab is told before the trimmer opens, so its stop no longer reaches what the trimmer hands back.
    expect(told).toEqual(["a picker from here", "the trimmer opens"]);
    expect(phone.pickerOptions).toEqual([{ mediaTypes: ["videos"], allowsEditing: true, quality: 1, videoMaxDuration: 60, exif: false }]);
  });

  it("hands on the trimmer's clip though the app went to the background while the trimmer was open", async () => {
    const stop = new AbortController();
    phone.alertTap = "Trim";
    phone.whilePicking = () => stop.abort();
    phone.picked = { uri: "file:///picked/trimmed.mov", type: "video", width: 1080, height: 1920, duration: 42_000 };
    const params = await openPrint(clipPrint(95), stop.signal, () => undefined);
    expect(params).toMatchObject({ uri: "file:///picked/trimmed.mov", mediaType: "video", duration: "42" });
  });

  it("still opens nothing, and asks nothing, once the tab has stopped it before \"Too long\" is said", async () => {
    const stop = new AbortController();
    stop.abort();
    expect(await openPrint(clipPrint(95), stop.signal, () => undefined)).toBeNull();
    expect(phone.alerts).toEqual([]);
    expect(phone.pickerOptions).toEqual([]);
  });

  it("refuses a slow-motion clip whose file plays past the minute, though Photos says fifteen seconds, and deletes the file", async () => {
    // Photos' length is the clip's as it was filmed; the library writes it out, into the app's caches, at the length it plays, slowed.
    const written = `${CACHES}MediaLibrary/slowMoVideo-12.mov`.replace("file://", "");
    phone.info = { localUri: written };
    phone.fileSeconds = 75;
    expect(await openPrint(clipPrint(15))).toBeNull();
    // The file the post would carry was the one read.
    expect(phone.inspected).toEqual([`file://${written}`]);
    expect(phone.alerts).toEqual([{ title: "Too long", message: "Videos on VINTAGE are at most 60 seconds. Trim this one and try again." }]);
    expect(phone.alertButtons).toEqual([["Cancel", "Trim"]]);
    expect(phone.deleted).toEqual([`file://${written}`]);
  });

  it("deletes its own copy of a clip whose file is too long, never the library's, and opens the trimmer from TRIM", async () => {
    phone.info = { localUri: LIBRARY_FILE };
    phone.fileSeconds = 75;
    phone.alertTap = "Trim";
    phone.picked = { uri: "file:///picked/trimmed.mov", type: "video", width: 1080, height: 1920, duration: 59_800 };
    const params = await openPrint(clipPrint(15));
    expect(params).toMatchObject({ uri: "file:///picked/trimmed.mov", duration: "60" });
    expect(phone.copies).toHaveLength(1);
    expect(phone.deleted).toEqual([phone.copies[0].to]);
    expect(phone.deleted).not.toContain(LIBRARY_FILE);
  });

  it("gives the post the length its file plays, not the length Photos said", async () => {
    phone.info = { localUri: LIBRARY_FILE };
    phone.fileSeconds = 15;
    expect(await openPrint(clipPrint(15))).toMatchObject({ mediaType: "video", duration: "15" });
    // A slow-motion clip of fifteen seconds that plays for forty, slowed: forty, inside the minute.
    phone.fileSeconds = 40;
    expect(await openPrint(clipPrint(15))).toMatchObject({ mediaType: "video", duration: "40" });
    expect(phone.alerts).toEqual([]);
    expect(phone.inspected).toEqual(phone.copies.map((c) => c.to));
    // Where the file cannot be read for its length, Photos' is taken.
    phone.fileSeconds = null;
    expect(await openPrint(clipPrint(12.4))).toMatchObject({ duration: "12" });
  });

  it("says, after the fact, that one could not be opened: iCloud only when no file came", async () => {
    phone.info = { localUri: null };
    expect(await openPrint(clipPrint(12))).toBeNull();
    expect(phone.alerts).toEqual([{ title: "Couldn’t open that one", message: "It may still be in iCloud. Try again in a moment." }]);
    // Photos refusing outright (a slow-motion clip it could not write out): no wait mends that, and LIBRARY may.
    phone.alerts.length = 0;
    phone.info = new Error("ExportSessionFailedException");
    expect(await openPrint(clipPrint(12))).toBeNull();
    expect(phone.alerts).toEqual([{ title: "Couldn’t open that one", message: "It couldn’t be read here. Try again in a moment, or choose it in Library." }]);
    phone.alerts.length = 0;
    phone.info = { localUri: LIBRARY_FILE };
    phone.copyFails = true;
    expect(await openPrint(clipPrint(12))).toBeNull();
    expect(phone.alerts).toEqual([{ title: "Couldn’t open that one", message: "It couldn’t be read here. Try again in a moment, or choose it in Library." }]);
  });

  it("notes, in memory only, which clip each copy came from, so a confirmed post names it", async () => {
    phone.info = { localUri: LIBRARY_FILE };
    const params = await openPrint(clipPrint(12));
    expect(clipPostedAt("V-beach")).toBeNull();
    // A file the roll did not open says nothing.
    noteClipPosted("file:///picked/clip.mov", 1_000);
    expect(clipPostedAt("V-beach")).toBeNull();
    noteClipPosted(params!.uri, 2_000);
    expect(clipPostedAt("V-beach")).toBe(2_000);
    // Quitting the app forgets it.
    forgetPostedClips();
    expect(clipPostedAt("V-beach")).toBeNull();
  });

  it("opens nothing, and says nothing, once the tab has stopped it, and never deletes the library's own file", async () => {
    const stop = new AbortController();
    let answer: (v: unknown) => void = () => undefined;
    phone.info = () => new Promise((resolve) => (answer = resolve));
    const opening = openPrint(clipPrint(12), stop.signal);
    await new Promise((r) => setTimeout(r, 0));
    stop.abort();
    expect(await opening).toBeNull();
    answer({ localUri: LIBRARY_FILE });
    await new Promise((r) => setTimeout(r, 0));
    expect(phone.copies).toEqual([]);
    expect(phone.alerts).toEqual([]);
    expect(phone.deleted).not.toContain(LIBRARY_FILE);
  });

  it("deletes its own copy when the tab lets the clip go, and only its own", async () => {
    phone.info = { localUri: LIBRARY_FILE };
    const params = await openPrint(clipPrint(12));
    discardPrintCopy(params!.uri);
    expect(phone.deleted).toEqual([params!.uri]);
    discardPrintCopy(LIBRARY_FILE);
    expect(phone.deleted).toEqual([params!.uri]);
  });

  it("uses a slow-motion clip the library wrote out into the app's caches as it is, without a second copy", async () => {
    // The library writes these as a bare path.
    const written = `${CACHES}MediaLibrary/slowMoVideo-7.mov`.replace("file://", "");
    phone.info = { localUri: written };
    const params = await openPrint(clipPrint(9));
    expect(params?.uri).toBe(`file://${written}`);
    expect(phone.copies).toEqual([]);
    discardPrintCopy(params!.uri);
    expect(phone.deleted).toEqual([`file://${written}`]);
  });

  it("waits for iCloud no longer than its bound, then says the clip may still be there", async () => {
    vi.useFakeTimers();
    phone.info = () => new Promise(() => undefined);
    const opening = openPrint(clipPrint(12));
    await vi.advanceTimersByTimeAsync(CLIP_OPEN_LONGEST_MS - 1);
    let done = false;
    void opening.then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await opening).toBeNull();
    expect(phone.alerts).toEqual([{ title: "Couldn’t open that one", message: "It may still be in iCloud. Try again in a moment." }]);
  });
});

// ---------------------------------------------------------------------------
// LIBRARY's picker
// ---------------------------------------------------------------------------

describe("LIBRARY's picker", () => {
  it("offers photographs and videos together, and hands a picked clip on as a video", async () => {
    phone.picked = { uri: "file:///picked/clip.mov", type: "video", width: 1080, height: 1920, duration: 12_000, assetId: "V1" };
    const params = await pickFromLibrary("any");
    expect(phone.pickerOptions[0]).toMatchObject({ mediaTypes: ["images", "videos"], allowsEditing: false });
    expect(params).toMatchObject({ uri: "file:///picked/clip.mov", mediaType: "video", duration: "12" });
  });

  it("deletes the picker's copy of a clip it refuses as too long, from the app's caches only", async () => {
    // The picker hands a clip over as a whole copy in the app's caches, an iCloud download perhaps.
    const copy = `${CACHES}ImagePicker/6F1C2A.mov`;
    phone.picked = { uri: copy, type: "video", width: 1080, height: 1920, duration: 95_000 };
    expect(await pickFromLibrary("any")).toBeNull();
    expect(phone.alerts.map((a) => a.title)).toEqual(["Too long"]);
    expect(phone.deleted).toEqual([copy]);
    // A file anywhere else is not the app's to delete.
    phone.deleted.length = 0;
    phone.picked = { uri: "file:///picked/long.mov", type: "video", width: 1080, height: 1920, duration: 95_000 };
    expect(await pickFromLibrary("any")).toBeNull();
    expect(phone.deleted).toEqual([]);
  });

  it("deletes the refused clip's copy and keeps the trimmer's, when TRIM is chosen", async () => {
    const long = `${CACHES}ImagePicker/LONG.mov`;
    const trimmed = `${CACHES}ImagePicker/TRIMMED.mov`;
    phone.alertTap = "Trim";
    phone.picked = { uri: long, type: "video", width: 1080, height: 1920, duration: 95_000 };
    phone.nextPicks.push({ uri: trimmed, type: "video", width: 1080, height: 1920, duration: 59_800 });
    expect(await pickFromLibrary("any")).toMatchObject({ uri: trimmed, duration: "60" });
    expect(phone.deleted).toEqual([long]);
  });

  it("keeps a picked clip within the minute where the picker wrote it, for the editor", async () => {
    const copy = `${CACHES}ImagePicker/SHORT.mov`;
    phone.picked = { uri: copy, type: "video", width: 1080, height: 1920, duration: 12_000 };
    expect(await pickFromLibrary("any")).toMatchObject({ uri: copy });
    expect(phone.deleted).toEqual([]);
  });

  it("hands a picked photograph on as a photograph, prepared for the editor", async () => {
    phone.picked = { uri: "file:///picked/IMG_1.heic", type: "image", width: 4032, height: 3024 };
    const params = await pickFromLibrary("any");
    expect(params).toMatchObject({ uri: "file:///picked/IMG_1.heic.prepared.jpg", mediaType: "photo", duration: "0" });
  });
});
