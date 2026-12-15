import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LEGAL_UPDATED, PRIVACY_POLICY, TERMS_OF_USE } from "@/legal/documents";

/**
 * Release 1.2's documents: the Privacy Policy and Terms that go on the web
 * before the app is released, the launch guide's release order and review
 * notes, and the README and INVITES pages, held to what 1.2 does.
 */

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const flat = (s: string) => s.replace(/^> ?/gm, "").replace(/\s+/g, " ");
const paragraphs = (text: string) => text.split(/\n\n+/);
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  expect(from, `"${start}"`).toBeGreaterThanOrEqual(0);
  const to = text.indexOf(end, from + start.length);
  return text.slice(from, to < 0 ? undefined : to);
};
const guide = () => read("APP_STORE_LAUNCH.md");

/**
 * The review notes as App Store Connect counts them: the quoted paragraphs,
 * each paragraph's lines joined by one space, paragraphs joined by a blank
 * line, with REVIEW-CODE as written.
 */
function reviewNotes(): string {
  const doc = guide();
  const start = doc.indexOf("**App Review notes (paste):**");
  const section = doc.slice(start, doc.indexOf("\n---\n", start));
  const out: string[] = [];
  let cur: string[] = [];
  for (const line of section.split("\n").filter((l) => l.startsWith(">"))) {
    const text = line.replace(/^> ?/, "");
    if (text.trim() === "") {
      if (cur.length) out.push(cur.join(" "));
      cur = [];
    } else cur.push(text);
  }
  if (cur.length) out.push(cur.join(" "));
  return out.join("\n\n");
}

describe("the Privacy Policy for 1.2", () => {
  const policy = paragraphs(PRIVACY_POLICY);
  const indexOf = (start: string) => policy.findIndex((p) => p.startsWith(start));

  it("has each new paragraph, where it belongs", () => {
    // (a) On this day reminders, straight after the photo library.
    expect(indexOf("On this day reminders. From version 1.2, if you turn on “On this day from this iPhone” in Settings")).toBe(
      indexOf("Your photo library, in the Memory Room and on the Post tab.") + 1,
    );
    // (b) Opening the app, after Sharing outside VINTAGE and before Diagnostics.
    expect(indexOf("Opening the app. From version 1.2, the first time each day that you open VINTAGE")).toBe(indexOf("Sharing outside VINTAGE.") + 1);
    // From 1.3, "Your first week." stands between them (tests/docs-1-3.test.ts).
    expect(indexOf("Your first week.")).toBe(indexOf("Opening the app.") + 1);
    expect(indexOf("Diagnostics.")).toBe(indexOf("Opening the app.") + 2);
    // (c) The clipboard, at the end of What we do not do, the contacts sentence whole before it.
    const notDo = policy[indexOf("We do not sell your information.")];
    expect(notDo).toContain(
      "We do not read your contacts. We do not track where you are. We do not upload anything from your photo library except the photographs you post, and the place you choose for one.",
    );
    expect(notDo).toMatch(
      /We do not read your clipboard, except when you tap Paste beside Invitation in the iPhone app \(from version 1\.2\): then VINTAGE reads what you copied, once, on your phone, and keeps only the invitation in it\.$/,
    );
    // (d) Who invited you, after the application.
    expect(indexOf("Who invited you. If you join on a member’s invitation, who invited you is part of your membership record in the club")).toBe(
      indexOf("Your application.") + 1,
    );
    // (e) In Who can see what.
    const who = indexOf("## Who can see what");
    const removed = indexOf("A photograph the admins remove leaves the club at once, and its file is moved where no member can reach it.");
    expect(removed).toBeGreaterThan(who);
    expect(removed).toBeLessThan(indexOf("## Where it is kept"));
    expect(policy[removed]).toContain("It is kept for 90 days as the record of the removal, or longer when the law requires us to keep it");
    // (e2) The two exceptions, straight after the deletion paragraph, which is unchanged: removed photographs,
    // and what is kept of an account reported to NCMEC (SAFETY_OPERATIONS.md section 3), which deleting it cannot undo.
    expect(policy[indexOf("As a member you can") + 1]).toBe(
      "Photographs the admins removed are one exception: see “Who can see what”. The other is an account we must report to the authorities: what we report about it, such as its username and email address, is kept for as long as the law requires, even if the account is deleted.",
    );
    expect(PRIVACY_POLICY).not.toContain("the one exception");
    // (f) Children, 18 and over, with the 1.2 confirmation.
    expect(policy[indexOf("## Children") + 1]).toMatch(/^VINTAGE is for people aged 18 and over\. From version 1\.2, the application and the invitation each ask you to confirm/);
    expect(policy[indexOf("## Children") + 1]).toContain("If we learn that an account belongs to someone under 18, we suspend it and delete it.");
    // (g) For people who are not members, just before Changes and contact.
    expect(indexOf("## If you are not a member") + 2).toBe(indexOf("## Changes and contact"));
    expect(policy[indexOf("## If you are not a member") + 1]).toMatch(/^If something on VINTAGE shows you, or is your work, you can ask us to remove it at vintagesocial\.app\/takedown, without an account\./);
    expect(policy[indexOf("## If you are not a member") + 1]).toContain("it cannot be turned back into your address");
    // The daily purge deletes connection codes older than two days, so one can last nearly three.
    expect(policy[indexOf("## If you are not a member") + 1]).toContain("we keep for no more than three days a code made from part of your connection’s address");
    expect(PRIVACY_POLICY).not.toContain("for two days");
    // (h) Where it is kept.
    expect(policy[indexOf("## Where it is kept") + 1]).toContain(
      "Invitation pages, and the form for asking us to remove something, are hosted on Vercel; requests made with the form are kept with Supabase.",
    );
  });

  it("says “from version 1.2” wherever it names something only the 1.2 app does", () => {
    const appSide = [/On this day from this iPhone/, /Paste beside Invitation/, /the first time each day that you open/, /ask you to confirm/];
    const named = policy.filter((p) => appSide.some((re) => re.test(p)));
    expect(named.length).toBe(4);
    for (const p of named) expect(p, p.slice(0, 60)).toMatch(/from version 1\.2/i);
    expect(TERMS_OF_USE).toContain("from version 1.2 the app asks you to confirm it");
  });

  it("calls who invited you part of the membership record, never private", () => {
    expect(PRIVACY_POLICY).toContain("part of your membership record");
    const invited = policy[indexOf("Who invited you.")];
    expect(invited).toContain("the app shows it only to the two of you");
    expect(invited).not.toMatch(/who invited you is (?:kept )?private|kept private|secret/i);
  });
});

