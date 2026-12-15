import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";
import type { ProfileRow } from "@/types/db";

/**
 * The tie an invitation made, on a member's page: "Invited you" on the
 * page of the member who invited you, "Joined with your invitation" on
 * the page of one who joined with yours. Drawn for those two alone, under
 * MEMBER, from what the page already holds: your own profile (the
 * session's) and theirs. Never on your own page, and never from two
 * absent values taken to be the same.
 */

vi.mock("react-native", () => ({
  Platform: { OS: "ios", select: (choices: { ios?: unknown; default?: unknown }) => choices.ios ?? choices.default },
  DynamicColorIOS: (pair: { light: string; dark: string }) => pair.light,
  StyleSheet: { create: <T,>(sheet: T) => sheet },
  Pressable: "Pressable",
  Text: "Text",
  View: "View",
}));
vi.mock("@expo/vector-icons/Feather", () => ({ default: "Feather" }));
vi.mock("@/components/Avatar", () => ({ Avatar: "Avatar" }));
// The names' face reads a preference kept on the phone; here it is kept in memory.
vi.mock("@/utils/diskCache", () => ({ readDiskCache: () => null, writeDiskCache: () => {} }));
// Outside a component a hook has nothing to subscribe it: read the store as a first draw does.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useSyncExternalStore: (_subscribe: unknown, get: () => unknown) => get(),
}));

const { profileTie } = await import("@/utils/profileTie");
const { ProfileHeader } = await import("@/components/ProfileHeader");

const root = path.resolve(import.meta.dirname, "..");
/** The source without its comments, so prose is not taken for code. */
const code = (file: string) =>
  readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("profileTie", () => {
  const ana = { id: "ana", invited_by: null };
  const ben = { id: "ben", invited_by: "ana" };
  const cy = { id: "cy", invited_by: "ana" };

  it("on the page of the member who invited you: invited-you", () => {
    expect(profileTie(ben, ana)).toBe("invited-you");
  });

  it("on the page of a member who joined with yours: joined-with-yours", () => {
    expect(profileTie(ana, ben)).toBe("joined-with-yours");
    expect(profileTie(ana, cy)).toBe("joined-with-yours");
  });

  it("between two members the same invitation brought in, or none at all: nothing", () => {
    expect(profileTie(ben, cy)).toBeNull();
    expect(profileTie(cy, ben)).toBeNull();
    expect(profileTie({ id: "dee", invited_by: null }, { id: "eve", invited_by: null })).toBeNull();
    expect(profileTie({ id: "dee", invited_by: "zed" }, { id: "eve", invited_by: "yan" })).toBeNull();
  });

  it("on your own page: nothing, whatever your record says", () => {
    expect(profileTie(ana, ana)).toBeNull();
    expect(profileTie(ben, { id: "ben", invited_by: "ana" })).toBeNull();
    // A record that names itself, which the database never writes: still nothing.
    expect(profileTie({ id: "odd", invited_by: "odd" }, { id: "odd", invited_by: "odd" })).toBeNull();
  });

  it("without your own profile: nothing", () => {
    expect(profileTie(null, ben)).toBeNull();
    expect(profileTie(undefined, ben)).toBeNull();
  });

  it("never matches two absent values", () => {
    const blank = { id: undefined, invited_by: undefined } as unknown as { id: string; invited_by: string | null };
    const nobody = { id: "", invited_by: null };
    // Absent on both sides, in every pairing.
    expect(profileTie(blank, blank)).toBeNull();
    expect(profileTie(blank, { id: "ana", invited_by: undefined } as unknown as { id: string; invited_by: string | null })).toBeNull();
    expect(profileTie({ id: "ana", invited_by: undefined } as unknown as { id: string; invited_by: string | null }, blank)).toBeNull();
    expect(profileTie({ id: "ana", invited_by: undefined } as unknown as { id: string; invited_by: string | null }, { id: "ben", invited_by: undefined } as unknown as { id: string; invited_by: string | null })).toBeNull();
    // Nulls, and an empty id.
    expect(profileTie({ id: "ana", invited_by: null }, { id: "ben", invited_by: null })).toBeNull();
    expect(profileTie(nobody, { id: "ben", invited_by: "" })).toBeNull();
    expect(profileTie({ id: "ben", invited_by: "" }, nobody)).toBeNull();
    expect(profileTie(blank, ben)).toBeNull();
    expect(profileTie(ben, blank)).toBeNull();
  });
});

/** Every string a drawn tree holds, in order: what its Texts say. */
function words(node: ReactNode): string[] {
  if (node == null || typeof node === "boolean") return [];
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(words);
  const element = node as ReactElement<{ children?: ReactNode }>;
  return words(element.props?.children);
}

