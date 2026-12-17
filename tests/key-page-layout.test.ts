import { describe, expect, it, vi } from "vitest";

/**
 * Where your key's page sets the key (build 79, the owner's words: "the
 * key should be center on the page and the text below it closer to the
 * bottom so everything should be shifted down"): the sum done by
 * src/components/keys/keyPageLayout.ts, laid out here the way the page
 * lays it out (app/key.tsx: the room above the key, the key, a room that
 * fills what is left but never under the gap, the words, the room under
 * them), on the iPhones the app runs on, with and without the Wallet card
 * and at the largest type the page allows.
 */

vi.mock("react-native", async () => (await import("./helpers/rnStandIns")).rn);

const { KEY_PAGE_GAP, KEY_PAGE_TOP, KEY_WAIT_MS, keyMayShow, keyPageBottom, keyPageTop, keyWordsSettled, keyWordsWallet } = await import(
  "@/components/keys/keyPageLayout"
);
const { spacing } = await import("@/theme");

/** The key's box, width to height, as Key3D draws it (KEY3D_ASPECT, pinned in tests/key3d.test.ts). */
const KEY3D_ASPECT = 1.7;

/** An iPhone in portrait: its screen, the header's height with the status bar, and the home indicator's inset. */
interface Phone {
  name: string;
  width: number;
  height: number;
  header: number;
  safeBottom: number;
}

const SE: Phone = { name: "iPhone SE", width: 375, height: 667, header: 64, safeBottom: 0 };
const MINI: Phone = { name: "iPhone 13 mini", width: 375, height: 812, header: 94, safeBottom: 34 };
const PRO: Phone = { name: "iPhone 16 Pro", width: 402, height: 874, header: 106, safeBottom: 34 };
const PRO_MAX: Phone = { name: "iPhone 16 Pro Max", width: 430, height: 932, header: 106, safeBottom: 34 };
const PHONES = [SE, MINI, PRO, PRO_MAX];

/** The words under the key, as tall as they draw: the Nº, since, the first hundred and Report lost; then with the card. */
const WORDS = 148;
const WORDS_WITH_CARD = 276;
/** The same at the page's type cap (twice), the card's note on three lines. */
const WORDS_LARGE = 250;
const WORDS_LARGE_WITH_CARD = 470;

/** The page as app/key.tsx lays it out, top to bottom, from the sum's answer. */
function layOut(phone: Phone, words: number) {
  const page = phone.height - phone.header;
  const hero = (phone.width - 2 * spacing.lg) / KEY3D_ASPECT;
  const bottom = keyPageBottom(phone.safeBottom);
  const top = keyPageTop({ page, hero, words, bottom });
  if (top === null) throw new Error("not placed");
  const between = Math.max(KEY_PAGE_GAP, page - top - hero - words - bottom);
  const content = top + hero + between + words + bottom;
  return {
    page,
    top,
    keyCentre: top + hero / 2,
    keyBottom: top + hero,
    wordsTop: top + hero + between,
    wordsBottom: top + hero + between + words,
    content,
    scrolls: content > page + 0.5,
  };
}

describe("the key at the centre of the page", () => {
  it("puts the key's centre on the page's centre on every iPhone, its words at the foot", () => {
    for (const phone of PHONES) {
      const at = layOut(phone, WORDS);
      expect(Math.abs(at.keyCentre - at.page / 2), phone.name).toBeLessThanOrEqual(4);
      expect(at.wordsBottom, phone.name).toBeCloseTo(at.page - keyPageBottom(phone.safeBottom), 6);
      expect(at.wordsTop - at.keyBottom, phone.name).toBeGreaterThanOrEqual(KEY_PAGE_GAP);
      expect(at.scrolls, phone.name).toBe(false);
    }
  });

  it("moves everything down from build 78's page, where the key sat at the top and its words straight under it", () => {
    for (const phone of PHONES) {
      const at = layOut(phone, WORDS);
      // Build 78: the key 24 points under the header (the page's padding and the key's margin), its words 16 under it.
      const was = { keyTop: spacing.lg + spacing.sm, wordsTop: spacing.lg + spacing.sm + (phone.width - 2 * spacing.lg) / KEY3D_ASPECT + spacing.lg };
      expect(at.top, phone.name).toBeGreaterThan(was.keyTop + 100);
      expect(at.wordsTop, phone.name).toBeGreaterThan(was.wordsTop + 100);
    }
  });

  it("is centred to the point on a Pro Max, with the words a whole hand's width under the key", () => {
    const at = layOut(PRO_MAX, WORDS);
    expect(Math.abs(at.keyCentre - at.page / 2)).toBeLessThan(1);
    expect(at.wordsTop - at.keyBottom).toBeGreaterThan(80);
  });

  it("keeps the words above the home indicator, with room to spare, and off the screen's edge where there is none", () => {
    expect(keyPageBottom(34)).toBe(34 + spacing.lg);
    expect(keyPageBottom(21)).toBe(21 + spacing.lg);
    expect(keyPageBottom(0)).toBe(2 * spacing.lg);
    expect(keyPageBottom(Number.NaN)).toBe(2 * spacing.lg);
    expect(keyPageBottom(-5)).toBe(2 * spacing.lg);
  });
});

