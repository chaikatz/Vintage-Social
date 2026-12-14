import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { NOT_YOURS_BODY, NOT_YOURS_TITLE, sharesOutside } from "@/utils/shareOutside";
import { demoCurrentProfile, demoFetchPost, demoFetchUserPosts, demoReset, demoSignIn } from "@/demo/store";
import { DEMO_IDS } from "@/demo/fixtures";

/**
 * Only the member who posted a photograph can share it outside VINTAGE
 * (the owner's decision, 9 December 2026). Two gates: the send sheet
 * (app/share.tsx) draws its Share outside VINTAGE row on the reader's own
 * photograph alone, and Share outside (app/export.tsx) refuses anyone
 * else's however it was reached, with nothing to print, save or share it
 * with. No admin is excepted, and nothing is offered in the row's place.
 * Read from the source where the gate is a few lines of a screen.
 */

const root = path.resolve(import.meta.dirname, "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
/** The source without its comments, so prose is not taken for code. */
const code = (file: string) =>
  read(file)
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(path.join(root, dir))) {
    const rel = path.join(dir, name);
    if (statSync(path.join(root, rel)).isDirectory()) out.push(...sourceFiles(rel));
    else if (/\.(ts|tsx)$/.test(name)) out.push(rel.split(path.sep).join("/"));
  }
  return out;
}
const appFiles = () => [...sourceFiles("app"), ...sourceFiles("src")];

describe("who may share a photograph outside VINTAGE", () => {
  const post = { author_id: "member-a" };

  it("its author, and nobody else", () => {
    expect(sharesOutside(post, "member-a")).toBe(true);
    expect(sharesOutside(post, "member-b")).toBe(false);
  });

  it("not before the photograph or the reader is known", () => {
    expect(sharesOutside(undefined, "member-a")).toBe(false);
    expect(sharesOutside(null, "member-a")).toBe(false);
    expect(sharesOutside(post, "")).toBe(false);
    expect(sharesOutside(post, null)).toBe(false);
    expect(sharesOutside(post, undefined)).toBe(false);
    // A row with no author is nobody's, even to a reader not yet known.
    expect(sharesOutside({ author_id: "" }, "")).toBe(false);
  });

  it("asks nothing about the reader but who they are: no admin is excepted", () => {
    expect(sharesOutside.length).toBe(2);
    const helper = code("src/utils/shareOutside.ts");
    expect(helper).not.toMatch(/isAdmin|role|admin/);
  });

  it("says why, calmly, in the app's words", () => {
    expect(NOT_YOURS_TITLE).toBe("Only your own");
    expect(NOT_YOURS_BODY).toBe("Only the member who posted a photograph can share it outside VINTAGE.");
  });
});

describe("the send sheet (app/share.tsx)", () => {
  const src = code("app/share.tsx");

  it("decides from the photograph as read and the signed-in member", () => {
    expect(src).toMatch(/import \{ sharesOutside \} from "@\/utils\/shareOutside";/);
    expect(src).toMatch(/const userId = session\?\.user\?\.id \?\? "";/);
    expect(src).toMatch(/const post = postQ\.data;\s*const outside = sharesOutside\(post, userId\);/);
  });

  it("draws Share outside VINTAGE only on the member's own photograph, and nothing in its place", () => {
    const start = src.indexOf("{outside ? (");
    expect(start).toBeGreaterThan(-1);
    const end = src.indexOf(") : null}", start);
    expect(end).toBeGreaterThan(start);
    const row = src.slice(start, end);
    // The whole row is inside the gate: its title, its hint and the way to Share outside.
    expect(row).toContain('accessibilityLabel="Share outside VINTAGE"');
    expect(row).toContain("<Text style={styles.exportTitle}>Share outside VINTAGE</Text>");
    expect(row).toContain("As a signed print — Instagram, WhatsApp, anywhere.");
    expect(row).toMatch(/router\.push\(\{ pathname: "\/export", params: \{ postId: postId \?\? "" \} \}\)/);
    // Nowhere else on the sheet.
    expect(src.split("Share outside VINTAGE")).toHaveLength(3);
    expect(src.split('pathname: "/export"')).toHaveLength(2);
    expect(src.indexOf("Share outside VINTAGE")).toBeGreaterThan(start);
  });

  it("offers no request for a print in its place (the owner turned it down)", () => {
    const words = read("app/share.tsx");
    expect(words).not.toMatch(/Ask .{0,40}for a print|request a print|for a print\b/i);
    expect(words).not.toMatch(/pathname: "\/(requests?|messages\/[^"]*)"/);
    // The members to send it to are there for every photograph, the member's own or not.
    expect(src).toContain('<Text style={styles.sectionLabel}>To a member</Text>');
    expect(src.indexOf("To a member")).toBeGreaterThan(src.indexOf(") : null}", src.indexOf("{outside ? (")));
  });

  it("says in its own words that the way out is for the member's own photograph", () => {
    const doc = read("app/share.tsx");
    expect(doc).not.toContain("The one way out is at the top: the photograph as a print");
    expect(doc.replace(/\s*\n\s*\*\s*/g, " ")).toContain("On your own photograph, and only there, the one way out is at the top");
  });
});

