import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * SAFETY_OPERATIONS.md: what the admins do with a removal request, an image
 * that may show a child, and a copyright notice. It is a procedure, so it is
 * held to having every part, to marking what only counsel can confirm, and
 * to leaving the owner's fill-ins findable.
 */

const root = path.resolve(import.meta.dirname, "..");
const file = path.join(root, "SAFETY_OPERATIONS.md");
const doc = () => readFileSync(file, "utf8");
const flat = (s: string) => s.replace(/^> ?/gm, "").replace(/\s+/g, " ");
const section = (n: number) => {
  const text = doc();
  const from = text.indexOf(`\n## ${n}. `);
  expect(from, `section ${n}`).toBeGreaterThan(0);
  const to = text.indexOf("\n## ", from + 1);
  return text.slice(from, to < 0 ? undefined : to);
};

const SECTIONS = [
  "## 1. Who is on duty",
  "## 2. The 48-hour removal (intimate images shared without consent)",
  "## 3. Child sexual abuse material and NCMEC",
  "## 4. Copyright (DMCA)",
  "## 5. Held files",
  "## 6. Misuse of the form",
  "## 7. Templates",
  "## 8. The school network",
];

describe("SAFETY_OPERATIONS.md", () => {
  it("exists, with its eight sections in order", () => {
    expect(existsSync(file)).toBe(true);
    const headings = doc()
      .split("\n")
      .filter((l) => l.startsWith("## "));
    expect(headings).toEqual(SECTIONS);
  });

  it("says the 48 hours, NCMEC and the CyberTipline, and the designated agent", () => {
    const text = flat(doc());
    expect(text).toContain("no later than 48 hours after it receives a valid request");
    expect(text).toContain("47 U.S.C. §223a");
    expect(text).toContain("19 May 2026");
    expect(text).toContain("NCMEC");
    expect(text).toContain("CyberTipline");
    expect(text).toContain("18 U.S.C. §2258A");
    expect(text).toContain("designated agent");
    expect(text).toContain("17 U.S.C. §512");
    // The four parts of a valid request, and never an ID.
    const validity = flat(section(2));
    for (const part of ["a signature", "enough to identify the image and find it", "believes in good faith", "a way to reach them"]) {
      expect(validity, part).toContain(part);
    }
    expect(validity).toContain("Never ask for identification");
    expect(validity).toContain("**Never Dismiss a valid request**");
  });

  it("gives the SQL for a legal hold, the monthly release and a restore", () => {
    const text = doc();
    expect(text).toContain("update public.held_files set preserve = true, keep_until = now() + interval '1 year' where post_id = '<id>';");
    expect(text).toContain("select public.push_event('release', null);");
    expect(text).toContain("update public.posts set removed_at = null, removed_by = null where id = '<id>';");
    expect(text).toContain("select public.push_event('unhold', '<id>');");
    expect(text).toContain("supabase/production/18_hold_already_removed.sql");
    // The restore comes before the unhold, which moves the files back only for a post no longer removed.
    expect(text.indexOf("set removed_at = null")).toBeLessThan(text.indexOf("push_event('unhold'"));
  });

  it("marks every legal statement for counsel", () => {
    for (const n of [2, 3, 4, 7]) expect(section(n), `section ${n}`).toMatch(/confirm with counsel/i);
    // Every paragraph or item that cites the law carries the mark.
    const blocks = doc().split(/\n\n+|\n(?=- )/);
    for (const block of blocks.filter((b) => /U\.S\.C\.|§\d/.test(b))) {
      expect(block, block.slice(0, 80)).toMatch(/confirm with counsel/i);
    }
  });

  it("leaves every owner fill-in marked OWNER: , and no other kind of blank", () => {
    const text = doc();
    for (const m of text.matchAll(/OWNER/g)) expect(text.slice(m.index!, m.index! + 7)).toBe("OWNER: ");
    for (const fill of [
      "OWNER: the admins on duty",
      "OWNER: the backup",
      "OWNER: ESP registration status and account",
      "OWNER: contacts",
      "OWNER: agent name, address, phone, email, registration date",
      "OWNER: the number of valid notices that ends a membership",
      "OWNER: where the records are kept",
    ]) {
      expect(text, fill).toContain(fill);
    }
    expect(text).not.toMatch(/\bTODO\b|\bTBD\b|\bFIXME\b|\bXXX\b|\?\?\?|_{3,}|\[fill/i);
    // The support page has the agent's slot the procedure tells the owner to fill.
    expect(readFileSync(path.join(root, "scripts/build-legal.mjs"), "utf8")).toContain("<!-- OWNER: designated agent");
  });

  it("replies only from the support address, and never says who asked", () => {
    const text = flat(doc());
    expect(text).toContain("From support@vintagesocial.app only, never a personal address");
    expect(text).toContain("**Copy address**");
    for (const name of ["Received", "Removed", "Need more", "Not valid", "Counter-notice received", "Copyright removed"]) {
      expect(flat(section(7)), name).toContain(`**${name}**`);
    }
    expect(flat(section(7))).not.toMatch(/mailto:/);
  });

  it("is written in the club's voice, and keeps the school network out of 1.2", () => {
    const text = doc();
    // No exclamation marks, but for the HTML comment the support page's slot is written as.
    expect(text.replaceAll("<!-- OWNER: designated agent", "")).not.toMatch(/!/);
    expect(text).not.toMatch(/dark\s*room/i);
    expect(flat(section(8))).toContain("Not in 1.2");
    for (const need of ["SPF, DKIM and DMARC", "`amr` confirmed on staging", "the Privacy Policy updated first"]) {
      expect(flat(section(8)), need).toContain(need);
    }
  });
});
