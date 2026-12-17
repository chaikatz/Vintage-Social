import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
/** The source without its comments, so prose is not taken for code. */
const code = (file: string) =>
  readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("the invitation card on Invitations", () => {
  const source = code("app/invites.tsx");
  const card = source.match(/\n {2}card: \{([\s\S]*?)\n {2}\},/)?.[1] ?? "";

  it("is drawn as a card", () => {
    expect(source).toMatch(/<View style=\{styles\.card\}>/);
    expect(card.length).toBeGreaterThan(0);
  });

  it("lies on the page as a printed card does: a brighter stock, a fine edge and a soft shadow under it", () => {
    // A shade brighter than the page, not the page itself.
    expect(card).toMatch(/backgroundColor: colors\.paperRaised,/);
    expect(card).not.toMatch(/backgroundColor: colors\.paper,/);
    // A fine edge, not a hard ink frame.
    expect(card).toMatch(/borderWidth: StyleSheet\.hairlineWidth,/);
    expect(card).toMatch(/borderColor: colors\.borderStrong,/);
    // A soft shadow, falling a little below it, on iOS and on Android.
    expect(card).toMatch(/shadowColor: "#000",/);
    const opacity = Number(card.match(/shadowOpacity: ([\d.]+),/)?.[1]);
    expect(opacity).toBeGreaterThan(0.05);
    expect(opacity).toBeLessThan(0.25);
    expect(card).toMatch(/shadowRadius: \d+,/);
    expect(card).toMatch(/shadowOffset: \{ width: 0, height: [1-9]\d* \},/);
    expect(card).toMatch(/elevation: [1-9],/);
  });
});

