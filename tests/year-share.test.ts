import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { YEAR_MIN_POSTS, yearInFilm, yearInFilmYear, type YearInFilm } from "@/utils/yearInFilm";
import {
  END_WORDS,
  FRAME_ORDER,
  YEAR_SHARE_ACTION,
  YEAR_SHARE_DEFAULTS,
  YEAR_SHARE_LINES,
  YEAR_SHARE_MOST,
  chapterName,
  framesToShare,
  ownRows,
  ownYearRows,
  printPost,
  printingLabel,
  shareAllLabel,
  sheetLine,
  stillOwnIds,
  yearShareFileName,
  yearShareFrames,
  yearShareSpoken,
  yearShareWords,
  type YearFrame,
  type YearFrameKind,
  type YearShareMember,
  type YearShareOptions,
} from "@/utils/yearShare";
import {
  MARK_PX,
  SAFE_BOTTOM,
  SAFE_TOP,
  SHARE_PX,
  SHARE_QUALITY,
  captureSize,
  frameHeight,
  frameLayout,
  lineCount,
  printPlace,
  printWidthToFit,
} from "@/utils/yearShareLayout";
import { exportLabelText, exportLayout, memberCredit, placeLineCount } from "@/utils/exportLayout";
import { NO_EDITS, renameEra } from "@/utils/eraEdits";
import { retryRead } from "@/utils/retry";
import type { PostRow } from "@/types/db";

/**
 * Share your year (src/utils/yearShare.ts, src/utils/yearShareLayout.ts):
 * Year in Film as a few still pictures of the member's own photographs,
 * each as a print, planned and measured without a phone. Only the
 * member's own rows reach a picture; places stay off unless turned on;
 * the words are neutral and carry no link; every word sits clear of a
 * Story's bars; every print fits its band whole. Dates are local (no
 * zone), as year-in-film.test.ts writes them.
 */

const ME = "member-me";
const OTHER = "member-other";
let n = 0;

function row(taken: string | null, location: string | null, created: string, extra: Partial<PostRow> = {}): PostRow {
  n += 1;
  return {
    id: extra.id ?? `p${n}`,
    author_id: ME,
    media_type: "photo",
    media_path: `${ME}/p${n}.jpg`,
    thumb_path: `${ME}/p${n}-thumb.jpg`,
    width: 1200,
    height: 1500,
    duration_seconds: null,
    filter_id: "chrome-64",
    filter_baked: true,
    show_date_stamp: false,
    caption: `A caption nobody outside should read ${n}`,
    taken_at: taken,
    location,
    lat: null,
    lng: null,
    place_id: null,
    like_count: 7,
    comment_count: 3,
    created_at: created,
    removed_at: null,
    removed_by: null,
    ...extra,
  };
}

const MEMBER: YearShareMember = { username: "elena.marchetti", memberNo: 27, showMemberNo: false };
const opts = (o: Partial<YearShareOptions> = {}): YearShareOptions => ({ ...YEAR_SHARE_DEFAULTS, ...o });
const kinds = (frames: YearFrame<PostRow>[]) => frames.map((f) => f.kind);

/** A full year: chapters (one named by its member), places, an oldest, a day, a film, and a stamp. */
function fullYear(): PostRow[] {
  return [
    row("2026-03-01T09:00:00", "Lisbon", "2026-03-05T10:00:00", { id: "l1", show_date_stamp: true }),
    row("2026-03-02T09:00:00", "Lisbon", "2026-03-06T10:00:00", { id: "l2" }),
    row("2026-03-03T09:00:00", "Lisbon", "2026-03-07T10:00:00", { id: "l3", media_type: "video", duration_seconds: 9 }),
    row("2025-07-01T09:00:00", "Kyoto", "2025-07-05T10:00:00", { id: "k1" }),
    row("2025-07-02T09:00:00", "Kyoto", "2026-07-05T10:00:00", { id: "k2" }),
    row("2019-05-04T09:00:00", "Milan", "2026-02-10T10:00:00", { id: "old" }),
    row("2026-06-14T09:00:00", "Como", "2026-06-20T10:00:00", { id: "d1" }),
    row("2026-06-14T11:00:00", "Como", "2026-06-21T10:00:00", { id: "d2", show_date_stamp: true }),
    row("2026-06-14T18:00:00", "Como", "2026-06-22T10:00:00", { id: "d3" }),
    row("2026-06-14T19:00:00", null, "2026-06-23T10:00:00", { id: "d4" }),
  ];
}

function plan(rows: PostRow[], o: Partial<YearShareOptions> = {}, edits = NO_EDITS, viewer = ME) {
  const data = yearInFilm(ownRows(rows, viewer), edits, 2026)!;
  return { data, frames: yearShareFrames(data, rows, viewer, opts(o)) };
}