describe("where the words would reach the key", () => {
  it("raises the key just enough to keep its gap over the Wallet card on an SE, and nothing scrolls", () => {
    const at = layOut(SE, WORDS_WITH_CARD);
    expect(at.wordsTop - at.keyBottom).toBeGreaterThanOrEqual(KEY_PAGE_GAP);
    expect(at.wordsTop - at.keyBottom).toBeLessThan(KEY_PAGE_GAP + 1);
    expect(at.top).toBeGreaterThanOrEqual(KEY_PAGE_TOP);
    expect(at.keyCentre).toBeLessThan(at.page / 2);
    expect(at.scrolls).toBe(false);
  });

  it("with the card, on every iPhone, raises the key only as far as its gap needs, still well under build 78's place, and nothing scrolls", () => {
    for (const phone of PHONES) {
      const plain = layOut(phone, WORDS);
      const at = layOut(phone, WORDS_WITH_CARD);
      expect(at.scrolls, phone.name).toBe(false);
      expect(at.top, phone.name).toBeLessThanOrEqual(plain.top);
      expect(Math.abs(at.wordsTop - at.keyBottom - KEY_PAGE_GAP), phone.name).toBeLessThanOrEqual(1);
      expect(at.wordsBottom, phone.name).toBeCloseTo(at.page - keyPageBottom(phone.safeBottom), 6);
      expect(at.top, phone.name).toBeGreaterThan(spacing.lg + spacing.sm);
    }
    // A Pro Max keeps the key within a little of the centre even so.
    const max = layOut(PRO_MAX, WORDS_WITH_CARD);
    expect(max.page / 2 - max.keyCentre).toBeLessThan(60);
  });

  it("never lifts the key under the header: at the largest type, the key stays under the top margin and the page scrolls to the words", () => {
    for (const phone of [SE, MINI]) {
      const at = layOut(phone, WORDS_LARGE_WITH_CARD);
      expect(at.top, phone.name).toBe(KEY_PAGE_TOP);
      expect(at.wordsTop - at.keyBottom, phone.name).toBe(KEY_PAGE_GAP);
      expect(at.scrolls, phone.name).toBe(true);
    }
  });

  it("at the largest type without the card, a Pro Max keeps everything on one page, the key near the centre", () => {
    const at = layOut(PRO_MAX, WORDS_LARGE);
    expect(at.scrolls).toBe(false);
    expect(at.page / 2 - at.keyCentre).toBeGreaterThanOrEqual(0);
    expect(at.page / 2 - at.keyCentre).toBeLessThan(40);
    expect(Math.abs(at.wordsTop - at.keyBottom - KEY_PAGE_GAP)).toBeLessThanOrEqual(1);
  });

  it("never overlaps the key and its words, nor puts the key above the top margin, for any page, key or words", () => {
    for (let page = 200; page <= 1000; page += 37) {
      for (const hero of [150, 201, 234, 260]) {
        for (const words of [60, 148, 276, 470, 700]) {
          for (const bottom of [32, 50]) {
            const top = keyPageTop({ page, hero, words, bottom });
            expect(top).not.toBeNull();
            const t = top as number;
            expect(t).toBeGreaterThanOrEqual(KEY_PAGE_TOP);
            // Centred, or above centre only when the words need the room; on a page too short for either, at the top margin.
            expect(t).toBeLessThanOrEqual(Math.max(KEY_PAGE_TOP, (page - hero) / 2));
            const wordsTop = Math.max(t + hero + KEY_PAGE_GAP, page - bottom - words);
            expect(wordsTop - (t + hero)).toBeGreaterThanOrEqual(KEY_PAGE_GAP - 0.5);
            if (t > KEY_PAGE_TOP && t < Math.floor((page - hero) / 2)) {
              // Raised: the words then sit exactly their gap under the key, at the foot.
              expect(Math.abs(page - bottom - words - (t + hero) - KEY_PAGE_GAP)).toBeLessThanOrEqual(1);
            }
          }
        }
      }
    }
  });
});