/** A JPEG's width and height, from its first start-of-frame marker. */
function jpegSize(jpeg: Buffer): { width: number; height: number } | null {
  let i = 2;
  while (i + 9 < jpeg.length) {
    if (jpeg[i] !== 0xff) return null;
    const marker = jpeg[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return { height: jpeg.readUInt16BE(i + 5), width: jpeg.readUInt16BE(i + 7) };
    i += 2 + jpeg.readUInt16BE(i + 2);
  }
  return null;
}

describe("the ballroom behind the invitation card", () => {
  const source = code("app/invites.tsx");
  const drawing = code("src/components/InvitationDrawing.tsx");
  const prints = ["assets/brand/invitation-ballroom.jpg", "assets/brand/invitation-ballroom-dark.jpg"];

  it("ships as two JPEGs beside the other brand images, wide enough for the card at @3x and each under 250 KB", () => {
    for (const rel of prints) {
      const file = path.join(root, rel);
      expect(existsSync(file), rel).toBe(true);
      const jpeg = readFileSync(file);
      expect(jpeg[0], rel).toBe(0xff);
      expect(jpeg[1], rel).toBe(0xd8);
      // The widest iPhone's card is 398 points across: 1194 pixels at @3x.
      expect(jpegSize(jpeg), rel).toEqual({ width: 1300, height: 929 });
      expect(jpeg.length, rel).toBeLessThan(250_000);
    }
    // One for the paper, one for the black print: not the same picture twice.
    expect(readFileSync(path.join(root, prints[0])).equals(readFileSync(path.join(root, prints[1])))).toBe(false);
  });

  it("is required once, with the module, for each print, and never fetched", () => {
    const body = drawing.slice(drawing.indexOf("export function InvitationDrawing"));
    expect(drawing).toContain('const ON_PAPER = require("../../assets/brand/invitation-ballroom.jpg");');
    expect(drawing).toContain('const ON_BLACK = require("../../assets/brand/invitation-ballroom-dark.jpg");');
    // The card's two and the page's two (the invitation a link opens, below).
    expect(drawing.match(/require\(/g)).toHaveLength(4);
    expect(body).not.toMatch(/require\(|uri:|https?:/);
  });

  it("follows the print as the mark does: the black page only on the iPhone set dark", () => {
    expect(drawing).toMatch(/const onBlack = Platform\.OS === "ios" && scheme === "dark";/);
    expect(drawing).toMatch(/card: \{ paper: ON_PAPER, black: ON_BLACK \},/);
    expect(drawing).toMatch(/const print = PRINTS\[on\];/);
    expect(drawing).toMatch(/source=\{onBlack \? print\.black : print\.paper\}/);
  });

  it("fills the card edge to edge, covered and centred, held to its corners, taking no touches and no room", () => {
    expect(drawing).toMatch(/clip: \{ \.\.\.StyleSheet\.absoluteFillObject, overflow: "hidden" \}/);
    expect(drawing).toMatch(/style=\{\[styles\.clip, \{ borderRadius: radius \}\]\}/);
    expect(drawing).toMatch(/pointerEvents="none"/);
    expect(drawing).toMatch(/style=\{StyleSheet\.absoluteFill\}/);
    expect(drawing).toMatch(/contentFit="cover"/);
    // The card is nearly the drawing's own shape: centred.
    expect(drawing).toMatch(/contentPosition=\{HELD\[on\]\}/);
    expect(drawing).toMatch(/card: "center",/);
    // The card is the drawing's first use, and what it gets when nothing else is said.
    expect(drawing).toMatch(/export function InvitationDrawing\(\{ radius = 0, on = "card" \}/);
    // No fade in: on the card's own colour it is simply there.
    expect(drawing).toMatch(/transition=\{0\}/);
    // A picture behind words, not something a screen reader stops on.
    expect(drawing).toMatch(/accessible=\{false\}/);
    expect(drawing).toMatch(/importantForAccessibility="no-hide-descendants"/);
  });

  it("is the card's first child, under its words and its V, with the card's own corners", () => {
    expect(source).toContain('import { InvitationDrawing } from "@/components/InvitationDrawing";');
    expect(source.match(/<InvitationDrawing /g)).toHaveLength(1);
    expect(source).toMatch(/<View style=\{styles\.card\}>\s*<InvitationDrawing radius=\{radii\.sm\} \/>\s*<Wordmark /);
    const card = source.match(/\n {2}card: \{([\s\S]*?)\n {2}\},/)?.[1] ?? "";
    expect(card).toMatch(/borderRadius: radii\.sm,/);
    // The card does not clip: on the iPhone that would take its shadow with it.
    expect(card).not.toMatch(/overflow/);
  });

  it("leaves the card's words, V and measures as they were", () => {
    const block = source.slice(source.indexOf("<View style={styles.card}>"), source.indexOf("</View>", source.indexOf("<View style={styles.card}>")));
    expect(block.replace(/\s+/g, " ").trim()).toBe(
      '<View style={styles.card}> <InvitationDrawing radius={radii.sm} /> <Wordmark style={styles.cardBrand} tagline="Members only" /> <MarkStage height={140} fill={1.15} style={styles.cardMark} /> <Text style={styles.cardEyebrow}>By invitation</Text> <Text style={styles.cardFor}>For one person you know.</Text>',
    );
    const card = source.match(/\n {2}card: \{([\s\S]*?)\n {2}\},/)?.[1] ?? "";
    expect(card).toMatch(/paddingTop: spacing\.lg,\s*paddingBottom: spacing\.xl,\s*paddingHorizontal: spacing\.xl,\s*alignItems: "center",/);
  });
});

/**
 * The invitation a link opens in the app (app/(gate)/invite.tsx) lies on
 * the same drawing, printed on the page rather than the card: the page's
 * own paper and black, behind everything, fixed while the form scrolls
 * over it, and moving nothing.
 */
describe("the ballroom behind the invitation a link opens", () => {
  const invite = code("app/(gate)/invite.tsx");
  const drawing = code("src/components/InvitationDrawing.tsx");
  const theme = code("src/theme/index.ts");
  const page = ["assets/brand/invitation-ballroom-page.jpg", "assets/brand/invitation-ballroom-page-dark.jpg"];
  const card = ["assets/brand/invitation-ballroom.jpg", "assets/brand/invitation-ballroom-dark.jpg"];

  it("ships as two more JPEGs, a whole screen's worth, each under 250 KB and none the card's", () => {
    for (const rel of page) {
      const jpeg = readFileSync(path.join(root, rel));
      expect(jpeg[0], rel).toBe(0xff);
      expect(jpeg[1], rel).toBe(0xd8);
      // The drawing's 1484 pixels enlarged once, its proportions kept.
      expect(jpegSize(jpeg), rel).toEqual({ width: 1800, height: 1286 });
      expect(jpeg.length, rel).toBeLessThan(250_000);
      for (const other of card) expect(jpeg.equals(readFileSync(path.join(root, other))), `${rel} / ${other}`).toBe(false);
    }
    expect(readFileSync(path.join(root, page[0])).equals(readFileSync(path.join(root, page[1])))).toBe(false);
  });

  it("is printed for the page's own two colours, which are still the page's", () => {
    // Baked onto these, so the page shows its plain paper until the drawing is decoded and nothing changes when it is.
    expect(theme).toMatch(/const light = \{[\s\S]*?\n {2}paper: "#FAF6EF",/);
    expect(theme).toMatch(/const dark = \{[\s\S]*?\n {2}paper: "#000000",/);
    expect(drawing).toContain('const PAGE_ON_PAPER = require("../../assets/brand/invitation-ballroom-page.jpg");');
    expect(drawing).toContain('const PAGE_ON_BLACK = require("../../assets/brand/invitation-ballroom-page-dark.jpg");');
    expect(drawing).toMatch(/page: \{ paper: PAGE_ON_PAPER, black: PAGE_ON_BLACK \},/);
  });

  it("is held toward the dancers and the couple, as on the website's invitation page", () => {
    expect(drawing).toMatch(/page: \{ left: "78%", top: "60%" \},/);
  });

  it("lies behind the whole page: the page's first child, under the scrolling words, on the page's paper", () => {
    expect(invite).toContain('import { InvitationDrawing } from "@/components/InvitationDrawing";');
    expect(invite.match(/<InvitationDrawing /g)).toHaveLength(1);
    expect(invite).toMatch(
      /return \(\s*<View style=\{styles\.root\}>\s*<StatusBar style="auto" \/>\s*<InvitationDrawing on="page" \/>\s*<View style=\{styles\.page\}>\s*<ScrollView\b/,
    );
    // The paper stays the root's, under the drawing; the view over it is clear, or it would hide it.
    expect(invite).toMatch(/\n {2}root: \{ flex: 1, backgroundColor: colors\.paper \},/);
    expect(invite).toMatch(/\n {2}page: \{ flex: 1 \},/);
    expect(invite.match(/backgroundColor/g)).toHaveLength(1);
  });

  it("moves nothing: the scrolling page, its keyboard and its fields are as they were", () => {
    const scroll = invite.slice(invite.indexOf("<ScrollView"), invite.indexOf(">", invite.indexOf("showsVerticalScrollIndicator")) + 1);
    expect(scroll.replace(/\s+/g, " ")).toBe(
      "<ScrollView contentContainerStyle={[ styles.scroll, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xxl }, ]} keyboardShouldPersistTaps=\"handled\" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false} >",
    );
    expect(invite).not.toMatch(/KeyboardAvoidingView/);
    expect(invite).toMatch(/\n {2}scroll: \{ flexGrow: 1, paddingHorizontal: 40 \},/);
    // The V over the drawing is the same stage, the same size; the drawing takes no room of its own.
    expect(invite).toMatch(/<MarkStage height=\{200\} fill=\{1\.15\} style=\{styles\.mark\} \/>/);
    expect(drawing).toMatch(/clip: \{ \.\.\.StyleSheet\.absoluteFillObject, overflow: "hidden" \}/);
    expect(drawing).toMatch(/pointerEvents="none"/);
  });

  it("leaves the card on Invitations exactly as it was", () => {
    const invites = code("app/invites.tsx");
    expect(invites.match(/<InvitationDrawing /g)).toHaveLength(1);
    expect(invites).toContain("<InvitationDrawing radius={radii.sm} />");
  });
});
