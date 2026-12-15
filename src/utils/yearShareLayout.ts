import { exportLayout } from "@/utils/exportLayout";
import type { YearFrameKind, YearShareWords } from "@/utils/yearShare";

/**
 * The geometry of a Share your year picture: a 1080 × 1920 still, 9:16,
 * as a Story takes it.
 *
 * Everything is in the units of the picture's width W, as exportLayout's
 * print is, so the preview (a smaller W) and the capture (W = 1080 pixels
 * over the phone's scale, in points) are the same picture at two sizes.
 * Words stay between 14% and 84% of the height, clear of Instagram's bars
 * at the top and its reply bar at the bottom. A photograph is always a
 * print (exportLayout, "print"), fitted whole into its band.
 *
 * The words are fitted here too, without a phone to measure them: each is
 * given the lines a conservative guess at its width needs, at the largest
 * size in its range that fits its box, and never more lines than its box
 * holds (the rest is cut with an ellipsis rather than spilling). Pure;
 * tested.
 */

/** The picture, in pixels. */
export const SHARE_PX = { width: 1080, height: 1920 } as const;

/** JPEG quality of a captured picture. */
export const SHARE_QUALITY = 0.92;

/** The band the words keep to, as fractions of the height: clear of a Story's bars. */
export const SAFE_TOP = 0.14;
export const SAFE_BOTTOM = 0.84;

/** The carved V's still: its pixels, never drawn larger. */
export const MARK_PX = { width: 592, height: 654 } as const;
/** The V on the end picture: this much of the width, its top at this much of the height. */
export const MARK_WIDTH = 0.42;
export const MARK_TOP = 0.24;

/** A picture's height for its width. */
export function frameHeight(W: number): number {
  return (W * SHARE_PX.height) / SHARE_PX.width;
}

/**
 * The size, in points, a picture is drawn at off screen so that a capture
 * at the phone's scale is exactly 1080 × 1920 pixels: 360 × 640 on a 3×
 * phone, 540 × 960 on a 2×. Passed to the capture as its width and height.
 */
export function captureSize(pixelRatio: number): { width: number; height: number } {
  const ratio = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
  const width = SHARE_PX.width / ratio;
  return { width, height: frameHeight(width) };
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Face = "serif" | "italic" | "mono";

export interface TextBox extends Box {
  text: string;
  face: Face;
  size: number;
  lineHeight: number;
  /** Letter spacing, in the same units. */
  spacing: number;
  /** The most lines it is drawn on; any more is cut with an ellipsis. */
  lines: number;
  align: "left" | "center" | "right";
  upper: boolean;
  tone: "ink" | "soft" | "faint" | "accent";
}

export interface FrameLayout {
  width: number;
  height: number;
  texts: TextBox[];
  /** Hairlines: the title's, and one above each row of the chapters. */
  rules: Box[];
  /** Where the print sits, fitted inside it; null on a picture of words alone. */
  band: Box | null;
  /** The carved V, on the end picture. */
  mark: Box | null;
}

/** The side margins. */
const SIDE = 0.09;

/**
 * Rough advance of a character, in ems, for guessing where lines break:
 * Georgia's text runs a little under half an em, its capitals and figures
 * wider; Courier New is 0.6 em throughout. Guessed wide on purpose, so a
 * line is more often found to fit than found to spill.
 */
const ADVANCE: Record<Face, number> = { serif: 0.54, italic: 0.5, mono: 0.6 };

/** How many lines `text` takes in `width` at `size`, by the rough advance: greedy, a word at a time, a long word broken. */
export function lineCount(text: string, width: number, size: number, face: Face, spacing = 0): number {
  const per = size * ADVANCE[face] + spacing;
  const fit = Math.max(1, Math.floor(width / per));
  let total = 0;
  for (const para of text.split("\n")) {
    let lines = 1;
    let used = 0;
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word.length;
      if (used > 0 && used + 1 + w <= fit) {
        used += 1 + w;
        continue;
      }
      if (used > 0) lines += 1;
      while (w > fit) {
        lines += 1;
        w -= fit;
      }
      used = w;
    }
    total += lines;
  }
  return total;
}

interface Piece {
  text: string;
  face: Face;
  /** Largest and smallest size, in W. */
  max: number;
  min: number;
  /** Line height, in ems. */
  leading: number;
  /** Letter spacing, in ems. */
  tracking: number;
  /** The most lines it may take. */
  most: number;
  /** Space above it, in W (none for the first). */
  gap: number;
  align: TextBox["align"];
  upper: boolean;
  tone: TextBox["tone"];
}

/**
 * Words stacked from `top`, at the largest scale (1 down to the pieces'
 * smallest sizes) at which every piece fits its lines and the stack ends
 * by `bottom`. Past the smallest, each keeps its most lines and is cut.
 */