/** The Text elements of a drawn tree, depth first. */
function texts(node: ReactNode): ReactElement<{ style?: unknown; children?: ReactNode }>[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(texts);
  const element = node as ReactElement<{ style?: unknown; children?: ReactNode }>;
  const own = element.type === "Text" ? [element] : [];
  return [...own, ...texts(element.props?.children)];
}

const profile: ProfileRow = {
  id: "ben",
  username: "ben.ito",
  full_name: "Ben Ito",
  bio: "",
  avatar_url: null,
  city: null,
  social_handle: null,
  role: "member",
  status: "approved",
  invite_quota: 10,
  member_no: 27,
  show_member_no: false,
  invited_by: "ana",
  is_private: false,
  post_count: 3,
  follower_count: 1,
  following_count: 1,
  created_at: "2026-11-01T00:00:00Z",
  approved_at: "2026-11-01T00:00:00Z",
};

describe("the profile header", () => {
  const drawn = (tie?: "invited-you" | "joined-with-yours" | null) => ProfileHeader({ profile, tie }) as ReactElement;

  it("draws the tie only when it is handed one, under MEMBER and before the buttons", () => {
    for (const none of [undefined, null]) {
      const all = words(drawn(none));
      expect(all).toContain("MEMBER");
      expect(all.join(" ")).not.toMatch(/Invited you|Joined with your invitation/);
    }
    const invited = words(drawn("invited-you"));
    expect(invited.filter((w) => w === "Invited you")).toHaveLength(1);
    expect(invited).not.toContain("Joined with your invitation");
    expect(invited.indexOf("Invited you")).toBe(invited.indexOf("MEMBER") + 1);
    const joined = words(drawn("joined-with-yours"));
    expect(joined.filter((w) => w === "Joined with your invitation")).toHaveLength(1);
    expect(joined).not.toContain("Invited you");
    expect(joined.indexOf("Joined with your invitation")).toBe(joined.indexOf("MEMBER") + 1);
  });

  it("in MEMBER's style, set in capitals as MEMBER is, and naming nobody", () => {
    const tieText = texts(drawn("invited-you")).find((t) => words(t).join("") === "Invited you")!;
    const member = texts(drawn("invited-you")).find((t) => words(t).join("") === "MEMBER")!;
    const parts = (tieText.props.style as unknown[]).filter(Boolean);
    expect(parts[0]).toBe(member.props.style);
    expect(Object.assign({}, ...parts)).toMatchObject({ textTransform: "uppercase" });
    // Words of its own, never the member's name.
    expect(words(tieText).join("")).not.toContain(profile.username);
  });

  it("keeps the MEMBER line and the number's rule as they were", () => {
    const header = code("src/components/ProfileHeader.tsx");
    expect(header).toMatch(/const membership = membershipLine\(profile\.member_no, showsMemberNumber\(profile\)\);/);
    expect(header).toMatch(/\{membership \? <Text style=\{styles\.membership\}>\{membership\}<\/Text> : null\}\s*\{tie \? \(/);
    expect(header).toMatch(/\n {2}tie\?: "invited-you" \| "joined-with-yours" \| null;\n/);
    expect(header).toMatch(/\{tie === "invited-you" \? "Invited you" : "Joined with your invitation"\}\s*<\/Text>\s*\) : null\}\s*\{action \? <View style=\{styles\.action\}>\{action\}<\/View> : null\}/);
  });
});

describe("a member's page", () => {
  const page = code("app/user/[username].tsx");

  it("works the tie out from your own profile, held by the session, and theirs, already read", () => {
    expect(page).toMatch(/const \{ session, profile: me, refreshProfile \} = useSession\(\);/);
    expect(page).toMatch(/<ProfileHeader\s+profile=\{profile\}\s+tie=\{profileTie\(me, profile\)\}/);
    expect(page).toMatch(/^import \{ profileTie \} from "@\/utils\/profileTie";$/m);
    // No read of its own: the page's reads are the ones it had, and the two a name its member has left asks
    // (0056), each only when the name opens nobody or is someone else's now (tests/change-username.test.ts).
    expect(page.match(/useQuery\(\{/g)).toHaveLength(7);
  });

  it("is the only page that draws it: your own profile has no tie", () => {
    expect(code("app/(tabs)/profile.tsx")).not.toMatch(/\btie=|profileTie/);
  });

  it("the profile read is the one it was: the record, invited_by with it, as since 0007", () => {
    expect(code("src/api/profiles.ts")).toMatch(/\.from\("profiles"\)\s*\.select\("\*"\)\s*\.eq\("username", username\.toLowerCase\(\)\)/);
    expect(readFileSync(path.join(root, "src/types/db.ts"), "utf8")).toMatch(/\n {2}invited_by: string \| null;\n/);
  });
});