/** Every word a set says: its pictures' words, what VoiceOver hears of them, and the print's own label. */
function everything(data: YearInFilm<PostRow>, frames: YearFrame<PostRow>[], o: YearShareOptions, member = MEMBER): string[] {
  const out: string[] = [];
  frames.forEach((f, i) => {
    const w = yearShareWords(f.kind, data, o, member);
    out.push(...[w.kicker, w.headline, w.body, w.foot].filter((s): s is string => Boolean(s)));
    for (const r of w.list) out.push(r.left, r.right);
    out.push(yearShareSpoken(w, f.kind, i + 1, frames.length, Boolean(f.post), f.left));
    if (f.post) {
      const print = printPost(f.post, o, member.username);
      const label = exportLabelText(print, member.memberNo, member.showMemberNo);
      // Everything on the print but the address of its file.
      out.push(label.place ?? "", label.date, label.credit, JSON.stringify({ ...print, media_path: null, thumb_path: null }));
    }
  });
  return out;
}

describe("the pictures of a year", () => {
  it("start with the title and end with the end, in the set order, no more than ten", () => {
    for (const places of [false, true]) {
      const { frames } = plan(fullYear(), { places });
      expect(frames[0].kind).toBe("title");
      expect(frames.at(-1)!.kind).toBe("end");
      expect(frames.length).toBeLessThanOrEqual(YEAR_SHARE_MOST);
      const order = kinds(frames).map((k) => FRAME_ORDER.indexOf(k));
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      expect(new Set(kinds(frames)).size).toBe(frames.length);
    }
    expect(YEAR_SHARE_MOST).toBe(10);
  });

  it("are seven at most with places off and nine with them on", () => {
    expect(kinds(plan(fullYear()).frames)).toEqual(["title", "count", "chapters", "chapter-photo", "oldest", "day", "end"]);
    expect(kinds(plan(fullYear(), { places: true }).frames)).toEqual([
      "title",
      "count",
      "chapters",
      "chapter-photo",
      "places",
      "place-photo",
      "oldest",
      "day",
      "end",
    ]);
  });

  it("put each photograph on one picture at most, the subject's own first, and photographs before films", () => {
    for (const places of [false, true]) {
      const { data, frames } = plan(fullYear(), { places });
      const ids = frames.filter((f) => f.post).map((f) => f.post!.id);
      expect(new Set(ids).size).toBe(ids.length);
      const at = (k: YearFrameKind) => frames.find((f) => f.kind === k)?.post?.id;
      // The oldest is its own photograph; the day's is one taken that day; the chapter's is from that chapter.
      expect(at("oldest")).toBe("old");
      expect(["d1", "d2", "d3", "d4"]).toContain(at("day"));
      const chapters = data.cards.find((c) => c.kind === "chapters");
      expect(chapters?.kind === "chapters" && chapters.chapters[0].ids).toContain(at("chapter-photo"));
      // The film on Lisbon's chapter waits behind its photographs.
      expect(at("chapter-photo")).not.toBe("l3");
      for (const f of frames) for (let i = 1; i < f.choices.length; i++) {
        expect(Number(f.choices[i - 1].media_type === "video")).toBeLessThanOrEqual(Number(f.choices[i].media_type === "video"));
      }
    }
  });

  it("can change a picture's photograph only to one of its own that no other picture holds, and never the oldest's", () => {
    const { frames } = plan(fullYear());
    const oldest = frames.find((f) => f.kind === "oldest")!;
    expect(oldest.choices).toEqual([]);
    const count = frames.find((f) => f.kind === "count")!;
    const elsewhere = new Set(frames.filter((f) => f !== count && f.post).map((f) => f.post!.id));
    expect(count.choices.length).toBeGreaterThan(1);
    for (const c of count.choices) expect(elsewhere.has(c.id), c.id).toBe(false);
    const swapTo = count.choices.find((c) => c.id !== count.post!.id)!;
    const swapped = plan(fullYear(), { swaps: { count: swapTo.id } }).frames.find((f) => f.kind === "count")!;
    expect(swapped.post!.id).toBe(swapTo.id);
    // A swap to a photograph not its own, or one another picture holds, is not taken.
    const ignored = plan(fullYear(), { swaps: { count: "old", day: "l1" } }).frames;
    expect(ignored.find((f) => f.kind === "count")!.post!.id).not.toBe("old");
    expect(ignored.find((f) => f.kind === "oldest")!.post!.id).toBe("old");
    expect(["d1", "d2", "d3", "d4"]).toContain(ignored.find((f) => f.kind === "day")!.post!.id);
  });

  it("leave a picture out of the set when asked, but never the title or the end", () => {
    const { frames } = plan(fullYear(), { left: ["chapters", "title", "end", "day"] });
    expect(frames.filter((f) => f.left).map((f) => f.kind)).toEqual(["chapters", "day"]);
    expect(kinds(framesToShare(frames))).toEqual(["title", "count", "chapter-photo", "oldest", "end"]);
  });
});