describe("the Terms for 1.2", () => {
  it("say 18 or over, the clocks, the form and who sees the house accounts", () => {
    for (const phrase of ["18 or over", "within 24 hours", "no later than 48 hours", "vintagesocial.app/takedown", "already follow them"]) {
      expect(TERMS_OF_USE, phrase).toContain(phrase);
    }
    expect(TERMS_OF_USE).toContain("Only members who already follow them see them.");
    expect(TERMS_OF_USE).not.toContain("so that the club is not empty when you arrive");
    expect(TERMS_OF_USE).toContain("## Intimate images shared without consent");
    expect(TERMS_OF_USE).toContain("## Copyright");
    expect(TERMS_OF_USE).toContain(
      "When someone joins on your invitation, you and they follow each other, unless your account is private, when their follow is a request you answer. Either of you can unfollow.",
    );
  });
});

describe("the documents' quotes and date", () => {
  it("the Privacy Policy uses curly quotes only, and the Terms straight ones only", () => {
    expect(PRIVACY_POLICY).not.toMatch(/'/);
    expect(TERMS_OF_USE).not.toMatch(/’/);
    // The web copies escape no quote marks the app's test does not, so neither has a straight double quote.
    expect(PRIVACY_POLICY).not.toMatch(/"/);
    expect(TERMS_OF_USE).not.toMatch(/"/);
  });

  it("keeps the date in the form the Privacy Policy card reads", () => {
    expect(LEGAL_UPDATED).toMatch(/^(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}$/);
  });

  it("never mention a school network, which is not in 1.2", () => {
    for (const text of [PRIVACY_POLICY, TERMS_OF_USE, read("public/support.html")]) {
      expect(text).not.toMatch(/school|campus|universit|college|\.edu\b/i);
    }
  });
});

describe("the review notes for 1.2", () => {
  it("fit App Store Connect's 4,000 characters with a 12-character code, and the guide states their length", () => {
    const notes = reviewNotes();
    expect(notes.length).toBeLessThanOrEqual(3999);
    expect(notes).toContain("REVIEW-CODE");
    const stated = flat(between(guide(), "**App Review notes (paste):**", "\n> ")).match(/it is ([\d,]+) characters with REVIEW-CODE as written/);
    expect(stated, "the guide says how long the notes are").toBeTruthy();
    expect(Number(stated![1].replace(/,/g, ""))).toBe(notes.length);
  });

  it("say what 1.2 asks and shows", () => {
    const notes = flat(reviewNotes());
    expect(notes).toContain("tick “I am 18 or over”");
    expect(notes).not.toContain("asked after the first sign-in");
    // Every path that brings up iOS's prompt is a tap: Continue on a card, Turn on notifications and the
    // On this day switch in Settings, and Tell me when I’m in on the waiting screen.
    expect(notes).toContain(
      "notifications (asked only when you tap a button or switch that needs them, such as Continue on a card or Tell me when I’m in; optional)",
    );
    expect(notes).not.toContain("asked only after you tap Continue");
    expect(notes).toContain("That account is approved at once; it and the review account follow each other.");
    expect(notes).toContain("Paste beside Invitation reads the clipboard only when tapped.");
    expect(notes).toContain('"Apply for membership" is the other path (it too asks for 18 or over):');
    expect(notes).toContain("they are not people, they cannot sign in, only accounts that follow them see them,");
    expect(notes).toContain("Anyone, member or not, can ask for a removal at https://vintagesocial.app/takedown, and a person reads it.");
    expect(notes).toContain("On this day reminders if turned on in Settings, worked out on the phone");
    // Build 64's fixes, carried in: how content is filtered, Search, the print or film, 18 and over, and no "only a few".
    expect(notes).toContain("Home, Search and grids");
    expect(notes).not.toContain("Explore");
    expect(notes).toContain("Share the print or film");
    expect(notes).toContain(
      "VINTAGE is for people aged 18 and over: the Terms say so, the age rating is 18+, and both ways in have an “I am 18 or over” box, a self-declaration that checks nothing.",
    );
    expect(notes).not.toContain("only a few");
    // The three sentences taken out to make room.
    expect(notes).not.toContain('"Memory Room", beside "Recent" at the top');
    expect(notes).not.toContain("LIBRARY opens the system picker");
    expect(notes).not.toContain("A place on a post is always the member's choice");
  });
});

describe("the launch guide for 1.2", () => {
  const step4 = () => between(guide(), "### Step 4", "### Step 5");
  const release = () => between(step4(), "#### Release 1.2", "Never run anything against");

  it("describes the association file as set by APPLE_TEAM_ID, and universal links as configured", () => {
    const web = flat(between(guide(), "### The web", "### What this pass changed"));
    expect(web).toContain("404 until `APPLE_TEAM_ID` is set; then 200, application/json, `/i/*` and webcredentials");
    expect(guide()).not.toContain("Universal links are not configured.");
    expect(read("api/aasa.ts")).toMatch(/APPLE_TEAM_ID/);
  });

  it("runs 1.2 in the release order, ending with script 17, the hold of earlier removals and the presence date", () => {
    const text = flat(release());
    const order = [
      "**Push version 5.**",
      "`supabase/production/15_house_reach_check.sql`",
      "`0046_removal_requests_reach_the_admins.sql`",
      "`supabase/production/16_removal_request_key.sql`",
      "**The website, with the 1.2 Privacy Policy and Terms.**",
      "**0044, 0045, 0047, 0048 and 0049**",
      "`supabase/production/17_release_1_2_verify.sql`",
      "`supabase/production/18_hold_already_removed.sql`",
      "**On release day**",
    ];
    const at = order.map((words) => text.indexOf(words));
    for (const [i, n] of at.entries()) expect(n, order[i]).toBeGreaterThanOrEqual(0);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(text).toContain("26 rows, every `ok` true");
    expect(text).toContain("`REMOVAL_REQUEST_KEY`");
    expect(text).toContain("`REMOVAL_CLIENT_SECRET`");
    // The staging pass leaves the one website alone, and 18 is not optional once the 1.2 policy is live.
    expect(text).toContain("So the staging pass leaves Vercel alone");
    expect(text).toContain("it skips item 5 (on staging, item 6 follows item 4)");
    expect(text).toContain("is run from a checkout of `claude/release-1.1`, never from the merged 1.2 branch");
    expect(text).toContain("**The website, with the 1.2 Privacy Policy and Terms.** Production only.");
    expect(text).toContain("**`supabase/production/18_hold_already_removed.sql`**, every time:");
    expect(text).not.toMatch(/18_hold_already_removed\.sql`\*\*, optional/);
    expect(release()).toContain(
      "`update public.app_settings set value = to_jsonb(((now() at time zone 'utc')::date)::text), updated_at = now() where key = 'presence_since';`",
    );
    // Verify 12 is unchanged, and still named as it is.
    expect(guide()).toContain("\n   Verify script 12 today: `12_policies_read_once_verify.sql`, which checks 0023 to 0042 in 70 rows.\n");
  });

  it("names 08077c1 for version 5's way back, after 0047's trigger is dropped", () => {
    const text = flat(release());
    const back = text.slice(text.indexOf("**Rollbacks.**"));
    expect(back).toContain("`git worktree add ../push-v4 08077c1`");
    expect(back).toContain("`npx supabase functions deploy push --project-ref scfwowqsqrnzpknzurmm --no-verify-jwt`");
    expect(back.indexOf("Drop 0047's trigger first")).toBeLessThan(back.indexOf("git worktree add"));
    expect(back).toContain("drop trigger if exists posts_removed_files_held on public.posts;");
    for (const n of ["0044", "0045", "0046", "0047", "0048", "0049"]) expect(back, n).toContain(`**${n}`);
  });

  it("gives 0044's way back as whole statements of 0016, and 0046's full way back only after the functional one", () => {
    const back = flat(release()).slice(flat(release()).indexOf("**Rollbacks.**"));
    expect(back).toContain("`0016_invitations_and_places.sql` lines 130 to 207 again");
    expect(back).toContain("then its grants (lines 222 to 232: the whole `revoke` statement and the four grants)");
    const lines = read("supabase/migrations/0016_invitations_and_places.sql").split("\n");
    expect(lines[130 - 1]).toMatch(/^create or replace function public\.redeem_invite_link\(p_slug text\)/);
    expect(lines[207 - 1]).toBe("$$;");
    expect(lines[222 - 1]).toBe("revoke execute on function");
    expect(lines[232 - 1]).toMatch(/^grant execute on function public\.redeem_invite_link\(text\)\s+to authenticated;$/);
    expect(lines.slice(222 - 1, 232).filter((l) => l.startsWith("grant execute"))).toHaveLength(4);
    // The trigger, cron jobs and functions read the columns the full way back drops.
    const full = back.slice(back.indexOf("Full, deleting the records"));
    expect(full.indexOf("First run the whole Functional rollback above")).toBeGreaterThan(0);
    expect(full.indexOf("First run the whole Functional rollback above")).toBeLessThan(
      full.indexOf("delete from public.reports where target_type = 'removal';"),
    );
  });

  it("keeps the full way back of 0046 from breaking 1.2's Reports, and its functional one from stopping the purge", () => {
    const back = flat(release()).slice(flat(release()).indexOf("**Rollbacks.**"));
    const functional = back.slice(back.indexOf("Functional, keeping every record"), back.indexOf("Full, deleting the records"));
    expect(functional).toContain("The year's purge stays");
    expect(functional).not.toContain("vintage-removal-purge");
    const full = back.slice(back.indexOf("Full, deleting the records"), back.indexOf("**0047:**"));
    const keep = full.indexOf("The three report columns, the two tables and the `removal` check stay.");
    expect(full.indexOf("delete from public.removal_requests;")).toBeLessThan(keep);
    expect(keep).toBeLessThan(full.indexOf("Only once no build whose Reports reads `removal_requests` is in use"));
    expect(full).toContain("while any 1.2 build is in use, delete the records only");
  });

  it("checks production's CDN before the 1.2 policy goes live, and the old address once 0047 holds", () => {
    const text = flat(release());
    const item5 = text.slice(text.indexOf("**The website, with the 1.2 Privacy Policy and Terms.**"), text.indexOf("**0044, 0045, 0047, 0048 and 0049**"));
    expect(item5.indexOf("check production's storage CDN")).toBeGreaterThan(0);
    // 1.2 is not released on its own: the one deploy is from release-1.3, with "Release 1.3" item 1.
    const deploy = item5.indexOf("Then `npx vercel --prod` from `claude/release-1.3` (one deploy with \"Release 1.3\" item 1");
    expect(deploy).toBeGreaterThan(0);
    expect(item5.indexOf("check production's storage CDN")).toBeLessThan(deploy);
    expect(item5).toContain("never from `claude/release-1.2`");
    expect(item5).toContain("Smart CDN");
    // Photographs are uploaded to be cached for a year, and the Free plan's CDN forgets nothing on a move:
    // the 48 hours cannot be kept there, so the plan is required, never a softer sentence in the policy.
    expect(read("src/uploads/storageUpload.ts")).toContain("export const IMMUTABLE_CACHE_SECONDS = 31_536_000;");
    expect(item5).toContain("for up to a year, because photographs are uploaded to be kept that long (`max-age=31536000`)");
    expect(item5).toContain("So production must be on Pro or above, with Smart CDN on, before this item.");
    expect(item5).not.toMatch(/sentence counsel approves|for a time/);
    const item8 = text.slice(text.indexOf("**`supabase/production/18_hold_already_removed.sql`**"), text.indexOf("**On release day**"));
    expect(item8).toContain("`cf-cache-status: HIT`");
    expect(item8).toContain("it must answer 400 or 404, never 200 or HIT");
    expect(item8).not.toContain("put live the sentence item 5 describes");
    // Approving 0047 approves the daily deletion it starts.
    const item6 = text.slice(text.indexOf("**0044, 0045, 0047, 0048 and 0049**"), text.indexOf("`supabase/production/17_release_1_2_verify.sql`"));
    expect(item6).toContain("so approving 0047 approves that deletion");
    expect(item6).toContain("`vintage-held-release`");
    expect(item6).toContain("`vintage-hold-retry`");
  });

  it("says, for each way back and a skipped 0045, which words live since item 5 stop being true", () => {
    const text = flat(release());
    const back = text.slice(text.indexOf("**Rollbacks.**"));
    const legal = back.slice(back.indexOf("**The text live since item 5.**"));
    expect(legal.length).toBeGreaterThan("**The text live since item 5.**".length);
    // 1.2 is not released on its own: the text goes live from release-1.3 (B6), and every redeploy after it too.
    expect(legal).toContain(
      "change it the same day: edit `src/legal/documents.ts`, run `npm run build:legal`, commit, and run `npx vercel --prod` from `claude/release-1.3` (never from `claude/release-1.2`, which would take the 1.3 text and `/new-password` off the site).",
    );
    expect(legal).not.toContain("from the merged branch");
    // Putting the push function back means the 1.3 code: version 5 answers neither of 0051's and 0052's doors.
    expect(legal).toContain(
      'Put both back as soon as you can (the push function\'s 1.3 code, as in "Release 1.3" item 3 and B2 of "From 1.1 to 1.3", not version 5, which answers `purge` and `post_digest` with "Unknown kind" once 0051 and 0052 are in; then 0047 again)',
    );
    expect(legal).not.toContain("push version 5 as in item 1");
    const notes = flat(reviewNotes());
    // Every sentence it quotes is in the text it names, word for word, so the owner can find it.
    const quoted: [string, string, string][] = [
      ["**Push version 5 or 0047:**", PRIVACY_POLICY, "A photograph the admins remove leaves the club at once"],
      ["**0045, rolled back or skipped:**", TERMS_OF_USE, "Only members who already follow them see them."],
      ["**0045, rolled back or skipped:**", notes, "only accounts that follow them see them,"],
      [
        "**0044:**",
        PRIVACY_POLICY,
        "You and the member who invited you follow each other, unless that member’s account is private, when your follow is a request they answer. Either of you can unfollow.",
      ],
      [
        "**0044:**",
        TERMS_OF_USE,
        "When someone joins on your invitation, you and they follow each other, unless your account is private, when their follow is a request you answer. Either of you can unfollow.",
      ],
      ["**0044:**", notes, "That account is approved at once; it and the review account follow each other."],
      ["**0049:**", PRIVACY_POLICY, "Opening the app."],
    ];
    for (const [bullet, doc, words] of quoted) {
      const item = legal.slice(legal.indexOf(bullet), legal.indexOf(" - **", legal.indexOf(bullet) + 1) >>> 0);
      expect(legal.indexOf(bullet), bullet).toBeGreaterThan(0);
      expect(item, `${bullet} ${words}`).toContain(`"${words}"`);
      expect(doc, words).toContain(words);
    }
    // 0048's way back cuts the Children sentence where the kept record begins.
    expect(legal).toContain('In the Privacy Policy\'s "Children", end the second sentence at "before you join." and add after it');
    expect(PRIVACY_POLICY).toContain("each ask you to confirm that you are before you join, and we keep that you did, when, and on which of them, with your account.");
    // Held files released by hand while version 5 or 0047 is back are cleared as version 5 clears them,
    // and the photographs removed in the gap are held once both are back.
    const list =
      "select h.post_id from public.held_files h where h.held_at is not null and h.released_at is null and not h.preserve and h.keep_until < now() and not exists (select 1 from public.posts p where p.id = h.post_id and p.removed_at is null);";
    const clear = "update public.held_files set released_at = now(), author_id = null, media_path = null, thumb_path = null where post_id = '<post id>';";
    expect(legal).toContain(`List it with \`${list}\` then delete each one's \`<post id>\` folder in Storage → \`held\``);
    expect(legal).toContain(`\`${clear}\``);
    // The harness runs both, as written, while 0047 is rolled back (26_held_0047.sql).
    const held = read("supabase/tests/26_held_0047.sql");
    expect(held).toContain(`create temp table h47_by_hand as\n${list}`);
    expect(held).toContain(clear.replace("'<post id>'", ":'q1'"));
    // And version 5's release reads the same rows.
    const push = read("supabase/functions/push/index.ts");
    expect(push).toContain('.not("held_at", "is", null)\n      .is("released_at", null)\n      .eq("preserve", false)\n      .lt("keep_until", now);');
    expect(push).toContain('await admin.from("posts").select("id").in("id", ids).is("removed_at", null);');
    expect(push).toContain(".update({ released_at: now, author_id: null, media_path: null, thumb_path: null })");
    expect(legal).toContain("then run `18_hold_already_removed.sql`, which holds every photograph removed in the gap.");
    // Item 6 points there when 0045 is skipped.
    const item6 = text.slice(text.indexOf("**0044, 0045, 0047, 0048 and 0049**"), text.indexOf("`supabase/production/17_release_1_2_verify.sql`"));
    expect(item6).toContain("if it does not, skip 0045, stop and ask Claude, and that day make the change that \"The text live since item 5\" (the end of Rollbacks) gives for a skipped 0045.");
  });

  it("keeps the review account's 5 invitations as its own allowance (1.3's script 20 leaves it at 5), and the install address for when 1.1 is live", () => {
    expect(read("supabase/production/10_reviewer_account.sql")).toMatch(/invite_quota = 5\b/);
    const step10 = flat(between(guide(), "### Step 10", "\n---\n"));
    expect(step10).toContain(
      "spends one of the review account's invitations (5, from `10_reviewer_account.sql`; release 1.3's script 20 leaves it at 5)",
    );
    expect(step10).toContain("(`default_invite_quota`, 10 on production until release 1.3's script 20 makes it 50)");
    expect(step10).toContain("Check it has at least 2 left before submitting 1.2 and before submitting 1.3 (`15_house_reach_check.sql` row 16).");
    const asc = JSON.parse(read("eas.json")).submit.production.ios.ascAppId as string;
    expect(step10).toContain(`Once 1.1 is live on the App Store, and not before`);
    expect(step10).toContain(`\`https://apps.apple.com/app/id${asc}\``);
  });

  it("the App Privacy label says presence is Product Interaction, and the form is not in the app", () => {
    const label = flat(between(guide(), "## 3. App Privacy label", "## 4."));
    expect(label).toContain("and the date a member first opens the app each day, used only to count active members");
    expect(label).toContain(
      "The removal request form is on the website, not in the app, so it is not on this label; the Privacy Policy covers it.",
    );
  });
});

describe("the README and INVITES for 1.2", () => {
  it("README never says profiles show FOUNDING MEMBER", () => {
    const readme = flat(read("README.md"));
    expect(readme).not.toMatch(/Profiles show `?FOUNDING MEMBER/i);
    expect(readme).not.toMatch(/founding designation stays on the profile/);
    expect(readme).toContain("Profiles say `MEMBER`");
    expect(readme).toContain('"Founding member" appears only in the welcome note');
    // What the README says profiles show is what the app draws.
    expect(read("src/utils/membership.ts")).toContain('return shown ? `MEMBER · ${formatMemberNumber(memberNo)}` : "MEMBER";');
  });

  it("README describes invitations as links, the default allowance, the pair and 18 or over", () => {
    const readme = flat(read("README.md"));
    expect(readme).not.toMatch(/Approval grants 3 invitation codes|format `ABCD-1234`/);
    expect(readme).toContain("`app_settings.default_invite_quota`");
    expect(readme).toContain("3–64 characters");
    expect(readme).toContain("the inviter and the new member follow each other");
    expect(readme).toContain("18 or over");
    for (const words of ["Paste beside Invitation", "On this day from this iPhone", "`member_days`"]) expect(readme, words).toContain(words);
  });

  it("INVITES.md never offers vercel.app or TestFlight as the install address", () => {
    const invites = read("INVITES.md");
    expect(invites).not.toMatch(/https?:\/\/[^\s)`'"]*vercel\.app/);
    expect(invites).not.toMatch(/\*\.vercel\.app/);
    expect(invites).not.toMatch(/testflight\.apple\.com|TestFlight join URL/i);
    const install = flat(invites.slice(invites.indexOf("`VINTAGE_INSTALL_URL`") - 200, invites.indexOf("`VINTAGE_INSTALL_URL`") + 600));
    const asc = JSON.parse(read("eas.json")).submit.production.ios.ascAppId as string;
    expect(install).toContain(`https://apps.apple.com/app/id${asc}`);
    expect(install).toContain("once 1.1 is live on the App Store");
    // Universal links, Copy and Paste, the pair, and the one join path.
    const text = flat(invites);
    for (const words of [
      "`applinks:vintagesocial.app`",
      "`webcredentials:vintagesocial.app`",
      "`APPLE_TEAM_ID`",
      "Copy invitation",
      "Paste",
      "follow each other",
      "`redeem_invite_link`",
    ]) {
      expect(text, words).toContain(words);
    }
  });

  it("the seed's README says house accounts are seen only by their followers and admins", () => {
    const seed = flat(read("seed/README.md"));
    expect(seed).toContain("they are seen only by members who already follow them, and by admins");
    expect(seed).not.toMatch(/they can be followed and searched/);
  });

  it("the editorial page warns against its checkout line on release 1.2, before the line", () => {
    const page = read("EDITORIAL_FEED_PREVIEW.md");
    const out = page.slice(page.indexOf("## Taking it out of a branch that has it"));
    const warning = out.indexOf("do not run the");
    expect(warning).toBeGreaterThan(0);
    expect(warning).toBeLessThan(out.indexOf("git checkout claude/product-polish -- "));
    for (const file of ["app/(tabs)/index.tsx", "app/settings.tsx", "app/(gate)/invite.tsx", "app.json"]) {
      expect(out.slice(0, out.indexOf("```bash")), file).toContain(`\`${file}\``);
    }
    expect(flat(out.slice(0, out.indexOf("```bash")))).toContain("revert the editorial commits instead");
  });
});

describe("the 1.2 documents, held to the merged code", () => {
  const policy = paragraphs(PRIVACY_POLICY);
  const starting = (start: string) => policy.find((p) => p.startsWith(start)) ?? "";

  it("say the On this day counts are kept on the phone, which is where dayNotices.ts writes them", () => {
    // With the place a reminder names, from 1.4 (a DRAFT for the owner, src/legal/documents.ts).
    expect(starting("On this day reminders.")).toContain("The counts, their years and the place a reminder names are kept on this iPhone");
    expect(read("src/memories/dayCounts.ts")).toContain('const FILE = "day-notices.json";');
    expect(read("src/memories/dayNotices.ts")).toMatch(/writeTallies\(userId, tallies\);/);
  });

  it("say turning On this day off, or signing out, deletes the counts, as Settings and the sign-out do", () => {
    expect(starting("On this day reminders.")).toContain(
      "Turning it off, or signing out, cancels the reminders already set and deletes the counts and places.",
    );
    expect(read("app/settings.tsx")).toMatch(/writeDaySwitch\(userId, false\);\s*forgetDayCounts\(userId\);/);
    const kept = read("src/utils/pushKept.ts");
    expect(kept.slice(kept.indexOf("export async function pushAfterSignedOut"))).toMatch(/await cancelDayNotices\(\);\s*forgetDayCounts\(\);/);
    expect(read("src/memories/dayCounts.ts")).toMatch(/export function forgetDayCounts\(userId\?: string\): void \{/);
  });

  it("say a removed photograph's file is deleted by itself, and what its record keeps after, as 0047 and version 5 do", () => {
    const removed = starting("A photograph the admins remove leaves the club at once");
    expect(removed).toContain("That deletion runs by itself every day.");
    expect(removed).toContain("Once the file is deleted, our record of holding it keeps only whether it was a photograph or a film, and its dates.");
    expect(read("supabase/migrations/0047_removed_photographs_held_privately.sql")).toContain("select cron.schedule('vintage-held-release', '37 5 * * *',");
    expect(read("supabase/functions/push/index.ts")).toContain(".update({ released_at: now, author_id: null, media_path: null, thumb_path: null })");
  });

  it("say the release clears only its own record: the photograph's entry and the removal's record stay with the account, as 0030 and version 5 leave them", () => {
    const removed = starting("A photograph the admins remove leaves the club at once");
    // Only the held record is cleared, so the policy never says nothing anywhere keeps who posted it.
    expect(removed).not.toMatch(/not who posted it|where it was kept/);
    expect(removed).toContain(
      "The photograph’s own entry (who posted it, its caption and place, and where its file was) and the admins’ note of the removal are kept with its member’s account, and deleted with it.",
    );
    // A removal only marks the photograph, and writes the admins' record of it with its author and its id.
    const removal = read("supabase/migrations/0030_removed_once.sql");
    expect(removal).toContain("update public.posts set removed_at = now(), removed_by = v_admin");
    expect(removal).toContain("insert into public.moderation_actions (admin_id, target_profile_id, action, post_id, note)");
    // No migration ever clears a photograph's author, path, caption or place.
    const migrations = readdirSync(path.join(root, "supabase/migrations")).filter((f) => f.endsWith(".sql"));
    for (const file of migrations) {
      expect(read(`supabase/migrations/${file}`), file).not.toMatch(
        /update\s+public\.posts\s+set\s[^;]*\b(author_id|media_path|thumb_path|caption|location|place_id)\s*=/i,
      );
    }
    // The release writes to held_files alone: nothing in it touches posts or moderation_actions but to read.
    const push = read("supabase/functions/push/index.ts");
    const release = push.slice(push.indexOf("async function handleRelease"), push.indexOf("async function handleUnhold"));
    expect(release).toContain('.from("held_files")\n        .update({ released_at: now, author_id: null, media_path: null, thumb_path: null })');
    expect(release.match(/\.update\(/g)).toHaveLength(1);
    expect(release).not.toContain("moderation_actions");
    expect(release).not.toMatch(/\.from\("posts"\)[^;]*\.(update|delete)\(/);
    // Both go with the account: the photograph with its author, the admins' record with the member it is about.
    const schema = read("supabase/migrations/0001_schema.sql");
    expect(schema).toContain("author_id        uuid not null references public.profiles (id) on delete cascade,");
    expect(schema).toContain("target_profile_id uuid not null references public.profiles (id) on delete cascade,");
    expect(schema).toContain("id              uuid primary key references auth.users (id) on delete cascade,");
  });

  it("name every count the opening days feed, as admin_growth counts them", () => {
    expect(starting("Opening the app.")).toContain(
      "used only to count how many members use the club each day, week and month, how many of those post, how many new members open it on three days of their first week, and how many of those also, in that week, post three photographs and follow five members who follow them back.",
    );
    const growth = read("supabase/migrations/0049_presence_and_growth.sql");
    for (const key of [
      "'day', w.day_w",
      "'week_posted', w.week_posted_w",
      "'days_3', case when a.days_n >= 5",
      // Activation (and its rate) needs the three opening days too, with the follows and the photographs.
      "'activated', case when a.activated_n >= 5",
      "count(*) filter (where s.mutual and s.posted and s.opened) as activated_n",
      "(select count(distinct d.day) from public.member_days d",
    ]) {
      expect(growth, key).toContain(key);
    }
  });

  it("say On this day leaves screenshots out, as dayCount counts", () => {
    const onThisDay = starting("On this day reminders.");
    expect(onThisDay).toContain("for photographs taken on the coming days in earlier years, by their dates, leaving out screenshots, and asks iOS");
    expect(onThisDay).not.toContain("by their dates alone");
    const discovery = read("src/darkroom/discovery.ts");
    expect(discovery).toContain('const [all, screenshots, lost] = await Promise.all([lib.count(range), lib.count(range, "screenshot"), lostIn(lib, range)]);');
    expect(discovery).toContain("const counts = await Promise.all(list.map((year) => photographs(lib, around(anniversary(year, month, day), 0))));");
    expect(read("src/memories/dayNotices.ts")).toMatch(/import \{ dayCount,[^}]*\} from "@\/darkroom\/discovery";/);
  });

  it("keep the 18-or-over door as 0048 records it, the waiting room's included", () => {
    const children = policy[policy.indexOf("## Children") + 1];
    expect(children).not.toContain("before your account is made");
    expect(children).toContain("before you join, and we keep that you did, when, and on which of them, with your account.");
    expect(read("supabase/migrations/0048_age_confirmed.sql")).toContain("via text not null check (via in ('apply','invite','waiting_room'))");
    expect(read("app/(gate)/pending.tsx")).toContain('await attestAdult("waiting_room");');
  });

  it("say what the removal form asks for, in the form's own fields", () => {
    expect(starting("If something on VINTAGE shows you")).toContain(
      "where it is, what it shows, and, if you ask for someone else, your relationship to them.",
    );
    const form = read("src/takedown/page.ts");
    for (const label of ["Your email address", "Your full name", "If you act for them, your relationship to them", "Where it is", "What it shows"]) {
      expect(form, label).toContain(`>${label}</label>`);
    }
  });

  it("say a block files no follow but still a note naming nobody, as 0044 does", () => {
    const sql = read("supabase/migrations/0044_invitations_make_a_pair.sql");
    expect(sql).toContain("case when v_blocked then 'Someone joined VINTAGE on your invitation.'");
    for (const doc of [flat(read("README.md")), flat(read("INVITES.md"))]) {
      expect(doc).toMatch(/[Aa]cross a block no follow is filed/);
      expect(doc).not.toMatch(/nothing is filed across a block|across a block nothing is filed/);
    }
  });

  it("no longer say anyone can follow, search or view a house account", () => {
    const readme = flat(read("supabase/production/README.md"));
    expect(readme).not.toContain("They can be followed, searched and viewed like anyone else");
    expect(readme).toContain("From migration 0045 they are seen only by the members who already follow them, by the admins, and by the App Review account");
  });

  it("tie the web page's paste note to the install address, as api/invite.ts draws it", () => {
    const check29 = flat(between(guide(), "29. `/i/<code>` opens the app", "30. "));
    expect(check29).toContain("once `VINTAGE_INSTALL_URL` is set (step 10) it also has Get started, and says to paste it into Invitation");
    expect(read("api/invite.ts")).toMatch(/open && install\s*\?\s*`<a class="cta" href="\$\{escapeHtml\(install\)\}"/);
  });

  it("say a quiet intimate request is still reminded of, as remind_removal_requests does", () => {
    const ops = flat(read("SAFETY_OPERATIONS.md"));
    expect(ops).toContain("An intimate one filed quietly is still reminded of once it is an hour old, and again from 24 hours before its deadline");
    expect(ops).toContain("An intimate request filed quietly (section 6), or one whose first notice never went out, is also sent once it is an hour old. Those marked \"possibly automated\" come after the rest.");
    const sql = read("supabase/migrations/0046_removal_requests_reach_the_admins.sql");
    expect(sql).toContain("update public.reports set pushed_at = null, reminded_at = now() where id = v_id;");
    expect(sql).toContain("or (r.reminded_at is null and (r.pushed_at is null or r.pushed_at = r.created_at) and r.created_at < now() - interval '1 hour'))");
    expect(sql).toContain("order by coalesce(q.suspect, false), (r.reminded_at is null) desc, r.remove_by");
  });

  it("give the review code's real length, and the notes still fit with it", () => {
    expect(read("supabase/migrations/0012_invite_links.sql")).toMatch(/for i in 1\.\.12 loop/);
    expect(read("supabase/production/10_reviewer_account.sql")).toContain("public.random_invite_slug()");
    const notes = reviewNotes();
    const pasted = notes.replace("REVIEW-CODE", "x".repeat(12));
    expect(pasted.length).toBeLessThanOrEqual(4000);
    expect(flat(guide())).toContain(`so the notes as pasted are ${pasted.length.toLocaleString("en-US")}`);
  });
});

describe("the age rating after build 64's rejection (Guideline 2.3.6)", () => {
  it("answers parental controls and age assurance No, and leaves Age Suitability URL empty", () => {
    const doc = flat(guide());
    expect(doc).toContain("Age assurance **No** as well, in 1.2 and every later version.");
    expect(doc).toContain("so it is not age assurance. Leave **Age Suitability URL** empty");
    expect(doc).toContain("parental controls and age assurance **No**, Age Suitability URL empty, and keep 18+.");
    // The old advice to answer Yes for a box people tick themselves is gone.
    expect(doc).not.toMatch(/counts a box the person ticks themselves, answer Yes/);
  });

  it("does not say the notes' 18 and over box confirms anyone's age", () => {
    const doc = flat(guide());
    expect(doc).not.toContain("both ways in ask each person to confirm it");
    // From 1.3 the notes say so plainly, as Age Assurance No does.
    expect(flat(reviewNotes())).toContain("an “I am 18 or over” box, a self-declaration that checks nothing.");
    expect(flat(between(guide(), "**App Review notes (paste):**", "\n> "))).toContain(
      "the 18 or over box (a self-declaration that checks nothing, which is why the age rating answers Age Assurance No, as App Review accepted for build 64)",
    );
  });
});
