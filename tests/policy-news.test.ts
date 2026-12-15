import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LEGAL_UPDATED, PRIVACY_POLICY } from "@/legal/documents";
import { legalDate, policyNewsDue, policyNewsText } from "@/utils/legalDate";

/**
 * What is new in the Privacy Policy, said once on each phone to the
 * members let in before it changed, as 1.1 said once that Where could
 * suggest places (tests/place-suggestions.test.ts).
 */

describe("the date the documents were last changed", () => {
  it("reads LEGAL_UPDATED's form by month name, as midnight UTC that day", () => {
    expect(legalDate("December 4, 2026")?.toISOString()).toBe("2026-12-04T00:00:00.000Z");
    expect(legalDate("January 31, 2027")?.toISOString()).toBe("2027-01-31T00:00:00.000Z");
    expect(legalDate("february 29, 2028")?.toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(legalDate(" May 1,2027 ")?.toISOString()).toBe("2027-05-01T00:00:00.000Z");
  });

  it("reads the date the app ships with", () => {
    const date = legalDate(LEGAL_UPDATED);
    expect(date).not.toBeNull();
    expect(date!.getUTCHours()).toBe(0);
  });

  it("reads nothing that is not that form, or not a day", () => {
    for (const text of ["", "2026-12-04", "4 December 2026", "Decembre 4, 2026", "December 4 2026", "February 30, 2027", "February 29, 2027", "June 31, 2027", "December, 2026"]) {
      expect(legalDate(text), text).toBeNull();
    }
  });

  it("is never left to Date.parse, which Hermes does not trust with that form", () => {
    const src = readFileSync(path.resolve(import.meta.dirname, "..", "src/utils/legalDate.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(src).not.toMatch(/Date\.parse|new Date\(text\)|new Date\(updated\)/);
  });
});

describe("whether the card is due", () => {
  const updated = "December 4, 2026";

  it("is due to a member let in before the change, until it is seen on this phone", () => {
    expect(policyNewsDue({ approvedAt: "2026-11-02T10:00:00+00:00", seen: false, updated })).toBe(true);
    expect(policyNewsDue({ approvedAt: "2026-12-03T23:59:59.999+00:00", seen: false, updated })).toBe(true);
    expect(policyNewsDue({ approvedAt: "2026-11-02T10:00:00+00:00", seen: true, updated })).toBe(false);
  });

  it("is not for a member let in since: they agreed to it as it is", () => {
    expect(policyNewsDue({ approvedAt: "2026-12-04T00:00:00+00:00", seen: false, updated })).toBe(false);
    expect(policyNewsDue({ approvedAt: "2027-01-10T12:00:00+00:00", seen: false, updated })).toBe(false);
  });

  it("tells nobody anything without a date of approval, or a date that reads", () => {
    expect(policyNewsDue({ approvedAt: null, seen: false, updated })).toBe(false);
    expect(policyNewsDue({ approvedAt: undefined, seen: false, updated })).toBe(false);
    expect(policyNewsDue({ approvedAt: "soon", seen: false, updated })).toBe(false);
    expect(policyNewsDue({ approvedAt: "2026-11-02T10:00:00+00:00", seen: false, updated: "4/12/2026" })).toBe(false);
  });
});

const root = path.resolve(import.meta.dirname, "..");
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(path.join(root, dir))) {
    const rel = path.join(dir, name);
    if (statSync(path.join(root, rel)).isDirectory()) out.push(...sourceFiles(rel));
    else if (/\.(ts|tsx)$/.test(name)) out.push(rel.split(path.sep).join("/"));
  }
  return out;
}
function code(file: string): string {
  return readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("the card", () => {
  const card = code("src/components/PolicyNews.tsx");

  it("says what is new in 1.3, in these words: 1.2's news, then circles, a new member's first week, one-person invitations, hourly notices, deletions, the reset email and the house rules", () => {
    expect(card).toContain('eyebrow="PRIVACY POLICY"');
    expect(card).toContain('title="What is new."');
    // 1.3's news, under 1.3's own date from 1.4 (src/components/PolicyNews.tsx).
    expect(card).toContain('const UPDATED_1_3 = "December 15, 2026";');
    expect(card).toContain(
      'const NEWS_1_3 =\n  "VINTAGE now notes the date you open the app, not the time, to count how many members use it; admins see only totals. A photograph the admins remove is kept privately for 90 days, or longer when the law requires it, even if its member deletes their account. On this day can now remind you of photographs on this iPhone, if you turn it on in Settings: it works that out on the phone and sends us nothing about your library. Admins can now note which circle of friends a member belongs to; only they see it. For each new member’s first week they see how many members follow them back, how many photographs the members they follow posted, and how many they posted, never what anyone opens or looks at. Each invitation is now for one person, and we keep who made it and who used it. Notices of new photographs come at most once an hour. When the admins delete an account, we keep that they did and why, never its name. A forgotten password is reset by an email sent through our email provider. And the three house rules are now in the Terms of Use, and in Settings.";',
    );
    expect(card).toContain("body={body}");
    expect(card).not.toMatch(/!["'`]|Darkroom/);
  });

  it("says 1.2's news under 1.3's date, since 1.2 is not released on its own", () => {
    // One publication, LEGAL_UPDATED's: no card of its own for 1.2's date.
    expect(card).not.toContain("December 14, 2026");
    expect(card).not.toMatch(/EARLIER|earlierSeen/);
    // From 1.4, 1.3's publication and 1.4's (one while LEGAL_UPDATED still has 1.3's date), each seen or not on this phone.
    expect(card).toMatch(
      /const body = policyNewsText\(\s*approvedAt,\s*PUBLICATIONS\.map\(\(p\) => \(\{ updated: p\.updated, seen: p\.updated === LEGAL_UPDATED \? seenHere\(\) : seenBefore\(p\.updated\), body: p\.body \}\)\),\s*\);/,
    );
    // Put away, the card is put away for LEGAL_UPDATED.
    expect(card).toMatch(/\.\.\.\(readDiskCache\(FILE, KEY, seenDates\) \?\? \{\}\), \[LEGAL_UPDATED\]: true \}\);/);
    expect(code("app/(tabs)/index.tsx")).toContain("<PolicyNews approvedAt={profile?.approved_at} />");
  });

  it("is due, 1.2's news and all, to a member let in after 1.2's date and before 1.3's", () => {
    const published = legalDate(LEGAL_UPDATED)!.getTime();
    // The day before LEGAL_UPDATED: on or after December 14, 2026, 1.2's date, which
    // was the last day such a member would have been told 1.2's news.
    const dayBefore = published - 24 * 60 * 60 * 1000;
    expect(dayBefore).toBeGreaterThanOrEqual(Date.UTC(2026, 11, 14));
    expect(policyNewsDue({ approvedAt: new Date(dayBefore).toISOString(), seen: false, updated: LEGAL_UPDATED })).toBe(true);
    expect(
      policyNewsText(new Date(dayBefore).toISOString(), [{ updated: LEGAL_UPDATED, seen: false, body: "1.2's news. 1.3's news." }]),
    ).toBe("1.2's news. 1.3's news.");
    // Let in on LEGAL_UPDATED or after, they agreed to it as it is.
    expect(policyNewsDue({ approvedAt: new Date(published).toISOString(), seen: false, updated: LEGAL_UPDATED })).toBe(false);
  });

  it("says no more than the policy does of the opening days, removed photographs and On this day", () => {
    expect(PRIVACY_POLICY).toContain("the first time each day that you open VINTAGE, we note the date against your account, and nothing else: not the time,");
    expect(PRIVACY_POLICY).toContain("Admins see only those totals, never who opened the app on which days");
    expect(PRIVACY_POLICY).toContain("It is kept for 90 days as the record of the removal, or longer when the law requires us to keep it, and then deleted, even if its member deletes their account.");
    expect(PRIVACY_POLICY).toContain("if you turn on “On this day from this iPhone” in Settings and allow notifications, VINTAGE looks in your photo library on this iPhone");
  });

  it("says no more than the policy does of circles, the first week, invitations, notices, deletions and the reset email", () => {
    expect(PRIVACY_POLICY).toContain("admins may note against a member’s account which circle they belong to. Only admins see it,");
    expect(PRIVACY_POLICY).toContain("never from the days you open the app, or from what you look at.");
    expect(PRIVACY_POLICY).toContain("From version 1.3 each invitation is for one person: we keep, with your account, the invitations you make, when, and whether and by whom each was used");
    expect(PRIVACY_POLICY).toContain("Since release 1.3, whichever version of the app you use, notices of new photographs come at most once an hour");
    expect(PRIVACY_POLICY).toContain("We keep a record that they did: when, why, the status it had, and its internal id and membership number, never its name, email or anything it posted.");
    expect(PRIVACY_POLICY).toMatch(/Emails that let you choose a new password are sent through [^.]*our email delivery provider/);
    // The card counts nothing it might leave out.
    expect(card).not.toMatch(/title="(One|Two|Three|Four) things? (is|are) new\."/);
  });

  it("opens the policy with Read it, and either button puts it away for this publication", () => {
    expect(card).toMatch(/title="Read it"[\s\S]*?onPress=\{\(\) => \{\s*router\.push\("\/legal\/privacy"\);\s*markPolicyNewsSeen\(\);\s*\}\}/);
    expect(card).toMatch(/<CardButton title="Close" hint="Puts this away\." quiet onPress=\{markPolicyNewsSeen\} \/>/);
    expect(card).toContain('const FILE = "policy-news.json";');
    // Kept by the publication's date: the next one is news again.
    expect(card).toMatch(/\[LEGAL_UPDATED\]: true/);
    expect(card).toMatch(/readDiskCache\(FILE, KEY, seenDates\)\?\.\[LEGAL_UPDATED\] === true/);
  });

  it("is due by the member's date of approval against LEGAL_UPDATED", () => {
    expect(card).toMatch(/return policyNewsDue\(\{ approvedAt, seen: wasSeen, updated: LEGAL_UPDATED \}\);/);
    expect(code("app/(tabs)/index.tsx")).toMatch(/const policyDue = usePolicyNews\(profile\?\.approved_at\);/);
  });
});

describe("the card for 1.4", () => {
  const card = code("src/components/PolicyNews.tsx");
  const NEWS_1_4 =
    "In December and January, you can share your Year in Film outside VINTAGE: a few pictures made on your phone from your own photographs, each as a print, with your places left out unless you add them. Nothing about it is noted. An On this day reminder may now say where you were that day, from the place on one of your own posts or where your library records the photographs were taken: it works that out on the phone and sends us nothing about your library.";

  it("says Share your year, in these words", () => {
    expect(card).toContain(`const NEWS =\n  "${NEWS_1_4}";`);
    expect(NEWS_1_4).not.toMatch(/!|Wrapped|exclusive|invitation only/i);
  });

  it("says, as a draft for the owner, that an On this day reminder may say where you were, and no more than the policy does", () => {
    expect(NEWS_1_4).toContain("An On this day reminder may now say where you were that day");
    expect(PRIVACY_POLICY).toContain("a reminder may instead say where you were on that day in one of those years");
    expect(PRIVACY_POLICY).toContain("The place is the one you chose for one of your own posts from that day, or the country your library records the day’s photographs were taken in.");
    expect(PRIVACY_POLICY).toContain("Nothing about your library, and no place or point, is sent to us or to anyone else to make it.");
    // Marked as approved by the owner, with the policy's words for it, no longer a draft.
    // The comments as one line each.
    const raw = (file: string) => readFileSync(path.join(root, file), "utf8").replace(/\n\s*\*\s?/g, " ");
    expect(raw("src/components/PolicyNews.tsx")).toContain("approved by the owner with the Privacy Policy's words for it (src/legal/documents.ts) on 15 December 2026");
    expect(raw("src/components/PolicyNews.tsx")).not.toContain("DRAFT");
    expect(raw("src/legal/documents.ts")).toContain("Release 1.4's words, approved by the owner on 15 December 2026");
  });

  it("names no version, as nothing the app says of Share your year does: it first ships in 1.3.1, and reads true in any version", () => {
    // The news as the card says it.
    const said = policyNewsText("2026-11-01T10:00:00+00:00", [{ updated: LEGAL_UPDATED, seen: false, body: NEWS_1_4 }]);
    expect(said).toBe(NEWS_1_4);
    expect(said).toMatch(/^In December and January, you can share your Year in Film outside VINTAGE: /);
    expect(said).not.toMatch(/\b\d+\.\d+\b/);
    // No string in the app (comments aside) says "From 1.4" or "In 1.4".
    const files = [...sourceFiles("app"), ...sourceFiles("src")];
    expect(files.length).toBeGreaterThan(50);
    const strings = (file: string) => code(file).match(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g) ?? [];
    for (const file of files) {
      for (const s of strings(file)) expect(s, file).not.toMatch(/\b(from|in|since) (version |release )?1\.4\b/i);
    }
    expect(strings("src/components/PolicyNews.tsx").some((s) => s.includes("In December and January, you can share your Year in Film"))).toBe(true);
  });

  it("says 1.3's news first while LEGAL_UPDATED still has 1.3's date, and on its own before 1.4's once it does not", () => {
    expect(card).toMatch(
      /LEGAL_UPDATED === UPDATED_1_3\s*\? \[\{ updated: LEGAL_UPDATED, body: `\$\{NEWS_1_3\} \$\{NEWS\}` \}\]\s*: \[\s*\{ updated: UPDATED_1_3, body: NEWS_1_3 \},\s*\{ updated: LEGAL_UPDATED, body: NEWS \},\s*\]/,
    );
    // As the helper says it, with 1.4's date set (January, say): a phone that never put 1.3's card away hears both, 1.3's first.
    const both = [
      { updated: "December 15, 2026", seen: false, body: "1.3's news." },
      { updated: "January 12, 2027", seen: false, body: "1.4's news." },
    ];
    expect(policyNewsText("2026-11-01T10:00:00+00:00", both)).toBe("1.3's news. 1.4's news.");
    expect(policyNewsText("2026-11-01T10:00:00+00:00", [{ ...both[0], seen: true }, both[1]])).toBe("1.4's news.");
    // Let in after 1.3's date and before 1.4's: only 1.4's.
    expect(policyNewsText("2026-12-28T10:00:00+00:00", both)).toBe("1.4's news.");
    // The card is due by 1.4's date alone, and put away for it.
    expect(card).toMatch(/return policyNewsDue\(\{ approvedAt, seen: wasSeen, updated: LEGAL_UPDATED \}\);/);
    expect(card).toMatch(/function seenBefore\(updated: string\): boolean \{\s*return readDiskCache\(FILE, KEY, seenDates\)\?\.\[updated\] === true;\s*\}/);
  });

  it("keeps 1.3's news under the date release 1.3 ships with, so a 1.3 date that moves fails here", () => {
    // The date a 1.3 phone marks its card seen under: release-1.3's LEGAL_UPDATED.
    const updated13 = /const UPDATED_1_3 = "([^"]+)";/.exec(card)?.[1];
    expect(updated13).toBeDefined();
    const at13 = legalDate(updated13!);
    expect(at13, updated13).not.toBeNull();
    // The guide names the same date for it.
    const guide = readFileSync(path.join(root, "APP_STORE_LAUNCH.md"), "utf8").replace(/\s+/g, " ");
    expect(guide).toContain(`The card's 1.3 news keeps 1.3's own date, ${updated13} (\`UPDATED_1_3\``);
    if (/RELEASE 1\.4: still 1\.3's date/.test(readFileSync(path.join(root, "src/legal/documents.ts"), "utf8"))) {
      // LEGAL_UPDATED is still release-1.3's own, merged from it: a moved 1.3 date, merged in, fails here until UPDATED_1_3 moves too.
      expect(updated13).toBe(LEGAL_UPDATED);
    } else {
      // 1.4's own day is set: never before 1.3's (the same day says both as one publication).
      expect(legalDate(LEGAL_UPDATED)!.getTime()).toBeGreaterThanOrEqual(at13!.getTime());
    }
  });

  it("says no more than the policy does of Share your year", () => {
    expect(PRIVACY_POLICY).toContain("Your year, shared. In December and January you can share your Year in Film outside VINTAGE from your own profile.");
    expect(PRIVACY_POLICY).toContain("The pictures are made on your phone, not on our servers");
    expect(PRIVACY_POLICY).toContain("each as a print with its date, your username, and your member number only if you show it");
    expect(PRIVACY_POLICY).toContain("and your places only if you turn them on");
    expect(PRIVACY_POLICY).toContain("Nothing about this share is noted, and the app deletes its copies from the phone’s temporary files when you are done.");
  });
});

