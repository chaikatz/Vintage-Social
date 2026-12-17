import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

/**
 * A memory's card (build 79): the Editorial card says "ONE YEAR AGO TODAY"
 * in its label's typewriter capitals, against the right edge just over the
 * photograph's top right corner, inside the print's margins; the Original
 * card says it in its byline's type, on a line of its own just over the
 * photograph. Either lies on the wash, a shade warmer than the paper (on
 * black only just lifted), between two hairlines of the receded gold:
 * quiet, never the like's red or the accent. Nothing else about the card
 * changes, and only Home tells a card it is a memory. Read from the source
 * and from the cards' own sheets, laid out the way React Native lays them
 * out (tests/editorial-feed.test.ts reads the rest of the card).
 */

/** Every sheet made as the modules load. */
const sheets: Record<string, Record<string, unknown>>[] = [];

// A release build, as React Native's bundler defines it (the cards' timings are the development build's alone).
vi.hoisted(() => {
  (globalThis as { __DEV__?: boolean }).__DEV__ = false;
});

vi.mock("react-native", () => ({
  Platform: { OS: "ios", select: (choices: { ios?: unknown; default?: unknown }) => choices.ios ?? choices.default },
  DynamicColorIOS: (pair: { light: string; dark: string }) => `${pair.light}|${pair.dark}`,
  StyleSheet: {
    hairlineWidth: 0.5,
    create: <T extends Record<string, Record<string, unknown>>>(sheet: T) => {
      sheets.push(sheet);
      return sheet;
    },
  },
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => {} }) },
  Pressable: "Pressable",
  Text: "Text",
  View: "View",
  useWindowDimensions: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
}));
vi.mock("expo-haptics", () => ({}));
vi.mock("@expo/vector-icons/Feather", () => ({ default: "Feather" }));
vi.mock("@expo/vector-icons/MaterialCommunityIcons", () => ({ default: "MaterialCommunityIcons" }));
vi.mock("@/components/PostMedia", () => ({ PostMedia: () => null }));
vi.mock("@/components/Avatar", () => ({ Avatar: () => null }));
vi.mock("@/components/MemberText", () => ({ MentionText: () => null, NameEdge: () => null, NameLink: () => null }));
vi.mock("@/utils/feedPaper", () => ({ paperStyle: () => ({}), useFeedPaper: () => "off-white" }));
// The phone's files, for what the cards read through them (the names' face): none here.
vi.mock("expo-file-system", () => {
  class Directory {
    constructor(readonly uri: string) {}
  }
  class File {
    constructor(_dir: Directory, _name: string) {}
    get exists() {
      return false;
    }
    textSync(): string {
      throw new Error("No such file");
    }
    create() {}
    write() {}
    delete() {}
  }
  return { File, Directory, Paths: { document: new Directory("document"), cache: new Directory("cache") } };
});

const { colors, dark, light, type } = await import("@/theme");
await import("@/components/PostCard");
await import("@/components/feed/EditorialPostCard");
const { PRINT_WIDTH, exportLayout } = await import("@/utils/exportLayout");

const root = path.resolve(import.meta.dirname, "..");
/** The source without its comments, so prose that names what is not done is not taken as doing it. */
const code = (file: string) =>
  readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

const editorial = code("src/components/feed/EditorialPostCard.tsx");
const original = code("src/components/PostCard.tsx");
const editorialSheet = sheets.find((s) => "card" in s && "rule" in s && "dateline" in s)!;
const originalSheet = sheets.find((s) => "card" in s && "byline" in s && "commentsLink" in s)!;
const PRINT = exportLayout(1, "print", PRINT_WIDTH);
/** The colours that would shout: the like's red, the alarms, the accent. */
const LOUD = [colors.like, colors.danger, colors.badge, colors.accent, colors.accentDeep, colors.stamp];

describe("the Editorial card's words", () => {
  const own = editorial.slice(editorial.indexOf('testID="editorial-post-card"'), editorial.indexOf("interface Drawn {"));

  it("stand inside the print's margins, just over the photograph, before it and nothing between", () => {
    expect(own).toMatch(
      /<View style=\{styles\.print\}>\s*\{yearsAgo != null \? <MemoryWords years=\{yearsAgo\} \/> : null\}\s*<PostMedia\b/,
    );
    // Only there, once.
    expect(own.match(/<MemoryWords\b/g)).toHaveLength(1);
    // After the member's row, before the rule and the label.
    expect(own.indexOf("<MemoryWords")).toBeGreaterThan(own.indexOf("<View style={styles.header}>"));
    expect(own.indexOf("<MemoryWords")).toBeLessThan(own.indexOf("<View style={styles.rule} />"));
  });

  it("are the words for the years, read aloud as written, on one line that grows as the label does", () => {
    const words = editorial.slice(editorial.indexOf("function MemoryWords("), editorial.indexOf("function PostedTime("));
    expect(words).toMatch(/const words = yearsAgoWords\(years\);/);
    expect(words).toMatch(
      /<Text maxFontSizeMultiplier=\{LABEL_CAP\} style=\{styles\.memoryWords\} numberOfLines=\{1\} accessibilityLabel=\{words\}>\s*\{words\}\s*<\/Text>/,
    );
    expect(editorial).toMatch(/import \{ yearsAgoWords \} from "@\/utils\/feedMemories";/);
  });

  it("are set as the label's date is: the typewriter face, its size and tracking, in capitals, against the right edge", () => {
    const words = editorialSheet.memoryWords;
    const date = editorialSheet.date;
    expect(words.fontFamily).toBe(type.mono);
    for (const key of ["fontFamily", "fontSize", "letterSpacing", "lineHeight", "color", "marginRight"] as const) {
      expect(words[key], key).toEqual(date[key]);
    }
    expect(words.fontSize).toBe(PRINT.byline.size);
    expect(words.textTransform).toBe("uppercase");
    expect(words.textAlign).toBe("right");
    expect(words.color).toBe(colors.inkSoft);
    // The tracking after the last letter is pulled back, so the letters end at the photograph's edge.
    expect(words.marginRight).toBe(-PRINT.byline.spacing);
    // Just over the photograph: a few points of paper, no more than the paper between the picture and its rule.
    expect(words.marginBottom).toBeGreaterThan(0);
    expect(words.marginBottom).toBeLessThanOrEqual(8);
    expect(Object.keys(words).filter((k) => /padding/.test(k))).toEqual([]);
  });
});

