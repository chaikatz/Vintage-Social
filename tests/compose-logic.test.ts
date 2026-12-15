import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLIP_LENGTH_GRACE_MS,
  authorFrom,
  bakesOnScreen,
  buildPostDraft,
  clampDurationSeconds,
  clipSeconds,
  clipTooLong,
  createShareGuard,
  developForPost,
  placeOf,
  type ComposeChoices,
  type Developed,
  type DevelopInput,
} from "@/utils/composeDraft";
import type { PostDraft } from "@/uploads";

/**
 * The compose screen's hand-over to the outbox, without a phone: the clip
 * length the posts table accepts, the guard against a second tap, the
 * develop decision for each kind of post, the draft built from the
 * choices frozen at the tap, the picker's refusal to pass on a
 * photograph the renderer cannot read, and the library's way into the
 * editor going the same way. A last block reads compose itself, for the
 * renderer layout that has regressed once already, the sizes its copies
 * are made at, and the files it leaves behind.
 */

const phone = vi.hoisted(() => ({
  picked: null as null | Record<string, unknown>,
  /** Picks after the first, in order (the trimmer's, after a TRIM); once empty, `picked` again. */
  nextPicks: [] as Record<string, unknown>[],
  pickerOptions: [] as Record<string, unknown>[],
  /** The buttons each alert offered, by their words; and which the member taps (none: the cancel one). */
  alertButtons: [] as string[][],
  alertTap: null as string | null,
  prepareCalls: [] as { uri: string; opts: Record<string, unknown> }[],
  /** Each call takes the next answer; a function is called, an Error is thrown. */
  prepareAnswers: [] as unknown[],
  alerts: [] as { title: string; message?: string }[],
  /** What the photo library says about an asset; an Error is thrown. */
  assetInfo: null as null | Error | Record<string, unknown>,
  /** The Memory Room's module, when the binary has it; and what its develop answers (a function is called). */
  library: null as null | object,
  develops: [] as { id: string; opts: Record<string, unknown> }[],
  developAnswer: null as unknown,
  cancelled: [] as string[],
  /** The module's progress listeners: a fraction for a request id. */
  progress: new Set<(requestId: string, fraction: number) => void>(),
  /** Files on the phone, and those deleted. */
  files: new Set<string>(),
  deleted: [] as string[],
}));

vi.mock("@/darkroom/nativeLibrary", () => ({
  libraryModule: () => phone.library,
  developImage: async (_mod: unknown, id: string, opts: Record<string, unknown>) => {
    phone.develops.push({ id, opts });
    const answer = phone.developAnswer;
    return typeof answer === "function" ? answer() : answer;
  },
  cancelDevelop: (_mod: unknown, requestId: string) => {
    phone.cancelled.push(requestId);
  },
  onDevelopProgress: (_mod: unknown, requestId: string, listener: (fraction: number) => void) => {
    const heard = (id: string, fraction: number) => {
      if (id === requestId) listener(fraction);
    };
    phone.progress.add(heard);
    return () => void phone.progress.delete(heard);
  },
}));

vi.mock("expo-file-system", () => ({
  File: class {
    constructor(public uri: string) {}
    get exists() {
      return phone.files.has(this.uri);
    }
    delete() {
      phone.files.delete(this.uri);
      phone.deleted.push(this.uri);
    }
  },
  Paths: { cache: { uri: "file:///caches/" } },
}));
// No video module: a clip's file is not read for its length here.
vi.mock("@/filters/bakeVideo", () => ({ inspectVideo: async () => null }));

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  Alert: { alert: () => undefined },
}));

vi.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: async (options: Record<string, unknown>) => {
    const picked = phone.pickerOptions.length > 0 && phone.nextPicks.length > 0 ? phone.nextPicks.shift()! : phone.picked;
    phone.pickerOptions.push(options);
    return picked ? { canceled: false, assets: [picked] } : { canceled: true, assets: [] };
  },
  launchCameraAsync: async (options: Record<string, unknown>) => {
    phone.pickerOptions.push(options);
    return phone.picked ? { canceled: false, assets: [phone.picked] } : { canceled: true, assets: [] };
  },
  requestCameraPermissionsAsync: async () => ({ granted: true }),
}));

vi.mock("@/media/nativeMedia", () => ({
  prepareImage: async (uri: string, opts: Record<string, unknown>) => {
    phone.prepareCalls.push({ uri, opts });
    const answer = phone.prepareAnswers.shift();
    if (answer instanceof Error) throw answer;
    if (answer !== undefined) return answer;
    return { uri: `${uri}.prepared.jpg`, width: 2048, height: 1536 };
  },
}));

vi.mock("expo-media-library", () => ({
  getAssetInfoAsync: async () => {
    if (phone.assetInfo instanceof Error) throw phone.assetInfo;
    return phone.assetInfo;
  },
}));

vi.mock("@/utils/captureDate", () => ({
  captureDateForAsset: async () => null,
}));

vi.mock("@/utils/alert", () => ({
  showAlert: (title: string, message?: string, buttons?: { text: string; style?: string; onPress?: () => void }[]) => {
    phone.alerts.push({ title, message });
    phone.alertButtons.push((buttons ?? []).map((b) => b.text));
    // iOS closes an alert only by one of its buttons: the one tapped, or the cancel one.
    const tapped = buttons?.find((b) => b.text === phone.alertTap) ?? buttons?.find((b) => b.style === "cancel");
    tapped?.onPress?.();
  },
}));

beforeEach(() => {
  phone.picked = null;
  phone.nextPicks.length = 0;
  phone.alertButtons.length = 0;
  phone.alertTap = null;
  phone.pickerOptions.length = 0;
  phone.prepareCalls.length = 0;
  phone.prepareAnswers.length = 0;
  phone.alerts.length = 0;
  phone.assetInfo = null;
  phone.library = null;
  phone.develops.length = 0;
  phone.developAnswer = null;
  phone.cancelled.length = 0;
  phone.progress.clear();
  phone.files.clear();
  phone.deleted.length = 0;
});

// ---------------------------------------------------------------------------
// The clip's length
// ---------------------------------------------------------------------------

