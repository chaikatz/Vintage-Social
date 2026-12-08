import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PRIVACY_POLICY } from "@/legal/documents";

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

  it("tells a build 64 admin that Remove content there closes a removal request, which 1.2 keeps open", () => {
    const text = doc();
    const build64 = flat(text.slice(text.indexOf("**For build 64 admins.**"), text.indexOf("\n## 3. ")));
    // Build 64 (08077c1) resolves the card it removed from, and every other open one on the same photograph
    // in the pages read (sameTarget, with no exception for a removal request), as "Content removed".
    expect(build64).not.toContain("Remove content works as on 1.2");
    expect(build64).toContain(
      'Remove content removes the photograph as on 1.2, but on build 64 it also closes the request at once (it moves to Resolved, "Content removed").',
    );
    expect(build64).toContain(
      "On build 64, removing a photograph from any other card about it, such as a member's report, also closes with it every removal request about the same photograph on the pages already loaded.",
    );
    expect(build64).toContain(
      "After either, open Resolved, find the request by its R- reference (its details give the person's email address), look for copies and reply (section 7) as for any other.",
    );
    expect(build64).toContain("A closed request has no buttons, on 1.2 either: remove a copy by reporting it yourself");
    expect(build64).toContain("Prefer handling removal requests from 1.2 (TestFlight or the App Store) once you have it.");
    // 1.2 never closes a removal request with the others on its photograph.
    const targets = readFileSync(path.join(root, "src/components/reportTargets.ts"), "utf8");
    expect(targets).toContain('if (!target || !rows || report.target_type === "removal") return [];');
    expect(targets).toContain('r.target_type !== "removal" && removalTarget(r) === target');
    // What build 64 prints in the details: the reference, and the address to reply to.
    const sql0046 = readFileSync(path.join(root, "supabase/migrations/0046_removal_requests_reach_the_admins.sql"), "utf8");
    expect(sql0046).toContain("'Removal request ' || v_ref || ', from outside the club. '");
    expect(sql0046).toContain("'From ' || v_name || ' ' || v_email || ', ' || v_who || '.'");
    // A closed card has no buttons on 1.2, and an admin's own report is filed and left in sight.
    expect(readFileSync(path.join(root, "src/components/admin/RemovalCard.tsx"), "utf8")).toContain("{open ? (");
    expect(readFileSync(path.join(root, "app/admin/reports.tsx"), "utf8")).toContain('{tab === "open" ? (');
    expect(readFileSync(path.join(root, "app/report.tsx"), "utf8")).toContain('const hidden = targetType === "post" && params.postId && !isAdmin ? params.postId : null;');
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
    // The waiting list is the retry's own: removed, not held, with a file of ours. A house photograph at an
    // https: address, or a file: placeholder, has no file to hold and must never wait here for good.
    expect(held).toContain(
      "select h.post_id, h.created_at from public.held_files h join public.posts p on p.id = h.post_id and p.removed_at is not null where h.held_at is null and h.released_at is null and (h.media_path is not null or h.thumb_path is not null);",
    );
    const waiting =
      "from public.held_files h join public.posts p on p.id = h.post_id and p.removed_at is not null where h.held_at is null and h.released_at is null and (h.media_path is not null or h.thumb_path is not null)";
    expect(held).toContain(`select h.post_id, h.created_at ${waiting};`);
    expect(sql, "0047's vintage-hold-retry reads the same rows").toContain(`$$select public.push_event('hold', h.post_id) ${waiting} and h.created_at < now() - interval '5 minutes' limit 50$$`);
    expect(held).not.toContain("select post_id, created_at from public.held_files where held_at is null and released_at is null;");
    // What a released record keeps, as version 5 clears it.
    expect(held).toContain("Who posted it and where its files were are cleared");
    expect(readFileSync(path.join(root, "supabase/functions/push/index.ts"), "utf8")).toContain(
      ".update({ released_at: now, author_id: null, media_path: null, thumb_path: null })",
    );
    // That record alone: the photograph's row and the record of its removal (0030 writes one, section 3's SQL
    // none) stay until the account goes, as the Privacy Policy says.
    expect(held).toContain(
      "The release changes nothing else: the photograph's own row in `posts` (its author, caption, place and the path its file had) and the `moderation_actions` row of its removal (a removal made in the SQL Editor, as in section 3, writes none) stay, and go with the member's account, as the Privacy Policy also says.",
    );
    expect(read0030()).toContain("insert into public.moderation_actions (admin_id, target_profile_id, action, post_id, note)");
    // Section 3's removal is a plain update of posts, and the only trigger on a removal (0047's) holds files.
    const sql0047 = readFileSync(path.join(root, "supabase/migrations/0047_removed_photographs_held_privately.sql"), "utf8");
    expect(sql0047).toContain("create trigger posts_removed_files_held after update of removed_at on public.posts");
    expect(sql0047).not.toContain("insert into public.moderation_actions");
    expect(PRIVACY_POLICY).toContain("and the admins’ note of the removal are kept with its member’s account, and deleted with it.");
    // The old public address is checked, on production's plan, never assumed.
    expect(held).toContain("`cf-cache-status: HIT`");
    expect(held).toContain("must answer 400 or 404, never 200 or HIT");
    // Without Smart CDN a cached copy can answer for the whole max-age photographs are uploaded with.
    expect(held).toContain("can go on answering there for up to a year (photographs are uploaded with `max-age=31536000`)");
    expect(held).toContain("so production must be on the Pro plan or above.");
    expect(held).not.toContain("until it expires");
    expect(readFileSync(path.join(root, "src/uploads/storageUpload.ts"), "utf8")).toContain("export const IMMUTABLE_CACHE_SECONDS = 31_536_000;");
    expect(held).not.toContain("neither can anyone holding their old address");
  });

  it("saves a reported account's details before a deletion could take them, and keeps them a year", () => {
    const csam = flat(section(3));
    const save = "select a.id as account_id, a.username, u.email, a.created_at as joined, p.id as photograph_id, p.created_at as posted from public.posts p join public.profiles a on a.id = p.author_id join auth.users u on u.id = a.id where p.id = '<id>';";
    expect(csam).toContain(save);
    // Saved before the report and before the suspension, after which the waiting screen can delete the account.
    expect(csam.indexOf(save)).toBeLessThan(csam.indexOf("Report it through the CyberTipline's portal"));
    expect(csam.indexOf(save)).toBeLessThan(csam.indexOf("Suspend the account"));
    expect(csam).toContain("Keep them for a year from the day the report was submitted, even if the member deletes the account.");
    expect(readFileSync(path.join(root, "app/(gate)/pending.tsx"), "utf8")).toMatch(/Delete my account/);
    // The columns the query reads.
    const schema = readFileSync(path.join(root, "supabase/migrations/0001_schema.sql"), "utf8");
    expect(schema).toMatch(/create table public\.profiles \([\s\S]*?created_at\s+timestamptz not null default now\(\)/);
    // Records keep a CyberTipline case's details, which the Privacy Policy says it keeps.
    const records = flat(section(4));
    expect(records).toContain("A CyberTipline report is the exception: the account's details saved with it (section 3) are kept, even if the account is deleted,");
    expect(PRIVACY_POLICY).toContain(
      "The other is an account we must report to the authorities: what we report about it, such as its username and email address, is kept for as long as the law requires, even if the account is deleted.",
    );
  });

  it("tells a member their counter-notice goes to whoever sent the notice, as the Privacy Policy says", () => {
    const templates = flat(section(7));
    const removed = templates.slice(templates.indexOf("**Copyright removed**"));
    expect(removed).toContain(
      "We send a copy of your counter-notice, with your name, address and phone number, to the person who sent the notice, as the law requires.",
    );
    expect(flat(section(4))).toContain("Send a copy to whoever sent the notice, with \"Counter-notice received\"");
    expect(PRIVACY_POLICY).toContain(
      "If you answer a copyright notice with a counter-notice, we send it, with your name, address and phone number, to the person who sent the notice.",
    );
  });

  it("checks a restore's held record is gone, so every file is back, and says a later removal holds again either way", () => {
    const copyright = flat(section(4));
    expect(copyright).toContain("select count(*) from public.held_files where post_id = '<id>';");
    expect(copyright.indexOf("select public.push_event('unhold', '<id>');")).toBeLessThan(copyright.indexOf("select count(*) from public.held_files where post_id = '<id>';"));
    // 0047's trigger writes an unreleased record again on a later removal, so one left behind no longer stops it.
    expect(copyright).not.toContain("would keep a later removal of the same photograph from holding its files");
    expect(copyright).toContain("If the photograph is removed again, its files are held again either way.");
    const sql = readFileSync(path.join(root, "supabase/migrations/0047_removed_photographs_held_privately.sql"), "utf8");
    expect(sql).toContain("on conflict (post_id) do update\n     set held_at = null,");
  });

  it("says a member's account deletion leaves the held copy, as 0047's delete_my_account does", () => {
    expect(flat(section(3))).toContain("that deletes its email, profile and photographs (the held copy of one the admins removed stays, in the private store)");
    const sql = readFileSync(path.join(root, "supabase/migrations/0047_removed_photographs_held_privately.sql"), "utf8");
    expect(sql).toContain("delete from storage.objects where bucket_id in ('avatars', 'media', 'thumbnails') and (storage.foldername(name))[1] = v_user::text;");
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
    // The limit for everyone together is never an intimate request's.
    expect(misuse).toContain("The limit for everyone together never makes an intimate request quiet.");
    expect(sql).toContain("or (v_kind <> 'intimate' and (select count(*) from public.reports r left join public.removal_requests q on q.id = r.removal_request_id");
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
