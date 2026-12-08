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
const read0030 = () => readFileSync(path.join(root, "supabase/migrations/0030_removed_once.sql"), "utf8");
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
    // Each fill-in is a list item that starts with the marker, which stays when it is filled in, so this
    // counts the slots, not their placeholder words. Past "How to read it", the only other OWNER is
    // section 4's name for the support page's slot.
    for (const line of text.slice(text.indexOf("\n## ")).split("\n").filter((l) => l.includes("OWNER"))) {
      if (!line.startsWith("- OWNER: ")) expect(line, line).toContain("`<!-- OWNER: designated agent`");
    }
    const fills = (n: number) => section(n).split("\n").filter((l) => l.startsWith("- OWNER: ")).length;
    // 1: where the duty roster is kept; 3: ESP registration, contacts; 4: the agent, the repeat-infringer
    // number, where the records are kept; 5: who checks the preserved held files and the daily release each month.
    expect({ 1: fills(1), 3: fills(3), 4: fills(4), 5: fills(5) }).toEqual({ 1: 1, 3: 2, 4: 3, 5: 1 });
    expect(text.split("\n").filter((l) => l.startsWith("- OWNER: "))).toHaveLength(7);
    expect(text).not.toMatch(/\bTODO\b|\bTBD\b|\bFIXME\b|\bXXX\b|\?\?\?|_{3,}|\[fill/i);
    // The support page has the agent's slot the procedure tells the owner to fill, or, once filled, the
    // paragraph section 4 says to put in its place.
    expect(readFileSync(path.join(root, "scripts/build-legal.mjs"), "utf8")).toMatch(/<!-- OWNER: designated agent|<p>Designated agent: /);
    expect(flat(section(4))).toContain("paragraph that starts `<p>Designated agent: `");
  });

  it("keeps people's names and phone numbers out of the repository", () => {
    // The slot asks where the roster is kept, not who is on it; its words go once it is filled in.
    const duty = flat(section(1));
    expect(duty).toContain("Their names and phone numbers are kept in the duty roster, outside this repository.");
    expect(duty).not.toMatch(/OWNER: the admins on duty|OWNER: the backup/);
    expect(flat(doc())).toContain("Never write a key, a password, a phone number, or a person's request or address into it.");
  });

  it("removes child sexual abuse material without telling its member, and lets a legal hold go only by hand", () => {
    const csam = flat(section(3));
    // The card's buttons send the author a note with the reason (0030), so this one is removed in SQL, which 0047's trigger still holds.
    expect(csam).toContain("never with a card's Remove buttons or Choose a photograph");
    expect(csam).toContain(
      "update public.posts set removed_at = now(), removed_by = (select id from public.profiles where username = '<your username>') where id = '<id>' and removed_at is null;",
    );
    expect(csam).not.toContain("as in section 2");
    expect(csam.indexOf("update public.posts set removed_at = now()")).toBeLessThan(csam.indexOf("update public.held_files set preserve = true"));
    expect(csam).toContain("The year counts from the day the CyberTipline report is submitted");
    expect(read0030()).toContain("'One of your posts was removed by the admins: ' || p_note");
    // Release never reads keep_until on a preserved row, so the monthly routine lets one go before releasing.
    const held = flat(section(5));
    const due = "select post_id, keep_until from public.held_files where preserve and released_at is null and keep_until < now();";
    const letGo = "update public.held_files set preserve = false where post_id = '<id>';";
    expect(held).toContain(due);
    expect(held).toContain(letGo);
    expect(held.indexOf(letGo)).toBeLessThan(held.indexOf("select public.push_event('release', null);"));
  });

  it("says the database releases held files every day and retries a hold, as 0047 schedules them", () => {
    const held = flat(section(5));
    const sql = readFileSync(path.join(root, "supabase/migrations/0047_removed_photographs_held_privately.sql"), "utf8");
    expect(held).not.toContain("Nothing runs the release by itself");
    expect(held).toContain("The database releases what is due every day at 05:37 UTC (`vintage-held-release`, 0047)");
    expect(sql).toContain("select cron.schedule('vintage-held-release', '37 5 * * *',");
    expect(held).toContain("asked for again by the database every ten minutes (`vintage-hold-retry`, 0047)");
    expect(sql).toContain("select cron.schedule('vintage-hold-retry', '*/10 * * * *',");
    // The waiting list is the retry's own: removed, not held, with a file of ours.
    expect(held).toContain(
      "select h.post_id, h.created_at from public.held_files h join public.posts p on p.id = h.post_id and p.removed_at is not null where h.held_at is null and h.released_at is null and (h.media_path is not null or h.thumb_path is not null);",
    );
    // What a released record keeps, as version 5 clears it.
    expect(held).toContain("Who posted it and where its files were are cleared");
    expect(readFileSync(path.join(root, "supabase/functions/push/index.ts"), "utf8")).toContain(
      ".update({ released_at: now, author_id: null, media_path: null, thumb_path: null })",
    );
    // The old public address is checked, on production's plan, never assumed.
    expect(held).toContain("`cf-cache-status: HIT`");
    expect(held).toContain("must answer 400 or 404, never 200 or HIT");
    expect(held).not.toContain("neither can anyone holding their old address");
  });

  it("checks a restore's held record is gone, so a later removal holds again", () => {
    const copyright = flat(section(4));
    expect(copyright).toContain("select count(*) from public.held_files where post_id = '<id>';");
    expect(copyright.indexOf("select public.push_event('unhold', '<id>');")).toBeLessThan(copyright.indexOf("select count(*) from public.held_files where post_id = '<id>';"));
  });

  it("gives the form's limits and its ceiling as 0046 has them, with the email open past it", () => {
    const misuse = flat(section(6));
    const sql = readFileSync(path.join(root, "supabase/migrations/0046_removal_requests_reach_the_admins.sql"), "utf8");
    expect(misuse).not.toContain("never refuses");
    expect(misuse).toContain("5 an hour or 20 a day from one connection, or 10 removal requests an hour from everyone together, not counting those marked possibly automated");
    expect(misuse).toContain("Past its ceiling (30 a day from one connection, or 500 a day from everyone together), the form files nothing more");
    expect(misuse).toContain("hands them their whole request as an email to support@vintagesocial.app");
    for (const limit of ["interval '1 hour') >= 5", "interval '1 day') >= 20", "and not coalesce(q.suspect, false)) >= 10", "interval '1 day') >= 30)", "interval '1 day') >= 500 then"]) {
      expect(sql, limit).toContain(limit);
    }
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