describe("only your own photographs", () => {
  it("keeps the viewer's own rows, not removed, posted that year", () => {
    const mine = row("2018-01-01T09:00:00", null, "2026-04-01T10:00:00", { id: "mine" });
    const theirs = row("2018-01-01T09:00:00", null, "2026-04-02T10:00:00", { id: "theirs", author_id: OTHER });
    const removed = row("2018-01-01T09:00:00", null, "2026-04-03T10:00:00", { id: "gone", removed_at: "2026-05-01T10:00:00" });
    const lastYear = row("2018-01-01T09:00:00", null, "2025-04-03T10:00:00", { id: "last-year" });
    expect(ownRows([mine, theirs, removed, lastYear], ME).map((r) => r.id)).toEqual(["mine", "last-year"]);
    expect(ownYearRows([mine, theirs, removed, lastYear], ME, 2026).map((r) => r.id)).toEqual(["mine"]);
    expect(ownRows([mine], "")).toEqual([]);
    expect(ownRows([mine], null)).toEqual([]);
    expect(ownRows(undefined, ME)).toEqual([]);
  });

  it("never puts another member's photograph, or a removed one, on a picture, whatever Year in Film was given", () => {
    const rows = fullYear();
    // Rows that should never have been read, newest and oldest of all, so Year in Film would pick them.
    const theirs = row("2001-01-01T09:00:00", "Paris", "2026-12-01T10:00:00", { id: "theirs", author_id: OTHER });
    const removed = row("2000-01-01T09:00:00", "Rome", "2026-11-30T10:00:00", { id: "gone", removed_at: "2026-12-02T10:00:00" });
    const all = [...rows, theirs, removed];
    // Year in Film worked out from everything, as if the second lock were not there.
    const data = yearInFilm(all, NO_EDITS, 2026)!;
    for (const places of [false, true]) {
      const frames = yearShareFrames(data, all, ME, opts({ places }));
      for (const f of frames) {
        if (!f.post) continue;
        expect(f.post.author_id, f.kind).toBe(ME);
        expect(f.post.removed_at, f.kind).toBeNull();
        for (const c of f.choices) expect([c.author_id, c.removed_at]).toEqual([ME, null]);
      }
      expect(frames.map((f) => f.post?.id)).not.toContain("theirs");
      expect(frames.map((f) => f.post?.id)).not.toContain("gone");
    }
    // A viewer who is not the author is given no photograph at all.
    expect(yearShareFrames(data, all, OTHER, opts()).filter((f) => f.post && f.post.author_id !== OTHER)).toEqual([]);
    expect(yearShareFrames(data, all, "", opts()).filter((f) => f.post)).toEqual([]);
  });

  it("makes nothing without a year", () => {
    expect(yearShareFrames(null, fullYear(), ME, opts())).toEqual([]);
  });

  it("are read again before a share: what came back keeps the member's own, and a read that failed keeps nothing", () => {
    const rows = fullYear();
    const theirs = row("2018-01-01T09:00:00", null, "2026-04-02T10:00:00", { id: "theirs", author_id: OTHER });
    const gone = row("2018-01-01T09:00:00", null, "2026-04-03T10:00:00", { id: "gone", removed_at: "2026-05-01T10:00:00" });
    expect(stillOwnIds({ isError: false, data: [...rows, theirs, gone] }, ME)).toEqual(new Set(rows.map((r) => r.id)));
    expect(stillOwnIds({ isError: false, data: [] }, ME)).toEqual(new Set());
    expect(stillOwnIds({ isError: false, data: rows }, "")).toEqual(new Set());
    // Failed, whatever rows it kept, or with none to show: no share at all (null), not a share of the old rows.
    expect(stillOwnIds({ isError: true, data: rows }, ME)).toBeNull();
    expect(stillOwnIds({ isError: true, data: undefined }, ME)).toBeNull();
    expect(stillOwnIds({ isError: false, data: undefined }, ME)).toBeNull();
    expect(stillOwnIds({ isError: false, data: null }, ME)).toBeNull();
  });

  it("stop a share whose re-read failed, though react-query resolves that read with the rows of the one before", async () => {
    // The app's own read options (src/lib/queryClient.ts), and a refusal, which is not tried again.
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, networkMode: "offlineFirst", retry: retryRead } } });
    const rows = fullYear();
    let refuse = false;
    const observer = new QueryObserver<PostRow[]>(client, {
      queryKey: ["user-posts", ME],
      queryFn: async () => {
        if (refuse) throw Object.assign(new Error("permission denied for table posts"), { status: 403 });
        return rows;
      },
    });
    const stop = observer.subscribe(() => undefined);
    try {
      const first = await observer.refetch();
      expect(stillOwnIds(first, ME)).toEqual(new Set(rows.map((r) => r.id)));
      // Say the oldest picture's photograph was deleted, and the re-read before the share fails: its result still holds it.
      refuse = true;
      const fresh = await observer.refetch();
      expect(fresh.isError).toBe(true);
      expect(fresh.data?.map((r) => r.id)).toContain("old");
      expect(stillOwnIds(fresh, ME)).toBeNull();
      // Read again once it can be, the share goes ahead on what came back.
      refuse = false;
      const again = await observer.refetch();
      expect(again.isError).toBe(false);
      expect(stillOwnIds(again, ME)).toEqual(new Set(rows.map((r) => r.id)));
    } finally {
      stop();
      client.clear();
    }
  });
});

