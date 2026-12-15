/**
 * A comment's notice in Activity, in the words its push uses, as the
 * owner put it: "comment notifications should show chai commented
 * 'cool'". The row draws the commenter's name, then this: `commented
 * “cool”`. Without the comment's words (one an admin has removed, or one
 * from a member blocked since, either way: the database keeps both from
 * the member, src/api/activity.ts) it says what it always said,
 * "commented on your photograph."
 *
 * The push function quotes a comment the same way (commentExcerpt and
 * commentNoticeBody, supabase/functions/push/logic.ts). It runs on Deno
 * and imports nothing, so the app cannot share its file;
 * tests/comment-notice.test.ts holds the two to the same words.
 */

/** The most of a comment a notice quotes, in characters, its ellipsis included. */
export const COMMENT_EXCERPT_MAX = 100;

/**
 * The words of a comment as a notice quotes them: on one line (each run
 * of spaces and line breaks one space), trimmed, and cut at
 * COMMENT_EXCERPT_MAX characters with an ellipsis, between characters,
 * so an emoji at the cut is never broken in two. Nothing to quote is "".
 */
export function commentExcerpt(written: string | null | undefined, max = COMMENT_EXCERPT_MAX): string {
  const words = String(written ?? "").replace(/\s+/g, " ").trim();
  const characters = Array.from(words);
  if (characters.length <= max) return words;
  return characters.slice(0, max - 1).join("").trimEnd() + "…";
}

/** What follows the commenter's name in a comment's Activity row: `commented “cool”`. */
export function commentLine(written: string | null | undefined): string {
  const excerpt = commentExcerpt(written);
  return excerpt ? `commented “${excerpt}”` : "commented on your photograph.";
}
