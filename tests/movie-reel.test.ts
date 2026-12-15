import { describe, expect, it } from "vitest";
import {
  CHAPTER_MS,
  INTERLUDE,
  LEADER_MS,
  MAX_FRAME,
  NO_REEL,
  PANS,
  PHOTO_SCENE_MS,
  SCENE_MAX_MS,
  SCENE_WORDS,
  TITLE_MS,
  cardWords,
  chapterHeading,
  chapterMeta,
  chapterSpoken,
  composeReel,
  keepPlace,
  panFor,
  postCount,
  posterName,
  posterSpoken,
  reelBars,
  reelYears,
  reelYearsSpoken,
  sceneDateline,
  sceneFrame,
  sceneIndex,
  sceneLabel,
  sceneMs,
  sceneWordsRoom,
  stepIndex,
  stripLabel,
  type ReelPost,
} from "@/utils/movie";
import { MADE_ERA, NO_EDITS, createEra, editEras, moveToEra, renameEra } from "@/utils/eraEdits";

/**
 * Movie's reel (src/utils/movie.ts): the film a profile cuts from the
 * member's own rows, chapter by chapter as their Eras arrange them, with
 * the photographs no era holds in interludes; how long each item plays;
 * where the player stands when the film is cut again; the one progress
 * line; the slow moves; and the words. Dates are local (no zone), so the years are the
 * same on any machine's calendar.
 */

let n = 0;
function post(taken: string | null, location: string | null, created: string, extra: Partial<ReelPost> = {}): ReelPost {
  n += 1;
  return {
    id: extra.id ?? `p${n}`,
    taken_at: taken,
    created_at: created,
    location,
    media_type: "photo",
    duration_seconds: null,
    caption: "",
    ...extra,
  };
}

// Lisbon in June 2019 (three), Kyoto in April 2021 (two), one alone in Paris
// in 2021, one with no capture date posted in 2024, Milan in January 2023 (two).
const lisbon = [
  post("2019-06-14T09:00:00", "Lisbon", "2025-03-01T10:00:00", { id: "l1", caption: "The 28, before the heat." }),
  post("2019-06-15T09:00:00", "Lisbon", "2025-03-02T10:00:00", { id: "l2" }),
  post("2019-06-17T09:00:00", "Lisbon", "2025-03-03T10:00:00", { id: "l3" }),
];
const kyoto = [
  post("2021-04-02T07:00:00", "Kyoto", "2021-04-10T10:00:00", { id: "k1", media_type: "video", duration_seconds: 15 }),
  post("2021-04-03T07:00:00", "Kyoto", "2021-04-11T10:00:00", { id: "k2" }),
];
const paris = post("2021-10-09T12:00:00", "Paris", "2021-10-20T10:00:00", { id: "alone" });
const undated = post(null, null, "2024-05-05T10:00:00", { id: "undated" });
const milan = [
  post("2023-01-12T12:00:00", "Milan", "2023-02-01T10:00:00", { id: "m1" }),
  post("2023-01-16T12:00:00", "Milan", "2023-02-02T10:00:00", { id: "m2" }),
];
// Newest posted first, as fetchUserPosts reads them.
const rows = [undated, ...lisbon, ...milan, paris, ...kyoto].sort((a, b) => b.created_at.localeCompare(a.created_at));

describe("an empty profile", () => {
  it("makes no film", () => {
    const reel = composeReel([]);
    expect(reel.items).toEqual([]);
    expect(reel.chapters).toEqual([]);
    expect(reel.scenes).toEqual([]);
    expect(reel.years).toBeNull();
    expect(reel.newest).toBeNull();
    expect(posterSpoken(reel)).toBe("");
    expect(reelYears(reel)).toBe("");
    // No film, no line.
    expect(reelBars(reel, 0)).toEqual({ count: 0, fills: [], current: null });
    // What a profile holds while it is read some other way.
    expect(NO_REEL).toEqual(reel);
  });
});

