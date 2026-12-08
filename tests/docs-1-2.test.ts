import { readFileSync } from "node:fs";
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
    expect(indexOf("Diagnostics.")).toBe(indexOf("Opening the app.") + 1);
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
    // (e2) The one exception, straight after the deletion paragraph, which is unchanged.
    expect(policy[indexOf("As a member you can") + 1]).toBe("Photographs the admins removed are the one exception: see “Who can see what”.");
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
      "`supabase/production/16_removal_request_key.sql`",
      "`0046_removal_requests_reach_the_admins.sql`",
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

  it("keeps the review account's 5 invitations as its own allowance, and the install address for when 1.1 is live", () => {
    expect(read("supabase/production/10_reviewer_account.sql")).toMatch(/invite_quota = 5\b/);
    const step10 = flat(between(guide(), "### Step 10", "\n---\n"));
    expect(step10).toContain("spends one of the review account's 5 invitations");
    expect(step10).toContain("Check it has at least 2 left before submitting 1.2 (`15_house_reach_check.sql` row 16).");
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
