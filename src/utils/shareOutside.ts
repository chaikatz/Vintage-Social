/**
 * A photograph leaves VINTAGE as a print only from the member who posted
 * it (the owner's decision, 9 December 2026).
 *
 * On your own photograph the send sheet (the paper plane, app/share.tsx)
 * opens with Share outside VINTAGE, and Share outside (app/export.tsx)
 * makes the print, or the film, and hands it to the phone's share sheet.
 * On anyone else's, the send sheet offers sending it to a member inside
 * VINTAGE and nothing more: no row, and nothing offered in its place.
 * Share outside, reached all the same by a link or a route left open,
 * says whose it is to share, with the way back, and draws nothing to
 * print, save or share it with. Admins are members like any other here.
 *
 * A photograph still being read, or one that could not be read, is
 * nobody's, and so is any photograph to a reader not yet known: the row
 * waits rather than showing and going.
 */

/** What Share outside says on someone else's photograph, above the rule. */
export const NOT_YOURS_TITLE = "Only your own";

/** And the rule itself. */
export const NOT_YOURS_BODY = "Only the member who posted a photograph can share it outside VINTAGE.";

/** Whether this reader may share this photograph outside VINTAGE: only its author. */
export function sharesOutside(
  post: { author_id: string } | null | undefined,
  viewerId: string | null | undefined,
): boolean {
  if (!post || !viewerId) return false;
  return post.author_id === viewerId;
}
