import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  COMMENT_EXCERPT_MAX as PUSH_MAX,
  commentExcerpt as pushExcerpt,
  commentNoticeBody,
} from "../supabase/functions/push/logic";
import { COMMENT_EXCERPT_MAX, commentExcerpt, commentLine } from "@/utils/commentNotice";
import { demoFetchActivity, demoRemoveComment, demoReset } from "@/demo/store";
import { DEMO_IDS } from "@/demo/fixtures";

/**
 * A comment's notice, as the owner put it for 1.4: "comment notifications
 * should show chai commented 'cool'". The push reads as one line, with no
 * title, as a like's and a follow's do: chai commented “cool”. The comment
 * is put on one line, trimmed, and cut at a hundred characters with an
 * ellipsis, never inside an emoji: not between the halves of a code
 * point, and not among the code points of one emoji (a flag, a family, a
 * skin tone), held here to Intl.Segmenter's characters, the Unicode
 * standard's own rule. A comment with nothing to quote says what it
 * always said, "chai commented on your photograph." The Activity
 * row says the same words after the commenter's name (drawn in
 * tests/comment-notice-activity.test.ts).
 *
 * The push function's words (supabase/functions/push/logic.ts, on Deno)
 * and the app's (src/utils/commentNotice.ts) are two files that cannot
 * share one; they are held to each other here, over the same comments.
 * Muting is as it was: Comments turned off in Settings still sends
 * nothing, and the function's source is held to that and to sending no
 * title.
 */

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const noComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

/** A lone half of a surrogate pair: what slicing an emoji in two leaves. */
const BROKEN = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** Comments of every shape the words must hold for, the same through both files. */
const COMMENTS: (string | null | undefined)[] = [
  "cool",
  "  cool \n",
  "so\n\ngood",
  "tabs\tand   spaces",
  "",
  "   \n\t ",
  null,
  undefined,
  "a".repeat(99),
  "a".repeat(100),
  "a".repeat(101),
  "a".repeat(250),
  "a".repeat(98) + "📷📷📷",
  "a".repeat(97) + "📷📷📷📷",
  "word ".repeat(40),
  "he said “hi”",
  "🎞️ the light in this one",
  "a".repeat(98) + "🇯🇵🇯🇵",
  "a".repeat(97) + "🇯🇵🇯🇵",
  "a".repeat(97) + "👩‍👩‍👧 home",
  "a".repeat(98) + "👋🏽 hi",
  "a".repeat(98) + "❤️!",
  "a".repeat(98) + "1️⃣",
  "a".repeat(98) + "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
  "a".repeat(98) + "e\u0301!",
];

/**
 * Every emoji the cut must keep whole or leave out, each several code
 * points: a flag (two letters), a family and a profession (joined), a
 * hand with a skin tone, a heart with its selector, a keycap, the flag of
 * England (tags), and a letter with its accent written apart.
 */
const DRAWN_AS_ONE = ["🇯🇵", "👩‍👩‍👧", "👩🏽‍💻", "👋🏽", "❤️", "1️⃣", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "e\u0301", "📷"];

/** Where the screen's own characters end in these words, by the Unicode standard's rule. */
function characterEnds(words: string): Set<number> {
  const ends = new Set<number>([0]);
  for (const { index, segment } of new Intl.Segmenter("en", { granularity: "grapheme" }).segment(words)) {
    ends.add(index + segment.length);
  }
  return ends;
}

