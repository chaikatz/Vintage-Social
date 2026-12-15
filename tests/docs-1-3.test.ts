import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HOUSE_RULES, LEGAL_UPDATED, PRIVACY_POLICY, TERMS_OF_USE } from "@/legal/documents";
import { code } from "./helpers/screenSource";

/**
 * Release 1.3's words: the Privacy Policy and Terms that go on the web
 * before the app is released, the Home card that says what is new, the
 * launch guide's release order and review notes, and the README, INVITES
 * and SAFETY_OPERATIONS pages, held to what 1.3 does. Text only: whether
 * the admins' launch tools are in the branch is for their own tests.
 */

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const flat = (s: string) => s.replace(/^> ?/gm, "").replace(/\s+/g, " ");
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  expect(from, `"${start}"`).toBeGreaterThanOrEqual(0);
  const to = text.indexOf(end, from + start.length);
  return text.slice(from, to < 0 ? undefined : to);
};
const guide = () => read("APP_STORE_LAUNCH.md");

/** The review notes as App Store Connect counts them (as tests/docs-1-2.test.ts does). */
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

describe("the Privacy Policy for 1.3", () => {
  const policy = PRIVACY_POLICY.split(/\n\n+/);
  const indexOf = (start: string) => policy.findIndex((p) => p.startsWith(start));

  it("says who you know inside is read by the person who decides, and which names are members'", () => {
    expect(policy[indexOf("Your application.")]).toBe(
      "Your application. If you apply for membership, the answers you give — who you are, where your photographs live online, what you photograph, and who sent you or, from version 1.3, who you know inside — are read by a person who decides on your membership. From version 1.3, where you name members by their usernames, that person also sees which of the names are members’ usernames; the app does not tell those members that you named them. Your application is kept with your account as the record of that decision, whatever it was, and is deleted with your account.",
    );
  });

  it("says what a circle is, after Who invited you", () => {
    expect(indexOf("Circles.")).toBe(indexOf("Who invited you.") + 1);
    expect(policy[indexOf("Circles.")]).toBe(
      "Circles. VINTAGE opens to one circle of friends at a time. From version 1.3, admins may note against a member’s account which circle they belong to. Only admins see it, and it is deleted with your account. Nothing about circles is kept about anyone who is not a member.",
    );
  });

  it("says what a new member's first week counts, after Opening the app, and never from opening days", () => {
    expect(indexOf("Your first week.")).toBe(indexOf("Opening the app.") + 1);
    expect(policy[indexOf("Your first week.")]).toBe(
      "Your first week. From version 1.3, for each member who joined in the last 30 days, admins see three numbers from that member’s first seven days: how many members they follow who follow them back, how many photographs the members they follow had posted, and how many photographs they posted themselves. They are worked out from follows and posts, so that someone can help a new member find their friends; never from the days you open the app, or from what you look at.",
    );
    // Opening the app still says what the opening days are used for, and for nothing else; its "never who" is of
    // the opening days, as the first week's numbers are a member's own.
    expect(policy[indexOf("Opening the app.")]).toContain("These notes are used only to count how many members use the club");
    expect(policy[indexOf("Opening the app.")]).toContain(
      "Admins see only those totals, never who opened the app on which days, and a total smaller than five is not shown.",
    );
    expect(PRIVACY_POLICY).not.toContain("Admins see only those totals, never who,");
  });

  it("names the review account's photographs where Wikimedia is named", () => {
    expect(policy[indexOf("Data is stored with Supabase")]).toContain(
      "The photographs of the house accounts, and of the account Apple’s reviewers use, are loaded from Wikimedia Commons, whose servers see your phone’s network address as any website would; nothing else is sent to Wikimedia.",
    );
    expect(PRIVACY_POLICY).not.toContain("The house accounts’ photographs are loaded");
  });

  it("says “from version 1.3” wherever it names something only the 1.3 app does", () => {
    for (const start of ["Your application.", "Circles.", "Your first week."]) {
      expect(policy[indexOf(start)], start).toMatch(/from version 1\.3/i);
    }
  });

  it("keeps LEGAL_UPDATED in the card's form", () => {
    expect(LEGAL_UPDATED).toMatch(/^(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}$/);
  });
});