describe("a clip's length", () => {
  it("is held to the 1 to 60 whole seconds the posts table accepts", () => {
    expect(clampDurationSeconds(12)).toBe(12);
    expect(clampDurationSeconds(0.3)).toBe(1);
    expect(clampDurationSeconds(60)).toBe(60);
    // The old rounding turned these into 61, which the insert refused after the upload.
    expect(clampDurationSeconds(60.6)).toBe(60);
    expect(clampDurationSeconds(61)).toBe(60);
    expect(clampDurationSeconds(600)).toBe(60);
  });

  it("reads the route's string parameter the same way", () => {
    expect(clampDurationSeconds("12")).toBe(12);
    expect(clampDurationSeconds("61")).toBe(60);
    expect(clampDurationSeconds("0")).toBeNull();
    expect(clampDurationSeconds("")).toBeNull();
    expect(clampDurationSeconds("soon")).toBeNull();
  });

  it("stays unknown rather than inventing a length", () => {
    for (const unknown of [null, undefined, 0, -3, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(clampDurationSeconds(unknown)).toBeNull();
    }
  });

  it("turns the picker's milliseconds into the editor's parameter", () => {
    expect(clipSeconds(12_000)).toBe(12);
    expect(clipSeconds(400)).toBe(1);
    expect(clipSeconds(60_600)).toBe(60);
    expect(clipSeconds(null)).toBe(0);
    expect(clipSeconds(undefined)).toBe(0);
    expect(clipSeconds(0)).toBe(0);
  });

  it("refuses only what is longer than the minute, allowing the trimmer its last frames", () => {
    expect(clipTooLong(59_000)).toBe(false);
    expect(clipTooLong(60_000)).toBe(false);
    expect(clipTooLong(60_000 + CLIP_LENGTH_GRACE_MS)).toBe(false);
    expect(clipTooLong(60_000 + CLIP_LENGTH_GRACE_MS + 1)).toBe(true);
    expect(clipTooLong(61_000)).toBe(true);
    expect(clipTooLong(null)).toBe(false);
    expect(clipTooLong(undefined)).toBe(false);
  });

  it("never lets through a clip whose stored length the table would refuse", () => {
    for (let ms = 0; ms <= 62_000; ms += 50) {
      if (clipTooLong(ms)) continue;
      const seconds = clampDurationSeconds(clipSeconds(ms));
      if (seconds != null) {
        expect(seconds).toBeGreaterThanOrEqual(1);
        expect(seconds).toBeLessThanOrEqual(60);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// One post per tap
// ---------------------------------------------------------------------------

describe("the Share guard", () => {
  it("lets one tap through and refuses the second, before anything renders", () => {
    const guard = createShareGuard();
    expect(guard.state).toBe("idle");
    expect(guard.begin()).toBe(true);
    expect(guard.state).toBe("sharing");
    expect(guard.begin()).toBe(false);
    expect(guard.begin()).toBe(false);
  });

  it("opens again when the post could not be kept, so the member can try once more", () => {
    const guard = createShareGuard();
    guard.begin();
    guard.fail();
    expect(guard.state).toBe("idle");
    expect(guard.begin()).toBe(true);
  });

  it("stays shut once the outbox has the post", () => {
    const guard = createShareGuard();
    guard.begin();
    guard.succeed();
    expect(guard.state).toBe("shared");
    expect(guard.begin()).toBe(false);
    // A late failure from anywhere cannot reopen a screen whose post is gone.
    guard.fail();
    expect(guard.state).toBe("shared");
    expect(guard.begin()).toBe(false);
  });

  it("does not count a post that was never begun", () => {
    const guard = createShareGuard();
    guard.succeed();
    expect(guard.state).toBe("idle");
    guard.fail();
    expect(guard.state).toBe("idle");
  });

  it("keeps each screen's guard to itself", () => {
    const a = createShareGuard();
    const b = createShareGuard();
    a.begin();
    expect(b.begin()).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Developing
// ---------------------------------------------------------------------------

const PHOTO: DevelopInput = {
  kind: "photo",
  uri: "file:///editor/picked.jpg",
  width: 2048,
  height: 1536,
  filterId: "archive",
  renderFailed: false,
  canBakeVideo: true,
  demo: false,
};

const BAKED = { uri: "file:///caches/GLView/baked.jpeg", width: 1440, height: 1080 };

describe("what has to wait for the renderer", () => {
  it("is only a photograph with a film it could read", () => {
    expect(bakesOnScreen(PHOTO)).toBe(true);
    expect(bakesOnScreen({ ...PHOTO, filterId: "none" })).toBe(false);
    expect(bakesOnScreen({ ...PHOTO, renderFailed: true })).toBe(false);
    expect(bakesOnScreen({ ...PHOTO, kind: "video" })).toBe(false);
  });
});

describe("developing a post", () => {
  it("leaves None as it is, baked by definition, without touching the renderer", async () => {
    const bake = vi.fn(async () => BAKED);
    const out = await developForPost({ ...PHOTO, filterId: "none" }, bake);
    expect(bake).not.toHaveBeenCalled();
    expect(out).toEqual({
      sourceUri: PHOTO.uri,
      sourceWidth: 2048,
      sourceHeight: 1536,
      filterBaked: true,
      bakeVideo: false,
    });
  });

  it("posts a film's bake at the bake's own size", async () => {
    const bake = vi.fn(async () => BAKED);
    const out = await developForPost(PHOTO, bake);
    expect(bake).toHaveBeenCalledTimes(1);
    expect(out).toEqual({ sourceUri: BAKED.uri, sourceWidth: 1440, sourceHeight: 1080, filterBaked: true, bakeVideo: false });
  });

  it("posts the photograph unbaked when the bake fails, rather than losing the post", async () => {
    const out = await developForPost(PHOTO, async () => {
      throw Object.assign(new Error("EXGLContext not found"), { code: "E_GL_BAD_VIEW_TAG" });
    });
    expect(out).toEqual({ sourceUri: PHOTO.uri, sourceWidth: 2048, sourceHeight: 1536, filterBaked: false, bakeVideo: false });
  });

  it("treats a renderer that is gone, or a bake with nothing in it, as a failed bake", async () => {
    const answers = [undefined, null, { uri: "", width: 1440, height: 1080 }, { uri: BAKED.uri, width: 0, height: 1080 }];
    for (const answer of answers) {
      const out = await developForPost(PHOTO, async () => answer as never);
      expect(out.filterBaked).toBe(false);
      expect(out.sourceUri).toBe(PHOTO.uri);
    }
  });

  it("never bakes a photograph the renderer could not read", async () => {
    const bake = vi.fn(async () => BAKED);
    const out = await developForPost({ ...PHOTO, renderFailed: true }, bake);
    expect(bake).not.toHaveBeenCalled();
    expect(out.filterBaked).toBe(false);
    expect(out.sourceUri).toBe(PHOTO.uri);
  });

  it("hands a clip over as picked, with the native bake left to the outbox where the build has one", async () => {
    const bake = vi.fn(async () => BAKED);
    const clip: DevelopInput = { ...PHOTO, kind: "video", uri: "file:///picked/clip.mov", width: 1080, height: 1920 };
    const cases: [boolean, boolean, boolean][] = [
      [true, false, true],
      [true, true, false],
      [false, false, false],
      [false, true, false],
    ];
    for (const [canBakeVideo, demo, expected] of cases) {
      const out = await developForPost({ ...clip, canBakeVideo, demo }, bake);
      expect(out).toEqual({
        sourceUri: clip.uri,
        sourceWidth: 1080,
        sourceHeight: 1920,
        filterBaked: false,
        bakeVideo: expected,
      });
    }
    expect(bake).not.toHaveBeenCalled();
  });

  it("keeps an unknown size unknown", async () => {
    const out = await developForPost({ ...PHOTO, filterId: "none", width: null, height: 0 }, async () => BAKED);
    expect(out.sourceWidth).toBeNull();
    expect(out.sourceHeight).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The draft
// ---------------------------------------------------------------------------

const AUTHOR = { id: "user-1", username: "june", full_name: "June Lark", avatar_url: "user-1/a.jpg" };

function choices(over: Partial<ComposeChoices> = {}): ComposeChoices {
  return {
    postId: "8d3f2c44-0b9e-4c1e-9a55-3f0e2a7b1c90",
    userId: "user-1",
    kind: "photo",
    duration: "0",
    filterId: "archive",
    showDateStamp: true,
    caption: "  Leith, late  ",
    takenAt: "2026-06-14T18:22:00.000Z",
    place: { kind: "place", fields: { location: "The Shore", place_id: "apple:123", lat: 55.976, lng: -3.17 } },
    tagIds: ["user-2", "user-3"],
    tagNames: { "user-2": "ansel", "user-3": "tomas" },
    assetId: "ASSET-1",
    author: AUTHOR,
    ...over,
  };
}

const DEVELOPED: Developed = {
  sourceUri: BAKED.uri,
  sourceWidth: 1440,
  sourceHeight: 1080,
  filterBaked: true,
  bakeVideo: false,
};

/** Every field of the outbox's PostDraft, so a draft can be checked against the shared contract. */
const DRAFT_KEYS: (keyof PostDraft)[] = [
  "id",
  "userId",
  "kind",
  "sourceUri",
  "sourceWidth",
  "sourceHeight",
  "durationSeconds",
  "filterId",
  "filterBaked",
  "bakeVideo",
  "showDateStamp",
  "caption",
  "takenAt",
  "location",
  "lat",
  "lng",
  "placeId",
  "tagIds",
  "tagNames",
  "assetId",
  "author",
];

describe("the draft handed to the outbox", () => {
  it("carries every choice as it stood at the tap", () => {
    const draft = buildPostDraft(choices(), DEVELOPED);
    expect(draft).toEqual({
      id: "8d3f2c44-0b9e-4c1e-9a55-3f0e2a7b1c90",
      userId: "user-1",
      kind: "photo",
      sourceUri: BAKED.uri,
      sourceWidth: 1440,
      sourceHeight: 1080,
      durationSeconds: null,
      filterId: "archive",
      filterBaked: true,
      bakeVideo: false,
      showDateStamp: true,
      caption: "Leith, late",
      takenAt: "2026-06-14T18:22:00.000Z",
      location: "The Shore",
      lat: 55.976,
      lng: -3.17,
      placeId: "apple:123",
      tagIds: ["user-2", "user-3"],
      tagNames: { "user-2": "ansel", "user-3": "tomas" },
      assetId: "ASSET-1",
      author: AUTHOR,
    });
    expect(Object.keys(draft).sort()).toEqual([...DRAFT_KEYS].sort());
  });

  it("keeps the same id however many times the draft is built", () => {
    const a = buildPostDraft(choices(), DEVELOPED);
    const b = buildPostDraft(choices(), { ...DEVELOPED, filterBaked: false, sourceUri: "file:///editor/picked.jpg" });
    expect(a.id).toBe(b.id);
  });

  it("is a copy: changing the screen's state afterwards cannot reach a queued post", () => {
    const tagIds = ["user-2"];
    const author = { ...AUTHOR };
    const draft = buildPostDraft(choices({ tagIds, author }), DEVELOPED);
    tagIds.push("user-9");
    author.username = "someone-else";
    expect(draft.tagIds).toEqual(["user-2"]);
    expect(draft.author.username).toBe("june");
  });

  it("keeps the names of those tagged, theirs only, as a copy", () => {
    const tagNames: Record<string, string> = { "user-2": "ansel", "user-9": "not-tagged" };
    const draft = buildPostDraft(choices({ tagIds: ["user-2", "user-3"], tagNames }), DEVELOPED);
    tagNames["user-2"] = "someone-else";
    expect(draft.tagNames).toEqual({ "user-2": "ansel" });
    expect(buildPostDraft(choices({ tagNames: undefined }), DEVELOPED).tagNames).toEqual({});
  });

  it("tags each member once, in the order chosen", () => {
    const draft = buildPostDraft(choices({ tagIds: ["user-3", "user-2", "user-3"] }), DEVELOPED);
    expect(draft.tagIds).toEqual(["user-3", "user-2"]);
  });

  it("holds a place's name to what the post can keep before anything goes up", () => {
    const long = "The Grand Old Harbour Hotel by the Water, with Its Gardens, Terrace Bar and Long Pier";
    const draft = buildPostDraft(
      choices({ place: { kind: "place", fields: { location: long, place_id: "apple:1", lat: 55.97, lng: -3.17 } } }),
      DEVELOPED,
    );
    expect(Array.from(draft.location ?? "")).toHaveLength(80);
    expect(long.startsWith(draft.location!)).toBe(true);
    expect(draft.placeId).toBe("apple:1");
  });

  it("stores words alone with no point on the map", () => {
    const draft = buildPostDraft(choices({ place: { kind: "text", text: "  Leith  " } }), DEVELOPED);
    expect([draft.location, draft.lat, draft.lng, draft.placeId]).toEqual(["Leith", null, null, null]);
    expect(placeOf({ kind: "text", text: "   " })).toEqual({ location: null, lat: null, lng: null, placeId: null });
    expect(placeOf(null)).toEqual({ location: null, lat: null, lng: null, placeId: null });
  });

  it("stores no capture date, asset or caption rather than empty strings", () => {
    const draft = buildPostDraft(choices({ takenAt: "", assetId: "", caption: "   " }), DEVELOPED);
    expect(draft.takenAt).toBeNull();
    expect(draft.assetId).toBeNull();
    expect(draft.caption).toBe("");
    expect(buildPostDraft(choices({ takenAt: undefined, assetId: undefined }), DEVELOPED).takenAt).toBeNull();
  });

  it("gives a photograph no length, whatever the route said", () => {
    expect(buildPostDraft(choices({ duration: "12" }), DEVELOPED).durationSeconds).toBeNull();
  });

  it("holds a clip's length to the table's 1 to 60 and leaves its film to the native bake", () => {
    const clip: Developed = {
      sourceUri: "file:///picked/clip.mov",
      sourceWidth: 1080,
      sourceHeight: 1920,
      filterBaked: true,
      bakeVideo: true,
    };
    const draft = buildPostDraft(choices({ kind: "video", duration: "61" }), clip);
    expect(draft.kind).toBe("video");
    expect(draft.durationSeconds).toBe(60);
    // The pixels of a picked clip carry no film yet, whatever developing said.
    expect(draft.filterBaked).toBe(false);
    expect(draft.bakeVideo).toBe(true);
    expect(draft.sourceUri).toBe("file:///picked/clip.mov");
    expect(buildPostDraft(choices({ kind: "video", duration: "0" }), clip).durationSeconds).toBeNull();
    expect(buildPostDraft(choices({ kind: "video", duration: 14.6 }), clip).durationSeconds).toBe(15);
  });

  it("never asks the outbox to bake a photograph as a clip", () => {
    expect(buildPostDraft(choices(), { ...DEVELOPED, bakeVideo: true }).bakeVideo).toBe(false);
  });
});

describe("the author on the pending card", () => {
  it("is the signed-in member's own profile", () => {
    const profile = { ...AUTHOR, bio: "", city: null };
    expect(authorFrom(profile, "user-1")).toEqual(AUTHOR);
  });

  it("is a quiet blank under the member's own id when the profile is not there", () => {
    expect(authorFrom(null, "user-1")).toEqual({ id: "user-1", username: "", full_name: null, avatar_url: null });
    expect(authorFrom(undefined, "user-1").id).toBe("user-1");
  });

  it("is never another member's profile left over from before", () => {
    expect(authorFrom({ ...AUTHOR, id: "user-7", username: "otis" }, "user-1")).toEqual({
      id: "user-1",
      username: "",
      full_name: null,
      avatar_url: null,
    });
  });
});

// ---------------------------------------------------------------------------
// The picker
// ---------------------------------------------------------------------------

describe("the picker hands the editor only what the renderer can read", () => {
  it("prepares a photograph at the editor's size and quality", async () => {
    const { pickFromLibrary, PICKED_MAX_SIDE, PICKED_QUALITY } = await import("@/utils/pickForCompose");
    phone.picked = { uri: "file:///picked/IMG_0001.heic", width: 4032, height: 3024 };
    const params = await pickFromLibrary("photo");
    expect(phone.prepareCalls).toEqual([
      { uri: "file:///picked/IMG_0001.heic", opts: { maxSide: PICKED_MAX_SIDE, quality: PICKED_QUALITY } },
    ]);
    expect([PICKED_MAX_SIDE, PICKED_QUALITY]).toEqual([2048, 0.92]);
    expect(params).toMatchObject({
      uri: "file:///picked/IMG_0001.heic.prepared.jpg",
      mediaType: "photo",
      width: "2048",
      height: "1536",
      duration: "0",
    });
  });

  it("tries once more when the first decode fails", async () => {
    const { pickFromLibrary } = await import("@/utils/pickForCompose");
    phone.picked = { uri: "file:///picked/IMG_0002.heic", width: 4032, height: 3024 };
    phone.prepareAnswers.push(new Error("ImageIO could not read it"));
    const params = await pickFromLibrary("photo");
    expect(phone.prepareCalls).toHaveLength(2);
    expect(params?.uri).toBe("file:///picked/IMG_0002.heic.prepared.jpg");
    expect(phone.alerts).toEqual([]);
  });

  it("never falls through with the original, which draws black, and says so calmly", async () => {
    const { pickFromLibrary } = await import("@/utils/pickForCompose");
    phone.picked = { uri: "file:///picked/IMG_0003.heic", width: 4032, height: 3024 };
    phone.prepareAnswers.push(new Error("no"), new Error("still no"));
    const params = await pickFromLibrary("photo");
    expect(params).toBeNull();
    expect(phone.prepareCalls).toHaveLength(2);
    expect(phone.alerts).toHaveLength(1);
    expect(phone.alerts[0].title).toBe("Couldn’t open that photograph");
    expect(`${phone.alerts[0].title} ${phone.alerts[0].message}`).not.toMatch(/!|'/);
  });

  it("counts a decode with no picture in it as a failure", async () => {
    const { takeForCompose } = await import("@/utils/pickForCompose");
    phone.picked = { uri: "file:///camera/shot.jpg", width: 3024, height: 4032 };
    phone.prepareAnswers.push({ uri: "file:///x.jpg", width: 0, height: 0 }, { uri: "", width: 10, height: 10 });
    expect(await takeForCompose()).toBeNull();
    expect(phone.alerts).toHaveLength(1);
  });

  it("takes a clip of the full minute from LIBRARY and stores it as 60 seconds", async () => {
    const { pickFromLibrary } = await import("@/utils/pickForCompose");
    phone.picked = { uri: "file:///picked/clip.mov", type: "video", width: 1080, height: 1920, duration: 60_400 };
    const params = await pickFromLibrary("any");
    expect(params).toMatchObject({ uri: "file:///picked/clip.mov", mediaType: "video", duration: "60" });
    // A clip is not decoded here: the outbox develops it.
    expect(phone.prepareCalls).toEqual([]);
    expect(phone.alerts).toEqual([]);
  });

  it("refuses a clip over the minute before any of it is developed, in VIDEO's own words, with TRIM on the iPhone", async () => {
    const { pickFromLibrary } = await import("@/utils/pickForCompose");
    phone.picked = { uri: "file:///picked/long.mov", type: "video", width: 1080, height: 1920, duration: 61_000 };
    expect(await pickFromLibrary("any")).toBeNull();
    expect(phone.alerts).toEqual([{ title: "Too long", message: "Videos on VINTAGE are at most 60 seconds. Trim this one and try again." }]);
    expect(phone.alertButtons).toEqual([["Cancel", "Trim"]]);
    // CANCEL: nothing more is opened.
    expect(phone.pickerOptions).toHaveLength(1);
    expect(phone.prepareCalls).toEqual([]);
  });

  it("opens VIDEO's old trimmer from TRIM, and hands the trimmed clip on as a video", async () => {
    const { pickFromLibrary } = await import("@/utils/pickForCompose");
    phone.picked = { uri: "file:///picked/long.mov", type: "video", width: 1080, height: 1920, duration: 95_000 };
    phone.nextPicks.push({ uri: "file:///picked/trimmed.mov", type: "video", width: 1080, height: 1920, duration: 60_000 });
    phone.alertTap = "Trim";
    const params = await pickFromLibrary("any");
    // The second picker is the trimmer: videos only, through the system editor, held to the minute.
    expect(phone.pickerOptions[1]).toEqual({ mediaTypes: ["videos"], allowsEditing: true, quality: 1, videoMaxDuration: 60, exif: false });
    expect(params).toMatchObject({ uri: "file:///picked/trimmed.mov", mediaType: "video", duration: "60" });
    expect(phone.alerts).toHaveLength(1);
    expect(phone.prepareCalls).toEqual([]);
  });

  it("offers no TRIM where there is no trimmer (the browser, Android): the words alone", async () => {
    const { pickFromLibrary } = await import("@/utils/pickForCompose");
    const { Platform } = (await import("react-native")) as unknown as { Platform: { OS: string } };
    Platform.OS = "web";
    try {
      phone.picked = { uri: "blob:long", type: "video", width: 1080, height: 1920, duration: 95_000 };
      phone.alertTap = "Trim";
      expect(await pickFromLibrary("any")).toBeNull();
      expect(phone.alerts).toEqual([{ title: "Too long", message: "Videos on VINTAGE are at most 60 seconds. Trim this one and try again." }]);
      expect(phone.alertButtons).toEqual([[]]);
      expect(phone.pickerOptions).toHaveLength(1);
    } finally {
      Platform.OS = "ios";
    }
  });

  it("does not offer TRIM again for a clip that has been through the trimmer", async () => {
    const { pickFromLibrary } = await import("@/utils/pickForCompose");
    phone.picked = { uri: "file:///picked/odd.mov", type: "video", width: 1080, height: 1920, duration: 62_000 };
    phone.alertTap = "Trim";
    expect(await pickFromLibrary("trim")).toBeNull();
    expect(phone.alerts).toEqual([{ title: "Too long", message: "Videos on VINTAGE are at most 60 seconds. Trim this one and try again." }]);
    expect(phone.alertButtons).toEqual([[]]);
    expect(phone.pickerOptions).toHaveLength(1);
  });

  it("takes a photograph from the same LIBRARY as a photograph, prepared for the renderer", async () => {
    const { pickFromLibrary } = await import("@/utils/pickForCompose");
    phone.picked = { uri: "file:///picked/IMG_0009.heic", type: "image", width: 4032, height: 3024 };
    const params = await pickFromLibrary("any");
    expect(params).toMatchObject({ uri: "file:///picked/IMG_0009.heic.prepared.jpg", mediaType: "photo", duration: "0" });
    expect(phone.prepareCalls).toHaveLength(1);
  });

  it("asks one picker for photographs and videos together, and never the system editor", async () => {
    const { pickFromLibrary } = await import("@/utils/pickForCompose");
    phone.picked = { uri: "file:///picked/clip.mov", type: "video", width: 1080, height: 1920, duration: 5_000 };
    await pickFromLibrary("any");
    expect(phone.pickerOptions[0]).toEqual({ mediaTypes: ["images", "videos"], allowsEditing: false, quality: 1, exif: true });
    // The Memory Room's own "Choose from your library" stays a picker of photographs.
    phone.picked = { uri: "file:///picked/IMG_0010.heic", type: "image", width: 4032, height: 3024 };
    await pickFromLibrary("photo");
    expect(phone.pickerOptions[1]).toEqual({ mediaTypes: ["images"], allowsEditing: false, quality: 1, exif: true });
  });

  it("takes nothing the photograph picker hands over as a clip", async () => {
    const { pickFromLibrary } = await import("@/utils/pickForCompose");
    // Only LIBRARY offers clips: what the photograph picker hands over is prepared as a photograph, whatever it says.
    phone.picked = { uri: "file:///picked/IMG_0011.heic", type: "video", width: 4032, height: 3024, duration: 90_000 };
    const params = await pickFromLibrary("photo");
    expect(params?.mediaType).toBe("photo");
    expect(phone.alerts).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The library's way in
// ---------------------------------------------------------------------------

describe("a photograph opened from On this day or That night", () => {
  const photo = { id: "ASSET-9", uri: "ph://ASSET-9", width: 4032, height: 3024, creationTime: 0 };

  it("is prepared the way a picked one is, at the editor's size and quality", async () => {
    const { composeParamsFor } = await import("@/utils/library");
    const { PICKED_MAX_SIDE, PICKED_QUALITY } = await import("@/utils/pickForCompose");
    phone.assetInfo = { localUri: "file:///library/IMG_0042.HEIC", uri: "ph://ASSET-9", creationTime: 0 };
    const params = await composeParamsFor(photo);
    expect(phone.prepareCalls).toEqual([
      { uri: "file:///library/IMG_0042.HEIC", opts: { maxSide: PICKED_MAX_SIDE, quality: PICKED_QUALITY } },
    ]);
    expect(params).toMatchObject({
      uri: "file:///library/IMG_0042.HEIC.prepared.jpg",
      mediaType: "photo",
      width: "2048",
      height: "1536",
      duration: "0",
    });
  });

  it("never goes through the old manipulator prepare", () => {
    const library = code("src/utils/library.ts");
    expect(library).not.toMatch(/prepareForDarkroom|resizeJpeg|expo-image-manipulator/);
    expect(library).toMatch(/from "@\/media\/nativeMedia"/);
  });

  it("opens nothing when the decode has no picture in it, or fails", async () => {
    const { composeParamsFor } = await import("@/utils/library");
    phone.assetInfo = { localUri: "file:///library/IMG_0043.HEIC", creationTime: 0 };
    phone.prepareAnswers.push({ uri: "file:///x.jpg", width: 0, height: 1536 });
    expect(await composeParamsFor(photo)).toBeNull();
    phone.prepareAnswers.push({ uri: "", width: 2048, height: 1536 });
    expect(await composeParamsFor(photo)).toBeNull();
    phone.prepareAnswers.push(new Error("ImageIO could not read it"));
    expect(await composeParamsFor(photo)).toBeNull();
  });

  it("opens nothing when the library has no file for it", async () => {
    const { composeParamsFor } = await import("@/utils/library");
    phone.assetInfo = { localUri: null, uri: null, creationTime: 0 };
    expect(await composeParamsFor(photo)).toBeNull();
    phone.assetInfo = new Error("not in the library any more");
    expect(await composeParamsFor(photo)).toBeNull();
    expect(phone.prepareCalls).toEqual([]);
  });

  describe("with the Memory Room's module", () => {
    const taken = Date.UTC(2019, 9, 22, 18, 30);
    const shot = { ...photo, creationTime: taken };

    it("asks Photos for the editor's size, from iCloud if it must, and never reads the original's file", async () => {
      const { composeParamsFor } = await import("@/utils/library");
      const { PICKED_MAX_SIDE } = await import("@/utils/pickForCompose");
      phone.library = {};
      phone.developAnswer = { status: "ok", uri: "file:///caches/darkroom/A.jpg", width: 2048, height: 1536 };
      // Reading the file would have downloaded the whole original, and written out a Live Photo's video.
      phone.assetInfo = new Error("the file was read");
      const params = await composeParamsFor(shot);
      expect(phone.develops).toEqual([{ id: "ASSET-9", opts: expect.objectContaining({ maxSide: PICKED_MAX_SIDE, allowNetwork: true }) }]);
      expect(phone.prepareCalls).toEqual([]);
      expect(params).toMatchObject({ uri: "file:///caches/darkroom/A.jpg", mediaType: "photo", width: "2048", height: "1536", duration: "0" });
      expect(params?.takenAt).toBeTruthy();
    });

    it("opens nothing for a photograph gone from the library, and reads no file for it", async () => {
      const { composeParamsFor } = await import("@/utils/library");
      phone.library = {};
      phone.developAnswer = { status: "missing" };
      phone.assetInfo = { localUri: "file:///library/IMG_0042.HEIC", creationTime: 0 };
      expect(await composeParamsFor(shot)).toBeNull();
      expect(phone.prepareCalls).toEqual([]);
    });

    it("falls back to the photograph's own file when Photos could not make the copy", async () => {
      const { composeParamsFor } = await import("@/utils/library");
      phone.library = {};
      phone.developAnswer = { status: "failed" };
      phone.assetInfo = { localUri: "file:///library/IMG_0042.HEIC", creationTime: 0 };
      const params = await composeParamsFor(shot);
      expect(phone.prepareCalls.map((c) => c.uri)).toEqual(["file:///library/IMG_0042.HEIC"]);
      expect(params?.uri).toBe("file:///library/IMG_0042.HEIC.prepared.jpg");
    });

    /** iCloud reports progress on the request in flight. */
    const progress = (fraction: number) => {
      const id = String(phone.develops[phone.develops.length - 1]?.opts.requestId);
      for (const heard of [...phone.progress]) heard(id, fraction);
    };

    it("keeps waiting while iCloud's progress still comes, past a minute, and opens it", async () => {
      vi.useFakeTimers();
      try {
        const { composeParamsFor, OPEN_TIMEOUT_MS } = await import("@/utils/library");
        phone.library = {};
        let answer: (value: unknown) => void = () => undefined;
        phone.developAnswer = () => new Promise((resolve) => (answer = resolve));
        let opened: unknown = "waiting";
        void composeParamsFor(shot).then((p) => (opened = p));
        await vi.advanceTimersByTimeAsync(0);
        // A large photograph on a slow connection: a step every 20 seconds, for three minutes.
        for (let t = 1; t <= 9; t++) {
          await vi.advanceTimersByTimeAsync(20_000);
          progress(t / 10);
        }
        expect(9 * 20_000).toBeGreaterThan(OPEN_TIMEOUT_MS * 2);
        expect(opened).toBe("waiting");
        expect(phone.cancelled).toEqual([]);
        answer({ status: "ok", uri: "file:///caches/darkroom/SLOW.jpg", width: 2048, height: 1536 });
        await vi.advanceTimersByTimeAsync(0);
        expect(opened).toMatchObject({ uri: "file:///caches/darkroom/SLOW.jpg" });
        expect(phone.progress.size).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it("gives up a minute after iCloud's progress stops, however far it had come, and never after the longest wait", async () => {
      vi.useFakeTimers();
      try {
        const { composeParamsFor, OPEN_TIMEOUT_MS, OPEN_LONGEST_MS } = await import("@/utils/library");
        phone.library = {};
        phone.developAnswer = () => new Promise(() => undefined);
        let stalled: unknown = "waiting";
        void composeParamsFor(shot).then((p) => (stalled = p));
        await vi.advanceTimersByTimeAsync(30_000);
        progress(0.9);
        // The same step again is no news.
        await vi.advanceTimersByTimeAsync(30_000);
        progress(0.9);
        await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS - 30_001);
        expect(stalled).toBe("waiting");
        await vi.advanceTimersByTimeAsync(1);
        expect(stalled).toBeNull();
        expect(phone.cancelled).toHaveLength(1);

        // Steady, small steps for ever: still a bound.
        expect(OPEN_LONGEST_MS).toBe(10 * 60_000);
        let endless: unknown = "waiting";
        void composeParamsFor(shot).then((p) => (endless = p));
        await vi.advanceTimersByTimeAsync(0);
        for (let t = 1; t * 30_000 < OPEN_LONGEST_MS; t++) {
          await vi.advanceTimersByTimeAsync(30_000);
          progress(t / 1000);
        }
        expect(endless).toBe("waiting");
        await vi.advanceTimersByTimeAsync(30_000);
        expect(endless).toBeNull();
        expect(phone.cancelled).toHaveLength(2);
        expect(phone.prepareCalls).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("stops at once for a screen that stopped waiting, tells Photos, reads no file, and deletes a copy that comes anyway", async () => {
      const { composeParamsFor } = await import("@/utils/library");
      phone.library = {};
      let answer: (value: unknown) => void = () => undefined;
      phone.developAnswer = () => new Promise((resolve) => (answer = resolve));
      phone.assetInfo = { localUri: "file:///library/IMG_0042.HEIC", creationTime: 0 };
      const stop = new AbortController();
      const pending = composeParamsFor(shot, { signal: stop.signal });
      await Promise.resolve();
      stop.abort();
      expect(await pending).toBeNull();
      expect(phone.cancelled).toHaveLength(1);
      expect(phone.progress.size).toBe(0);
      expect(phone.prepareCalls).toEqual([]);

      phone.files.add("file:///caches/darkroom/LATE.jpg");
      answer({ status: "ok", uri: "file:///caches/darkroom/LATE.jpg", width: 2048, height: 1536 });
      for (let i = 0; i < 10; i++) await Promise.resolve();
      expect(phone.deleted).toEqual(["file:///caches/darkroom/LATE.jpg"]);

      // Stopped before it began: nothing is asked of Photos at all.
      const before = new AbortController();
      before.abort();
      expect(await composeParamsFor(shot, { signal: before.signal })).toBeNull();
      expect(phone.develops).toHaveLength(1);
    });

    it("deletes only copies it made, and a copy decoded from the file for a screen that has gone", async () => {
      const { composeParamsFor, discardOpened } = await import("@/utils/library");
      phone.library = null;
      phone.assetInfo = { localUri: "file:///library/IMG_0042.HEIC", creationTime: 0 };
      const stop = new AbortController();
      let prepared: (value: unknown) => void = () => undefined;
      phone.prepareAnswers.push(new Promise((resolve) => (prepared = resolve)));
      const pending = composeParamsFor(photo, { signal: stop.signal });
      for (let i = 0; i < 10 && phone.prepareCalls.length === 0; i++) await Promise.resolve();
      expect(phone.prepareCalls).toHaveLength(1);
      // Stopped while the file is being decoded: the copy it makes is not kept.
      stop.abort();
      phone.files.add("file:///library/IMG_0042.HEIC.prepared.jpg");
      prepared({ uri: "file:///library/IMG_0042.HEIC.prepared.jpg", width: 2048, height: 1536 });
      expect(await pending).toBeNull();
      expect(phone.deleted).toEqual(["file:///library/IMG_0042.HEIC.prepared.jpg"]);

      phone.files.add("file:///library/IMG_0042.HEIC");
      discardOpened("file:///library/IMG_0042.HEIC");
      discardOpened(null);
      expect(phone.deleted).toEqual(["file:///library/IMG_0042.HEIC.prepared.jpg"]);
    });

    it("stops asking iCloud after a minute and opens nothing, rather than waiting for ever", async () => {
      vi.useFakeTimers();
      try {
        const { composeParamsFor, OPEN_TIMEOUT_MS } = await import("@/utils/library");
        phone.library = {};
        phone.developAnswer = () => new Promise(() => undefined);
        const opened = composeParamsFor(shot);
        await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS + 1);
        expect(await opened).toBeNull();
        expect(phone.cancelled).toHaveLength(1);
        expect(phone.prepareCalls).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("keeps the picker's thumbnails in their cells alone: never the app's disk cache, nor its memory cache", () => {
    // The shared memory cache has no limit and nothing in the picker empties
    // it; "memory" would keep every thumbnail decoded after the picker closes.
    const picker = code("app/library-picker.tsx");
    const images = picker.match(/<Image\s[^>]*\/>/g) ?? [];
    expect(images.length).toBeGreaterThan(0);
    for (const image of images) {
      expect(image).toMatch(/cachePolicy="none"/);
      expect(image).not.toMatch(/cachePolicy="(memory|disk|memory-disk)"/);
    }
  });

  it("mounts the picker's rows a screen at a time, not the whole day at once", () => {
    const picker = code("app/library-picker.tsx");
    const list = picker.match(/<FlatList\s[\s\S]*?renderItem=/)?.[0] ?? "";
    expect(list).toMatch(/initialNumToRender=\{PICKER_FIRST_ROWS\}/);
    expect(list).toMatch(/maxToRenderPerBatch=\{PICKER_BATCH_ROWS\}/);
    expect(list).toMatch(/windowSize=\{PICKER_WINDOW\}/);
    const value = (name: string) => Number(picker.match(new RegExp(`const ${name} = (\\d+);`))?.[1] ?? NaN);
    // FlatList's defaults are 10, 10 and 21: every row of a 120-photograph night at once.
    expect(value("PICKER_FIRST_ROWS")).toBeLessThanOrEqual(8);
    expect(value("PICKER_BATCH_ROWS")).toBeLessThanOrEqual(4);
    expect(value("PICKER_WINDOW")).toBeLessThanOrEqual(5);
    expect(value("PICKER_WINDOW")).toBeGreaterThanOrEqual(3);
  });
});

// ---------------------------------------------------------------------------
// Compose itself
// ---------------------------------------------------------------------------

const root = path.resolve(import.meta.dirname, "..");

/** The source without its comments, so prose that names what is not done is not taken as doing it. */
function code(file: string): string {
  return readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("a screen that opens a library photograph in the editor", () => {
  for (const file of ["app/memories.tsx", "app/library-picker.tsx"]) {
    it(`opens it, or says it could not, only while it is still in front (${file})`, () => {
      const src = code(file);
      // Blurred, or gone, it stops the open, and no longer counts itself in front.
      expect(src).toMatch(
        /useFocusEffect\(\s*useCallback\(\(\) => \{\s*front\.current = true;\s*return \(\) => \{\s*front\.current = false;\s*openStop\.current\?\.abort\(\);\s*\};\s*\}, \[\]\),\s*\);/,
      );
      expect(src.match(/composeParamsFor\(/g)).toHaveLength(1);
      expect(src).toMatch(/const stop = new AbortController\(\);\s*openStop\.current = stop;/);
      const after = src.slice(src.indexOf("await composeParamsFor(photo, { signal: stop.signal });"));
      expect(after.length).toBeLessThan(src.length);
      // Asked as the photograph arrives, before either the alert or the editor.
      const check = after.search(/if \(stop\.signal\.aborted \|\| !front\.current\) \{\s*discardOpened\(params\?\.uri\);\s*return;\s*\}/);
      expect(check).toBeGreaterThan(-1);
      expect(check).toBeLessThan(after.indexOf("showAlert("));
      const push = after.indexOf('router.push({ pathname: "/compose", params: { ...params, libraryId: photo.id } })');
      expect(push).toBeGreaterThan(-1);
      expect(check).toBeLessThan(push);
      expect(src.match(/router\.push\(\{ pathname: "\/compose"/g)).toHaveLength(1);
    });
  }
});

describe("compose", () => {
  const compose = code("app/compose.tsx");

  it("puts the preview's renderer straight into the frame, with no view of its own around it", () => {
    // A wrapper whose style changes is flattened and restored by Fabric,
    // which takes the GL view off its parent, and expo-gl then destroys its
    // context: the regression of b93d4be, fixed once before in 2835c7d.
    expect(compose).not.toMatch(/filmWaiting/);
    const frame = compose.indexOf("<View style={[styles.preview");
    const renderer = compose.indexOf("ref={filteredRef}");
    expect(frame).toBeGreaterThan(-1);
    expect(renderer).toBeGreaterThan(frame);
    const between = compose.slice(frame + 1, renderer);
    expect(between).not.toMatch(/<View\b/);
    expect(between).not.toMatch(/<Animated\./);
  });

  it("keeps the plain photograph mounted under the renderer, in memory only", () => {
    const frame = compose.indexOf("<View style={[styles.preview");
    const renderer = compose.indexOf("ref={filteredRef}");
    const underlay = compose.slice(frame, renderer).match(/<Image\s+source=\{uri\}[^>]*\/>/);
    expect(underlay?.[0]).toMatch(/cachePolicy="memory"/);
    // Mounted whatever the renderer is doing: nothing in front of it decides.
    expect(compose.slice(frame, renderer)).not.toMatch(/filmReady|!filmReady/);
  });

  it("draws every swatch from the tray's own small copy, at that copy's size", () => {
    expect(compose).toMatch(/maxSide: TRAY_MAX_SIDE, quality: TRAY_QUALITY/);
    expect(compose).toMatch(/const TRAY_QUALITY = 0\.85;/);
    const swatch = compose.match(/<FilteredImage\s+uri=\{tray\.uri\}[\s\S]*?\/>/)?.[0] ?? "";
    expect(swatch).toMatch(/width=\{tray\.width\}/);
    expect(swatch).toMatch(/height=\{tray\.height\}/);
    expect(swatch).toMatch(/filter=\{f\}/);
    expect(compose).not.toMatch(/uri=\{poster\?\.uri \?\? uri\}/);
  });

  it("leaves the posting itself to the outbox", () => {
    expect(compose).toMatch(/await enqueuePost\(buildPostDraft\(choices, developed\)\)/);
    for (const call of [
      /createPost\(/,
      /uploadFile\(/,
      /tagMembers\(/,
      /rememberPlace\(/,
      /markDeveloped\(/,
      /refreshProfile/,
      /\.prefetch\(/,
      /invalidateQueries\(/,
      /prepareFeedImage|prepareThumbnail/,
      /bakeVideo\(/,
    ]) {
      expect(compose).not.toMatch(call);
    }
    expect(compose).not.toMatch(/Couldn’t publish/);
  });

  it("mints the post id once per visit, not once per tap", () => {
    expect(compose).toMatch(/useState\(\(\) => Crypto\.randomUUID\(\)\)/);
    const share = compose.slice(compose.indexOf("const share = async"));
    expect(share).not.toMatch(/randomUUID/);
  });

  it("guards the tap before anything awaits", () => {
    const share = compose.slice(compose.indexOf("const share = async"), compose.indexOf("const stampLabel"));
    const guard = share.indexOf("guard.begin()");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(share.indexOf("await"));
  });

  it("goes Home by popping back to the tabs that are there, not by replacing them", () => {
    expect(compose).toMatch(/router\.dismissTo\("\/\(tabs\)"\)/);
    expect(compose).not.toMatch(/router\.replace\(/);
    expect(compose).not.toMatch(/router\.dismissAll\(/);
  });

  it("bakes a film at the feed's size", () => {
    expect(compose).toMatch(/filteredRef\.current\?\.bake\(\{ maxSide: BAKE_MAX_SIDE \}\)/);
  });
});

/** A numeric constant as compose declares it. */
function constant(source: string, name: string): number {
  const found = source.match(new RegExp(`const ${name} = (\\d+);`));
  expect(found, name).not.toBeNull();
  return Number(found![1]);
}

/**
 * How much larger than its own pixels a prepared copy is drawn: cover-fit
 * into a frame `frameW` by `frameH` device pixels, from a source of
 * `srcW` by `srcH` brought down to `maxSide` on its long side.
 */
function magnification(srcW: number, srcH: number, maxSide: number, frameW: number, frameH: number): number {
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);
  return Math.max(frameW / w, frameH / h);
}

describe("the copies compose draws from", () => {
  const compose = code("app/compose.tsx");
  const tray = constant(compose, "TRAY_MAX_SIDE");
  const still = constant(compose, "STILL_MAX_SIDE");
  /** The swatch is 70 pt square; 3x is the densest phone. */
  const swatch = 70 * 3;

  it("give every swatch at least its own size in pixels, by the short side, photographs and clips alike", () => {
    for (const [w, h] of [
      [4032, 3024],
      [3024, 4032],
      [1080, 1920],
      [1920, 1080],
      [3840, 2160],
      [2048, 2048],
    ]) {
      expect(magnification(w, h, tray, swatch, swatch), `${w}x${h}`).toBeLessThanOrEqual(1);
    }
  });

  it("use the tray's size for a photograph's copy and for a clip's, from the one decode", () => {
    expect(compose).toMatch(/prepareImage\(uri, \{ maxSide: TRAY_MAX_SIDE, quality: TRAY_QUALITY \}\)/);
    expect(compose).toMatch(/thumbSide: TRAY_MAX_SIDE, thumbQuality: TRAY_QUALITY/);
    expect(compose).toMatch(/: \{ maxSide: TRAY_MAX_SIDE, quality: TRAY_QUALITY \}/);
  });

  it("draw a portrait clip's still at about its own pixels across a 3x phone", () => {
    expect(compose).toMatch(/maxSide: STILL_MAX_SIDE, quality: STILL_QUALITY/);
    // The preview is the screen's width, and 4:5 at its tallest.
    const frame = (points: number) => [points * 3, Math.round((points * 3 * 5) / 4)] as const;
    // A 1080p clip keeps every pixel its poster frame has: there is no
    // more to draw it with. 1440 cut it to 810 across, 1.46x at 393 pt.
    for (const points of [393, 430]) {
      const [w, h] = frame(points);
      expect(magnification(1080, 1920, still, w, h), `${points} pt`).toBe(magnification(1080, 1920, Infinity, w, h));
    }
    // A 4K clip is brought down to about the screen's width, not below it.
    for (const [points, limit] of [
      [393, 1.05],
      [430, 1.15],
    ]) {
      const [w, h] = frame(points);
      expect(magnification(2160, 3840, still, w, h), `${points} pt`).toBeLessThanOrEqual(limit);
    }
    // A landscape clip was never short of pixels, and is not now.
    expect(magnification(1920, 1080, still, 1290, Math.round(1290 / 1.91))).toBeLessThanOrEqual(1);
  });
});

describe("what compose leaves on the phone", () => {
  const compose = code("app/compose.tsx");
  const own = compose.slice(compose.indexOf("function useOwnFiles"), compose.indexOf("function throwAway"));
  const share = compose.slice(compose.indexOf("const share = async"), compose.indexOf("const stampLabel"));

  it("notes every file it makes: the tray's copy, the poster frame, the still, and the bake", () => {
    for (const made of [
      /files\.keep\(small\.uri\)/,
      /files\.keep\(frame\.uri\)/,
      /files\.keep\(prepared\.uri\)/,
      /files\.keep\(prepared\.thumb\?\.uri\)/,
      /files\.keep\(out\?\.uri\)/,
    ]) {
      expect(compose).toMatch(made);
    }
  });

  it("deletes them all when the screen goes, and one that arrives after it has gone", () => {
    expect(own).toMatch(/return \(\) => \{[\s\S]*?for \(const file of files\) throwAway\(file\);/);
    expect(own).toMatch(/if \(open\.current\) made\.current\.add\(file\);\s*else throwAway\(file\);/);
  });

  it("deletes the bake as soon as the outbox has its own copy", () => {
    const enqueue = share.indexOf("await enqueuePost(");
    const drop = share.indexOf("files.drop(developed?.sourceUri)");
    expect(enqueue).toBeGreaterThan(-1);
    expect(drop).toBeGreaterThan(enqueue);
    expect(share.slice(enqueue, drop)).toMatch(/\} finally \{/);
  });

  it("never deletes the photograph or clip it was opened on, which is the Darkroom's or the picker's", () => {
    // Never noted, so never dropped, and the screen deletes nothing else.
    expect(own).toMatch(/if \(!file \|\| file === source\) return;/);
    expect(own).toMatch(/if \(!file \|\| !made\.current\.delete\(file\)\) return;/);
    expect(compose).toMatch(/const files = useOwnFiles\(uri\);/);
    expect(compose.match(/throwAway\(/g)?.length).toBe(4);
    expect(compose).not.toMatch(/files\.(keep|drop)\(uri\)/);
    expect(compose).not.toMatch(/new File\(uri\)/);
  });
});