describe("the push's words for a comment", () => {
  it("are the owner's: chai commented “cool”, one line, no full stop after the quote", () => {
    expect(commentNoticeBody("chai", "cool")).toBe("chai commented “cool”");
  });

  it("quote the comment trimmed and on one line, each run of spaces and line breaks one space", () => {
    expect(commentNoticeBody("chai", "  cool \n")).toBe("chai commented “cool”");
    expect(commentNoticeBody("chai", "so\n\ngood")).toBe("chai commented “so good”");
    expect(commentNoticeBody("chai", "tabs\tand   spaces")).toBe("chai commented “tabs and spaces”");
  });

  it("say what they always said when there is nothing to quote", () => {
    for (const nothing of ["", "   \n\t ", null, undefined]) {
      expect(commentNoticeBody("chai", nothing)).toBe("chai commented on your photograph.");
    }
  });

  it("name Someone when there is no one to name, as nameOf does", () => {
    expect(commentNoticeBody(null, "cool")).toBe("Someone commented “cool”");
    expect(commentNoticeBody("", "")).toBe("Someone commented on your photograph.");
  });

  it("quote a hundred characters at most, the ellipsis one of them", () => {
    expect(PUSH_MAX).toBe(100);
    expect(pushExcerpt("a".repeat(100))).toBe("a".repeat(100));
    expect(pushExcerpt("a".repeat(101))).toBe("a".repeat(99) + "…");
    const long = commentNoticeBody("chai", "a".repeat(250));
    expect(long).toBe(`chai commented “${"a".repeat(99)}…”`);
    expect(Array.from(pushExcerpt("a".repeat(250)))).toHaveLength(100);
  });

  it("never cut an emoji in two at the cut", () => {
    // UTF-16 slicing at 99 units would cut the first camera in half here.
    const written = "a".repeat(98) + "📷📷📷";
    const excerpt = pushExcerpt(written);
    expect(excerpt).toBe("a".repeat(98) + "📷…");
    expect(excerpt).not.toMatch(BROKEN);
    for (const c of COMMENTS) expect(commentNoticeBody("chai", c)).not.toMatch(BROKEN);
  });

  it("keep an emoji drawn from several code points whole, or leave it out, at the cut", () => {
    // A flag is two letters: cut between them, the phone draws a boxed 🇯.
    expect(pushExcerpt("a".repeat(98) + "🇯🇵🇯🇵")).toBe("a".repeat(98) + "…");
    expect(pushExcerpt("a".repeat(97) + "🇯🇵🇯🇵")).toBe("a".repeat(97) + "🇯🇵…");
    // A family is three people joined: cut among them, one person and a dangling joiner.
    expect(pushExcerpt("a".repeat(97) + "👩‍👩‍👧 home")).toBe("a".repeat(97) + "…");
    expect(pushExcerpt("a".repeat(94) + "👩‍👩‍👧 home")).toBe("a".repeat(94) + "👩‍👩‍👧…");
    // A skin tone, a selector, a keycap's frame, a flag's tags and an accent follow the one they change.
    expect(pushExcerpt("a".repeat(98) + "👋🏽 hi")).toBe("a".repeat(98) + "…");
    expect(pushExcerpt("a".repeat(98) + "❤️!")).toBe("a".repeat(98) + "…");
    expect(pushExcerpt("a".repeat(98) + "1️⃣")).toBe("a".repeat(98) + "…");
    expect(pushExcerpt("a".repeat(98) + "🏴󠁧󠁢󠁥󠁮󠁧󠁿")).toBe("a".repeat(98) + "…");
    expect(pushExcerpt("a".repeat(98) + "e\u0301!")).toBe("a".repeat(98) + "…");
    expect(pushExcerpt("a".repeat(97) + "e\u0301 and more")).toBe("a".repeat(97) + "e\u0301…");
  });

  it("end what they keep where the screen's characters end, wherever the cut falls", () => {
    // Every cut, from 2 to the comment's length, through every kind of
    // emoji: what is kept is the comment's own start, ending on a whole
    // character by Intl.Segmenter's graphemes, and the two files agree.
    const written = DRAWN_AS_ONE.map((one) => `${one}a${one}${one}`).join(" x ");
    const ends = characterEnds(written);
    const length = Array.from(written).length;
    for (let max = 2; max < length; max++) {
      const excerpt = pushExcerpt(written, max);
      expect(excerpt.endsWith("…"), `max ${max}`).toBe(true);
      const kept = excerpt.slice(0, -1);
      expect(written.startsWith(kept), `max ${max}`).toBe(true);
      expect(ends.has(kept.length), `max ${max}: ${JSON.stringify(kept.slice(-8))}`).toBe(true);
      expect(Array.from(kept).length, `max ${max}`).toBeLessThan(max);
      expect(commentExcerpt(written, max), `max ${max}`).toBe(excerpt);
    }
  });

  it("still keep something of a comment that is one long run of joined code points", () => {
    // No phone draws a hundred joined emoji as one; the cut then falls where it would have.
    const run = Array(60).fill("👩").join("\u200d");
    const excerpt = pushExcerpt(run);
    expect(excerpt.endsWith("…")).toBe(true);
    expect(Array.from(excerpt)).toHaveLength(100);
    expect(commentExcerpt(run)).toBe(excerpt);
  });

  it("leave no space before the ellipsis when the cut falls after a word", () => {
    expect(pushExcerpt("a".repeat(98) + " " + "b".repeat(10))).toBe("a".repeat(98) + "…");
    expect(pushExcerpt("word ".repeat(40))).toBe("word ".repeat(19) + "word…");
  });
});