describe("the chapters", () => {
  const reel = composeReel(rows);

  it("are the eras, oldest first, numbered, with the photographs no era holds in interludes between them", () => {
    expect(reel.chapters.map((c) => [c.key, c.kind, c.number])).toEqual([
      ["Lisbon 2019", "era", 1],
      ["Kyoto 2021", "era", 2],
      [`${INTERLUDE}2021`, "interlude", null],
      ["Milan 2023", "era", 3],
      [`${INTERLUDE}2024`, "interlude", null],
    ]);
    expect(reel.chapters.map((c) => c.posts.map((p) => p.id))).toEqual([["l1", "l2", "l3"], ["k1", "k2"], ["alone"], ["m1", "m2"], ["undated"]]);
    expect(reel.chapters[2].title).toBe("2021");
    expect(reel.chapters[2].year).toBe(2021);
  });

  it("plays leader, title, then each chapter's card and scenes, then the end", () => {
    expect(reel.items.map((i) => i.key)).toEqual([
      "leader",
      "title",
      "chapter:Lisbon 2019",
      "scene:l1",
      "scene:l2",
      "scene:l3",
      "chapter:Kyoto 2021",
      "scene:k1",
      "scene:k2",
      `chapter:${INTERLUDE}2021`,
      "scene:alone",
      "chapter:Milan 2023",
      "scene:m1",
      "scene:m2",
      `chapter:${INTERLUDE}2024`,
      "scene:undated",
      "end",
    ]);
    expect(reel.items[0].ms).toBe(LEADER_MS);
    expect(reel.items[1].ms).toBe(TITLE_MS);
    expect(reel.items[2].ms).toBe(CHAPTER_MS);
    for (const item of reel.items) if (item.kind === "scene") expect(item.ms).toBe(sceneMs(item.post));
    expect(reel.items.at(-1)).toEqual({ kind: "end", key: "end", ms: 0, chapter: reel.chapters.length });
    const scenes = reel.items.filter((i) => i.kind === "scene");
    expect(scenes.map((s) => (s.kind === "scene" ? [s.scene, s.inChapter, s.chapter] : null))).toEqual([
      [0, 0, 0],
      [1, 1, 0],
      [2, 2, 0],
      [3, 0, 1],
      [4, 1, 1],
      [5, 0, 2],
      [6, 0, 3],
      [7, 1, 3],
      [8, 0, 4],
    ]);
  });

  it("are exactly the eras the Eras view draws, under the author's names and with their moves", () => {
    const renamed = renameEra(NO_EDITS, "Lisbon 2019", "A summer in Lisbon", rows);
    const moved = moveToEra(renamed, rows, "alone", "Kyoto 2021", true);
    const made = createEra(moved, rows, "Winter walks", ["m2", "undated"], () => "~walks00001");
    const edits = made.edits;
    const reel2 = composeReel(rows, edits);
    const eras = editEras(rows, edits);
    expect(reel2.chapters.filter((c) => c.kind === "era").map((c) => c.key).sort()).toEqual(eras.map((e) => e.key).sort());
    const byKey = new Map(reel2.chapters.map((c) => [c.key, c]));
    expect(byKey.get("Lisbon 2019")!.title).toBe("A summer in Lisbon");
    expect(byKey.get("Kyoto 2021")!.posts.map((p) => p.id)).toEqual(["k1", "k2", "alone"]);
    expect(byKey.get("~walks00001")!.title).toBe("Winter walks");
    expect(byKey.get("~walks00001")!.posts.map((p) => p.id).sort()).toEqual(["m2", "undated"]);
    // Milan 2023 kept m1 alone, as the member left it (a move took one out).
    expect(byKey.get("Milan 2023")!.posts.map((p) => p.id)).toEqual(["m1"]);
    // Nothing left to an interlude: the undated one and the lone Paris one were moved into eras.
    expect(reel2.chapters.some((c) => c.kind === "interlude")).toBe(false);
  });

  it("never gives an interlude a key an era could have", () => {
    for (const year of [1999, 2021, 2026]) {
      const key = `${INTERLUDE}${year}`;
      expect(key).not.toMatch(/ \d{4}$/);
      expect(MADE_ERA.test(key)).toBe(false);
    }
  });

  it("puts every photograph in exactly one scene", () => {
    expect(reel.scenes).toHaveLength(rows.length);
    expect(new Set(reel.scenes.map((p) => p.id)).size).toBe(rows.length);
    const keys = reel.items.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    // A row repeated in the list plays once.
    expect(composeReel([...rows, rows[0]]).scenes).toHaveLength(rows.length);
  });

  it("knows its years and its newest post", () => {
    expect(reel.years).toEqual({ first: 2019, last: 2024 });
    expect(reel.newest!.id).toBe("l3");
    expect(reelYears(reel)).toBe("2019 – 2024");
    expect(reelYearsSpoken(reel)).toBe("2019 to 2024");
    expect(reelYears(composeReel(milan))).toBe("2023");
  });
});