describe("places", () => {
  const places = ["Lisbon", "Kyoto", "Milan", "Como"];

  it("are on no picture, no label and in no word while off, the oldest's month and a chapter's span included", () => {
    const { data, frames } = plan(fullYear());
    expect(kinds(frames)).not.toContain("places");
    expect(kinds(frames)).not.toContain("place-photo");
    const said = everything(data, frames, opts()).join("\n");
    for (const p of places) expect(said, p).not.toMatch(new RegExp(p, "i"));
    const oldest = yearShareWords("oldest", data, opts(), MEMBER);
    expect(oldest.headline).toBe("May 2019.");
    const chapters = yearShareWords("chapters", data, opts(), MEMBER);
    // Como's and Lisbon's chapters, named by the app from their places, by their spans alone.
    expect(chapters.list.slice(0, 2)).toEqual([
      { left: "Jun 2026", right: "" },
      { left: "Mar 2026", right: "" },
    ]);
    for (const f of frames) if (f.post) expect(printPost(f.post, opts(), MEMBER.username).location).toBeNull();
  });

  it("keep a name the member wrote, and the seasons' names, with places on; with them off, every chapter is its span", () => {
    const rows = [
      ...fullYear(),
      row("2026-01-10T09:00:00", null, "2026-01-12T10:00:00", { id: "w1" }),
      row("2026-01-11T09:00:00", null, "2026-01-13T10:00:00", { id: "w2" }),
    ];
    // A name the member wrote can name a place as surely as the app's own.
    const edits = renameEra(NO_EDITS, "Lisbon 2026", "Lisbon with Ana", rows);
    const chapters = (data: YearInFilm<PostRow>) => data.cards.find((c) => c.kind === "chapters")!;
    const on = plan(rows, { places: true }, edits);
    const card = chapters(on.data);
    if (card.kind !== "chapters") throw new Error("no chapters");
    const names = card.chapters.map((ch) => ch.title);
    expect(names).toContain("Lisbon with Ana");
    expect(names).toContain("Winter 2026");

    // On: each by its name, its span beside it.
    const listOn = yearShareWords("chapters", on.data, opts({ places: true }), MEMBER).list;
    expect(listOn.map((r) => r.left)).toEqual(expect.arrayContaining(["Lisbon with Ana", "Winter 2026"]));
    expect(listOn.map((r) => r.left)).not.toContain("Lisbon 2026");
    for (const ch of card.chapters.slice(0, listOn.length)) expect(listOn).toContainEqual({ left: ch.title, right: ch.span });
    expect(yearShareWords("chapter-photo", on.data, opts({ places: true }), MEMBER).kicker).toBe(card.chapters[0].title);

    // Off: each by its span alone, the member's name and the season's too; nothing beside it.
    const off = plan(rows, {}, edits);
    const listOff = yearShareWords("chapters", off.data, opts(), MEMBER).list;
    const shown = card.chapters.slice(0, listOff.length);
    expect(listOff.slice(0, shown.length)).toEqual(shown.map((ch) => ({ left: ch.span, right: "" })));
    expect(yearShareWords("chapter-photo", off.data, opts(), MEMBER).kicker).toBe(card.chapters[0].span);
    const said = everything(off.data, off.frames, opts()).join("\n");
    for (const word of ["Lisbon", "Ana", "Winter"]) expect(said, word).not.toContain(word);
    // So the switch's hint stays true.
    expect(YEAR_SHARE_LINES.placesHint).toBe("Off: no place name appears in the pictures.");
  });

  it("name a chapter by its span alone while places are off, whoever named it", () => {
    for (const fromPlace of [true, false]) {
      const ch = { title: "Lisbon with Ana", span: "Mar 2026", fromPlace };
      expect(chapterName(ch, false)).toBe("Mar 2026");
      expect(chapterName(ch, true)).toBe("Lisbon with Ana");
    }
  });

  it("come back, on the pictures and the labels, only when turned on", () => {
    const { data, frames } = plan(fullYear(), { places: true });
    const said = everything(data, frames, opts({ places: true })).join("\n");
    expect(said).toContain("Lisbon");
    expect(yearShareWords("oldest", data, opts({ places: true }), MEMBER).headline).toBe("Milan, May 2019.");
    expect(yearShareWords("places", data, opts({ places: true }), MEMBER).kicker).toBe("Places");
    const placeFrame = frames.find((f) => f.kind === "place-photo")!;
    expect(printPost(placeFrame.post!, opts({ places: true }), "x").location).toBe(placeFrame.post!.location);
    // Off again, nothing of them.
    expect(yearShareWords("places", data, opts(), MEMBER)).toEqual({ kicker: null, headline: null, body: null, list: [], foot: null });
  });
});