describe("the Activity row's words for a comment", () => {
  it("follow the commenter's name: commented “cool”, or commented on your photograph.", () => {
    expect(commentLine("cool")).toBe("commented “cool”");
    expect(commentLine(null)).toBe("commented on your photograph.");
    expect(commentLine("   ")).toBe("commented on your photograph.");
  });

  it("are cut by the same code as the push's, letter for letter", () => {
    // Two files, one on Deno and one on the phone, that cannot import each other.
    const cutCode = (rel: string) => {
      const code = noComments(read(rel));
      const from = code.indexOf("export function commentExcerpt(");
      const to = code.indexOf("\n}\n", code.indexOf("function isFlagLetter(")) + 2;
      expect(from).toBeGreaterThan(-1);
      return code.slice(from, to).replace(/\n\s*\n/g, "\n");
    };
    const pushCode = cutCode("supabase/functions/push/logic.ts");
    expect(pushCode).toMatch(/function wholeCut\(/);
    expect(cutCode("src/utils/commentNotice.ts")).toBe(pushCode);
  });

  it("are the push's words after the name, for every comment", () => {
    expect(COMMENT_EXCERPT_MAX).toBe(PUSH_MAX);
    for (const c of COMMENTS) {
      expect(commentExcerpt(c), JSON.stringify(c)).toBe(pushExcerpt(c));
      expect(`chai ${commentLine(c)}`, JSON.stringify(c)).toBe(commentNoticeBody("chai", c));
    }
  });
});

describe("the push function's comment door", () => {
  const fn = () => noComments(read("supabase/functions/push/index.ts"));
  const activity = () => fn().slice(fn().indexOf("async function handleActivity("), fn().indexOf("async function handlePost("));
  const door = () => activity().slice(activity().indexOf('case "comment": {'), activity().indexOf('case "follow":'));

  it("is muted by Comments turned off in Settings, first, as before", () => {
    expect(door()).toMatch(/^case "comment": \{\s+if \(!prefs\.comments\) return \{ sent: 0, reason: "muted" \};/);
  });

  it("says it in commentNoticeBody's words, from the comment as the database holds it, not one an admin removed", () => {
    expect(fn()).toMatch(/import \{[^}]*\bcommentNoticeBody,[^}]*\} from "\.\/logic\.ts";/);
    expect(door()).toMatch(
      /\.from\("comments"\)\s*\.select\("body"\)\s*\.eq\("id", claimed\.comment_id\)\s*\.is\("removed_at", null\)\s*\.maybeSingle\(\);/,
    );
    expect(door()).toMatch(/body = commentNoticeBody\(who, written\);\s+break;/);
  });

  it("sends no title for any Activity notice; a memory's alone has one", () => {
    expect(activity()).not.toMatch(/\btitle\b/);
    expect(activity()).toMatch(/return send\(tokens\.map\(\(to\) => \(\{ to, body, data, sound: "default" \}\)\)\);/);
    expect([...fn().matchAll(/\btitle:/g)]).toHaveLength(1);
    expect(fn()).toMatch(/title: "On this day"/);
  });

  it("leaves a like's run, a follow's, a request's, a tag's and a message's notices as they were", () => {
    expect(activity()).toMatch(/if \(!prefs\.likes\) return \{ sent: 0, reason: "muted" \};/);
    expect(activity()).toMatch(/if \(\(recent \?\? \[\]\)\.length > 0\) return \{ sent: 0, reason: "quiet" \};/);
    expect(activity()).toMatch(/body = `\$\{who\} liked your photograph\.`;/);
    expect(activity()).toMatch(/body = `\$\{who\} is following you\.`;/);
    expect(activity()).toMatch(/body = `\$\{who\} asked to follow you\.`;/);
    expect(activity()).toMatch(/body = `\$\{who\} put you in a photograph\.`;/);
    expect(activity()).toMatch(/body = `\$\{who\} sent you a message\.`;/);
  });

  it("says in its header what version 7 changed and its way back", () => {
    const header = read("supabase/functions/push/index.ts");
    expect(header).toContain("// Version 7 (release 1.4): a comment's notice reads as one line, with no");
    expect(header).toContain("// function at 4d03c9a, deployed the same way (--no-verify-jwt); nothing");
  });
});

describe("the demo's Activity", () => {
  beforeEach(() => demoReset());

  /** Every comment notice in the demo, with whom it is for. */
  const commentNotices = () =>
    Object.values(DEMO_IDS).flatMap((id) => demoFetchActivity(id).filter((a) => a.type === "comment"));

  it("carries each comment's words, as the database gives them, and nothing on any other notice", () => {
    const notices = commentNotices();
    expect(notices.length).toBeGreaterThan(0);
    for (const n of notices) {
      expect(n.comment_id).toBeTruthy();
      expect(typeof n.comment?.body).toBe("string");
    }
    for (const id of Object.values(DEMO_IDS)) {
      for (const a of demoFetchActivity(id).filter((x) => x.type !== "comment")) expect(a.comment).toBeNull();
    }
  });

  it("has no words for a comment an admin removed, so its row says only that there was one", () => {
    const [first] = commentNotices();
    demoRemoveComment(first.comment_id!, "test");
    const again = demoFetchActivity(first.recipient_id).find((a) => a.id === first.id);
    expect(again?.comment).toBeNull();
    expect(commentLine(again?.comment?.body)).toBe("commented on your photograph.");
  });
});
