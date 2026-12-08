import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { arrivalUpdate, invitationCarried, linkedCode } from "@/components/gate/door";
import { waitingNotice } from "@/components/gate/waitingRoom";
import { code, root } from "./helpers/screenSource";

/**
 * The doors in 1.2: the domain opens the app, an invitation that is known
 * to be refused makes no account, 18 or over is asked and recorded at every
 * way in, a newer link moves the card on, and the waiting room can tell an
 * applicant when they are let in. Read from the source where only a phone
 * could show it, and run where the rule is a plain function.
 */

const PURPOSE =
  "VINTAGE shows you the photographs in your library, and when each was taken, so you can find one to share. For the one you are posting, it can suggest places near where it was taken, found with Apple Maps. If you turn on On this day from this iPhone in Settings, it reminds you of the days some were taken. Photographs are read on this iPhone, and none is uploaded unless you post it.";

describe("app.json for 1.2", () => {
  const expo = JSON.parse(readFileSync(path.join(root, "app.json"), "utf8")).expo;

  it("is version 1.2.0", () => {
    expect(expo.version).toBe("1.2.0");
  });

  it("associates the domain, for universal links and for saved passwords", () => {
    expect(expo.ios.associatedDomains).toEqual(["applinks:vintagesocial.app", "webcredentials:vintagesocial.app"]);
  });

  it("says On this day from this iPhone in the photo purpose string, the same in all three places", () => {
    const plugins = Object.fromEntries(
      (expo.plugins as unknown[]).filter(Array.isArray).map((p) => [p[0], p[1]] as [string, Record<string, unknown>]),
    );
    expect(expo.ios.infoPlist.NSPhotoLibraryUsageDescription).toBe(PURPOSE);
    expect(plugins["expo-image-picker"].photosPermission).toBe(PURPOSE);
    expect(plugins["expo-media-library"].photosPermission).toBe(PURPOSE);
    expect(PURPOSE.startsWith("VINTAGE")).toBe(true);
  });
});

describe("an invitation's web address in the app", () => {
  const link = code("app/i/[slug].tsx");
  const scheme = code("app/invite/[slug].tsx");

  it("has its own route, which breaks alone with the way back on the page", () => {
    expect(link).toMatch(/^export \{ RecoverPageWithBack as ErrorBoundary \} from "@\/navigation\/Recover";$/m);
  });

  it("goes to the card as vintage://invite/<code> does", () => {
    const target = /<Redirect href=\{\{ pathname: "\/\(gate\)\/invite", params: \{ slug: [^}]+\} \}\} \/>/;
    expect(scheme).toMatch(target);
    expect(link).toMatch(target);
    expect(link).toMatch(/const \{ slug \} = useLocalSearchParams<\{ slug: string \}>\(\);/);
    expect(link).toContain("params: { slug: linkedCode(slug) }");
  });

  it("carries the code in lower case, and nothing the database could not take", () => {
    expect(linkedCode("Chai-Katz")).toBe("chai-katz");
    expect(linkedCode("applereview")).toBe("applereview");
    expect(linkedCode("ab")).toBe("");
    expect(linkedCode("not one!")).toBe("");
    expect(linkedCode("-edge")).toBe("");
    expect(linkedCode(undefined)).toBe("");
    expect(linkedCode(["a", "b"])).toBe("");
  });

  it("is declared in the stack with no header, beside the scheme's, and Growth is declared for the admins", () => {
    const layout = code("app/_layout.tsx");
    expect(layout).toMatch(
      /<Stack\.Screen name="invite\/\[slug\]" options=\{\{ headerShown: false \}\} \/>\s*<Stack\.Screen name="i\/\[slug\]" options=\{\{ headerShown: false \}\} \/>/,
    );
    expect(layout).toContain('<Stack.Screen name="admin/growth" options={{ title: "Growth" }} />');
    expect(layout).toMatch(/headerTitleStyle: \{ fontFamily: type\.serif, fontSize: 17 \}/);
    expect(layout).toContain('<StatusBar style="auto" />');
  });

  it("still has the not-found fallback, and nothing reads the domain's links in a native intent", () => {
    expect(code("app/+not-found.tsx")).toContain('slug ? <Redirect href={{ pathname: "/(gate)/invite", params: { slug } }} /> : <Redirect href="/" />');
    expect(() => readFileSync(path.join(root, "app/+native-intent.tsx"), "utf8")).toThrow();
  });
});