describe("the print of each photograph", () => {
  it("carries the stamp only where the post has one, and none with Date stamps off", () => {
    const { frames } = plan(fullYear(), { places: true });
    for (const f of frames) {
      if (!f.post) continue;
      expect(printPost(f.post, opts(), "x").show_date_stamp, f.post.id).toBe(f.post.show_date_stamp);
      expect(printPost(f.post, opts({ stamps: false }), "x").show_date_stamp).toBe(false);
    }
    const stamped = fullYear().find((r) => r.show_date_stamp)!;
    expect(printPost(stamped, opts(), "x").show_date_stamp).toBe(true);
  });

  it("holds only what the print reads: no caption, tags, likes or comments", () => {
    const print = printPost(fullYear()[0], opts({ places: true }), "elena.marchetti");
    expect(Object.keys(print).sort()).toEqual(
      ["author", "created_at", "height", "id", "location", "media_path", "media_type", "show_date_stamp", "taken_at", "thumb_path", "width"].sort(),
    );
    expect(print.author).toEqual({ username: "elena.marchetti" });
    expect(JSON.stringify(print)).not.toMatch(/caption|like|comment|tag|full_name/);
  });
});

describe("the words", () => {
  const allOptions = [opts(), opts({ places: true }), opts({ places: true, stamps: false })];

  it("never say you or your, and never carry a link, an invitation, a brand's word or an exclamation", () => {
    const rows = fullYear();
    for (const o of allOptions) {
      const { data, frames } = plan(rows, o);
      for (const line of everything(data, frames, o)) {
        expect(line).not.toMatch(/\byou(r)?\b/i);
        expect(line).not.toMatch(/invit|\/i\/|http|Wrapped|!/i);
      }
    }
  });

  it("end on the wordmark, Members only and the address, and nothing else", () => {
    const { data } = plan(fullYear());
    expect(yearShareWords("end", data, opts(), MEMBER)).toEqual({ kicker: null, headline: "VINTAGE", body: "Members only", list: [], foot: "vintagesocial.app" });
    expect(END_WORDS).toEqual({ wordmark: "VINTAGE", tagline: "Members only", site: "vintagesocial.app" });
  });

  it("give the member on the title as a print's label does, the number only if they show it", () => {
    const { data } = plan(fullYear());
    for (const shown of [false, true]) {
      const member = { ...MEMBER, showMemberNo: shown };
      expect(yearShareWords("title", data, opts(), member).foot).toBe(memberCredit(member.username, member.memberNo, shown));
    }
    expect(yearShareWords("title", data, opts(), MEMBER).foot).toBe("@elena.marchetti · MEMBER");
    expect(yearShareWords("title", data, opts(), { ...MEMBER, showMemberNo: true }).foot).toBe("@elena.marchetti · MEMBER NO. 00027");
    expect(yearShareWords("title", data, opts(), MEMBER).headline).toBe("2026,\nin film.");
  });

  it("say the year in the third person, from the same cards", () => {
    const { data } = plan(fullYear(), { places: true });
    const w = (k: YearFrameKind) => yearShareWords(k, data, opts({ places: true }), MEMBER);
    expect(w("count")).toMatchObject({ kicker: "2026, in film", headline: "Eight photographs and one film.", body: "Two of them were taken before 2026." });
    expect(w("chapters").headline).toBe("Added to three chapters.");
    expect(w("oldest")).toMatchObject({ kicker: "The oldest posted in 2026", body: "Posted in February, 7 years after it was taken." });
    expect(w("day")).toMatchObject({ kicker: "The day posted most from", headline: "June 14, 2026.", body: "Four of the photographs posted in 2026 are from that day." });
    expect(w("places").headline).toBe("Como, Lisbon, Kyoto and 1 more.");
  });

  it("are read to VoiceOver as one picture: its place in the set, its words, and that it is a print", () => {
    const { data, frames } = plan(fullYear());
    const i = frames.findIndex((f) => f.kind === "oldest");
    const said = yearShareSpoken(yearShareWords("oldest", data, opts(), MEMBER), "oldest", i + 1, frames.length, true);
    expect(said).toBe(
      `Picture ${i + 1} of ${frames.length}. Oldest. The oldest posted in 2026. May 2019. Posted in February, 7 years after it was taken. A photograph, as a print.`,
    );
    expect(yearShareSpoken(yearShareWords("title", data, opts(), MEMBER), "title", 1, 7, false, true)).toBe(
      "Picture 1 of 7. Title. VINTAGE. 2026, in film. @elena.marchetti · MEMBER. Left out of the set.",
    );
  });

  it("on the member's own screen, say what leaves and what does not", () => {
    expect(YEAR_SHARE_ACTION).toEqual({ label: "Share your year", hint: "Opens a preview of the pictures you can share outside VINTAGE." });
    expect(YEAR_SHARE_LINES.what).toBe("Only photographs you posted, each as a print. Places stay off unless you turn them on.");
    expect(YEAR_SHARE_LINES.who).toBe("Share only what you are happy for people outside VINTAGE to see, including anyone in your photographs.");
    expect(YEAR_SHARE_LINES.lock).toBe("Nothing is posted by VINTAGE. You choose where it goes.");
    expect(YEAR_SHARE_LINES.placesHint).toBe("Off: no place name appears in the pictures.");
    expect(YEAR_SHARE_LINES.outOfSeason).toBe("Your year can be shared in December and January.");
    // "three": Year in Film's own threshold.
    expect(YEAR_MIN_POSTS).toBe(3);
    expect(YEAR_SHARE_LINES.tooFew).toBe("Your year can be shared once it has three posts.");
    expect(YEAR_SHARE_LINES.web).toBe("Sharing your year is for the iPhone app.");
    expect([YEAR_SHARE_LINES.failedTitle, YEAR_SHARE_LINES.failedBody]).toEqual(["Couldn’t share", "Nothing was shared. Try again in a moment."]);
    expect(shareAllLabel(7)).toBe("Share all 7");
    expect(printingLabel(3, 7)).toBe("Printing 3 of 7…");
    expect(sheetLine(7)).toBe("In the share sheet: Instagram, Messages, or Save 7 Images.");
    for (const line of [...Object.values(YEAR_SHARE_LINES), ...Object.values(YEAR_SHARE_ACTION)]) {
      expect(line).not.toMatch(/!|Wrapped|exclusive|invitation only/i);
    }
  });

  it("name the files in order, so a set keeps its order in Photos", () => {
    expect([0, 1, 9].map((i) => yearShareFileName(2026, i))).toEqual(["vintage-2026-01.jpg", "vintage-2026-02.jpg", "vintage-2026-10.jpg"]);
  });
});

