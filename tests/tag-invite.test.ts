import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TAG_INVITE_TEXT, invitationsSpent, tagInviteContent } from "@/utils/inviteShare";

/**
 * Who was there (the tag sheet): someone searched for who is not in the
 * club yet. Under "Nobody by that name." the sheet offers to send them the
 * member's own invitation, with a line that says why it came. The link is
 * made on first use by the database (ensure_invite_link, through
 * fetchInviteLink(), which takes nothing); once every invitation has been
 * taken up the sheet says so instead of sending a link nobody can join
 * through. No notice offer here: the picker is a sheet.
 */

const root = path.resolve(import.meta.dirname, "..");
/** The source without its comments, so prose is not taken for code. */
const code = (file: string) =>
  readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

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

describe("the invitations left", () => {
  it("are spent once as many have joined as were given", () => {
    expect(invitationsSpent({ allowance: 5, used: 5 })).toBe(true);
    expect(invitationsSpent({ allowance: 5, used: 6 })).toBe(true);
    expect(invitationsSpent({ allowance: 0, used: 0 })).toBe(true);
    expect(invitationsSpent({ allowance: 5, used: 4 })).toBe(false);
    expect(invitationsSpent({ allowance: 10, used: 0 })).toBe(false);
  });
});

describe("Who was there", () => {
  const picker = code("src/components/TagPicker.tsx");
  const invite = picker.slice(picker.indexOf("const invite = async () =>"), picker.indexOf("\n  return (", picker.indexOf("const invite = async () =>")));

  it("asks for the member's link with no argument: ensure_invite_link makes it on first use", () => {
    expect(invite).toMatch(/const link = await fetchInviteLink\(\);/);
    expect(picker.match(/fetchInviteLink\(/g)).toEqual(["fetchInviteLink("]);
    expect(picker).toMatch(/^import \{ fetchInviteLink \} from "@\/api\/membership";$/m);
    const membership = code("src/api/membership.ts");
    expect(membership).toMatch(/export async function fetchInviteLink\(\): Promise<InviteLink> \{/);
    expect(membership).toMatch(/supabase\.rpc\("ensure_invite_link", \{\}\)/);
  });

  it("with every invitation taken up, says so and sends nothing", () => {
    expect(invite).toMatch(
      /if \(invitationsSpent\(link\)\) \{\s*showAlert\("No invitations left", "Your invitations have all been taken up\."\);\s*return;\s*\}\s*await Share\.share\(tagInviteContent\(inviteUrl\(link\.slug\), Platform\.OS\)\);/,
    );
  });

  it("says so when the link cannot be had or the sheet will not open, through errorMessage", () => {
    expect(invite).toMatch(
      /\} catch \(err\) \{\s*showAlert\("Couldn’t open sharing", errorMessage\(err, "Copy your link from Invitations and send it yourself\."\)\);\s*\}/,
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
