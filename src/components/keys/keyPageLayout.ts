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

/**
 * How long the key waits unseen for the Wallet card's reads before it is
 * shown all the same (ms): a slow network never keeps it from view.
 */
export const KEY_WAIT_MS = 1200;

/** What the words under the key say of Wallet: nothing, the note and Apple's button, or "In Wallet". */
export type KeyWordsWallet = "none" | "add" | "in";

/** The Wallet part of the words, as the page's reads stand. */
export function keyWordsWallet({ walletHere, cardReady, inWallet }: { walletHere: boolean; cardReady: boolean; inWallet: boolean }): KeyWordsWallet {
  if (!walletHere || !cardReady) return "none";
  return inWallet ? "in" : "add";
}

/**
 * Whether the words under the key are as they will stay. On an iPhone
 * that can add a card, the Wallet part comes after the key, from two
 * reads: the card (made on the server, about 128 points of words when it
 * is ready), then whether Wallet holds it already ("In Wallet", shorter).
 * Until each has answered, the words may yet grow or shrink, and the key
 * with them.
 */
export function keyWordsSettled({
  walletHere,
  cardAnswered,
  cardReady,
  inWalletAnswered,
}: {
  walletHere: boolean;
  cardAnswered: boolean;
  cardReady: boolean;
  inWalletAnswered: boolean;
}): boolean {
  if (!walletHere) return true;
  if (!cardAnswered) return false;
  return !cardReady || inWalletAnswered;
}

/**
 * Whether the key may be seen. Once it has been, always: from then on it
 * glides to a new place rather than hiding (after Add to Wallet, or a card
 * that came after the wait). Before, once the words are settled and were
 * last drawn as they now stand (`drawnAs`), so it is never seen in a place
 * it is about to leave; or once the wait has run out.
 */
export function keyMayShow({
  seen,
  waited,
  settled,
  drawnAs,
  wallet,
}: {
  seen: boolean;
  waited: boolean;
  settled: boolean;
  drawnAs: KeyWordsWallet | null;
  wallet: KeyWordsWallet;
}): boolean {
  return seen || waited || (settled && drawnAs === wallet);
}
