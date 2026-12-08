import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PRINT_WIDTH, STORY_WIDTH, exportLayout } from "@/utils/exportLayout";

/**
 * The words under the wordmark on every print and every film: where the
 * club is found. One constant (TAGLINE), drawn by the card on the phone
 * and handed to the native film branding as its tagline, so a still and a
 * film say the same. The feed's card does not carry it.
 */

const root = path.resolve(import.meta.dirname, "..");
/** The source without its comments, so prose is not taken for code. */
const code = (file: string) =>
  readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

const TAGLINE = "Members only · vintagesocial.app";

describe("the print's tagline", () => {
  const card = code("src/components/ExportCard.tsx");

  it("is the club and where it is found", () => {
    expect(card).toMatch(/\nexport const TAGLINE = "Members only · vintagesocial\.app";\n/);
    expect(card.match(/export const TAGLINE = /g)).toHaveLength(1);
  });

  it("is drawn by the card, once, in its own box under the wordmark", () => {
    expect(card).toMatch(/rect\(L\.tagline\),[\s\S]*?numberOfLines=\{1\}\s*>\s*\{TAGLINE\}\s*<\/Text>/);
    expect(card.match(/\{TAGLINE\}/g)).toHaveLength(1);
    // Every word of the print at the print's own size: still six Texts (tests/export-card-type.test.ts).
    expect(card.match(/<Text\b[^>]*?(?:\/>|>)/gs)).toHaveLength(6);
  });

  it("reaches the films: the native branding is handed the same words", () => {
    const post = code("src/utils/exportPost.ts");
    expect(post).toMatch(/^import \{ TAGLINE, EXPORT_ICON, exportPalette \} from "@\/components\/ExportCard";$/m);
    expect(post).toMatch(/\n {4}taglineText: TAGLINE,\n/);
    expect(post.match(/taglineText:/g)).toHaveLength(1);
    // The film draws whatever it is handed, one line in its box, left under the wordmark.
    const swift = readFileSync(path.join(root, "modules/vintage-video/ios/VintageVideoModule.swift"), "utf8");
    expect(swift).toMatch(/options\.taglineText, box: options\.tagline, in: H,/);
  });

  it("is said nowhere else as a print's words: the invitation card keeps its own", () => {
    expect(code("app/invites.tsx")).toMatch(/<Wordmark style=\{styles\.cardBrand\} tagline="Members only" \/>/);
    expect(code("src/components/feed/EditorialPostCard.tsx")).not.toMatch(/TAGLINE|vintagesocial\.app/);
  });

  it("fits its box on every print and story, at every width the app makes one, even at a full em a letter", () => {
    // Georgia Italic's letters are well under an em wide each; a full em for every one, and the tracking between
    // them, is more than the words can take.
    // A story's card is 360 wide on the phone and its film 1080; a print's card 540 and its film 1620.
    for (const width of [STORY_WIDTH, PRINT_WIDTH, 1080, 1620]) {
      for (const format of ["print", "story"] as const) {
        for (const ratio of [0.8, 1, 1.5]) {
          const L = exportLayout(ratio, format, width);
          const widest = TAGLINE.length * L.tagline.size + (TAGLINE.length - 1) * L.tagline.spacing;
          expect(widest, `${format} ${width} ${ratio}`).toBeLessThan(L.tagline.width);
          // Still under the wordmark and inside the card.
          expect(L.tagline.y + L.tagline.height, `${format} ${width}`).toBeLessThanOrEqual(L.height - L.margin / 2);
        }
      }
    }
    // The smallest card the app draws, a story's at 360: a box of 130 wide for words set at 3.06.
    expect(STORY_WIDTH).toBe(360);
    expect(PRINT_WIDTH).toBe(540);
    const small = exportLayout(1, "story", STORY_WIDTH);
    expect(small.tagline.width).toBe(130);
    expect(small.tagline.size).toBe(3.06);
    // A print's card, at 540.
    const print = exportLayout(1, "print", PRINT_WIDTH);
    expect(print.tagline.width).toBe(195);
    expect(print.tagline.size).toBe(4.59);
  });
});