describe("the invitation card's Accept", () => {
  const invite = code("app/(gate)/invite.tsx");
  const submit = invite.slice(invite.indexOf("const submit = async"), invite.indexOf("setTried(true);"));

  it("makes no account for an invitation it already knows is unknown or spent", () => {
    expect(submit).toMatch(
      /code:\s*describeSlugProblem\(slugFromInput\(code\)\) \?\?\s*\(!code\.trim\(\)\s*\? "Enter your invitation\."\s*: unknown\s*\? "That invitation isn’t one we know\."\s*: closed\s*\? "Every invitation behind this link has been taken up\."\s*: null\),/,
    );
    expect(submit).toMatch(/if \(Object\.values\(next\)\.some\(Boolean\)\) return;\s*$/);
  });

  it("asks for 18 or over, here and on the application", () => {
    const apply = code("app/(gate)/apply.tsx");
    for (const src of [invite, apply]) {
      expect(src).toContain("const [adult, setAdult] = useState(false);");
      expect(src).toContain('adult: adult ? null : "Please confirm you are 18 or over.",');
    }
    expect(invite).toMatch(/await joinWithInvite\(\{\s*email,\s*password,\s*adult: true,/);
    expect(apply).toMatch(/await submitApplication\(\{\s*email,\s*password,\s*adult: true,/);
  });

  it("has the box inside the form, after Password and before Accept, never between Accept and what it agrees to", () => {
    const box = '<GateCheck checked={adult} onChange={setAdult} label="I am 18 or over." error={errors.adult} />';
    const form = invite.slice(invite.indexOf("<View style={styles.form}>"), invite.indexOf('<GateButton title="Accept the invitation"'));
    expect(form).toContain(box);
    expect(form.indexOf(box)).toBeGreaterThan(form.indexOf('label="Password"'));
    expect(form.slice(form.indexOf(box))).toMatch(/^<GateCheck[^>]*\/>\s*<\/View>\s*$/);
    // Its words link nowhere: the two documents are linked once, under Accept.
    expect(box).not.toMatch(/legal/);

    const apply = code("app/(gate)/apply.tsx");
    expect(apply).toMatch(
      /<GateCheck checked=\{adult\} onChange=\{setAdult\} label="I am 18 or over\." error=\{errors\.adult\} \/>\s*<GateButton title="Submit application"/,
    );
    expect(apply.match(/router\.push\("\/legal\/(terms|privacy)"\)/g)).toHaveLength(2);
  });

  it("offers each field's own autofill, and a password rule the form's own", () => {
    for (const hint of [
      /label="Name"[^/]*autoComplete="name"\s+textContentType="name"/,
      /label="Username"[^/]*autoComplete="off"/,
      /label="Email"[^/]*autoComplete="email"\s+textContentType="username"\s+keyboardType="email-address"/,
      /label="Password"[^/]*autoComplete="new-password"\s+textContentType="newPassword"\s+passwordRules="minlength: 8;"/,
    ]) {
      expect(invite).toMatch(hint);
    }
    expect(code("app/(gate)/apply.tsx")).toMatch(
      /label="Password"[^/]*autoComplete="new-password"\s+textContentType="newPassword"\s+passwordRules="minlength: 8;"/,
    );
    const signIn = code("app/(gate)/sign-in.tsx");
    expect(signIn).toMatch(/label="Email"[^/]*textContentType="username"/);
    expect(signIn).toMatch(/label="Password"[^/]*textContentType="password"/);
    // The form's rule (validatePassword) is the one iOS is told when it suggests a password.
    expect(readFileSync(path.join(root, "src/utils/validation.ts"), "utf8")).toMatch(/if \(raw\.length < 8\) return/);
  });
});

describe("the 18+ box", () => {
  const box = code("src/components/gate/GateCheck.tsx");

  it("is a checkbox to VoiceOver, ticked or not, with a 44-point row and the field's error line", () => {
    expect(box).toMatch(/export function GateCheck\(\{\s*checked,\s*onChange,\s*label,\s*error,\s*\}: \{/);
    expect(box).toContain('accessibilityRole="checkbox"');
    expect(box).toContain("accessibilityState={{ checked }}");
    expect(box).toContain("onPress={() => onChange(!checked)}");
    expect(box).toMatch(/row: \{[^}]*minHeight: 44/);
    const field = code("src/components/gate/GateField.tsx").match(/\n {2}error: \{[^}]*\}/)?.[0];
    expect(field).toBeTruthy();
    expect(box).toContain(field!);
    expect(box).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});

describe("18 or over is recorded with the account", () => {
  const api = code("src/api/membership.ts");

  it("right after the account is made, on an application and on an invitation", () => {
    expect(api).toMatch(/const user = await signUpOrResume\([^)]*\);\s*await attestAdult\("apply"\);/);
    expect(api).toMatch(/await signUpOrResume\([^)]*\);\s*await attestAdult\("invite"\);\s*const result = await redeemInviteLink\(input\.code\);/);
    expect(api).toContain('import { attestAdult } from "@/api/age";');
    expect(api).not.toMatch(/\.rpc\(\s*"attest_adult"/);
    expect(api).not.toMatch(/rpc\("(join_with_invite|redeem_invite)"/);
  });

  it("in the waiting room, asked before the invitation is taken up", () => {
    const pending = code("app/(gate)/pending.tsx");
    const takeUp = pending.slice(pending.indexOf("const takeUp = async"), pending.indexOf("const { invitation } = useLocalSearchParams"));
    expect(takeUp).toMatch(
      /const adult = await new Promise<boolean>\(\(resolve\) =>\s*showAlert\("Before you join", "VINTAGE is for people aged 18 and over\. Are you\?", \[\s*\{ text: "Cancel", style: "cancel", onPress: \(\) => resolve\(false\) \},\s*\{ text: "I am 18 or over", onPress: \(\) => resolve\(true\) \},\s*\]\),\s*\);\s*if \(!adult\) return;/,
    );
    expect(takeUp.indexOf('await attestAdult("waiting_room");')).toBeGreaterThan(takeUp.indexOf("if (!adult) return;"));
    expect(takeUp.indexOf('await attestAdult("waiting_room");')).toBeLessThan(takeUp.indexOf("await redeemInviteLink(slug);"));
    // Inside the try, so a failure says so in the screen's words and nothing is taken up.
    expect(takeUp.indexOf("try {")).toBeLessThan(takeUp.indexOf('await attestAdult("waiting_room");'));
  });
});

describe("a second invitation tapped while the card is open", () => {
  it("fills an empty field", () => {
    expect(arrivalUpdate({ code: "", arrivedWith: "" }, "june-nakamura")).toEqual({ code: "june-nakamura", arrivedWith: "june-nakamura" });
    expect(arrivalUpdate({ code: "  ", arrivedWith: "chai-katz" }, "june-nakamura")).toEqual({ code: "june-nakamura", arrivedWith: "june-nakamura" });
  });

  it("replaces the code the last link brought, while it is untouched", () => {
    expect(arrivalUpdate({ code: "chai-katz", arrivedWith: "chai-katz" }, "June-Nakamura")).toEqual({
      code: "june-nakamura",
      arrivedWith: "june-nakamura",
    });
    expect(arrivalUpdate({ code: "chai-katz", arrivedWith: "chai-katz" }, "https://vintagesocial.app/i/june-nakamura")).toEqual({
      code: "june-nakamura",
      arrivedWith: "june-nakamura",
    });
  });

  it("keeps a code the visitor typed, and still moves the arrival, which the door then carries", () => {
    const next = arrivalUpdate({ code: "my-own-code", arrivedWith: "chai-katz" }, "june-nakamura");
    expect(next).toEqual({ code: "my-own-code", arrivedWith: "june-nakamura" });
    expect(invitationCarried(next!.arrivedWith, false)).toBe("june-nakamura");
  });

  it("ignores junk, nothing, and the same link again", () => {
    for (const incoming of [undefined, "", "ab", "not one!", "-edge-"]) {
      expect(arrivalUpdate({ code: "", arrivedWith: "chai-katz" }, incoming), String(incoming)).toBeNull();
    }
    expect(arrivalUpdate({ code: "chai-katz", arrivedWith: "chai-katz" }, "chai-katz")).toBeNull();
  });

  it("is how the card follows the route's suffix, which it no longer captures once", () => {
    const invite = code("app/(gate)/invite.tsx");
    expect(invite).toContain('const [arrivedWith, setArrivedWith] = useState(params.slug ?? "");');
    expect(invite).toContain("const [code, setCode] = useState(arrivedWith);");
    expect(invite).toMatch(
      /useEffect\(\(\) => \{\s*const next = arrivalUpdate\(\{ code, arrivedWith \}, params\.slug\);\s*if \(!next\) return;[\s\S]*?setArrivedWith\(next\.arrivedWith\);\s*\}, \[params\.slug\]\);/,
    );
    expect(invite).toMatch(/const goIn = useDoorClosesBehind\(busy, invitationCarried\(arrivedWith, tried\)\);/);
  });
});

describe("Tell me when I’m in", () => {
  it("is offered only on a phone that can be pushed to and has not been asked, and may be", () => {
    expect(waitingNotice(true, { status: "undetermined", canAskAgain: true }, null)).toBe("ask");
    expect(waitingNotice(false, { status: "undetermined", canAskAgain: true }, null)).toBeNull();
    expect(waitingNotice(true, { status: "undetermined", canAskAgain: false }, null)).toBeNull();
    expect(waitingNotice(true, { status: "granted", canAskAgain: true }, null)).toBeNull();
    expect(waitingNotice(true, { status: "denied", canAskAgain: false }, null)).toBeNull();
    expect(waitingNotice(true, { status: "unsupported", canAskAgain: false }, null)).toBeNull();
    expect(waitingNotice(true, null, null)).toBeNull();
  });

  it("says a notice will come after a yes, and is gone for good after a no", () => {
    expect(waitingNotice(true, { status: "undetermined", canAskAgain: true }, "granted")).toBe("told");
    expect(waitingNotice(true, { status: "granted", canAskAgain: true }, "granted")).toBe("told");
    // Turned off in Settings since: the line would no longer be true.
    expect(waitingNotice(true, { status: "denied", canAskAgain: false }, "granted")).toBeNull();
    expect(waitingNotice(true, { status: "undetermined", canAskAgain: true }, "denied")).toBeNull();
    expect(waitingNotice(true, { status: "denied", canAskAgain: false }, "denied")).toBeNull();
    expect(waitingNotice(true, { status: "undetermined", canAskAgain: true }, "unsupported")).toBeNull();
    // A request that came to nothing leaves it offered.
    expect(waitingNotice(true, { status: "undetermined", canAskAgain: true }, "undetermined")).toBe("ask");
  });

  const pending = code("app/(gate)/pending.tsx");

  it("reads the phone's answer without asking, as the screen opens and each time the app comes back, above the redirect", () => {
    expect(pending).toMatch(
      /React\.useEffect\(\(\) => \{\s*if \(!pushSupported\(\)\) return;[\s\S]*?noticePermission\(\)[\s\S]*?read\(\);\s*const sub = AppState\.addEventListener\("change", \(state\) => \{\s*if \(state === "active"\) read\(\);\s*\}\);/,
    );
    expect(pending.indexOf("noticePermission()")).toBeLessThan(pending.indexOf("if (session === null) return <Redirect"));
    expect(pending).toContain("const notices = waitingNotice(pushSupported(), noticeRead, noticeAnswer);");
  });

  it("asks iOS with the tap itself, and says plainly when it could not", () => {
    expect(pending).toMatch(
      /const tellMe = async \(\) => \{\s*const userId = session\?\.user\?\.id;\s*if \(!userId\) return;\s*setAskingNotices\(true\);\s*try \{\s*setNoticeAnswer\(await askForNotices\(userId\)\);\s*\} catch \(err\) \{\s*showAlert\("Couldn’t turn on notices", errorMessage\(err, "Nothing changed\. Try again in a moment\."\)\);/,
    );
    expect(pending.match(/askForNotices\(/g)).toHaveLength(1);
  });

  it("sits after Check status, while a decision is still to come, and waits while the account is deleted", () => {
    const fragment = pending.slice(pending.indexOf("{awaitsDecision(status) ? ("), pending.indexOf('<GateButton title="Sign out"'));
    expect(fragment).toMatch(/^\{awaitsDecision\(status\) \? \(\s*<>\s*<GateButton title="Check status"/);
    expect(fragment).toMatch(
      /\{notices === "ask" \? \(\s*<GateButton title="Tell me when I’m in" variant="quiet" onPress=\{tellMe\} loading=\{askingNotices\} disabled=\{deleting\}[^>]*\/>\s*\) : notices === "told" \? \(\s*<Text style=\{styles\.checked\}>We’ll send one notice when a member lets you in\.<\/Text>\s*\) : null\}/,
    );
    expect(fragment.indexOf("Tell me when I’m in")).toBeGreaterThan(fragment.indexOf('title="Check status"'));
  });
});