describe("before the page is drawn", () => {
  it("has no place for the key until the page, the key and the words have each been drawn once", () => {
    const sized = { page: 603, hero: 201, words: 148, bottom: 32 };
    expect(keyPageTop(sized)).not.toBeNull();
    expect(keyPageTop({ ...sized, page: 0 })).toBeNull();
    expect(keyPageTop({ ...sized, hero: 0 })).toBeNull();
    expect(keyPageTop({ ...sized, words: 0 })).toBeNull();
    expect(keyPageTop({ ...sized, words: Number.NaN })).toBeNull();
    expect(keyPageTop({ ...sized, page: Number.POSITIVE_INFINITY })).toBeNull();
    expect(keyPageTop({ ...sized, bottom: Number.NaN })).not.toBeNull();
  });

  it("never makes a page that just fits a fraction of a point too tall, so it never scrolls for nothing", () => {
    for (let page = 500; page <= 900; page += 0.37) {
      for (const hero of [201.76, 217.65, 234.12]) {
        for (const words of [148.33, 276.67]) {
          const t = keyPageTop({ page, hero, words, bottom: 50 }) as number;
          if (t > KEY_PAGE_TOP) expect(t + hero + KEY_PAGE_GAP + words + 50).toBeLessThanOrEqual(page + 1e-9);
        }
      }
    }
  });

  it("is a whole number of points", () => {
    for (const page of [603.33, 768.5, 826.1]) expect(Number.isInteger(keyPageTop({ page, hero: 201.76, words: 148.4, bottom: 50 }))).toBe(true);
  });

  it("keeps its top margin and gap on the theme's own spacing", () => {
    expect(KEY_PAGE_TOP).toBe(spacing.lg);
    expect(KEY_PAGE_GAP).toBe(spacing.xl);
  });
});