describe("the Home card for 1.3", () => {
  it("says what is new in the policy, in these words", () => {
    expect(code("src/components/PolicyNews.tsx")).toContain(
      '"VINTAGE now notes the date you open the app, not the time, to count how many members use it; admins see only totals. A photograph the admins remove is kept privately for 90 days, or longer when the law requires it, even if its member deletes their account. On this day can now remind you of photographs on this iPhone, if you turn it on in Settings: it works that out on the phone and sends us nothing about your library. Admins can now note which circle of friends a member belongs to; only they see it. For each new member’s first week they see how many members follow them back, how many photographs the members they follow posted, and how many they posted, never what anyone opens or looks at. Each invitation is now for one person, and we keep who made it and who used it. Notices of new photographs come at most once an hour. When the admins delete an account, we keep that they did and why, never its name. A forgotten password is reset by an email sent through our email provider. And the three house rules are now in the Terms of Use, and in Settings."',
    );
  });
});

describe("the 1.3 words, in the owner's voice", () => {
  it("never say exclusive, and never exclaim", () => {
    const words = [
      PRIVACY_POLICY,
      TERMS_OF_USE,
      ...HOUSE_RULES,
      code("src/components/PolicyNews.tsx"),
      code("src/components/gate/HouseRules.tsx"),
      code("app/house-rules.tsx"),
      code("app/(gate)/pending.tsx"),
      code("app/(gate)/apply.tsx"),
      code("app/invites.tsx"),
    ];
    for (const text of words) {
      expect(text).not.toMatch(/exclusive/i);
      // An exclamation mark in words, not in code (!==, !x).
      expect(text).not.toMatch(/[A-Za-z’.)]!(\s|"|$)/);
    }
    for (const text of [PRIVACY_POLICY, TERMS_OF_USE]) expect(text).not.toContain("!");
  });
});

describe("the launch guide for 1.3", () => {
  const step4 = () => between(guide(), "### Step 4", "### Step 5");
  const release = () => between(step4(), "#### Release 1.3", "### Step 5");

  it("comes after Release 1.2 and its warning, and leaves Release 1.2 as it was", () => {
    const text = step4();
    expect(text.indexOf("#### Release 1.3")).toBeGreaterThan(text.indexOf("Never run anything against `omvezsrkjizxdfeogccw`"));
    expect(text.indexOf("#### Release 1.2")).toBeLessThan(text.indexOf("Never run anything against"));
    expect(text.match(/Never run anything against/g)).toHaveLength(1);
  });

  it("runs 1.3 in its order: the website, the email, 0050 to 0053, then 19, 20, 21 and, on later days, 23 and 22", () => {
    const text = flat(release());
    const order = [
      "**The website, with the 1.3 Privacy Policy and Terms.** Production only.",
      "**Email for new passwords.** Before 1.3 goes to App Review",
      "**`0050_one_circle_at_a_time.sql`**",
      "**`0051_a_no_holds_and_admins_delete.sql`**",
      "**`0052_one_notice_of_new_photographs_an_hour.sql`**",
      "**`0053_one_invitation_one_person.sql`**",
      "**`0054_a_closed_link_stays_closed.sql`**",
      "`supabase/production/19_reviewer_posts.sql`",
      "`supabase/production/20_invitation_allowance.sql`",
      "`supabase/production/21_release_1_3_verify.sql`",
      "`supabase/production/23_shared_links_until.sql`",
      "`supabase/production/22_close_founding.sql`",
    ];
    const at = order.map((words) => text.indexOf(words));
    for (const [i, n] of at.entries()) expect(n, order[i]).toBeGreaterThanOrEqual(0);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(text).toContain("32 rows, every `ok` true");
    // The shared links close on a day the owner chooses, never before 1.3 is on the App Store.
    expect(text).toContain("**The day the shared links close:**");
    expect(text).toContain("never before 1.3 is on the App Store");
    expect(text).toContain("**The day circle two opens:**");
    expect(text).toContain("Founding is unchanged: `select public.founding_member_limit();` as the owner reads 10000.");
    expect(text).toContain("never from the 1.3 branch, which would put the 1.3 text live too early");
    // The names of people who are not members are never written to the server.
    expect(text).toContain("Keep the names of people who are not yet members on your own laptop, never on the server");
    // Fifty for every member (20), and no later step down to three.
    expect(text).toContain(
      "Every member is given 50 invitations: new members from now on, and every approved member who is not a house account and has fewer is raised to 50. Read its second table: members an admin took down (house rule II) are left as they are; decide each in Admin → Members. The App Review account keeps its 5. No note is filed, but members still on build 64 (1.1) or 1.2 see their new number on Invitations until they update; the 1.3 app shows none. Until item 12 closes them, a member's shared link from before 1.3 lets in as many as their allowance, now 50: take down any member whose link is posted where anyone can find it (house rule II) before running this.",
    );
    expect(text).not.toContain("Nobody is told; the 1.3 app shows members no number.");
    // The store's description promises no number of invitations.
    expect(flat(between(guide(), "**Description:**", "**Keywords"))).not.toContain("a few invitations");
    expect(flat(between(guide(), "**Description:**", "**Keywords"))).toContain(
      "Every member receives a permanent membership number, and invitations to give to people they know, one person each.",
    );
    expect(text).not.toMatch(/Invitations per member →|circle one is full|circle one joins/);
    expect(text).toContain("**20:** its header's undo: everyone raised goes back to what they had, and the default to 10.");
  });

  it("gives each way back, and the words live since item 1 that a way back makes untrue", () => {
    const text = flat(release());
    const back = text.slice(text.indexOf("**Rollbacks.**"));
    for (const item of ["**0050:**", "**0053:**", "**19:**", "**20:**", "**23:**", "**22:**"]) expect(back, item).toContain(item);
    const legal = back.slice(back.indexOf("**The text live since item 1.**"));
    expect(legal).toContain("run `npm run build:legal`, commit, and run `npx vercel --prod` from `claude/release-1.3`.");
    expect(legal).not.toContain("from the merged branch");
    expect(legal).toContain('take out the Privacy Policy\'s paragraphs that start "Circles." and "Your first week."');
    expect(PRIVACY_POLICY).toContain("\n\nCircles. ");
    expect(PRIVACY_POLICY).toContain("\n\nYour first week. ");
    expect(legal).toContain('take out "; the review account has three of its own, from Wikimedia Commons too"');
    expect(flat(reviewNotes())).toContain("; the review account has three of its own, from Wikimedia Commons too.");
  });

  it("dates step 3 and the phone's legal check by LEGAL_UPDATED, and names the 1.3 pages", () => {
    const step3 = flat(between(guide(), "### Step 3", "### Step 4"));
    expect(step3).toContain(`"Last updated ${LEGAL_UPDATED}"`);
    expect(step3).toContain('(from the 1.3 text) "Circles." and "Your first week."');
    expect(step3).toContain('(from the 1.3 text) "House rules"');
    expect(flat(between(guide(), "## 6. On your iPhone", "## 7."))).toContain(`dated ${LEGAL_UPDATED}`);
  });

  it("checks the 1.3 build on the phone, in the app's words", () => {
    // 1.3's checks end where 1.4's begin (tests/docs-1-4.test.ts).
    const phone = flat(between(guide(), '**Release 1.3 (1.3 only, after step 4\'s "Release 1.3")**', "\n**Release 1.4"));
    expect(phone).toMatch(/^\*\*Release 1\.3[^*]*\*\* 38\. /);
    for (const words of [
      '"Who do you know inside?"',
      '"Their usernames, if you know them."',
      ...HOUSE_RULES.map((rule, i) => `"${["I", "II", "III"][i]}. ${rule}`),
      '"By accepting you agree to the Terms of Use and Privacy Policy."',
      "Settings → House rules, just above Privacy Policy",
      '"Each invitation lets one person in. Make one for someone you know, and send it to them. One nobody uses lapses after 30 days.", and shows no number',
      '"That invitation has been used. Each one lets in one person: ask the member who sent it for another."',
      // A used invitation's link on the card names nobody (invite_link_owner), so the card says it isn't open.
      'Its link, opened signed out on a second phone or after signing out: the card says "That invitation isn’t open. Check it against what you were sent: each invitation lets in one person, and the member who sent it may have cancelled it." Entered from a waiting applicant\'s screen it says',
      '"Cancel this invitation?"',
      '"Not yet" and "VINTAGE opens one circle at a time, and yours isn’t open yet."',
      'still reads "Not this time"',
      '"Known to @<your username>"',
      "Give 50 more",
      '"The admins have given you 50 more invitations."',
      'PRIVACY POLICY card on Home again, "What is new."',
      'Sign in → "Forgot your password?" (under Password)',
      '"If an account uses that email, a link to choose a new password is on its way. It works once, within the hour."',
      'VINTAGE opens on "Choose a new password"',
      '"That link has expired or has already been used. Ask for a new one: Sign in, then Forgot your password?"',
    ]) {
      expect(phone, words).toContain(words);
    }
    expect(flat(guide())).toContain("On the 1.3 build, the checks at the end of section 6 (38 to 45).");
    expect(phone).toMatch(/ 45\. A forgotten password /);
    expect(phone).not.toMatch(/ 46\. /);
  });

  it("names all five migrations, and keeps room in the review account's 5 before 1.3 is submitted", () => {
    const summary = flat(between(guide(), "**For 1.3: the door", "\n---\n"));
    expect(summary).toContain("with migrations 0050 to 0054, push function version 6, production scripts 19 to 23");
    expect(summary).not.toContain("0050 to 0053");
    expect(summary).toContain(
      "The review account has at least 2 invitations left (`15_house_reach_check.sql` row 16, which from 1.3 also counts the invitations it made that nobody has used yet).",
    );
    const step10 = flat(between(guide(), "### Step 10", "\n---\n"));
    expect(step10).toContain("each one nobody has used yet holds one of its 5 until it is cancelled or lapses (30 days)");
    expect(step10).toContain("but it lets people in only while the review account has invitations left");
    expect(step10).toContain(
      "To free places without raising the 5, sign in as the review account and cancel what is under Not used yet (Invitations → Cancel), or delete throwaway accounts that joined with it",
    );
    // The preface says how far "kept open" goes; the notes' own words, and their length, are unchanged.
    const preface = flat(between(guide(), "**App Review notes (paste):**", "\n> "));
    expect(preface).toContain("REVIEW-CODE itself cannot be closed, from 0054, and lets people in while the review account has invitations left: step 10");
    expect(preface).not.toContain("kept open for review, from 0054");
  });

  it("says the App Privacy label does not change for 1.3", () => {
    const label = flat(between(guide(), "## 3. App Privacy label", "## 4."));
    expect(label).toContain("Release 1.3 changes nothing on this label.");
  });
});

describe("the review notes for 1.3", () => {
  it("say the review account has photographs of its own, and fit, with their length stated", () => {
    const notes = reviewNotes();
    // From 1.4, Movie too (tests/docs-1-4.test.ts has the rest of 1.4's words).
    expect(flat(notes)).toContain(
      "Profile shows your photographs by date, as a Timeline, as Eras, on a Map, by Places and as a Movie; the review account has three of its own, from Wikimedia Commons too.",
    );
    expect(notes.length).toBeLessThanOrEqual(3999);
    const preface = flat(between(guide(), "**App Review notes (paste):**", "\n> "));
    // From 1.4 the text is 1.4's; 1.3's is kept where the preface says.
    expect(preface).toContain("The text below is the one for 1.4");
    expect(preface).toContain("the 1.3 text, 3,988 characters, is release 1.3's at `09ee041`");
    expect(preface).toContain("the review account has three of its own once `19_reviewer_posts.sql` has run");
    expect(preface).not.toContain("starts with none of its own");
    const stated = preface.match(/it is ([\d,]+) characters with REVIEW-CODE as written, so it fits with a code of up to (\d+) characters/);
    expect(stated).toBeTruthy();
    expect(Number(stated![1].replace(/,/g, ""))).toBe(notes.length);
    expect(Number(stated![2])).toBe(4000 - notes.length + "REVIEW-CODE".length);
    expect(preface).toContain(`so the notes as pasted are ${(notes.length + 1).toLocaleString("en-US")};`);
    // "a photograph you posted" is still how a print is reached.
    expect(flat(notes)).toContain("for a photograph you posted (paper plane → Share outside VINTAGE → Share the print or film)");
  });
});

describe("from 1.1 to 1.3, with 1.2 not released on its own", () => {
  const combined = () => between(guide(), "## From 1.1 to 1.3 (1.2 is not released on its own)", "\n---\n");
  const stage = (name: string, next: string) => between(combined(), name, next);

  it("comes before section 1, and the top of the guide points to it", () => {
    const doc = guide();
    expect(doc.indexOf("## From 1.1 to 1.3 (1.2 is not released on its own)")).toBeLessThan(doc.indexOf("## 1. Where things stand"));
    expect(doc.indexOf("## From 1.1 to 1.3 (1.2 is not released on its own)")).toBeGreaterThan(doc.indexOf("**For 1.3: the door"));
    expect(flat(doc.slice(0, doc.indexOf("**Done on 8 November**")))).toContain(
      'The order for that is "From 1.1 to 1.3", just before section 1. It replaces "For 1.2" and "For 1.3" below.',
    );
    for (const old of ["**For 1.2: the invite loop", "**For 1.3: the door"]) {
      expect(flat(between(doc, old, "\n\n")), old).toContain('Superseded by "From 1.1 to 1.3", just before section 1');
    }
  });

  it("asks the owner's OK for every production step, the SQL that only reads included", () => {
    const text = flat(combined());
    const sql = text.split(/(?=\*\*[A-F]\d+\. )/).filter((step) => /^\*\*[A-F]\d+\. SQL:/.test(step));
    expect(sql.map((step) => step.slice(2, step.indexOf(". ")))).toEqual(["B3", "B4", "B5", "B7", "B8", "B9", "B10", "B11", "B12", "B13", "C3", "E2", "E5", "F1", "F3"]);
    for (const step of sql) expect(step, step.slice(0, 40)).toContain("Owner's OK required");
    // C3 runs two: the password SQL step 6 prints, and script 15 again.
    expect(text).toContain("**C3. SQL: step 6's password, then `15_house_reach_check.sql`**:");
    expect(flat(between(guide(), "### Step 6", "### Step 7"))).toContain("Paste the printed SQL into Supabase → Vintage-Production → **SQL Editor**");
    for (const step of ["**B2.", "**B6.", "**B14.", "**C1.", "**E1."]) {
      expect(text.slice(text.indexOf(step), text.indexOf("**", text.indexOf(step) + step.length + 40)), step).toContain("Owner's OK required");
    }
    expect(text).toContain("### Stage D · Thursday 17 December: submit (owner's OK required)");
  });

  it("deploys the website from release-1.1 until the one deploy, from release-1.3 after it, never from release-1.2", () => {
    const text = flat(combined());
    expect(text).toContain("**The website's branch.** `claude/release-1.1` until the combined deploy (B6 below), `claude/release-1.3` after it. Never `claude/release-1.2`.");
    expect(text).toContain('This one deploy is "Release 1.2" item 5 and "Release 1.3" item 1 together.');
    expect(text).toContain("**E4.** From now on, website deploys come only from `claude/release-1.3`.");
    expect(flat(between(guide(), "### Step 3", "### Step 4"))).toContain("Never deploy from `claude/release-1.2`.");
  });

  it("checks the push function by its code, as the code says it, before 0047, 0051 and 0052", () => {
    const text = flat(combined());
    expect(text).toContain("Check it by its code, not its version number");
    expect(text).toContain('Check the deployed `index.ts` opens with "One function, nine doors" and has the `purge` and `post_digest` cases.');
    const push = read("supabase/functions/push/index.ts");
    expect(push).toContain("// One function, nine doors:");
    expect(push).toContain('case "purge":');
    expect(push).toContain('case "post_digest":');
    const b = stage("### Stage B", "### Stage C");
    expect(b.indexOf("**B2. The push function")).toBeLessThan(b.indexOf("**B7. SQL: 0044, 0045, 0047"));
    expect(b.indexOf("**B7. SQL: 0044, 0045, 0047")).toBeLessThan(b.indexOf("**B10. SQL: 0050; 0051**"));
    expect(b.indexOf("**B4. SQL: 0046**")).toBeLessThan(b.indexOf("**B6. The website**"));
    expect(b.indexOf("**B6. The website**")).toBeLessThan(b.indexOf("**B7. SQL: 0044, 0045, 0047"));
  });

  it("leaves presence_since and scripts 20, 22 and 23 for after 1.3 is released, and Confirm email off for good", () => {
    const b = flat(stage("### Stage B", "### Stage C"));
    expect(b).toContain("Not in stage B: `presence_since`, and scripts 20, 22 and 23.");
    expect(b).not.toMatch(/20_invitation_allowance|22_close_founding|23_shared_links_until/);
    expect(b).toContain("**Confirm email stays off.**");
    const e = flat(stage("### Stage E", "### Stage F"));
    expect(e).toContain("**E2. SQL: set `presence_since`**");
    expect(e).toContain("**E5. SQL: `20_invitation_allowance.sql`**");
    expect(e).toContain("Release day is the earliest it can run");
    const f = flat(stage("### Stage F", "**What waits"));
    expect(f).toContain("**F1. SQL: `23_shared_links_until.sql`** (\"Release 1.3\" item 12), on the day announced, once most members are on 1.3, and before circle one opens.");
    expect(f).toContain("**F3. SQL: `22_close_founding.sql`** (\"Release 1.3\" item 13), only on the day circle two opens.");
    expect(flat(combined())).toContain("**Always.** Never turn Confirm email on.");
  });

  it("merges the 1.2 and 1.3 lists: the team id, the OWNER lines, the age rating, checks 27 to 45, no 1.2.0", () => {
    const list = flat(stage("### Before 1.3 is submitted", "### Stage A"));
    for (const words of [
      "do not create a 1.2.0 version",
      "`APPLE_TEAM_ID` on Vercel",
      "Associated Domains capability",
      "fill in its `OWNER: ` lines",
      "parental controls and age assurance **No**, Age Suitability URL empty, and keep 18+.",
      "section 6's checks 1 to 20 and 27 to 45 (27 to 37 were 1.2's, 38 to 45 are 1.3's; 21 to 26 are for 1.1 only)",
      "`15_house_reach_check.sql` row 16",
      "What's New for 1.3.0",
      "Screenshot 8 retaken on the 1.3 TestFlight build",
      "Step 8's build from `claude/release-1.3`",
      // The plan's O7: the owner is asked, and A1 covers it ("The owner's items in the list above").
      "decide whether to put the default for new members (`default_invite_quota`) back to 10 until 1.3 is released.",
      "until script 23 (F1) a 1.1 shared link of theirs that leaks can let in that many.",
      "A production change: Owner's OK required. Script 20 (E5) sets 50 again.",
    ]) {
      expect(list, words).toContain(words);
    }
    expect(flat(stage("### Stage A", "### Stage B"))).toContain("**A1.** The owner's items in the list above");
    // Script 21's row 14 then reads 10 until script 20, and B12 says so.
    const b12 = flat(stage("**B12.", "**B13."));
    expect(b12).toContain('If the owner put it back to 10 ("Before 1.3 is submitted"), row 14 reads 10 and is not ok: that is expected until E5.');
    expect(read("supabase/production/21_release_1_3_verify.sql")).toContain("select 14, 'the invitations a new member is given (20_invitation_allowance.sql)',");
    expect(read("TESTFLIGHT.md")).toContain("| Version | `1.3.0` (`app.json`; 1.1.0 is build 64; 1.2.0 is never submitted) |");
    // TESTFLIGHT.md still records 1.3.0, the version its steps were written
    // for; the app itself is 1.3.1 now, the TestFlight build after it
    // (tests/door-1-3.test.ts).
    expect(read("app.json")).toContain('"version": "1.3.1"');
  });
});

describe("the store text for 1.3.0", () => {
  it("has What's New, true of 1.3 as built, and the description and screenshot 8 to replace", () => {
    const whatsNew = flat(between(guide(), "**What's New in 1.3.0 (paste):**", "**Description:**"));
    for (const words of [
      "Invitations are now for one person each: make one for someone you know and send it to them; one nobody uses lapses after 30 days.",
      "Sign in now has Forgot your password?, which emails a link to choose a new one.",
      "Notices of new photographs come at most once an hour.",
      "Only the member who posted a photograph can share it outside VINTAGE.",
      "VINTAGE is for people 18 and over; joining asks you to tick “I am 18 or over”.",
      "It covers 1.2 as well, since 1.2 is not released on its own.",
    ]) {
      expect(whatsNew, words).toContain(words);
    }
    // 1.1 had no Forgot your password?, so it does not "now" send anything.
    expect(whatsNew).not.toContain("Forgot your password? now sends");
    // The box is a self-declaration that checks nothing (age assurance is No): never "confirm", as build 64's notes once said.
    expect(whatsNew).not.toContain("joining asks you to confirm it");
    expect(whatsNew).not.toMatch(/confirm/i);
    expect(flat(guide())).toContain("both ways in have an “I am 18 or over” box, a self-declaration that checks nothing.");
    expect(whatsNew).not.toContain("!");
    expect(whatsNew.length).toBeLessThan(4000);
    expect(code("app/(gate)/sign-in.tsx")).toContain("Forgot your password?");
    expect(code("app/invites.tsx")).toContain("One nobody uses lapses after 30 days.");
    expect(flat(between(guide(), "**Description:**", "**Keywords"))).toContain("for 1.3.0, paste this one");
    expect(flat(between(guide(), "## 5. Screenshots", "## 6."))).toContain("For 1.3, retake 8 on the 1.3 TestFlight build and replace the old one");
  });
});

describe("the README, INVITES and SAFETY_OPERATIONS for 1.3", () => {
  it("README says the house rules, the setting behind founding, the door's words and Launch", () => {
    const readme = flat(read("README.md"));
    for (const words of [
      "admin/ dashboard · applications · reports · members · growth · launch",
      "house-rules.tsx the three house rules (Settings)",
      "From 1.3 the invitation and the application show the three house rules beneath the line that says what accepting or applying agrees to (`src/components/gate/HouseRules.tsx`; the words are `HOUSE_RULES` in `src/legal/documents.ts`)",
      "Founding means you were in the first room.",
      "a setting since 0050 (`app_settings.founding_member_limit`, read by `founding_member_limit()`): 10,000 until the owner closes it with `supabase/production/22_close_founding.sql` on the day circle two opens",
      'an optional "Who do you know inside?"',
      "production holds 10 until release 1.3's step sets 50 for every member (`supabase/production/20_invitation_allowance.sql`)",
      'From 1.3 a waitlisted applicant\'s screen says "Not yet. VINTAGE opens one circle at a time, and yours isn’t open yet."',
      "is only for an impersonation or spam, and from 0051 a rejected account cannot take up a member's invitation either, as a suspended one cannot. Someone under 18 is not rejected but deleted (Moderation, below).",
      "From 1.3 admins can also delete an account that is not an admin's or a house account's: Admin → Members → Delete, shown only for an account that is not approved (a member is suspended first), or Delete account on an application that is not approved.",
      "being known never moves an application up the list",
      "Nothing refills a member's invitations by itself: an admin gives a member more (Admin → Launch, or Members → Invites).",
      "Launch (1.3). Admin → Launch (`app/admin/launch.tsx`, `admin_launch()`, 0050)",
      "never from opening days or anything a member looks at",
    ]) {
      expect(readme, words).toContain(words);
    }
    expect(readme).not.toContain("The first **10,000** are founding members, permanently.");
    expect(readme).not.toContain("does not refill; that is the whole mechanism");
    expect(readme).not.toContain("optional inviter,");
    expect(readme).not.toMatch(/circle one joins|The count is small/);
  });

  it("INVITES says each invitation is for someone you know, and how many is the admins' setting", () => {
    const invites = flat(read("INVITES.md"));
    expect(invites).not.toContain("A link you shared into a group chat and nobody used costs you nothing.");
    expect(invites).toContain('Each invitation is for someone you know, sent to them: the house rules (from 1.3, in Settings and the Terms of Use) say "Invite people you know. Never post your link."');
    const many = flat(between(read("INVITES.md"), "## How many", "\n## "));
    expect(many).toContain("The allowance is the admins' setting, not the app's");
    expect(many).toContain("`app_settings.default_invite_quota`");
    expect(many).toContain("From release 1.3 production gives every member 50");
    // Builds 1.1 and 1.2 show their member "N invitations left · X of N taken up": never "only admins see it".
    expect(many).toContain(
      "The number is for admins: the 1.3 app shows a member none (builds 1.1 and 1.2 still show theirs, and Give more tells the member how many more).",
    );
    expect(many).not.toContain("only admins see it");
    // Until the shared links close, an old link lets in as many as the allowance.
    expect(many).toContain("a member's shared link from before 1.3 lets in as many as their allowance, now 50");
    expect(many).not.toMatch(/circle one joins|then 3/);
    expect(many).toContain("(`admin_set_invite_quota`, 0016)");
    expect(invites).toContain("| `app/admin/launch.tsx` |");
  });

  it("SAFETY_OPERATIONS says how long an application waits, who is told Not yet, and that someone under 18 is deleted", () => {
    const doc = read("SAFETY_OPERATIONS.md");
    const duty = flat(doc.slice(doc.indexOf("\n## 1. "), doc.indexOf("\n## 2. ")));
    expect(duty).toContain(
      "Applications are answered within 7 days. Admin → Applications shows how long each has waited and marks one from its fifth day; Admin → Launch counts them.",
    );
    expect(duty).toContain(
      'Not yet is the answer for anyone whose circle is not open: Waitlist, and their screen says "Not yet. VINTAGE opens one circle at a time, and yours isn’t open yet." Reject, which says "Not this time", is only for an impersonation or spam.',
    );
    expect(duty).toContain(
      "Someone under 18 is not rejected but deleted: Delete account on their application, or for a member already let in, Admin → Members → Suspend, then Delete, reason Under 18, confirmed twice. Their account is suspended at once and deleted, with everything of theirs, within a few minutes; the Privacy Policy and the Terms say an under-18 account is suspended and deleted.",
    );
    expect(duty).not.toMatch(/only for someone under 18/);
    expect(duty).not.toContain("!");
  });
});

describe("the email that resets a password, and an iPhone with 1.2", () => {
  const SENTENCE = "If the link opens VINTAGE without asking for a new password, update VINTAGE from the App Store, or press and hold the link and choose Open in Safari.";

  it("says, in the template, what to do when 1.2 opens at Home", () => {
    const template = between(guide(), "**Authentication** → **Email Templates** → **Reset password**.", "```\n");
    const body = between(guide(), "```html", "```\n");
    expect(template).toContain("Subject `Choose a new password for VINTAGE`.");
    expect(body).toContain(`<p>${SENTENCE}</p>`);
    expect(body.indexOf(SENTENCE)).toBeGreaterThan(body.indexOf("Choose a new password</a></p>"));
  });

  it("and the production README's pointer says the same", () => {
    expect(flat(read("supabase/production/README.md"))).toContain(`The template's second paragraph says: "${SENTENCE}"`);
  });
});