describe("the Original card's words", () => {
  it("stand on a line of their own between the name's row and the photograph, so the byline keeps its room", () => {
    expect(original).toMatch(
      /<Byline post=\{post\} \/>\s*<\/Pressable>\s*<\/View>\s*\{yearsAgo != null \? <MemoryWords years=\{yearsAgo\} \/> : null\}\s*<PostMedia\b/,
    );
    expect(original.match(/<MemoryWords\b/g)).toHaveLength(1);
  });

  it("are the byline's type, in capitals, set against the right edge where the row's own ends", () => {
    const words = original.slice(original.indexOf("function MemoryWords("), original.indexOf("export function Byline("));
    expect(words).toMatch(/const words = yearsAgoWords\(years\);/);
    expect(words).toMatch(
      /<Text style=\{\[styles\.meta, styles\.memoryWords\]\} numberOfLines=\{1\} accessibilityLabel=\{words\}>\s*\{words\}\s*<\/Text>/,
    );
    expect(originalSheet.meta.fontFamily).toBe(type.mono);
    expect(originalSheet.meta.textTransform).toBe("uppercase");
    expect(originalSheet.memoryWords.textAlign).toBe("right");
    expect(originalSheet.memoryWords.paddingHorizontal).toBe(originalSheet.header.paddingHorizontal);
    // Closer to the photograph than to the name.
    expect(Number(originalSheet.memoryWords.marginTop)).toBeLessThan(0);
    expect(Number(originalSheet.memoryWords.marginBottom)).toBeGreaterThan(0);
    expect(Number(originalSheet.memoryWords.marginBottom)).toBeLessThan(Number(originalSheet.header.paddingVertical));
  });
});

describe("a memory's sheet", () => {
  it("is the wash between two hairlines of the receded gold, on either card, and only a memory's", () => {
    for (const [sheet, source] of [
      [editorialSheet, editorial],
      [originalSheet, original],
    ] as const) {
      expect(sheet.memory.backgroundColor).toBe(colors.wash);
      expect(sheet.memory.borderTopWidth).toBe(0.5);
      expect(sheet.memory.borderBottomWidth).toBe(0.5);
      expect(sheet.memory.borderColor).toBe(colors.goldSoft);
      expect(Object.keys(sheet.memory).filter((k) => /Left|Right|Radius|shadow|elevation/i.test(k))).toEqual([]);
      expect(source.match(/styles\.memory\b/g)).toHaveLength(1);
    }
    expect(editorial).toMatch(/<View style=\{\[styles\.card, paper, yearsAgo != null && styles\.memory\]\} testID="editorial-post-card">/);
    expect(original).toMatch(/<View style=\{\[styles\.card, yearsAgo != null && styles\.memory\]\}>/);
    // The Editorial sheet leaves the paper showing under it before the next post, as the Original card's air does.
    expect(Number(editorialSheet.memory.marginBottom)).toBeGreaterThan(0);
  });

  it("is quiet in either print: a shade warmer than the paper, and on black only just lifted and neutral", () => {
    // Light: the sunken paper, the gold receded. Dark: a black only just lifted, and the gold a neutral grey (no gold on black).
    expect(colors.wash).toBe(`${light.paperSunken}|#161618`);
    expect(colors.goldSoft).toBe("#B9A47E|#636366");
    expect(dark.paper).toBe("#000000");
    for (const sheet of [editorialSheet, originalSheet]) {
      for (const style of [sheet.memory, sheet.memoryWords]) {
        for (const value of Object.values(style)) expect(LOUD).not.toContain(value);
      }
    }
  });
});

describe("only Home tells a card it is a memory", () => {
  it("is a prop of the original card's, which the Editorial card takes with the rest", () => {
    expect(original).toMatch(/\n {2}yearsAgo\?: number;\n\}/);
    expect(editorial).toMatch(/type Props = React\.ComponentProps<typeof PostCard>;/);
    for (const source of [editorial, original]) expect(source).toMatch(/surface = "feed",\s*yearsAgo,\s*\}: Props\)/);
  });

  it("is handed by Home alone: not the gallery, a profile, a post's own page or a post on its way up", () => {
    const users = [...walk(path.join(root, "app")), ...walk(path.join(root, "src"))]
      .map((f) => path.relative(root, f).split(path.sep).join("/"))
      .filter((f) => /\byearsAgo=\{/.test(code(f)))
      .sort();
    expect(users).toEqual(["app/(tabs)/index.tsx"]);
  });
});