function stack(pieces: Piece[], W: number, x: number, width: number, top: number, bottom: number): TextBox[] {
  const lay = (scale: number) => {
    let y = top;
    let fits = true;
    const out: TextBox[] = [];
    pieces.forEach((p, i) => {
      const size = r2(Math.max(p.min, p.max * scale) * W);
      const spacing = r2(size * p.tracking);
      const text = p.upper ? p.text.toUpperCase() : p.text;
      const needed = lineCount(text, width, size, p.face, spacing);
      if (needed > p.most) fits = false;
      const lines = Math.min(needed, p.most);
      const lineHeight = r2(size * p.leading);
      if (i > 0) y += p.gap * W;
      out.push({ x, y: r2(y), width, height: r2(lineHeight * lines), text, face: p.face, size, lineHeight, spacing, lines, align: p.align, upper: p.upper, tone: p.tone });
      y += lineHeight * lines;
    });
    return { out, fits: fits && y <= bottom + 0.001 };
  };
  for (let scale = 1; scale >= 0.4; scale -= 0.04) {
    const tried = lay(scale);
    if (tried.fits) return tried.out;
  }
  // Nothing fit: the smallest, each cut to what is left of the stack.
  const smallest = lay(0);
  const out: TextBox[] = [];
  for (const t of smallest.out) {
    if (t.y >= bottom) break;
    const lines = Math.max(1, Math.min(t.lines, Math.floor((bottom - t.y) / t.lineHeight)));
    out.push({ ...t, lines, height: r2(t.lineHeight * lines) });
  }
  return out;
}

/** The kicker over the words: typewritten, tracked, in capitals, the accent's colour. */
function kicker(text: string, most = 2): Piece {
  return { text, face: "mono", max: 0.032, min: 0.026, leading: 1.4, tracking: 0.18, most, gap: 0, align: "left", upper: true, tone: "accent" };
}

/**
 * Where a picture's words and print go, for its words, at width W.
 * Print pictures (the count, the oldest, the day) keep their words above
 * 40% of the height and the print in the band from 42% to 84%; a picture
 * that is only a print gives it the height under its kicker.
 */