describe("the size of a picture", () => {
  it("is 1080 × 1920 pixels on a 2× and a 3× phone", () => {
    for (const ratio of [2, 3]) {
      const size = captureSize(ratio);
      expect(size.width * ratio).toBeCloseTo(SHARE_PX.width, 6);
      expect(size.height * ratio).toBeCloseTo(SHARE_PX.height, 6);
    }
    expect(captureSize(3)).toEqual({ width: 360, height: 640 });
    expect(captureSize(2)).toEqual({ width: 540, height: 960 });
    expect(SHARE_PX).toEqual({ width: 1080, height: 1920 });
    expect(SHARE_QUALITY).toBe(0.92);
  });
});

describe("where everything sits", () => {
  const heavy = (): PostRow[] => {
    const rows = fullYear();
    // Six chapters, two with long names the member gave, and places with long names.
    for (let i = 0; i < 6; i++) {
      const place = i % 2 ? `Sant Feliu de Guíxols del Mar ${i}` : `Town ${i}`;
      rows.push(row(`2026-0${i + 1}-01T09:00:00`, place, `2026-0${i + 1}-05T10:00:00`));
      rows.push(row(`2026-0${i + 1}-02T09:00:00`, place, `2026-0${i + 1}-06T10:00:00`));
    }
    return rows;
  };
  const sets = () => {
    const out: { data: YearInFilm<PostRow>; frames: YearFrame<PostRow>[]; o: YearShareOptions }[] = [];
    for (const rows of [fullYear(), heavy()]) {
      let edits = NO_EDITS;
      edits = renameEra(edits, "Town 0 2026", "A very long name for a chapter, as long as a member may write one", rows);
      for (const o of [opts(), opts({ places: true })]) {
        const data = yearInFilm(rows, edits, 2026)!;
        out.push({ data, frames: yearShareFrames(data, rows, ME, o), o });
      }
    }
    return out;
  };

  it("keeps every word between 14% and 84% of the height, inside the sides, at any size", () => {
    for (const W of [360, 540, 1080, 251]) {
      const H = frameHeight(W);
      for (const { data, frames, o } of sets()) {
        for (const f of frames) {
          const L = frameLayout(f.kind, yearShareWords(f.kind, data, o, MEMBER), W);
          expect(L.height).toBeCloseTo((W * 16) / 9, 6);
          for (const t of L.texts) {
            const where = `${W} ${f.kind} "${t.text}"`;
            expect(t.y, where).toBeGreaterThanOrEqual(SAFE_TOP * H - 0.01);
            expect(t.y + t.height, where).toBeLessThanOrEqual(SAFE_BOTTOM * H + 0.01);
            expect(t.x, where).toBeGreaterThanOrEqual(0);
            expect(t.x + t.width, where).toBeLessThanOrEqual(W + 0.01);
            expect(t.lines, where).toBeGreaterThanOrEqual(1);
            expect(t.height, where).toBeCloseTo(t.lineHeight * t.lines, 1);
          }
          if (L.band) {
            expect(L.band.y).toBeGreaterThanOrEqual(SAFE_TOP * H - 0.01);
            expect(L.band.y + L.band.height).toBeLessThanOrEqual(SAFE_BOTTOM * H + 0.01);
            // Below every word.
            for (const t of L.texts) expect(t.y + t.height, `${f.kind} "${t.text}"`).toBeLessThanOrEqual(L.band.y + 0.01);
          }
          expect(Boolean(L.band), f.kind).toBe(["count", "chapter-photo", "place-photo", "oldest", "day"].includes(f.kind));
        }
      }
    }
  });

  it("keeps the print pictures' words above 40% and their band from 42% down", () => {
    const { data, frames } = plan(fullYear());
    for (const f of frames.filter((x) => ["count", "oldest", "day"].includes(x.kind))) {
      const L = frameLayout(f.kind, yearShareWords(f.kind, data, opts(), MEMBER), 360);
      for (const t of L.texts) expect(t.y + t.height).toBeLessThanOrEqual(0.4 * L.height + 0.01);
      expect(L.band!.y).toBeCloseTo(0.42 * L.height, 1);
    }
  });

  it("fits every print whole in its band, for any shape a print can be, with a place on one line, two or none", () => {
    const { data, frames } = plan(fullYear());
    for (const W of [360, 540, 1080]) {
      for (const f of frames) {
        const L = frameLayout(f.kind, yearShareWords(f.kind, data, opts(), MEMBER), W);
        if (!L.band) continue;
        for (let ratio = 0.8; ratio <= 1.91 + 1e-9; ratio += 0.0185) {
          for (const lines of [0, 1, 2] as const) {
            const width = printWidthToFit(ratio, L.band, lines);
            const print = exportLayout(ratio, "print", width, { placeLines: lines });
            expect(print.width, `${f.kind} ${ratio}`).toBeLessThanOrEqual(L.band.width + 1e-6);
            expect(print.height, `${f.kind} ${ratio}`).toBeLessThanOrEqual(L.band.height + 1e-6);
            // And it uses the band: one edge or the other is nearly met.
            expect(Math.max(print.width / L.band.width, print.height / L.band.height)).toBeGreaterThan(0.95);
            const at = printPlace(ratio, L.band, lines);
            expect(at.x).toBeGreaterThanOrEqual(L.band.x - 0.01);
            expect(at.y).toBeGreaterThanOrEqual(L.band.y - 0.01);
            expect(at.y + at.height).toBeLessThanOrEqual(L.band.y + L.band.height + 0.01);
          }
        }
      }
    }
    expect(placeLineCount(null)).toBe(0);
  });

  it("draws the V no wider than its still, a little under half the width, its top at a quarter", () => {
    const { data } = plan(fullYear());
    const L = frameLayout("end", yearShareWords("end", data, opts(), MEMBER), SHARE_PX.width);
    expect(L.mark!.width).toBeLessThanOrEqual(MARK_PX.width);
    expect(Math.round(L.mark!.width)).toBe(454);
    expect(L.mark!.height / L.mark!.width).toBeCloseTo(MARK_PX.height / MARK_PX.width, 2);
    expect(L.mark!.y / L.height).toBeCloseTo(0.24, 3);
    for (const W of [360, 540, 1080, 2000]) {
      const m = frameLayout("end", yearShareWords("end", data, opts(), MEMBER), W).mark!;
      expect(m.width * (SHARE_PX.width / W)).toBeLessThanOrEqual(MARK_PX.width + 0.01);
    }
    expect(L.texts.map((t) => t.text)).toEqual(["VINTAGE", "Members only", "vintagesocial.app"]);
  });

  it("sets the title's member line small enough for a long name, on one line", () => {
    const { data } = plan(fullYear());
    const long = { username: "a_member_with_a_name_thirty_ch", memberNo: 12345, showMemberNo: true };
    const L = frameLayout("title", yearShareWords("title", data, opts(), long), 360);
    const foot = L.texts.find((t) => t.text.startsWith("@"))!;
    expect(foot.lines).toBe(1);
    expect(lineCount(foot.text, foot.width, foot.size, "mono", foot.spacing)).toBe(1);
  });

  it("breaks lines as a reader would guess them", () => {
    expect(lineCount("", 100, 10, "mono")).toBe(1);
    expect(lineCount("aaaa bbbb", 100, 10, "mono")).toBe(1);
    expect(lineCount("aaaa bbbb cccc dddd", 100, 10, "mono")).toBe(2);
    expect(lineCount("x".repeat(40), 100, 10, "mono")).toBe(3);
    expect(lineCount("one\ntwo", 1000, 10, "serif")).toBe(2);
  });
});

