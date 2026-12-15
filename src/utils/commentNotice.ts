/**
 * A comment's notice in Activity, in the words its push uses, as the
 * owner put it: "comment notifications should show chai commented
 * 'cool'". The row draws the commenter's name, then this: `commented
 * “cool”`. Without the comment's words (one an admin has removed:
 * Activity asks only for a live comment's, src/api/activity.ts) it says
 * what it always said, "commented on your photograph."
 *
 * The push function quotes a comment the same way (commentExcerpt and
 * commentNoticeBody, supabase/functions/push/logic.ts). It runs on Deno
 * and imports nothing, so the app cannot share its file: the code of
 * commentExcerpt, wholeCut, joinsTheOneBefore and isFlagLetter is the
 * same in both, letter for letter, and tests/comment-notice.test.ts
 * holds the two to the same words.
 */

/** The most of a comment a notice quotes, in characters, its ellipsis included. */
export const COMMENT_EXCERPT_MAX = 100;

/**
 * The words of a comment as a notice quotes them: on one line (each run
 * of spaces and line breaks one space), trimmed, and cut at
 * COMMENT_EXCERPT_MAX characters with an ellipsis. The cut never falls
 * inside an emoji drawn from several code points, or between a letter and
 * an accent written apart (wholeCut): an emoji at the cut is kept whole
 * or left out, never broken in two or changed. A comment of nothing but
 * spaces, or none, is "": the notice then says only that there was a
 * comment.
 */
export function commentExcerpt(written: string | null | undefined, max = COMMENT_EXCERPT_MAX): string {
  const words = String(written ?? "").replace(/\s+/g, " ").trim();
  const characters = Array.from(words);
  if (characters.length <= max) return words;
  return characters.slice(0, wholeCut(characters, max - 1)).join("").trimEnd() + "…";
}

/**
 * Where to cut these characters (Array.from's, one a code point), at `at`
 * or before it, so what is kept never ends inside an emoji, or between a
 * letter and its accent. Many an emoji is drawn from several code points: a family or a
 * profession is emoji joined by U+200D (a family of three is five code
 * points), a flag is two letters (Japan's is J and P, U+1F1EF U+1F1F5),
 * and a skin tone, a selector or a keycap's frame follows the one it
 * changes (a waving hand and its tone, a heart and the selector that
 * colours it, a 1 in its keycap). Cut among them, a family is left one
 * person with a joiner hanging off it, a flag one boxed letter, a hand
 * without its skin tone. So the cut goes back to the first code point of
 * the emoji it would fall inside, and that emoji is left out whole. A
 * joined run that would leave nothing kept (a hundred emoji joined, which
 * no phone draws as one) is cut at `at` instead, as it falls.
 */
function wholeCut(characters: string[], at: number): number {
  let cut = at;
  while (cut > 0 && (joinsTheOneBefore(characters[cut]) || characters[cut - 1] === "\u200d")) cut--;
  if (cut === 0) cut = at;
  if (isFlagLetter(characters[cut])) {
    // Flag letters pair from the first of a run: an odd run kept ends on half a flag.
    let letters = 0;
    while (isFlagLetter(characters[cut - 1 - letters])) letters++;
    if (letters % 2 === 1) cut--;
  }
  return cut;
}

/**
 * Whether a code point is drawn as part of the one before it, never alone:
 * the joiner (U+200D), a variation selector (U+FE0E, U+FE0F), a skin tone
 * (U+1F3FB to U+1F3FF), the keycap's frame (U+20E3), a tag (U+E0020 to
 * U+E007F, which spell the flags of England, Scotland and Wales after a
 * black flag, U+1F3F4), or an accent written as its own code point
 * (U+0300 to U+036F).
 */
function joinsTheOneBefore(character: string | undefined): boolean {
  const code = character?.codePointAt(0) ?? 0;
  return (
    code === 0x200d ||
    code === 0xfe0e ||
    code === 0xfe0f ||
    (code >= 0x1f3fb && code <= 0x1f3ff) ||
    code === 0x20e3 ||
    (code >= 0xe0020 && code <= 0xe007f) ||
    (code >= 0x0300 && code <= 0x036f)
  );
}

/** One of the 26 letters (U+1F1E6 to U+1F1FF) two of which make a flag: J and P are Japan's. */
function isFlagLetter(character: string | undefined): boolean {
  const code = character?.codePointAt(0) ?? 0;
  return code >= 0x1f1e6 && code <= 0x1f1ff;
}

/** What follows the commenter's name in a comment's Activity row: `commented “cool”`. */
export function commentLine(written: string | null | undefined): string {
  const excerpt = commentExcerpt(written);
  return excerpt ? `commented “${excerpt}”` : "commented on your photograph.";
}