export function frameLayout(kind: YearFrameKind, words: YearShareWords, W: number): FrameLayout {
  const H = frameHeight(W);
  const top = SAFE_TOP * H;
  const bottom = SAFE_BOTTOM * H;
  const x = r2(SIDE * W);
  const width = r2(W - 2 * SIDE * W);
  const texts: TextBox[] = [];
  const rules: Box[] = [];
  let band: Box | null = null;
  let mark: Box | null = null;

  const centred = (y: number, text: string, face: Face, size: number, leading: number, tracking: number, tone: TextBox["tone"], upper = false): TextBox => {
    const s = r2(size * W);
    const spacing = r2(s * tracking);
    const lines = Math.min(2, lineCount(upper ? text.toUpperCase() : text, width, s, face, spacing));
    const lineHeight = r2(s * leading);
    return { x, y: r2(y), width, height: r2(lineHeight * lines), text: upper ? text.toUpperCase() : text, face, size: s, lineHeight, spacing, lines, align: "center", upper, tone };
  };

  if (kind === "title") {
    // VINTAGE at a fifth of the height; the year in two lines about the middle; the member under it; a hairline.
    const wordmark = centred(0, words.kicker ?? "", "serif", 0.06, 1.3, 0.28, "ink");
    wordmark.y = r2(0.2 * H - wordmark.height / 2);
    texts.push(wordmark);
    const yearLines = (words.headline ?? "").split("\n");
    const size = r2(0.17 * W);
    const lineHeight = r2(size * 1.1);
    const block = lineHeight * yearLines.length;
    texts.push({
      x,
      y: r2(0.48 * H - block / 2),
      width,
      height: r2(block),
      text: yearLines.join("\n"),
      face: "serif",
      size,
      lineHeight,
      spacing: 0,
      lines: yearLines.length,
      align: "center",
      upper: false,
      tone: "ink",
    });
    if (words.foot) {
      // The member's line, as long as their name: smaller for a long one, never cut.
      const per = ADVANCE.mono + 0.1;
      const size = r2(Math.min(0.034, (1 - 2 * SIDE - 0.02) / (Math.max(1, words.foot.length) * per)) * W);
      const lineHeight = r2(size * 1.4);
      texts.push({ x, y: r2(0.62 * H - lineHeight / 2), width, height: lineHeight, text: words.foot, face: "mono", size, lineHeight, spacing: r2(size * 0.1), lines: 1, align: "center", upper: false, tone: "soft" });
    }
    rules.push({ x: r2((W - 0.14 * W) / 2), y: r2(0.68 * H), width: r2(0.14 * W), height: Math.max(0.5, r2(0.002 * W)) });
    return { width: W, height: H, texts, rules, band, mark };
  }

  if (kind === "end") {
    // The carved V, never drawn larger than its still; then the wordmark, Members only and the address. Nothing else.
    const mw = r2(Math.min(MARK_WIDTH * W, MARK_PX.width * (W / SHARE_PX.width)));
    const mh = r2((mw * MARK_PX.height) / MARK_PX.width);
    mark = { x: r2((W - mw) / 2), y: r2(MARK_TOP * H), width: mw, height: mh };
    let y = mark.y + mh + 0.07 * W;
    const wordmark = centred(y, words.headline ?? "", "serif", 0.075, 1.3, 0.24, "ink");
    texts.push(wordmark);
    y = wordmark.y + wordmark.height + 0.012 * W;
    const tagline = centred(y, words.body ?? "", "italic", 0.05, 1.3, 0.02, "soft");
    texts.push(tagline);
    y = tagline.y + tagline.height + 0.018 * W;
    texts.push(centred(y, words.foot ?? "", "mono", 0.032, 1.4, 0.1, "faint"));
    return { width: W, height: H, texts, rules, band, mark };
  }

  const start = top + 0.012 * H;
  if (kind === "chapter-photo" || kind === "place-photo") {
    // The kicker, then the print in all the height under it.
    const words1 = stack([kicker(words.kicker ?? "")], W, x, width, start, bottom);
    texts.push(...words1);
    const last = words1[words1.length - 1];
    const bandTop = r2((last ? last.y + last.height : start) + 0.05 * W);
    band = { x: r2(0.07 * W), y: bandTop, width: r2(0.86 * W), height: r2(bottom - bandTop) };
    return { width: W, height: H, texts, rules, band, mark };
  }

  const withPrint = kind === "count" || kind === "oldest" || kind === "day";
  const wordsBottom = withPrint ? 0.4 * H : bottom;
  const pieces: Piece[] = [];
  if (words.kicker) pieces.push(kicker(words.kicker, 1));
  if (words.headline) {
    pieces.push({ text: words.headline, face: "serif", max: 0.082, min: 0.056, leading: 1.16, tracking: 0, most: 3, gap: 0.035, align: "left", upper: false, tone: "ink" });
  }
  if (words.body) {
    pieces.push({ text: words.body, face: "serif", max: 0.046, min: 0.036, leading: 1.36, tracking: 0, most: 3, gap: 0.03, align: "left", upper: false, tone: "soft" });
  }
  const stacked = stack(pieces, W, x, width, start, wordsBottom);
  texts.push(...stacked);
  let y = stacked.length ? stacked[stacked.length - 1].y + stacked[stacked.length - 1].height : start;

  if (words.list.length > 0) {
    // The chapters, a row each under a hairline: the name, and its span under it in type.
    y += 0.05 * W;
    for (const row of words.list) {
      const nameSize = r2(0.046 * W);
      const nameLead = r2(nameSize * 1.25);
      const spanSize = r2(0.028 * W);
      const spanLead = r2(spanSize * 1.4);
      const nameLines = Math.min(2, lineCount(row.left, width, nameSize, "serif"));
      const rowHeight = 0.028 * W + nameLead * nameLines + (row.right ? spanLead + 0.008 * W : 0) + 0.024 * W;
      if (y + rowHeight > bottom) break;
      rules.push({ x, y: r2(y), width, height: Math.max(0.5, r2(0.0016 * W)) });
      let ry = y + 0.028 * W;
      texts.push({ x, y: r2(ry), width, height: r2(nameLead * nameLines), text: row.left, face: "serif", size: nameSize, lineHeight: nameLead, spacing: 0, lines: nameLines, align: "left", upper: false, tone: "ink" });
      ry += nameLead * nameLines + 0.008 * W;
      if (row.right) {
        texts.push({ x, y: r2(ry), width, height: spanLead, text: row.right.toUpperCase(), face: "mono", size: spanSize, lineHeight: spanLead, spacing: r2(spanSize * 0.12), lines: 1, align: "left", upper: true, tone: "soft" });
      }
      y += rowHeight;
    }
  }

  if (withPrint) {
    const bandTop = r2(Math.max(0.42 * H, y + 0.03 * W));
    band = { x: r2(0.07 * W), y: bandTop, width: r2(0.86 * W), height: r2(bottom - bandTop) };
  }
  return { width: W, height: H, texts, rules, band, mark };
}

/**
 * The print's width for a photograph of `ratio` (as printRatio clamps it,
 * 0.8 to 1.91) so the whole print, label and all, fits `box`. exportLayout
 * is linear in its width but for rounding, so it is scaled from a large
 * print, then taken down a hair at a time until the rounding fits too.
 */
export function printWidthToFit(ratio: number, box: { width: number; height: number }, placeLines: 0 | 1 | 2): number {
  const unit = exportLayout(ratio, "print", 1000, { placeLines });
  let w = Math.min(box.width, (box.height * unit.width) / unit.height);
  for (let i = 0; i < 40; i++) {
    const L = exportLayout(ratio, "print", w, { placeLines });
    if (L.width <= box.width + 1e-6 && L.height <= box.height + 1e-6) break;
    w *= 0.99;
  }
  return Math.floor(w * 100) / 100;
}

/** Where a print of that width and ratio sits in its band: in the middle of it. */
export function printPlace(ratio: number, band: Box, placeLines: 0 | 1 | 2): Box {
  const width = printWidthToFit(ratio, band, placeLines);
  const L = exportLayout(ratio, "print", width, { placeLines });
  return { x: r2(band.x + (band.width - L.width) / 2), y: r2(band.y + (band.height - L.height) / 2), width: L.width, height: L.height };
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}
