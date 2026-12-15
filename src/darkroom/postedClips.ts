/**
 * The Post tab's clips posted from this phone, in this session only, held
 * in memory and nowhere else.
 *
 * A photograph of the roll posted from this phone is remembered in the
 * Memory Room's history (`developedAt`, written by `markDeveloped` once
 * the server has the post), and the roll's selection moves on past it to
 * the newest not yet posted (`afterPosting`), so the frame never sits
 * offering the same photograph again. A clip carries no library
 * identifier into the editor or the outbox (`clipParamsFor`), and nothing
 * is written of it anywhere, so the history never hears of it. Without
 * this the frame offered the clip just posted again.
 *
 * So the roll notes, as it opens a clip, which clip the app's copy was
 * made from (`noteClipOpened`), and the outbox, once the server has the
 * post, says which copy went up (`noteClipPosted`, by the draft's source
 * file). The roll then moves on past the clip as it moves past a
 * photograph (`clipPostedAt`). Nothing here is written to disk or sent
 * anywhere, and nothing about the clip but its identifier on this phone
 * is kept; quitting the app forgets it all, and a clip posted in an
 * earlier session is offered again, as before.
 */

/** No more than this many of either are held: the oldest goes first. */
const MOST = 50;

/** The app's copy of a clip, by its file address → the clip's identifier in Photos. */
const openedFrom = new Map<string, string>();
/** A clip's identifier in Photos → when its post was confirmed. */
const postedAt = new Map<string, number>();

function hold<K, V>(map: Map<K, V>, key: K, value: V): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > MOST) {
    const oldest = map.keys().next().value as K;
    map.delete(oldest);
  }
}

/** The roll opened clip `id` into the app's copy at `uri`. */
export function noteClipOpened(uri: string, id: string): void {
  if (!uri || !id) return;
  hold(openedFrom, uri, id);
}

/**
 * A clip went up from the file at `uri`: if it was one of the roll's, the
 * roll moves on past it. Called by the outbox once the server has the
 * post; a file the roll did not open says nothing.
 */
export function noteClipPosted(uri: string, at = Date.now()): void {
  const id = openedFrom.get(uri);
  if (!id) return;
  hold(postedAt, id, at);
}

/** When the roll's clip `id` was posted in this session, or null. */
export function clipPostedAt(id: string): number | null {
  return postedAt.get(id) ?? null;
}

/** For tests: forget everything, as quitting the app does. */
export function forgetPostedClips(): void {
  openedFrom.clear();
  postedAt.clear();
}