describe("a film that updates itself", () => {
  it("takes a new post into its chapter and leaves every other chapter as it was", () => {
    const before = composeReel(rows);
    const fresh = post("2021-04-04T07:00:00", "Kyoto", "2026-12-09T10:00:00", { id: "k3" });
    const after = composeReel([fresh, ...rows]);
    const scenesOf = (r: typeof before, key: string) => r.chapters.find((c) => c.key === key)!.posts.map((p) => p.id);
    expect(scenesOf(after, "Kyoto 2021")).toEqual(["k1", "k2", "k3"]);
    for (const ch of before.chapters) if (ch.key !== "Kyoto 2021") expect(scenesOf(after, ch.key)).toEqual(scenesOf(before, ch.key));
    expect(after.newest!.id).toBe("k3");
  });

  it("drops a deleted or reported post, and the player keeps its place", () => {
    const before = composeReel(rows);
    const after = composeReel(rows.filter((p) => p.id !== "l2"));
    expect(after.scenes.map((p) => p.id)).not.toContain("l2");
    // On the same item: the same item.
    const atK2 = before.items.findIndex((i) => i.key === "scene:k2");
    expect(after.items[keepPlace(before, after, atK2)].key).toBe("scene:k2");
    // On the one removed: the one after it.
    const atL2 = before.items.findIndex((i) => i.key === "scene:l2");
    expect(after.items[keepPlace(before, after, atL2)].key).toBe("scene:l3");
    // Nothing after it survives: the end.
    const short = composeReel(lisbon);
    const cut = composeReel([lisbon[0]]);
    expect(cut.items[keepPlace(short, cut, short.items.findIndex((i) => i.key === "scene:l3"))].key).toBe("end");
    // Nothing left at all: -1, and the player closes.
    expect(keepPlace(before, composeReel([]), atK2)).toBe(-1);
  });
});

describe("how long an item plays", () => {
  const scene = (caption: string, extra: Partial<ReelPost> = {}) => sceneMs({ media_type: "photo", duration_seconds: null, caption, ...extra });

  it("gives a photograph its time, and a long caption time to be read", () => {
    expect(scene("")).toBe(PHOTO_SCENE_MS);
    expect(scene("x".repeat(40))).toBe(PHOTO_SCENE_MS);
    expect(scene("x".repeat(100))).toBe(PHOTO_SCENE_MS + 2100);
    expect(scene("x".repeat(1000))).toBe(SCENE_MAX_MS);
    expect(scene(`   ${"x".repeat(40)}   `)).toBe(PHOTO_SCENE_MS);
  });

  it("gives a film its own length, within bounds", () => {
    expect(scene("", { media_type: "video", duration_seconds: 15 })).toBe(6000);
    expect(scene("", { media_type: "video", duration_seconds: 2 })).toBe(3000);
    expect(scene("", { media_type: "video", duration_seconds: 4.2 })).toBe(4200);
    expect(scene("", { media_type: "video", duration_seconds: null })).toBe(PHOTO_SCENE_MS);
    expect(scene("", { media_type: "video", duration_seconds: 0 })).toBe(PHOTO_SCENE_MS);
  });
});

describe("moving through the film", () => {
  const reel = composeReel(rows);

  it("starts from a photograph's scene, or from the start", () => {
    expect(reel.items[sceneIndex(reel, "m1")].key).toBe("scene:m1");
    expect(sceneIndex(reel, "nope")).toBe(0);
    expect(sceneIndex(reel, null)).toBe(0);
  });

  it("steps one item, never past either end", () => {
    expect(stepIndex(reel, 0, -1)).toBe(0);
    expect(stepIndex(reel, 0, 1)).toBe(1);
    expect(stepIndex(reel, reel.items.length - 1, 1)).toBe(reel.items.length - 1);
  });
});

