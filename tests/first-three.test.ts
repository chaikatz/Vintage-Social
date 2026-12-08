import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FIRST_THREE_DAYS, firstThreeState } from "@/utils/firstThree";

/**
 * Your first three: for a new member's first fourteen days, until three
 * photographs are posted or they put it away, Home and their own empty
 * grid point at the Memory Room.
 */

const DAY = 86_400_000;
const approvedAt = "2027-03-01T09:30:00.123456+00:00";
const approved = new Date(approvedAt).getTime();
const base = { status: "approved" as const, postCount: 0, approvedAt, now: approved + DAY, dismissed: false };

describe("Your first three, shown or not", () => {
  it("is shown to a member just let in, counting what they have posted", () => {
    expect(firstThreeState(base)).toEqual({ done: 0, of: 3 });
    expect(firstThreeState({ ...base, postCount: 1 })).toEqual({ done: 1, of: 3 });
    expect(firstThreeState({ ...base, postCount: 2 })).toEqual({ done: 2, of: 3 });
  });

  it("goes once three are posted", () => {
    expect(firstThreeState({ ...base, postCount: 3 })).toBeNull();
    expect(firstThreeState({ ...base, postCount: 40 })).toBeNull();
  });

  it("is offered for fourteen days after approval, and not after", () => {
    expect(FIRST_THREE_DAYS).toBe(14);
    expect(firstThreeState({ ...base, now: approved })).toEqual({ done: 0, of: 3 });
    expect(firstThreeState({ ...base, now: approved + 14 * DAY - 1 })).toEqual({ done: 0, of: 3 });
    expect(firstThreeState({ ...base, now: approved + 14 * DAY })).toBeNull();
    expect(firstThreeState({ ...base, now: approved + 400 * DAY })).toBeNull();
    // A phone's clock a little behind the server's: approval a moment ahead, still new.
    expect(firstThreeState({ ...base, now: approved - 60_000 })).toEqual({ done: 0, of: 3 });
  });

  it("stays away once put away", () => {
    expect(firstThreeState({ ...base, dismissed: true })).toBeNull();
  });

  it("is for approved members alone, with a date of approval that reads", () => {
    for (const status of ["applied", "waitlisted", "rejected", "suspended", null, undefined] as const) {
      expect(firstThreeState({ ...base, status }), String(status)).toBeNull();
    }
    expect(firstThreeState({ ...base, approvedAt: null })).toBeNull();
    expect(firstThreeState({ ...base, approvedAt: "not a date" })).toBeNull();
  });

  it("reads a missing count as nothing posted", () => {
    expect(firstThreeState({ ...base, postCount: null })).toEqual({ done: 0, of: 3 });
    expect(firstThreeState({ ...base, postCount: undefined })).toEqual({ done: 0, of: 3 });
  });
});

const root = path.resolve(import.meta.dirname, "..");
function code(file: string): string {
  return readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("the card", () => {
  const card = code("src/components/FirstThree.tsx");

  it("says what it is for, in the room's own name", () => {
    for (const words of [
      'eyebrow="YOUR FIRST THREE"',
      'title="Three photographs you never posted."',
      'body="The Memory Room finds them on this iPhone: this day in other years, or one from the back of the drawer."',
      'title="Open the Memory Room"',
      'title="Find members in Search"',
      'title="Not now"',
    ]) {
      expect(card).toContain(words);
    }
    expect(card).not.toMatch(/Darkroom/);
    expect(card).not.toMatch(/!["'`]/);
  });

  it("shows three frames filled as photographs are posted, read as a count", () => {
    expect(card).toMatch(/accessibilityLabel=\{`\$\{filled\} of 3 posted`\}/);
    expect(card).toMatch(/\{\[0, 1, 2\]\.map\(\(i\) => \(\s*<View key=\{i\} style=\{\[styles\.frame, i < filled && styles\.frameFilled\]\} \/>/);
  });

  it("opens the Memory Room where there is one, the Post tab where not, and Search", () => {
    expect(card).toMatch(/if \(darkroomAvailable\(\)\) router\.push\("\/darkroom"\);\s*else router\.navigate\("\/\(tabs\)\/create"\);/);
    expect(card).toMatch(/router\.navigate\("\/\(tabs\)\/search"\)/);
  });

  it("asks for nothing, so Not now puts it away, for this member on this phone", () => {
    expect(card).not.toMatch(/requestPermissionsAsync|requestAccess|askForNotices|libraryGranted/);
    expect(card).toMatch(/onPress=\{\(\) => dismissFirstThree\(userId\)\}/);
    expect(card).toContain('const FILE = "first-three.json";');
    expect(card).toMatch(/\[userId\]: true/);
  });
});

describe("where it is shown", () => {
  it("in place of the own profile's 'No photographs yet' while it is due, which stays otherwise", () => {
    const profile = code("app/(tabs)/profile.tsx");
    expect(profile).toMatch(/const firstThree = useFirstThree\(userId, profile\);/);
    // Read before the profile can return early, so the hooks run the same way every time.
    expect(profile.indexOf("useFirstThree(userId, profile)")).toBeLessThan(profile.indexOf("if (!profile) {"));
    expect(profile).toMatch(/\) : gridRead === "empty" && firstThree \? \(\s*<PhotoGrid[\s\S]*?empty=\{<FirstThree userId=\{userId\} done=\{firstThree\.done\} \/>\}/);
    expect(profile).toContain('<EmptyState title="No photographs yet" body="Your grid starts with your first post." />');
  });

  it("on Home, as its one note when nothing more pressing is", () => {
    const home = code("app/(tabs)/index.tsx");
    expect(home).toMatch(/const firstThree = useFirstThree\(userId, profile\);/);
    expect(home).toMatch(/const firstThreeShown = !policyDue && !offerUp && firstThree != null;/);
  });
});
