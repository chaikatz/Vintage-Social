import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TAG_INVITE_TEXT, invitationDay, tagInviteContent } from "@/utils/inviteShare";

/**
 * Who was there (the tag sheet): someone searched for who is not in the
 * club yet. Under "Nobody by that name." the sheet offers to send them an
 * invitation made for them, for one person (create_invitation, migration
 * 0053, through makeInvitation()), with a line that says why it came. A
 * sheet put away without sending cancels it. Once every invitation is
 * spoken for, the database refuses to make one and the sheet says so
 * instead of sending anything. No notice offer here: the picker is a sheet.
 */

const root = path.resolve(import.meta.dirname, "..");
/** The source without its comments, so prose is not taken for code. */
const code = (file: string) =>
  readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

const read = (file: string) => readFileSync(path.join(root, file), "utf8");

const URL_ = "https://vintagesocial.app/i/ana-k";

describe("what the share sheet is handed", () => {
  it("says why it came, in the club's quiet words", () => {
    expect(TAG_INVITE_TEXT).toBe("I’d like to put you in a photograph on VINTAGE. My invitation:");
    expect(TAG_INVITE_TEXT).not.toMatch(/!|Darkroom/);
  });

  it("on iOS and the web, the words and the link apart, so Messages draws its card from the link", () => {
    expect(tagInviteContent(URL_, "ios")).toEqual({ message: TAG_INVITE_TEXT, url: URL_ });
    expect(tagInviteContent(URL_, "web")).toEqual({ message: TAG_INVITE_TEXT, url: URL_ });
  });

  it("on Android, whose sheet carries text alone, the link after the words", () => {
    expect(tagInviteContent(URL_, "android")).toEqual({ message: `${TAG_INVITE_TEXT} ${URL_}` });
    expect(tagInviteContent(URL_, "android")).toEqual({
      message: "I’d like to put you in a photograph on VINTAGE. My invitation: https://vintagesocial.app/i/ana-k",
    });
  });
});

describe("the day an invitation was made or lapses", () => {
  it("is said as a day and a month, never as a count", () => {
    expect(invitationDay("2026-12-09T12:00:00")).toBe("9 December");
    expect(invitationDay("2027-01-08T12:00:00")).toBe("8 January");
    expect(invitationDay("not a day")).toBe("");
  });

  it("with utc, the day as the server keeps it: a shared link closes at the end of a day in UTC", () => {
    expect(invitationDay("2027-01-31T23:59:59Z", { utc: true })).toBe("31 January");
  });
});

describe("Who was there", () => {
  const picker = code("src/components/TagPicker.tsx");
  const invite = picker.slice(picker.indexOf("const invite = async () =>"), picker.indexOf("\n  return (", picker.indexOf("const invite = async () =>")));

  it("makes an invitation for the one person, and shares its link with the line", () => {
    expect(invite).toMatch(/made = await makeInvitation\(\);/);
    expect(picker.match(/makeInvitation\(/g)).toEqual(["makeInvitation("]);
    expect(picker).toMatch(/^import \{ cancelInvitation, makeInvitation \} from "@\/api\/invitations";$/m);
    expect(picker).not.toMatch(/fetchInviteLink|ensure_invite_link|invitationsSpent/);
    expect(invite).toMatch(/await waitOnInviteSheet\(Share\.share\(tagInviteContent\(inviteUrl\(made\.code\), Platform\.OS\)\), \{/);
    // Made before the sheet opens: the sheet is handed a link that lets that one person in.
    expect(invite.indexOf("makeInvitation()")).toBeLessThan(invite.indexOf("Share.share("));
  });

  it("cancels it, quietly, when the sheet is put away untouched, whenever the sheet says so", () => {
    expect(invite).toMatch(/const id = made\.id;/);
    expect(invite).toMatch(/dismissed: \(\) => cancelInvitation\(id\)\.catch\(\(\) => undefined\),/);
  });

  it("with every invitation spoken for, says so and sends nothing", () => {
    expect(picker).toMatch(/const NO_INVITATIONS_LEFT = "You have no invitations left\.";/);
    expect(invite).toMatch(
      /if \(messageOf\(err\) === NO_INVITATIONS_LEFT\) \{\s*showAlert\("No invitations left", "You have none to send just now\. Any not used yet are in Invitations, where one can be cancelled\."\);\s*\} else \{\s*showAlert\("Couldn’t make an invitation", errorMessage\(err, "No invitation was made\. Try again in a moment\."\)\);\s*\}\s*return;/,
    );
    // The words are the database's own refusal (0053).
    expect(read("supabase/migrations/0053_one_invitation_one_person.sql")).toContain("raise exception 'You have no invitations left.';");
  });

  it("says so when the sheet will not open, and where the invitation waits", () => {
    expect(invite).toMatch(
      /\} catch \{\s*showAlert\("Couldn’t open sharing", "Your invitation is made\. Copy it from Invitations, under Not used yet, and send it yourself\."\);\s*\}/,
    );
  });

  it("opens one sheet per tap, the guard set before anything is awaited", () => {
    expect(invite).toMatch(/if \(inviting\.current\) return;\s*inviting\.current = true;\s*try \{/);
    expect(invite.indexOf("inviting.current = true")).toBeLessThan(invite.indexOf("await "));
    expect(invite).toMatch(/finally \{\s*inviting\.current = false;\s*\}/);
  });

  it("offers it only under a search that came back empty, after the failed reads are said", () => {
    const empty = picker.slice(picker.indexOf("ListEmptyComponent={"), picker.indexOf("renderItem={"));
    expect(empty).toMatch(
      /searching && results\.isError \? \(\s*<LoadFailed what="the search" onRetry=\{\(\) => results\.refetch\(\)\} \/>\s*\) : !searching && following\.isError \? \(\s*<LoadFailed what="who you follow" onRetry=\{\(\) => following\.refetch\(\)\} \/>\s*\) : searching && results\.isFetched \? \(\s*<View>\s*<Text style=\{styles\.empty\}>Nobody by that name\.<\/Text>\s*<Pressable style=\{styles\.invite\} onPress=\{invite\} accessibilityRole="button" hitSlop=\{6\}>\s*<Text style=\{styles\.inviteText\}>Not a member yet\? Send your invitation\.<\/Text>\s*<\/Pressable>\s*<\/View>\s*\) : \(/,
    );
    // Once, and nowhere else in the sheet.
    expect(picker.match(/Not a member yet\? Send your invitation\./g)).toHaveLength(1);
    expect(picker.match(/onPress=\{invite\}/g)).toHaveLength(1);
    // Who you follow, empty, says what it said.
    expect(empty).toMatch(/\{searching \? "" : following\.isFetched \? "Follow a few members and they will be listed here\." : ""\}/);
  });

  it("asks nothing about notifications: the picker is a sheet", () => {
    expect(picker).not.toMatch(/NoticeOffer|askForNotices/);
  });

  it("draws the link in the theme's own colours", () => {
    expect(picker).toMatch(/\n {2}inviteText: \{ \.\.\.type\.caption, color: colors\.accent \},/);
    expect(picker).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
