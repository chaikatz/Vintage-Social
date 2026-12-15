import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PRIVACY_POLICY } from "@/legal/documents";

/**
 * 0056 waits on the Privacy Policy: a release gate.
 *
 * 0056 keeps, with each account, the usernames it has left (when, and the
 * name taken), holds a name left for its member for 14 days, during which
 * links to it still open their profile, and lets an admin read a member's
 * former usernames. The Privacy Policy's "Account details." paragraph
 * says "the name and username you choose", and nothing of a username
 * kept after it is changed; its words are the owner's or counsel's to
 * write. Until it says so, 0056's Order and the launch guide must hold
 * 0056 and any build that offers a change of username back (App Review
 * Guideline 5.1.1: an accurate policy). This fails if either is taken out
 * while the policy still says nothing of former usernames; once it says
 * so, the gate is met. (The web copy is held to the app's text by
 * tests/store-legal.test.ts.)
 */

const root = path.join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
/** The SQL without its comments. */
const sqlCode = (sql: string) => sql.replace(/--[^\n]*/g, "");

const MIGRATION = "supabase/migrations/0056_a_new_username_the_old_one_kept.sql";
const GUIDE = "APP_STORE_LAUNCH.md";
const SECTION = "## After 1.3 · Changing a username (0056)";

/** The policy's paragraph that starts "Account details.". */
function accountDetails(policy: string): string {
  const paragraphs = policy.split(/\n\s*\n/).filter((p) => p.trim().startsWith("Account details."));
  expect(paragraphs).toHaveLength(1);
  return paragraphs[0];
}

/** Whether any migration keeps the usernames a member has left. */
function formerUsernamesKept(): boolean {
  return readdirSync(path.join(root, "supabase/migrations"))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .some((f) => /create table if not exists private\.username_changes\b/.test(sqlCode(read(`supabase/migrations/${f}`))));
}

/** The policy says what 0056 keeps. */
const policySaysFormerUsernames = () => /(former|previous|old) usernames?/i.test(accountDetails(PRIVACY_POLICY));

function between(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  expect(start, from).toBeGreaterThanOrEqual(0);
  const end = text.indexOf(to, start + from.length);
  expect(end, to).toBeGreaterThan(start);
  return text.slice(start, end);
}

describe("the Privacy Policy before 0056 (a release gate)", () => {
  it("reads the paragraph that lists what an account keeps", () => {
    const paragraph = accountDetails(PRIVACY_POLICY);
    expect(paragraph).toContain("the name and username you choose");
    // 0056 is what keeps a username after it is changed; without it there is nothing to say.
    expect(formerUsernamesKept()).toBe(true);
  });

  it("while the policy says nothing of former usernames, 0056's Order holds it back until it does", () => {
    if (!formerUsernamesKept() || policySaysFormerUsernames()) return; // the gate is met
    const text = read(MIGRATION);
    const header = flat(text.slice(0, text.indexOf("set local lock_timeout")).replace(/^--[ \t]?/gm, ""));
    expect(header).toContain("It is kept with the account and deleted with it, so an account deleted frees the names held for it at once.");
    expect(header).toContain("An admin can read a member's former usernames");
    expect(header).toContain("The Privacy Policy's \"Account details.\" paragraph does not say so yet, and must before this file runs on production (Order, below).");
    expect(header).toContain("Order. After 0054; 0055 is not needed, before or after. Only once the Privacy Policy says what is kept now");
    expect(header).toContain("its new words, the owner's or counsel's, live on the website, with LEGAL_UPDATED their day");
    expect(header).toContain(
      "That is a release gate: neither this file on production nor a build that offers Change username submitted before it",
    );
    expect(header).toContain(`(${GUIDE}, "After 1.3 · Changing a username (0056)")`);
  });

  it("while the policy says nothing of former usernames, the launch guide puts the policy first, then 0056, then the build", () => {
    if (!formerUsernamesKept() || policySaysFormerUsernames()) return; // the gate is met
    const guide = read(GUIDE);
    // Its own section, after the 1.3 plan and before section 1, so no 1.3 step is changed by it.
    expect(guide.indexOf(SECTION)).toBeGreaterThan(guide.indexOf("## From 1.1 to 1.3 (1.2 is not released on its own)"));
    expect(guide.indexOf(SECTION)).toBeLessThan(guide.indexOf("## 1. Where things stand"));
    const gate = flat(between(guide, SECTION, "\n---\n"));
    expect(gate).toContain("**A release gate: the Privacy Policy first.**");
    expect(gate).toContain("App Review (Guideline 5.1.1) needs a policy that says what the app keeps");
    const steps = [
      '1. `OWNER:` the new words for "Account details.", the owner\'s or counsel\'s; Claude does not write them.',
      "2. The words in `src/legal/documents.ts`, `LEGAL_UPDATED` set to the day they go live, `npm run build:legal` (which writes `public/privacy.html`)",
      "3. `0056_a_new_username_the_old_one_kept.sql` in the SQL Editor, on staging first, then production.",
      "4. Only then is a build that offers Change username submitted.",
    ];
    let at = -1;
    for (const step of steps) {
      const next = gate.indexOf(step);
      expect(next, step).toBeGreaterThan(at);
      at = next;
    }
    // What the words have to cover, so the owner decides knowingly; the words themselves are not written here.
    expect(gate).toContain("the usernames an account has left are kept with it, and deleted with it");
    expect(gate).toContain("a username left is held for its member for 14 days, and links to it open their profile meanwhile");
    expect(gate).toContain("the admins can see a member's former usernames");
  });
});