// The helper, for a publication a phone skipped. 1.3's card skips none: it says 1.2's news itself.
describe("what the card says, when a phone skipped a publication", () => {
  const earlier = "December 14, 2026";
  const now = "December 21, 2026";
  const said = (approvedAt: string, earlierSeen: boolean) =>
    policyNewsText(approvedAt, [
      { updated: earlier, seen: earlierSeen, body: "1.2's news." },
      { updated: now, seen: false, body: "1.3's news." },
    ]);

  it("says 1.2's news, then 1.3's, to a member let in before 1.2's publication whose phone never put 1.2's card away", () => {
    expect(said("2026-12-01T10:00:00+00:00", false)).toBe("1.2's news. 1.3's news.");
  });

  it("says only 1.3's to one whose phone put 1.2's card away", () => {
    expect(said("2026-12-01T10:00:00+00:00", true)).toBe("1.3's news.");
  });

  it("says only 1.3's to one let in after 1.2's publication: they agreed to it as it was", () => {
    expect(said("2026-12-15T10:00:00+00:00", false)).toBe("1.3's news.");
  });

  it("says nothing once 1.3's is put away, and nothing without a date of approval", () => {
    expect(policyNewsText("2026-12-01T10:00:00+00:00", [{ updated: now, seen: true, body: "1.3's news." }])).toBe("");
    expect(policyNewsText(null, [{ updated: earlier, seen: false, body: "1.2's news." }, { updated: now, seen: false, body: "1.3's news." }])).toBe("");
  });
});
