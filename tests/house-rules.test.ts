import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HOUSE_RULES, TERMS_OF_USE } from "@/legal/documents";
import { code, root } from "./helpers/screenSource";

/**
 * The three house rules (release 1.3), in the owner's words and order:
 * at the door, under the line that says what joining agrees to; in
 * Settings, a page of their own; and in the Terms of Use, which they are
 * part of. Read from the source where only a phone could show them.
 */

const RULES = [
  "What’s posted here stays here.",
  "Invite people you know. Never post your link.",
  "Only your own photographs leave, as prints.",
];

describe("the house rules", () => {
  it("are exactly the owner's three, in order", () => {
    expect([...HOUSE_RULES]).toEqual(RULES);
    for (const rule of HOUSE_RULES) {
      expect(rule, rule).not.toMatch(/!|exclusive/i);
      expect(rule, rule).not.toContain("'");
    }
  });

  it("are in the Terms of Use, numbered, in straight quotes, in order, before Your photographs", () => {
    const paragraphs = TERMS_OF_USE.split(/\n\n+/);
    const heading = paragraphs.indexOf("## House rules");
    expect(heading).toBeGreaterThan(paragraphs.indexOf("## Membership"));
    expect(heading).toBeLessThan(paragraphs.indexOf("## Your photographs"));
    expect(paragraphs[heading + 1]).toBe(
      "VINTAGE has three house rules. They are part of these terms. From version 1.3 the app shows them when you apply, when you accept an invitation, and in Settings.",
    );
    const numerals = ["I", "II", "III"];
    HOUSE_RULES.forEach((rule, i) => {
      expect(paragraphs[heading + 2 + i]).toBe(`${numerals[i]}. ${rule.replace(/’/g, "'")}`);
    });
    expect(paragraphs[heading + 5]).toBe(
      "The first: do not copy, screenshot or pass on outside VINTAGE what other members post or send you here, except to report it to us or to the authorities, or to get help. The second: each invitation is for someone you know, sent to them; a link posted where anyone can find it may have its invitations withdrawn. The third: a photograph leaves VINTAGE only as a print, shared by the member who posted it.",
    );
    expect(paragraphs[heading + 6]).toBe("## Your photographs");
  });

  it("are named in the Terms' Invitations as the admins' to give and to withdraw", () => {
    const invitations = TERMS_OF_USE.split(/\n\n+/)[TERMS_OF_USE.split(/\n\n+/).indexOf("## Invitations") + 1];
    expect(invitations).toContain(
      "How many invitations a member has is set by the admins. They may give a member more, and may withdraw the invitations of a link posted where anyone can find it (house rule II).",
    );
    expect(TERMS_OF_USE).not.toContain("sharing them publicly may lead to their withdrawal");
  });
});

describe("at the door", () => {
  const block = code("src/components/gate/HouseRules.tsx");

  it("draws I. II. III. from HOUSE_RULES under an eyebrow, and links nowhere", () => {
    expect(block).toContain('import { HOUSE_RULES } from "@/legal/documents";');
    expect(block).toContain('const NUMERALS = ["I", "II", "III"] as const;');
    expect(block).toMatch(/\{HOUSE_RULES\.map\(\(rule, i\) => \(\s*<Text key=\{rule\} style=\{styles\.rule\}>\s*\{NUMERALS\[i\]\}\. \{rule\}\s*<\/Text>/);
    expect(block).toContain("<Text style={styles.eyebrow}>House rules</Text>");
    // The two documents are linked once, in the line above it.
    expect(block).not.toMatch(/router|"\/legal\/|accessibilityRole="link"|onPress|Pressable/);
    // It grows with the phone's text size.
    expect(block).not.toMatch(/[^A-Za-z](height|maxHeight|numberOfLines)\s*[:=]/);
  });

  it("stands right after what accepting an invitation agrees to, before the foot", () => {
    const invite = code("app/(gate)/invite.tsx");
    expect(invite).toContain('import { HouseRules } from "@/components/gate/HouseRules";');
    expect(invite).toMatch(
      /Privacy Policy\s*<\/Text>\s*\.\s*<\/Text>\s*<HouseRules \/>\s*<Text style=\{styles\.foot\}>Members only · Est\. 2026<\/Text>/,
    );
    expect(invite.match(/<HouseRules \/>/g)).toHaveLength(1);
  });

  it("stands right after what applying agrees to, at the foot of the application", () => {
    const apply = code("app/(gate)/apply.tsx");
    expect(apply).toContain('import { HouseRules } from "@/components/gate/HouseRules";');
    expect(apply).toMatch(/By applying you agree to the[\s\S]*?Privacy Policy\s*<\/Text>\s*\.\s*<\/Text>\s*<HouseRules \/>\s*<\/GateLayout>/);
    expect(apply.match(/<HouseRules \/>/g)).toHaveLength(1);
  });
});

describe("in Settings", () => {
  const page = code("app/house-rules.tsx");

  it("is its own page, with a boundary and its own title", () => {
    expect(readFileSync(path.join(root, "app/house-rules.tsx"), "utf8")).toMatch(
      /^export \{ RecoverPageWithBack as ErrorBoundary \} from "@\/navigation\/Recover";$/m,
    );
    expect(page).toContain('<Stack.Screen options={{ title: "House rules" }} />');
    expect(page).toContain("<Screen scroll>");
    expect(page).toContain("VINTAGE has three house rules. They are part of the Terms of Use.");
    expect(page).toContain('import { HOUSE_RULES } from "@/legal/documents";');
  });

  it("says what each rule means, in order", () => {
    const meanings = [
      "What other members post or send you here is for the members it was shared with. Don’t copy it, screenshot it or pass it on outside VINTAGE, except to report it to us or to the police, or to get help.",
      "Each invitation is for someone you know, sent to them. A link posted where anyone can find it may have its invitations withdrawn.",
      // From 1.4, the year's pictures too (Share your year).
      "A photograph leaves VINTAGE only as a print, shared by the member who posted it. Share outside VINTAGE appears on your own photographs alone, and Share your year holds only your own.",
    ];
    const at = meanings.map((m) => page.indexOf(`"${m}"`));
    for (const [i, n] of at.entries()) expect(n, meanings[i]).toBeGreaterThan(0);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(page).toMatch(/\{MEANINGS\[i\]\}/);
    expect(page).not.toMatch(/!"|exclusive/i);
  });

  it("ends with the way to the Terms of Use, announced as a link", () => {
    expect(page).toMatch(
      /<Text style=\{styles\.link\} onPress=\{\(\) => router\.push\("\/legal\/terms"\)\} accessibilityRole="link">\s*Read the Terms of Use\s*<\/Text>/,
    );
  });

  it("is opened from Settings by a row just before the Privacy Policy", () => {
    const settings = code("app/settings.tsx");
    const row =
      /<Pressable style=\{styles\.linkRow\} onPress=\{\(\) => router\.push\("\/house-rules"\)\} accessibilityRole="button">\s*<Text style=\{styles\.linkLabel\}>House rules<\/Text>\s*<Feather name="chevron-right" size=\{16\} color=\{colors\.inkFaint\} \/>\s*<\/Pressable>\s*<Pressable style=\{styles\.linkRow\} onPress=\{\(\) => openDoc\("privacy", PRIVACY_URL\)\}/;
    expect(settings).toMatch(row);
    expect(settings.match(/House rules/g)).toHaveLength(1);
  });
});
