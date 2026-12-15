import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { CommonActions, StackActions, StackRouter, type ParamListBase, type StackNavigationState } from "@react-navigation/routers";
import { describe, expect, it } from "vitest";
import { arrivalUpdate, backFromDoor, cardOpenIn, invitationCarried, linkedCode, linkTappedBy } from "@/components/gate/door";
import { awaitsApproval, awaitsDecision, waitingNotice } from "@/components/gate/waitingRoom";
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

  it("is version 1.2.0 or later (1.3.0 since release 1.3: tests/door-1-3.test.ts)", () => {
    const [major, minor] = String(expo.version).split(".").map(Number);
    expect(major * 1000 + minor).toBeGreaterThanOrEqual(1002);
  });

  // From the 1.3.1 TestFlight build on, the domain is left out: the signing profile
  // EAS builds with does not carry the Associated Domains capability, so
  // the build cannot ask for it. Universal links (and saved
  // passwords for vintagesocial.app) come back once the profile carries
  // Associated Domains, and this then expects the two entries again:
  // "applinks:vintagesocial.app" and "webcredentials:vintagesocial.app".
  // Until then a shared link opens the website, vintagesocial.app, whose
  // invitation page hands off to the app through the vintage:// scheme
  // (api/invite.ts, vintage://invite/<slug>), so the scheme has to stay.
  it("leaves the domain out until the signing profile carries Associated Domains, and keeps the vintage:// scheme", () => {
    expect(expo.ios.associatedDomains).toBeUndefined();
    expect(expo.scheme).toBe("vintage");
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
    expect(link).toMatch(/const \{ slug \} = useLocalSearchParams<\{ slug: string \}>\(\);\s*const code = linkedCode\(slug\);/);
    expect(link).toContain("params: { slug: code }");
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
    expect(layout).toMatch(/headerTitleStyle: \{ fontFamily: type\.serif, fontSize: 17, fontWeight: "400" \}/);
    expect(layout).toContain('<StatusBar style="auto" />');
  });

  it("still has the not-found fallback, and nothing reads the domain's links in a native intent", () => {
    expect(code("app/+not-found.tsx")).toContain('slug ? <Redirect href={{ pathname: "/(gate)/invite", params: { slug } }} /> : <Redirect href="/" />');
    // expo-router takes +native-intent with any source ending.
    expect(readdirSync(path.join(root, "app")).filter((name) => /^\+native-intent\./.test(name))).toEqual([]);
  });
});

