import { spacing } from "@/theme";

/**
 * Where your key's page (app/key.tsx) sets the key: at the centre of the
 * page under the header, with its words (the Nº, since when, the Wallet
 * card, Report lost) at the foot of the page, above the home indicator.
 * The owner's words: the key in the centre, the words closer to the
 * bottom, everything shifted down.
 *
 * Where the words would reach the key (a small iPhone, the Wallet card
 * offered, large type), the key rises just enough to keep its gap above
 * them, and no higher than the page's top margin; past that the page
 * scrolls, as it always could.
 */

/** The least room above the key, under the header. */
export const KEY_PAGE_TOP = spacing.lg;

/** The least room between the key and its words. */
export const KEY_PAGE_GAP = spacing.xl;

/** The page's room under its last word: above the home indicator by a margin, or the screen's edge by twice it. */
export function keyPageBottom(safeBottom: number): number {
  const inset = Number.isFinite(safeBottom) && safeBottom > 0 ? safeBottom : 0;
  return Math.max(inset, spacing.lg) + spacing.lg;
}

export interface KeyPageSizes {
  /** The page under the header: the scroll view's own height. */
  page: number;
  /** The key's box, as drawn. */
  hero: number;
  /** The words under the key, together, as drawn. */
  words: number;
  /** The room under the words (keyPageBottom). */
  bottom: number;
}

/**
 * The room above the key, in points: the key's centre on the page's
 * centre, or as near it as the words below allow, never under
 * KEY_PAGE_TOP. Null until the page, the key and the words have all been
 * drawn once, so the key is never shown in a place it is about to leave.
 */
export function keyPageTop({ page, hero, words, bottom }: KeyPageSizes): number | null {
  const drawn = (n: number) => Number.isFinite(n) && n > 0;
  if (!drawn(page) || !drawn(hero) || !drawn(words)) return null;
  const centred = (page - hero) / 2;
  const aboveWords = page - (Number.isFinite(bottom) ? bottom : 0) - words - KEY_PAGE_GAP - hero;
  // Down to the whole point, never up, so a page that just fits is never a fraction of a point too tall and scrolling.
  return Math.floor(Math.max(KEY_PAGE_TOP, Math.min(centred, aboveWords)));
}