describe("the progress line", () => {
  const reel = composeReel(rows);
  // Every chapter card and scene, by its time on the screen: five cards, and a film of 6 s among 3.6 s photographs.
  const total = 5 * CHAPTER_MS + 8 * PHOTO_SCENE_MS + 6000;
  const at = (key: string) => reelBars(reel, reel.items.findIndex((i) => i.key === key));

  it("is one line, not a mark a chapter or a scene: empty through the leader and the title, full at the end", () => {
    expect(reel.chapters).toHaveLength(5);
    expect(reelBars(reel, 0)).toEqual({ count: 1, fills: [0], current: null });
    expect(reelBars(reel, 1)).toEqual({ count: 1, fills: [0], current: null });
    expect(reelBars(reel, reel.items.length - 1)).toEqual({ count: 1, fills: [1], current: null });
    for (let i = 0; i < reel.items.length; i++) expect(reelBars(reel, i).count).toBe(1);
  });

  it("runs on by time, from where the item playing starts to where it ends", () => {
    const first = at("chapter:Lisbon 2019");
    expect(first.fills).toEqual([0]);
    expect(first.current).toEqual({ segment: 0, from: 0, to: CHAPTER_MS / total });
    const kyoto = at("chapter:Kyoto 2021").current!;
    expect(kyoto.from).toBeCloseTo((CHAPTER_MS + 3 * PHOTO_SCENE_MS) / total, 12);
    expect(kyoto.to).toBeCloseTo((2 * CHAPTER_MS + 3 * PHOTO_SCENE_MS) / total, 12);
    // The film takes its own six seconds of the line, more than a photograph's.
    const film = at("scene:k1").current!;
    expect(film.from).toBeCloseTo(kyoto.to, 12);
    expect(film.to - film.from).toBeCloseTo(6000 / total, 12);
    expect(at("scene:k2").fills[0]).toBeCloseTo(film.to, 12);
    // The last scene ends the line.
    expect(reelBars(reel, reel.items.length - 2).current!.to).toBeCloseTo(1, 12);
  });

  it("only ever moves forward, each item starting where the one before it ended", () => {
    let end = 0;
    for (let i = 2; i < reel.items.length - 1; i++) {
      const line = reelBars(reel, i);
      expect(line.current!.from).toBeCloseTo(end, 12);
      expect(line.current!.to).toBeGreaterThan(line.current!.from);
      expect(line.fills[0]).toBe(line.current!.from);
      end = line.current!.to;
    }
    expect(end).toBeCloseTo(1, 12);
  });

  it("is still one line for a film of a hundred chapters", () => {
    const many: ReelPost[] = [];
    for (let y = 1900; y < 2000; y++) {
      many.push(post(`${y}-03-01T12:00:00`, `Town ${y}`, "2026-01-01T10:00:00"));
      many.push(post(`${y}-03-02T12:00:00`, `Town ${y}`, "2026-01-01T10:00:00"));
    }
    const big = composeReel(many);
    expect(big.chapters).toHaveLength(100);
    for (let i = 0; i < big.items.length; i++) {
      const line = reelBars(big, i);
      expect(line.count).toBe(1);
      expect(line.fills).toHaveLength(1);
      if (line.current) {
        expect(line.current.segment).toBe(0);
        expect(line.current.from).toBeLessThan(line.current.to);
        expect(line.current.to).toBeLessThanOrEqual(1 + 1e-12);
      }
    }
  });
});

describe("the slow moves", () => {
  it("never show a frame's edge", () => {
    for (const p of PANS) {
      expect(Math.abs(p.fromX)).toBeLessThanOrEqual((p.fromScale - 1) / 2 + 1e-12);
      expect(Math.abs(p.fromY)).toBeLessThanOrEqual((p.fromScale - 1) / 2 + 1e-12);
      expect(Math.abs(p.toX)).toBeLessThanOrEqual((p.toScale - 1) / 2 + 1e-12);
      expect(Math.abs(p.toY)).toBeLessThanOrEqual((p.toScale - 1) / 2 + 1e-12);
      expect(p.fromScale).toBeGreaterThan(1);
      expect(p.toScale).toBeGreaterThan(1);
    }
  });

  it("are the same for a photograph every time, and spread over the four", () => {
    expect(panFor("demo-post-01")).toBe(panFor("demo-post-01"));
    const used = new Set(Array.from({ length: 100 }, (_, i) => panFor(`post-${i}`)));
    expect(used.size).toBe(PANS.length);
  });
});