describe("the demo's year and the review account's", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("Elena's: the title, the count, her chapters by their spans, one of them as a print, the oldest and the end", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 10, 12));
    const { DEMO_IDS, DEMO_POSTS } = await import("@/demo/fixtures");
    const year = yearInFilmYear(new Date())!;
    const rows = ownRows(DEMO_POSTS, DEMO_IDS.elena);
    expect(rows.length).toBe(4);
    const data = yearInFilm(rows, undefined, year)!;
    const frames = yearShareFrames(data, DEMO_POSTS, DEMO_IDS.elena, opts());
    expect(kinds(frames)).toEqual(["title", "count", "chapters", "chapter-photo", "oldest", "end"]);
    expect(frames.find((f) => f.kind === "oldest")!.post!.id).toBe("demo-post-03");
    for (const f of frames) if (f.post) expect(f.post.author_id).toBe(DEMO_IDS.elena);
    const member = { username: "elena.marchetti", memberNo: 380, showMemberNo: false };
    const w = (k: YearFrameKind) => yearShareWords(k, data, opts(), member);
    expect(w("count").headline).toBe("Four photographs.");
    expect(w("chapters").list.map((r) => r.left)).toEqual(["Dec 2026", "Jan 2025"]);
    expect(w("oldest").headline).toBe("January 2025.");
    expect(everything(data, frames, opts(), member).join("\n")).not.toMatch(/Milan/i);
    const on = yearShareFrames(data, DEMO_POSTS, DEMO_IDS.elena, opts({ places: true }));
    expect(kinds(on)).toEqual(["title", "count", "chapters", "chapter-photo", "places", "place-photo", "oldest", "end"]);
  });

  it("the review account's three, from Wikimedia, in three places: the title, the count, the oldest and the end", () => {
    const wiki = (id: string, place: string, days: number) =>
      row(`2014-05-1${days}T09:00:00`, place, new Date(2026, 11, 16 - days, 10).toISOString(), {
        id,
        media_path: `https://upload.wikimedia.org/wikipedia/commons/x/${id}.jpg`,
        thumb_path: `https://upload.wikimedia.org/wikipedia/commons/thumb/x/${id}.jpg/640px.jpg`,
      });
    const rows = [wiki("r1", "Joshua Tree", 3), wiki("r2", "Vaduz", 5), wiki("r3", "Sylva, North Carolina", 8)];
    const data = yearInFilm(ownRows(rows, ME), NO_EDITS, 2026)!;
    const frames = yearShareFrames(data, rows, ME, opts());
    expect(kinds(frames)).toEqual(["title", "count", "oldest", "end"]);
    // Ownership is who posted it, never where its file is.
    for (const f of frames) if (f.post) expect(f.post.media_path).toMatch(/^https:\/\/upload\.wikimedia\.org\//);
    // With places on, the top place's one photograph is already the oldest's, so it has no picture of its own.
    expect(kinds(yearShareFrames(data, rows, ME, opts({ places: true })))).toEqual(["title", "count", "places", "oldest", "end"]);
  });
});