describe("Share outside (app/export.tsx)", () => {
  const src = code("app/export.tsx");
  const mainReturn = src.indexOf("  return (\n    <Screen padded={false}>");
  const gate = src.indexOf("if (post && !mine) {");
  const refusal = src.slice(gate, mainReturn);

  it("knows the photograph is the reader's own from the same rule as the sheet", () => {
    expect(src).toMatch(/const mine = sharesOutside\(post, userId\);/);
    expect(src).not.toMatch(/post\.author_id === userId/);
    // The link was the author's alone before; it still asks the same.
    expect(src).toMatch(/const canLink = mine && !isDemoMode\(\) && canExport\(\);/);
    // The member number is read only for a print that will be drawn.
    expect(src).toMatch(/queryKey: \["profile-by-id", post\?\.author_id\],\s*queryFn: \(\) => fetchProfileById\(post!\.author_id\),\s*enabled: mine,/);
  });

  it("refuses anyone else's photograph before anything of the print is drawn", () => {
    expect(gate).toBeGreaterThan(-1);
    expect(mainReturn).toBeGreaterThan(gate);
    // After every hook, so the screen draws the same hooks whichever it shows.
    const lastHook = Math.max(...[...src.slice(0, mainReturn).matchAll(/\buse[A-Z]\w*\(/g)].map((m) => m.index ?? -1));
    expect(lastHook).toBeLessThan(gate);
    expect(refusal).toMatch(/<EmptyState title=\{NOT_YOURS_TITLE\} body=\{NOT_YOURS_BODY\} \/>/);
  });

  it("gives the way back, and no control to print, save or share", () => {
    expect(refusal).toMatch(/router\.canGoBack\(\) \? router\.back\(\) : router\.replace\("\/\(tabs\)"\)/);
    expect(refusal).toMatch(/<Pressable onPress=\{close\}[^>]*accessibilityRole="button">\s*<Text style=\{styles\.backText\}>Go back<\/Text>/);
    for (const control of ["ExportCard", "<Button", "<Choice", "share", "capturePrint", "brandVideo", "shareFile", "Clipboard", "cardRef", "Share the"]) {
      expect(refusal, control).not.toContain(control);
    }
    expect(refusal.match(/onPress=/g)).toHaveLength(1);
  });

  it("does not let an admin through", () => {
    expect(src).not.toMatch(/isAdmin|role ===|"admin"/);
  });

  it("will not print, record or hand anything to the share sheet for anyone else's, whatever drew the button", () => {
    const start = src.indexOf("const share = async");
    const body = src.slice(start, src.indexOf("\n  };", start));
    expect(body).toMatch(/^const share = async \(\) => \{\s*if \(!mine\) return;/);
    const guard = body.indexOf("if (!mine) return;");
    for (const step of ["recordShareEvent", "prepareLink", "brandVideo", "capturePrint", "shareFile", "await "]) {
      expect(body.indexOf(step), step).toBeGreaterThan(guard);
    }
  });

  it("still makes the author's own print as before", () => {
    expect(src).toMatch(/title=\{stage \?\? \(filmAsFilm \? "Share the film" : "Share the print"\)\}/);
    expect(src).toMatch(/disabled=\{!post \|\| \(!ready && !filmAsFilm\) \|\| Boolean\(stage\)\}/);
    expect((src.match(/<ExportCard\b/g) ?? []).length).toBe(2);
    expect(src.slice(mainReturn)).toContain("<View ref={cardRef} collapsable={false}>");
  });
});

describe("every way a photograph leaves as a print", () => {
  it("is Share outside and Share your year alone, and only the send sheet's gated row opens Share outside", () => {
    const files = appFiles();
    // From 1.4 (the owner's design, 14 December 2026), Share your year's pictures draw each photograph as the same print.
    const drawsPrint = files.filter((f) => f !== "src/components/ExportCard.tsx" && /<ExportCard\b/.test(code(f)));
    expect(drawsPrint).toEqual(["app/export.tsx", "src/components/share/YearStoryFrame.tsx"]);
    const sendsOut = files.filter((f) => f !== "src/utils/exportPost.ts" && /\b(capturePrint|brandVideo|shareFile|captureFrame|shareFiles)\(/.test(code(f)));
    expect(sendsOut).toEqual(["app/export.tsx", "app/year-share.tsx"]);
    const sharing = files.filter((f) => /from "expo-sharing"|Sharing\.shareAsync/.test(code(f)));
    expect(sharing).toEqual(["src/utils/exportPost.ts"]);
    const opens = files.filter((f) => /pathname: "\/export"|["'`]\/export\b/.test(code(f)));
    expect(opens).toEqual(["app/share.tsx"]);
    // Share your year is opened from the member's own profile alone (Year in Film's last card).
    expect(files.filter((f) => /["'`]\/year-share\b/.test(code(f)))).toEqual(["app/(tabs)/profile.tsx"]);
    // Nothing writes to the photo library itself: a print reaches Photos only through the share sheet.
    expect(files.filter((f) => /saveToLibraryAsync|createAssetAsync/.test(code(f)))).toEqual([]);
  });
});

describe("the demo answers the same", () => {
  beforeEach(() => demoReset());

  it("a member's own photograph is theirs to share outside; another's is not, not even for the admin", () => {
    demoSignIn("elena@example.com");
    const me = demoCurrentProfile()!.id;
    expect(me).toBe(DEMO_IDS.elena);
    const mine = demoFetchPost(demoFetchUserPosts(DEMO_IDS.elena)[0].id);
    const theirs = demoFetchPost(demoFetchUserPosts(DEMO_IDS.tomas)[0].id);
    expect(mine && theirs).toBeTruthy();
    expect(sharesOutside(mine, me)).toBe(true);
    expect(sharesOutside(theirs, me)).toBe(false);

    demoSignIn("admin@example.com");
    const admin = demoCurrentProfile()!;
    expect(admin.role).toBe("admin");
    expect(sharesOutside(demoFetchPost(theirs!.id), admin.id)).toBe(false);
  });
});
