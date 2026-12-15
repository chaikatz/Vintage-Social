import { describe, expect, it, vi } from "vitest";
import { colors, dark, light } from "@/theme";
import type { ExportPaper } from "@/utils/exportLayout";
import { code } from "./helpers/screenSource";

// Read as iOS, each dynamic colour comes back as its two prints, as tests/theme.test.ts holds them.
vi.mock("react-native", () => ({
  Platform: { OS: "ios", select: (o: Record<string, unknown>) => o.ios ?? o.default },
  DynamicColorIOS: (o: { light: string; dark: string }) => ({ light: o.light, dark: o.dark }),
}));

/**
 * The print's two papers as exportPalette (src/components/ExportCard.tsx,
 * which loads the app icon and so is not loaded here) gives them: the
 * dark print's for darkroom, the light one's for paper. Held to its source
 * below, so a palette that changes fails here.
 */
function exportPalette(paper: ExportPaper) {
  const p = paper === "darkroom" ? dark : light;
  return { paper: p.paper, well: p.paperSunken };
}

/**
 * Share your year's preview: the pictures, smaller, on a box. Each picture
 * is drawn on its paper's sunken well (exportPalette(paper).well, in
 * src/components/share/YearStoryFrame.tsx); a box of the same sunken
 * paper lost the pictures' edges. The box is measured here against every
 * picture, on either print and either paper, as Share outside's box is
 * against its card.
 */

type Print = { light: string; dark: string };
type Token = keyof typeof colors;
const SIDES = ["light", "dark"] as const;
const PAPERS: ExportPaper[] = ["darkroom", "paper"];

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG's contrast ratio. */
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** A screen's `previewBox` fill, as its two prints; it must be a theme token. */
function previewBox(file: string): { token: Token; print: Print } {
  const token = /previewBox: \{[^}]*?backgroundColor: colors\.(\w+),/.exec(code(file))?.[1] as Token | undefined;
  expect(token, `${file}'s previewBox fill`).toBeDefined();
  const c = colors[token!] as unknown;
  return { token: token!, print: typeof c === "string" ? { light: c, dark: c } : (c as Print) };
}

describe("Share your year's preview box", () => {
  const box = previewBox("app/year-share.tsx");
  const outside = previewBox("app/export.tsx");

  it("is measured against what each picture is drawn on: its paper's well", () => {
    expect(code("src/components/ExportCard.tsx")).toMatch(
      /export function exportPalette\(paper: ExportPaper\) \{\s*const p = paper === "darkroom" \? dark : light;\s*return \{ paper: p\.paper, well: p\.paperSunken,/,
    );
    expect(code("src/components/share/YearStoryFrame.tsx")).toMatch(
      /const c = exportPalette\(paper\);[\s\S]*?style=\{\{ width: L\.width, height: L\.height, backgroundColor: c\.well, overflow: "hidden" \}\}/,
    );
  });

  it("is never the colour of a picture, on either print and either paper", () => {
    for (const side of SIDES) {
      for (const paper of PAPERS) {
        expect(box.print[side].toUpperCase(), `${side}, ${paper}`).not.toBe(exportPalette(paper).well.toUpperCase());
        expect(ratio(box.print[side], exportPalette(paper).well), `${side}, ${paper}`).toBeGreaterThan(1.05);
      }
    }
  });

  it("stands a picture of the phone's own print off it as far as Share outside's box stands off its card", () => {
    // The case that vanished: light pictures on the light print, darkroom pictures on the dark one.
    const own: Record<(typeof SIDES)[number], ExportPaper> = { light: "paper", dark: "darkroom" };
    for (const side of SIDES) {
      const p = exportPalette(own[side]);
      expect(ratio(box.print[side], p.well), side).toBeGreaterThanOrEqual(ratio(outside.print[side], p.paper));
    }
    // On black, a darkroom picture shows as plainly as a well does on the page (tests/theme.test.ts).
    expect(ratio(box.print.dark, exportPalette("darkroom").well)).toBeGreaterThanOrEqual(1.4);
  });

  it("is a theme token with two prints, not a fixed colour", () => {
    expect(box.print.light).not.toBe(box.print.dark);
    expect(code("app/year-share.tsx")).not.toMatch(/previewBox: \{[^}]*?backgroundColor: ["'#]/);
  });
});
