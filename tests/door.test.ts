import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { backFromDoor, invitationCarried, shouldGoIn } from "@/components/gate/door";

/**
 * The door's ways out: a signed-in visitor never stays on the invitation
 * card (a join refused after its account was made, or a member who opened
 * a link), and the back mark always leads somewhere, even when the card
 * is the first screen the app opened on.
 */

const root = path.resolve(import.meta.dirname, "..");
function code(file: string): string {
  return readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("a signed-in visitor at the door", () => {
  it("goes in once nothing is being sent", () => {
    expect(shouldGoIn(true, false, false)).toBe(true);
  });
  it("waits while a join is being sent, and goes in once it settles, even when it failed", () => {
    expect(shouldGoIn(true, true, false)).toBe(false);
    expect(shouldGoIn(true, false, false)).toBe(true);
  });
  it("is sent in once only", () => {
    expect(shouldGoIn(true, false, true)).toBe(false);
  });
  it("stays when nobody is signed in", () => {
    expect(shouldGoIn(false, false, false)).toBe(false);
  });
});

describe("an invitation link opened by someone already signed in", () => {
  it("is taken through the door with them, so the waiting room can offer it", () => {
    expect(invitationCarried("ansel-k", false)).toBe("ansel-k");
    expect(invitationCarried("https://vintagesocial.app/i/Ansel-K", false)).toBe("ansel-k");
  });
  it("is not, once a join was tried on the card: its own words said what became of it", () => {
    expect(invitationCarried("ansel-k", true)).toBeUndefined();
  });
  it("nor when there is none, or none the database could take", () => {
    expect(invitationCarried("", false)).toBeUndefined();
    expect(invitationCarried("ab", false)).toBeUndefined();
    expect(invitationCarried("not one!", false)).toBeUndefined();
  });
});

describe("the back mark", () => {
  it("goes back when there is a screen behind", () => {
    const router = { canGoBack: () => true, back: vi.fn(), replace: vi.fn() };
    backFromDoor(router);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });
  it("goes to the root when the card is the first screen", () => {
    const router = { canGoBack: () => false, back: vi.fn(), replace: vi.fn() };
    backFromDoor(router);
    expect(router.back).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith("/");
  });
});

describe("the screens use them", () => {
  const invite = code("app/(gate)/invite.tsx");
  const layout = code("src/components/gate/GateLayout.tsx");
  const hook = code("src/components/gate/useDoor.ts");

  it("the invitation card goes in through the door's hook, and only through it", () => {
    expect(invite).toMatch(/const goIn = useDoorClosesBehind\(busy, invitationCarried\(arrivedWith, tried\)\);/);
    // A try is noted with the press that sends it, and the card stays put until it settles.
    expect(invite).toMatch(/if \(Object\.values\(next\)\.some\(Boolean\)\) return;\s*setTried\(true\);\s*setBusy\(true\);/);
    // Read fresh, after the invitation was taken up (tests/invite-join-profile.test.ts).
    expect(invite).toMatch(/await refreshProfile\(\{ fresh: true \}\);\s*await goIn\(\);/);
    expect(invite).not.toMatch(/enterApp/);
  });

  it("the application goes in through the same hook once sent, and a failed try keeps the filled-in form", () => {
    // A try can fail after the account was made (the portrait, the
    // application itself). Submit again carries on with that account
    // (submitApplication), so the form is where the applicant belongs: the
    // waiting room takes an invitation, not an application. Sent off to it
    // instead, the applicant could finish only by deleting the account.
    const apply = code("app/(gate)/apply.tsx");
    expect(apply).toMatch(/const \[tried, setTried\] = useState\(false\);/);
    expect(apply).toMatch(/const goIn = useDoorClosesBehind\(busy \|\| tried\);/);
    expect(apply).toMatch(/setTried\(true\);\s*setBusy\(true\);\s*try \{/);
    expect(apply).toMatch(/await submitApplication\(\{[\s\S]*?\}\);\s*await goIn\(\);\s*\} catch \(err\) \{/);
    const failure = apply.slice(apply.indexOf("} catch (err) {"), apply.indexOf("} finally {"));
    expect(failure).not.toMatch(/goIn|enterApp|router\./);
    expect(apply).not.toMatch(/router\.replace\("\/\(gate\)\/pending"\)|enterApp/);
    // The rule the hook asks: held by a try, the signed-in applicant stays.
    expect(shouldGoIn(true, false || true, false)).toBe(false);
  });

  it("an account whose application never arrived is told how to apply after all", () => {
    // Its username is its own profile's, so a new application starts from a new account.
    const pending = code("app/(gate)/pending.tsx");
    expect(pending).toContain("To apply instead, delete this account and apply again.");
    expect(pending).toMatch(/<GateButton title="Delete my account"/);
  });

  it("the hook waits on busy, asks the rule, and enters the app", () => {
    expect(hook).toMatch(/if \(shouldGoIn\(signedIn, busy, gone\.current\)\) void goIn\(\);/);
    expect(hook).toMatch(/\[signedIn, busy, goIn\]/);
    expect(hook).toMatch(/gone\.current = true;\s*await enterApp\(carried\.current\);/);
    // The invitation as it stands when they go, not when goIn was made.
    expect(hook).toMatch(/const carried = useRef\(invitation\);\s*carried\.current = invitation;/);
  });

  it("the root hands an invitation brought through the door to the waiting room, and only there", () => {
    const provider = code("src/providers/SessionProvider.tsx");
    expect(provider).toMatch(
      /export async function enterApp\(invitation\?: string\): Promise<void> \{[\s\S]*?router\.replace\(invitation \? \{ pathname: "\/", params: \{ invitation \} \} : "\/"\);\s*\}/,
    );
    const index = code("app/index.tsx");
    expect(index).toMatch(/const \{ invitation \} = useLocalSearchParams<\{ invitation\?: string \}>\(\);/);
    // An approved member goes to the tabs whatever came with them.
    expect(index).toMatch(
      /if \(profile\?\.status === "approved"\) return <Redirect href="\/\(tabs\)" \/>;\s*if \(invitation\) return <Redirect href=\{\{ pathname: "\/\(gate\)\/pending", params: \{ invitation \} \}\} \/>;\s*return <Redirect href="\/\(gate\)\/pending" \/>;/,
    );
  });

  it("every back mark at the door has a way out", () => {
    expect(invite).toMatch(/onPress=\{\(\) => backFromDoor\(router\)\}/);
    expect(layout).toMatch(/onPress=\{\(\) => backFromDoor\(router\)\}/);
    expect(invite).not.toMatch(/router\.back\(\)/);
    expect(layout).not.toMatch(/router\.back\(\)/);
    // VoiceOver says what it is: "Back, button", as the Memory Room's back mark does.
    for (const src of [invite, layout]) {
      const marks = src.match(/<Pressable\b[^>]*onPress=\{\(\) => backFromDoor\(router\)\}[^>]*>/g) ?? [];
      expect(marks).toHaveLength(1);
      for (const mark of marks) expect(mark).toMatch(/accessibilityRole="button"\s+accessibilityLabel="Back"/);
    }
  });
});

/**
 * A page at the door that breaks while it is drawn. Without a boundary of
 * its own, the whole app's took over (RecoverApp), and its Try again
 * opened the app afresh. Now only the page is replaced, in the app's own
 * words; with no header and no tab bar at the door, its way back is drawn
 * on the page: to the page before, or to Home, whose guard sends anyone
 * not let in yet to the door or the waiting room.
 */
describe("a page at the door that breaks", () => {
  const door = readdirSync(path.join(root, "app/(gate)"))
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => `app/(gate)/${f}`);

  it("is every page there, and the link that opens the invitation", () => {
    expect(door.sort()).toEqual([
      "app/(gate)/apply.tsx",
      "app/(gate)/forgot-password.tsx",
      "app/(gate)/invite.tsx",
      "app/(gate)/landing.tsx",
      "app/(gate)/new-password.tsx",
      "app/(gate)/pending.tsx",
      "app/(gate)/sign-in.tsx",
    ]);
  });

  for (const file of [...door, "app/invite/[slug].tsx"]) {
    it(`${file} breaks alone, with the way back on the page`, () => {
      expect(code(file)).toMatch(/^export \{ RecoverPageWithBack as ErrorBoundary \} from "@\/navigation\/Recover";$/m);
    });
  }

  it("and the way back leads somewhere for someone signed out: Home's guard sends them to the door", () => {
    const recover = code("src/navigation/Recover.tsx");
    expect(recover).toMatch(/function leave\(\) \{\s*if \(router\.canGoBack\(\)\) router\.back\(\);\s*else router\.replace\("\/\(tabs\)"\);\s*\}/);
    const tabs = code("app/(tabs)/_layout.tsx");
    expect(tabs).toContain('if (session === null) return <Redirect href="/(gate)/landing" />;');
    expect(tabs).toMatch(/if \(profileLoaded && profile\?\.status !== "approved"\) \{\s*return <Redirect href="\/\(gate\)\/pending" \/>;/);
  });
});