describe("the words", () => {
  const reel = composeReel(rows);

  it("for the poster's name", () => {
    expect(posterName({ full_name: "  Elena Rossi ", username: "elena" })).toBe("Elena Rossi");
    expect(posterName({ full_name: null, username: "elena" })).toBe("elena");
    expect(posterName({ full_name: "  ", username: "elena" })).toBe("elena");
  });

  it("that the poster leaves to VoiceOver: words, photographs and films counted apart", () => {
    expect(posterSpoken(reel)).toBe("2019 to 2024, 3 chapters, 8 photographs, 1 film");
    expect(posterSpoken(composeReel([paris]))).toBe("2021, 1 photograph");
    expect(posterSpoken(composeReel(milan))).toBe("2023, 1 chapter, 2 photographs");
    expect(posterSpoken(NO_REEL)).toBe("");
  });

  it("counting photographs and films apart, as the app does", () => {
    const film = { media_type: "video" as const };
    const photo = { media_type: "photo" as const };
    expect(postCount([photo])).toBe("1 photograph");
    expect(postCount([photo, photo, photo])).toBe("3 photographs");
    expect(postCount([film])).toBe("1 film");
    expect(postCount([film, film])).toBe("2 films");
    expect(postCount([photo, film, photo])).toBe("2 photographs · 1 film");
    expect(postCount([photo, film, photo], true)).toBe("2 photographs, 1 film");
    expect(postCount([])).toBe("0 photographs");
  });

  it("on a chapter: its name and a quiet count, and no Interlude, no scenes", () => {
    const [lis, ky, inter] = reel.chapters;
    expect(chapterHeading(lis)).toBe("Lisbon 2019");
    expect(chapterMeta(lis)).toBe("3 photographs");
    expect(chapterSpoken(lis)).toBe("Lisbon 2019, June 2019, 3 photographs");
    expect(chapterMeta(ky)).toBe("1 photograph · 1 film");
    expect(chapterSpoken(ky)).toBe("Kyoto 2021, April 2021, 1 photograph, 1 film");
    // The photographs no era holds: their year alone.
    expect(chapterHeading(inter)).toBe("2021");
    expect(chapterMeta(inter)).toBe("1 photograph");
    expect(chapterSpoken(inter)).toBe("2021, 1 photograph");
    for (const ch of reel.chapters) {
      expect(`${chapterHeading(ch)} ${chapterMeta(ch)} ${chapterSpoken(ch)}`).not.toMatch(/interlude|scene/i);
    }
  });

  it("on a scene, never passing a posting date off as the day it was taken", () => {
    expect(sceneDateline({ taken_at: "2019-06-15T09:00:00", location: " Alfama, Lisbon " })).toBe("Alfama, Lisbon · June 2019");
    expect(sceneDateline({ taken_at: "2019-06-15T09:00:00", location: null })).toBe("June 2019");
    expect(sceneDateline({ taken_at: null, location: "Milan" })).toBe("Milan");
    expect(sceneDateline({ taken_at: null, location: "  " })).toBeNull();
    expect(sceneLabel(lisbon[0], 1, 9)).toBe("Scene 1 of 9. Photograph, Jun 14, 2019, Lisbon. The 28, before the heat.");
    expect(sceneLabel(kyoto[0], 4, 9)).toBe("Scene 4 of 9. Film, Apr 2, 2021, Kyoto.");
    expect(stripLabel(lisbon[1])).toBe("Photograph, Jun 15, 2019");
    expect(stripLabel(lisbon[0])).toBe("Photograph, Jun 14, 2019. The 28, before the heat.");
    // Posted this week or not, a frame is named the same: nothing marks it out in the row.
    expect(stripLabel({ ...lisbon[1], created_at: "2026-12-09T12:00:00" })).toBe("Photograph, Jun 15, 2019");
  });

  it("on each card", () => {
    const own = { name: "Mara Chen", own: true };
    const member = { name: "Mara Chen", own: false };
    const item = (key: string) => reel.items.find((i) => i.key === key)!;
    expect(cardWords(item("leader"), reel, own)).toEqual({ kicker: null, heading: "3", sub: null, spoken: "Countdown" });
    expect(cardWords(item("title"), reel, own)).toEqual({
      kicker: "VINTAGE presents",
      heading: "Mara Chen",
      sub: "Documentary · 2019 – 2024",
      spoken: "Mara Chen. Documentary, 2019 to 2024.",
    });
    expect(cardWords(item("chapter:Kyoto 2021"), reel, own)).toEqual({
      kicker: "Chapter 2",
      heading: "Kyoto 2021",
      sub: "Apr 2021",
      spoken: "Chapter 2 of 3. Kyoto 2021, April 2021.",
    });
    // The photographs no era holds: the year alone, as the view heads them.
    expect(cardWords(item(`chapter:${INTERLUDE}2024`), reel, own)).toEqual({ kicker: null, heading: "2024", sub: null, spoken: "2024." });
    // No card says 1.3.1's name for the film any more (spelled so that a search of the tree for it finds none), nor Interlude.
    for (const it of reel.items) expect(JSON.stringify(cardWords(it, reel, own))).not.toMatch(/R[e]wind|Interlude/);
    expect(cardWords(item("scene:l1"), reel, own)).toEqual({
      kicker: "Lisbon · June 2019",
      heading: "The 28, before the heat.",
      sub: null,
      spoken: "Scene 1 of 9. Photograph, Jun 14, 2019, Lisbon. The 28, before the heat.",
    });
    expect(cardWords(item("end"), reel, own)).toEqual({
      kicker: "The end, for now",
      heading: "To be continued.",
      sub: "Re-cut every time you post.",
      spoken: "The end, for now. To be continued. Re-cut every time you post.",
    });
    expect(cardWords(item("end"), reel, member).sub).toBe("Re-cut every time Mara Chen posts.");
  });
});