describe("the invitation card's Accept", () => {
  const invite = code("app/(gate)/invite.tsx");
  const submit = invite.slice(invite.indexOf("const submit = async"), invite.indexOf("setTried(true);"));

  it("makes no account for an invitation it already knows is unknown or spent", () => {
    expect(submit).toMatch(
      /code:\s*describeSlugProblem\(slugFromInput\(code\)\) \?\?\s*\(!code\.trim\(\)\s*\? "Enter your invitation\."\s*: unknown\s*\? "That invitation isn’t open\."\s*: closed\s*\? "The member behind this link has no invitations left\."\s*: null\),/,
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
    expect(code("src/components/gate/GateCheck.tsx")).not.toMatch(/legal|router\.push|accessibilityRole="link"/);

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

type Stack = StackNavigationState<ParamListBase>;

describe("an invitation tapped while the card is already open", () => {
  it("finds the card anywhere beneath the link's route, and nowhere else", () => {
    expect(cardOpenIn([{ name: "(gate)/landing" }, { name: "(gate)/invite" }, { name: "i/[slug]" }])).toBe(true);
    expect(cardOpenIn([{ name: "(gate)/landing" }, { name: "(gate)/invite" }, { name: "legal/[doc]" }, { name: "invite/[slug]" }])).toBe(true);
    expect(cardOpenIn([{ name: "i/[slug]" }])).toBe(false);
    expect(cardOpenIn([{ name: "(gate)/landing" }, { name: "invite/[slug]" }])).toBe(false);
    expect(cardOpenIn(undefined)).toBe(false);
  });

  it("goes back to that card, which is handed the new code, where a redirect laid a second card over it", () => {
    // The app's one stack (app/_layout.tsx), run by the installed router.
    const router = StackRouter({});
    const options = { routeNames: ["(gate)/landing", "(gate)/invite", "i/[slug]", "invite/[slug]"], routeParamList: {}, routeGetIdList: {} };
    let state = router.getInitialState(options) as Stack;
    state = router.getStateForAction(state, CommonActions.navigate({ name: "(gate)/invite", params: { slug: "chai-katz" } }), options) as Stack;
    const card = state.routes[1];
    // The newer link, as the app's linking hands it on: its own route, over the card.
    state = router.getStateForAction(state, CommonActions.navigate({ name: "i/[slug]", params: { slug: "june-nakamura" } }), options) as Stack;
    expect(cardOpenIn(state.routes)).toBe(true);

    // <Redirect> is router.replace: a second card, and the first still open beneath it.
    const redirected = router.getStateForAction(state, StackActions.replace("(gate)/invite", { slug: "june-nakamura" }), options) as Stack;
    expect(redirected.routes.map((r) => r.name)).toEqual(["(gate)/landing", "(gate)/invite", "(gate)/invite"]);

    // router.dismissTo is POP_TO: the same card, its route given the new code.
    const back = router.getStateForAction(state, StackActions.popTo("(gate)/invite", { slug: "june-nakamura" }), options) as Stack;
    expect(back.routes.map((r) => r.name)).toEqual(["(gate)/landing", "(gate)/invite"]);
    expect(back.routes[1].key).toBe(card.key);
    expect(back.routes[1].params).toEqual({ slug: "june-nakamura" });
    // Which the card takes as a newer link (its effect on params.slug, above).
    expect(arrivalUpdate({ code: "chai-katz", arrivedWith: "chai-katz" }, (back.routes[1].params as { slug: string }).slug)).toEqual({
      code: "june-nakamura",
      arrivedWith: "june-nakamura",
    });
  });

  it("is how both link routes land: back to an open card, else the redirect they always made", () => {
    const hook = code("src/components/gate/useDoor.ts");
    expect(hook).toMatch(/export function useBackToTheCard\(code: string\): boolean \{/);
    expect(hook).toContain("const open = cardOpenIn(navigation.getState()?.routes);");
    expect(hook).toMatch(
      /useFocusEffect\(\s*useCallback\(\(\) => \{\s*if \(open\) router\.dismissTo\(\{ pathname: "\/\(gate\)\/invite", params: \{ slug: code \} \}\);\s*\}, \[open, code, router\]\),\s*\);\s*return open;/,
    );
    // A member already let in stays where they were first (below); for anyone else, as before.
    expect(code("app/i/[slug].tsx")).toMatch(
      /const cardOpen = useBackToTheCard\(code\);\s*const staysPut = useMemberStaysPut\(\);\s*if \(staysPut\) return null;\s*if \(cardOpen\) return null;\s*return <Redirect href=\{\{ pathname: "\/\(gate\)\/invite", params: \{ slug: code \} \}\} \/>;/,
    );
    expect(code("app/invite/[slug].tsx")).toMatch(
      /const cardOpen = useBackToTheCard\(slug \?\? ""\);\s*const staysPut = useMemberStaysPut\(\);\s*if \(staysPut\) return null;\s*if \(cardOpen\) return null;\s*return <Redirect href=\{\{ pathname: "\/\(gate\)\/invite", params: \{ slug: slug \?\? "" \} \}\} \/>;/,
    );
  });
});

describe("an invitation tapped by a member already let in", () => {
  const session = { user: { id: "member" } };

  it("is not known while the session, or a signed-in member's profile, is still being read", () => {
    expect(linkTappedBy(undefined, false, undefined)).toBe("reading");
    expect(linkTappedBy(session, false, undefined)).toBe("reading");
    // A cold start's profile is null at first: not taken for a visitor's.
    expect(linkTappedBy(session, false, null)).toBe("reading");
  });

  it("is a member's once their profile says approved; a visitor's when signed out or still waiting", () => {
    expect(linkTappedBy(session, true, "approved")).toBe("member");
    expect(linkTappedBy(null, false, undefined)).toBe("visitor");
    expect(linkTappedBy(null, true, null)).toBe("visitor");
    for (const status of ["pending", "waitlisted", "rejected", "suspended", null]) {
      expect(linkTappedBy(session, true, status)).toBe("visitor");
    }
  });

  it("goes back to where the member was, or to Home when the link opened the app", () => {
    const calls: string[] = [];
    const router = (canGoBack: boolean) => ({
      canGoBack: () => canGoBack,
      back: () => void calls.push("back"),
      replace: (href: "/") => void calls.push(`replace ${href}`),
    });
    backFromDoor(router(true));
    backFromDoor(router(false));
    expect(calls).toEqual(["back", "replace /"]);
  });

  it("is how the hook decides, once, and the card is never drawn for a member", () => {
    const hook = code("src/components/gate/useDoor.ts");
    const body = hook.slice(hook.indexOf("export function useMemberStaysPut(): boolean {"));
    expect(body).toMatch(/const \{ session, profile, profileLoaded \} = useSession\(\);/);
    expect(body).toMatch(/const who = linkTappedBy\(session, profileLoaded, profile\?\.status\);/);
    expect(body).toMatch(
      /useEffect\(\(\) => \{\s*if \(who !== "member" \|\| gone\.current\) return;\s*gone\.current = true;\s*backFromDoor\(router\);\s*\}, \[who, router\]\);\s*return who !== "visitor";/,
    );
  });
});

describe("Tell me when I’m in", () => {
  const undetermined = { status: "undetermined", canAskAgain: true } as const;
  const granted = { status: "granted", canAskAgain: true } as const;
  const denied = { status: "denied", canAskAgain: false } as const;
  const pending = code("app/(gate)/pending.tsx");

  it("is offered only on a phone that can be pushed to and has not been asked, and may be", () => {
    expect(waitingNotice(true, undetermined, null, false)).toBe("ask");
    expect(waitingNotice(false, undetermined, null, false)).toBeNull();
    expect(waitingNotice(true, { status: "undetermined", canAskAgain: false }, null, false)).toBeNull();
    expect(waitingNotice(true, granted, null, false)).toBeNull();
    expect(waitingNotice(true, denied, null, false)).toBeNull();
    expect(waitingNotice(true, { status: "unsupported", canAskAgain: false }, null, false)).toBeNull();
    expect(waitingNotice(true, null, null, false)).toBeNull();
  });

  it("says a notice will come only once the token is filed, and is gone for good after a no", () => {
    expect(waitingNotice(true, undetermined, "granted", true)).toBe("told");
    // A yes whose filing failed promises nothing; the filing is tried again on the next return.
    expect(waitingNotice(true, undetermined, "granted", false)).toBeNull();
    // Allowed before, or signed back in: filed as the screen opens, and said once it is.
    expect(waitingNotice(true, granted, null, false)).toBeNull();
    expect(waitingNotice(true, granted, null, true)).toBe("told");
    // Turned off in Settings since: the line would no longer be true.
    expect(waitingNotice(true, denied, "granted", true)).toBeNull();
    expect(waitingNotice(true, denied, null, true)).toBeNull();
    expect(waitingNotice(true, undetermined, "denied", false)).toBeNull();
    expect(waitingNotice(true, denied, "denied", false)).toBeNull();
    expect(waitingNotice(true, undetermined, "unsupported", false)).toBeNull();
    // A request that came to nothing leaves it offered.
    expect(waitingNotice(true, undetermined, "undetermined", false)).toBe("ask");
  });

  it("is only for an application with the admins, never an account with none", () => {
    expect(awaitsApproval("applied")).toBe(true);
    expect(awaitsApproval("waitlisted")).toBe(true);
    for (const state of ["none", "rejected", "suspended", "approved"] as const) {
      expect(awaitsApproval(state), state).toBe(false);
    }
    // Check status is still there for "none"; the notice, which no decision could send, is not.
    expect(awaitsDecision("none")).toBe(true);
    expect(pending).toContain(
      "const notices = awaitsApproval(status) ? waitingNotice(pushSupported(), noticeRead, noticeAnswer, noticeFiled) : null;",
    );
    expect(pending).toContain("const applicant = awaitsApproval(status) ? session?.user?.id : undefined;");
    expect(pending.indexOf("const status = waitingRoomState(")).toBeLessThan(pending.indexOf("const applicant ="));
  });

  it("reads the phone's answer without asking, as the screen opens and each time the app comes back, above the redirect", () => {
    expect(pending).toMatch(
      /React\.useEffect\(\(\) => \{\s*if \(!pushSupported\(\) \|\| !applicant\) return;[\s\S]*?noticePermission\(\)[\s\S]*?read\(\);\s*const sub = AppState\.addEventListener\("change", \(state\) => \{\s*if \(state === "active"\) read\(\);\s*\}\);[\s\S]*?\}, \[applicant, fileNotices\]\);/,
    );
    expect(pending.indexOf("noticePermission()")).toBeLessThan(pending.indexOf("if (session === null) return <Redirect"));
  });

  it("files the token wherever the phone allows notices, once, and knows whether it was filed", () => {
    // Signed back in (sign-out takes the row away), or on a phone that allowed
    // VINTAGE's notices before: nobody asks, and nothing else files it for an applicant.
    expect(pending).toMatch(/setNoticeRead\(now\);\s*if \(now\.status === "granted"\) void fileNotices\(applicant\);/);
    expect(pending).toMatch(
      /const done = registerForPush\(userId\)\s*\.catch\(\(\) => null\)\s*\.then\(\(token\) => \{\s*if \(!token && filing\.current\?\.userId === userId\) filing\.current = null;\s*setNoticeFiled\(Boolean\(token\)\);\s*return Boolean\(token\);/,
    );
    expect(pending.match(/registerForPush\(/g)).toHaveLength(1);
    expect(pending.indexOf("const fileNotices = React.useCallback(")).toBeLessThan(pending.indexOf("if (session === null) return <Redirect"));
  });

  it("asks iOS with the tap itself, says a notice will come only once the token is filed, and says plainly when it could not", () => {
    expect(pending).toMatch(
      /const tellMe = async \(\) => \{\s*const userId = session\?\.user\?\.id;\s*if \(!userId\) return;\s*setAskingNotices\(true\);\s*try \{\s*const answer = await askForNotices\(userId\);\s*if \(answer === "granted"\) await fileNotices\(userId\);\s*setNoticeAnswer\(answer\);\s*\} catch \(err\) \{\s*showAlert\("Couldn’t turn on notices", errorMessage\(err, "Nothing changed\. Try again in a moment\."\)\);/,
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