describe("while the Wallet card is on its way (build 79)", () => {
  /** The words with "In Wallet" in place of the note and Apple's button. */
  const WORDS_IN_WALLET = 188;

  /** What the page's reads say at one moment. */
  interface Reads {
    walletHere: boolean;
    cardAnswered: boolean;
    cardReady: boolean;
    inWalletAnswered: boolean;
    inWallet: boolean;
    waited?: boolean;
  }

  /**
   * The page as app/key.tsx draws it, moment by moment: each render places
   * the key from the words as last drawn (one render behind what they now
   * say), then the words are drawn again and it renders once more. Returns
   * every place the key was seen in.
   */
  function seenTops(phone: Phone, moments: Reads[]): number[] {
    const page = phone.height - phone.header;
    const hero = (phone.width - 2 * spacing.lg) / KEY3D_ASPECT;
    const bottom = keyPageBottom(phone.safeBottom);
    const heightOf = (wallet: string) => (wallet === "add" ? WORDS_WITH_CARD : wallet === "in" ? WORDS_IN_WALLET : WORDS);
    let drawn: { words: number; wordsAs: ReturnType<typeof keyWordsWallet> | null } = { words: 0, wordsAs: null };
    let seen = false;
    const tops: number[] = [];
    const render = (r: Reads) => {
      const wallet = keyWordsWallet({ walletHere: r.walletHere, cardReady: r.cardReady, inWallet: r.inWallet });
      const settled = keyWordsSettled(r);
      const top = keyMayShow({ seen, waited: r.waited ?? false, settled, drawnAs: drawn.wordsAs, wallet }) ? keyPageTop({ page, hero, words: drawn.words, bottom }) : null;
      if (top !== null) {
        seen = true;
        tops.push(top);
      }
      return wallet;
    };
    for (const r of moments) {
      const wallet = render(r);
      drawn = { words: heightOf(wallet), wordsAs: wallet };
      render(r);
    }
    return tops;
  }

  const loading: Reads = { walletHere: true, cardAnswered: false, cardReady: false, inWalletAnswered: false, inWallet: false };
  const ready: Reads = { ...loading, cardAnswered: true, cardReady: true };

  it("never shows the key in a place it then leaves when the card arrives, on every iPhone", () => {
    for (const phone of PHONES) {
      const tops = seenTops(phone, [loading, ready, { ...ready, inWalletAnswered: true }]);
      expect(tops.length, phone.name).toBeGreaterThan(0);
      expect(new Set(tops).size, phone.name).toBe(1);
      expect(tops[0], phone.name).toBe(layOut(phone, WORDS_WITH_CARD).top);
    }
  });

  it("nor jumps back down when Wallet already holds the card", () => {
    for (const phone of PHONES) {
      const tops = seenTops(phone, [loading, ready, { ...ready, inWalletAnswered: true, inWallet: true }]);
      expect(new Set(tops).size, phone.name).toBe(1);
      expect(tops[0], phone.name).toBe(layOut(phone, WORDS_IN_WALLET).top);
    }
  });

  it("shows the key where it stays when the card cannot be made, or the phone cannot add one", () => {
    for (const phone of PHONES) {
      const notSetUp = seenTops(phone, [loading, { ...loading, cardAnswered: true }]);
      expect(new Set(notSetUp).size, phone.name).toBe(1);
      expect(notSetUp[0], phone.name).toBe(layOut(phone, WORDS).top);
      const noWallet = seenTops(phone, [{ ...loading, walletHere: false }]);
      // Unseen only until the words are first drawn.
      expect(noWallet, phone.name).toEqual([layOut(phone, WORDS).top]);
    }
  });

  it("waits at most a moment: past it the key is shown all the same, and once seen it is never hidden again", () => {
    expect(KEY_WAIT_MS).toBeGreaterThan(0);
    expect(KEY_WAIT_MS).toBeLessThanOrEqual(1500);
    const tops = seenTops(SE, [loading, { ...loading, waited: true }, { ...ready, waited: true }, { ...ready, inWalletAnswered: true, waited: true }]);
    // Seen at the place without the card, then (the page glides it: app/key.tsx) at the place with it; never hidden between.
    expect(tops[0]).toBe(layOut(SE, WORDS).top);
    expect(tops[tops.length - 1]).toBe(layOut(SE, WORDS_WITH_CARD).top);
    expect(tops.length).toBe(6);
  });

  it("counts the words settled only once every read that could change them has answered", () => {
    const base = { walletHere: true, cardAnswered: true, cardReady: true, inWalletAnswered: true };
    expect(keyWordsSettled(base)).toBe(true);
    expect(keyWordsSettled({ ...base, walletHere: false, cardAnswered: false, inWalletAnswered: false })).toBe(true);
    expect(keyWordsSettled({ ...base, cardAnswered: false })).toBe(false);
    expect(keyWordsSettled({ ...base, inWalletAnswered: false })).toBe(false);
    expect(keyWordsSettled({ ...base, cardReady: false, inWalletAnswered: false })).toBe(true);
    expect(keyWordsWallet({ walletHere: false, cardReady: true, inWallet: true })).toBe("none");
    expect(keyWordsWallet({ walletHere: true, cardReady: false, inWallet: true })).toBe("none");
    expect(keyWordsWallet({ walletHere: true, cardReady: true, inWallet: false })).toBe("add");
    expect(keyWordsWallet({ walletHere: true, cardReady: true, inWallet: true })).toBe("in");
    // Settled, but the words not yet drawn as they now stand: not yet.
    expect(keyMayShow({ seen: false, waited: false, settled: true, drawnAs: "none", wallet: "add" })).toBe(false);
    expect(keyMayShow({ seen: false, waited: false, settled: true, drawnAs: null, wallet: "none" })).toBe(false);
    expect(keyMayShow({ seen: false, waited: false, settled: true, drawnAs: "add", wallet: "add" })).toBe(true);
    expect(keyMayShow({ seen: false, waited: false, settled: false, drawnAs: "none", wallet: "none" })).toBe(false);
    expect(keyMayShow({ seen: true, waited: false, settled: false, drawnAs: "none", wallet: "add" })).toBe(true);
    expect(keyMayShow({ seen: false, waited: true, settled: false, drawnAs: null, wallet: "none" })).toBe(true);
  });
});