describe("a long film", () => {
  it("cuts two thousand photographs over fifteen years, each once, under one line", () => {
    const many: ReelPost[] = [];
    const towns = ["Lisbon", "Kyoto", "Milan", "Paris", "Oslo", null];
    for (let i = 0; i < 2000; i++) {
      const year = 2011 + (i % 15);
      const month = String(1 + (i % 12)).padStart(2, "0");
      const day = String(1 + (i % 28)).padStart(2, "0");
      many.push(
        post(i % 97 === 0 ? null : `${year}-${month}-${day}T12:00:00`, towns[i % towns.length], `2026-${month}-${day}T10:00:00`, { id: `long-${i}` }),
      );
    }
    const reel = composeReel(many);
    expect(reel.scenes).toHaveLength(2000);
    expect(new Set(reel.scenes.map((p) => p.id)).size).toBe(2000);
    expect(reelBars(reel, 2).count).toBe(1);
  });
});

describe("a scene on the stage", () => {
  // An iPhone SE: 667 pt tall, 20 pt of status bar, and 56 pt of bars and close control above the stage.
  const se = { width: 375, height: 667 - 20 - 56 };
  const inset = 16;
  const portrait = 4 / 5;
  const both = { dateline: true, caption: true };

  it("keeps the frame to its share of the stage at the usual text sizes", () => {
    expect(MAX_FRAME).toBe(0.62);
    const words = sceneWordsRoom(1, both);
    expect(words).toBe(2 * 18 + 10 + 4 * 22 + 12);
    const frame = sceneFrame(portrait, se, inset, words);
    expect(frame.height).toBe(Math.floor(se.height * MAX_FRAME));
    expect(frame.width).toBe(Math.floor(se.height * MAX_FRAME * portrait));
    // A landscape photograph is as wide as the stage allows.
    expect(sceneFrame(3 / 2, se, inset, words)).toEqual({ width: 343, height: Math.floor(343 / 1.5) });
  });

  it("gives way to the words at the largest text sizes, so they never leave the stage", () => {
    for (const fontScale of [1, 1.353, 1.786, 2, 2.643, 3.12, 3.571]) {
      for (const words of [both, { dateline: false, caption: true }, { dateline: true, caption: false }, { dateline: false, caption: false }]) {
        const room = sceneWordsRoom(fontScale, words);
        for (const ratio of [portrait, 1, 1.91]) {
          for (const stage of [se, { width: 375, height: 812 - 50 - 56 }, { width: 430, height: 932 - 59 - 56 }]) {
            const frame = sceneFrame(ratio, stage, inset, room);
            expect(frame.height + room, `${fontScale} ${JSON.stringify(words)} ${ratio}`).toBeLessThanOrEqual(stage.height);
            expect(frame.width).toBeLessThanOrEqual(stage.width - inset * 2);
          }
        }
      }
    }
    // The reviewer's case: AX sizes, a two-line dateline and a four-line caption on an SE.
    const ax = sceneWordsRoom(2, both);
    expect(ax).toBe(2 * 36 + 10 + 4 * Math.ceil(22 * 1.6) + 12);
    expect(sceneFrame(portrait, se, inset, ax).height).toBe(se.height - ax);
    // Past each cap the words grow no further.
    expect(sceneWordsRoom(3.571, both)).toBe(ax);
    expect(SCENE_WORDS.dateline.most).toBe(2);
    expect(SCENE_WORDS.caption.most).toBe(1.6);
  });

  it("reads an unknown text size as the usual one", () => {
    expect(sceneWordsRoom(Number.NaN, both)).toBe(sceneWordsRoom(1, both));
    expect(sceneWordsRoom(0, both)).toBe(sceneWordsRoom(1, both));
  });
});
