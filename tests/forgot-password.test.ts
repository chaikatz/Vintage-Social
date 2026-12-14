import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { code } from "./helpers/screenSource";
import { PRIVACY_POLICY } from "@/legal/documents";

/**
 * A forgotten password (1.3): Sign in → Forgot your password? emails a
 * link; the link opens Choose a new password, in the app or on the
 * website; only Save it spends the token (src/api/password.ts). And the
 * words the owner needs to make the email work, with Confirm email kept
 * off (LAUNCH_READINESS.md B4).
 */

type AuthError = { message: string; status?: number; code?: string; name?: string; __isAuthError?: boolean };

const h = vi.hoisted(() => ({
  session: null as null | { user: { id: string } },
  calls: [] as string[],
  verifyError: null as null | AuthError,
  updateError: null as null | AuthError,
}));

vi.mock("@/lib/env", () => ({ isDemoMode: () => false }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: h.session } }),
      signOut: async (options?: { scope?: string }) => {
        h.calls.push(`signOut ${options?.scope}`);
        h.session = null;
        return { error: null };
      },
      verifyOtp: async (params: { token_hash: string; type: string }) => {
        h.calls.push(`verifyOtp ${params.type} ${params.token_hash}`);
        if (h.verifyError) return { data: { user: null, session: null }, error: h.verifyError };
        h.session = { user: { id: "recovered" } };
        return { data: { user: h.session.user, session: h.session }, error: null };
      },
      updateUser: async (attrs: { password: string }) => {
        h.calls.push(`updateUser ${attrs.password}`);
        if (h.updateError) {
          const error = h.updateError;
          h.updateError = null;
          return { data: { user: null }, error };
        }
        return { data: { user: h.session?.user ?? null }, error: null };
      },
      resetPasswordForEmail: async (email: string, options?: { redirectTo?: string }) => {
        h.calls.push(`reset ${email} ${options?.redirectTo}`);
        return { data: {}, error: null };
      },
    },
  },
}));

const { LINK_SPENT, RESET_REDIRECT, linkSpent, onAnIPhone, resetAppLink, resetLinkParams, sendPasswordReset, setNewPassword, leaveAfterNewPassword } =
  await import("@/api/password");
const { errorMessage } = await import("@/utils/errorMessage");

const HASH = "4a7f0c9e1b2d3f5a6c7e8d9f0a1b2c3d4e5f60718293a4b5c6d7e8f9";

beforeEach(() => {
  h.session = null;
  h.calls = [];
  h.verifyError = null;
  h.updateError = null;
});

describe("the link in the email", () => {
  it("leads to the page that chooses the password, on the website's address", () => {
    expect(RESET_REDIRECT).toBe("https://vintagesocial.app/new-password");
  });

  it("is whole with a token's hash and type=recovery, and nothing else is", () => {
    expect(resetLinkParams({ token_hash: HASH, type: "recovery" })).toBe(HASH);
    expect(resetLinkParams({ token_hash: [HASH], type: ["recovery"] })).toBe(HASH);
    expect(resetLinkParams({ token_hash: "pkce_abc-DEF_123", type: "recovery" })).toBe("pkce_abc-DEF_123");
    for (const params of [
      {},
      { token_hash: HASH },
      { type: "recovery" },
      { token_hash: HASH, type: "signup" },
      { token_hash: HASH, type: "magiclink" },
      { token_hash: "short", type: "recovery" },
      { token_hash: "x".repeat(201), type: "recovery" },
      { token_hash: "abc def ghi", type: "recovery" },
      { token_hash: "abcdefgh&type=signup", type: "recovery" },
      { token_hash: 12345678, type: "recovery" },
    ]) {
      expect(resetLinkParams(params as Record<string, unknown>), JSON.stringify(params)).toBeNull();
    }
  });

  it("is handed to the app as its own scheme, with the same token", () => {
    expect(resetAppLink(HASH)).toBe(`vintage://new-password?token_hash=${HASH}&type=recovery`);
  });

  it("is offered to the app only on an iPhone (or an iPad), never on a computer", () => {
    expect(onAnIPhone("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")).toBe(true);
    expect(onAnIPhone("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148")).toBe(true);
    expect(onAnIPhone("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15")).toBe(false);
    expect(onAnIPhone("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")).toBe(false);
    expect(onAnIPhone(undefined)).toBe(false);
    expect(onAnIPhone(null)).toBe(false);
  });
});

describe("asking for the email", () => {
  it("sends the address as typed, trimmed, with the page to come back to", async () => {
    await sendPasswordReset("  ada@example.test ");
    expect(h.calls).toEqual(["reset ada@example.test https://vintagesocial.app/new-password"]);
  });
});

describe("choosing the new password", () => {
  it("checks the token only now, then sets the password, as the account the link was for", async () => {
    await setNewPassword(HASH, "a new one at last");
    expect(h.calls).toEqual([`verifyOtp recovery ${HASH}`, "updateUser a new one at last"]);
  });

  it("signs another account on this device out first, here only, and only when one is signed in", async () => {
    h.session = { user: { id: "someone-else" } };
    await setNewPassword(HASH, "a new one at last");
    expect(h.calls).toEqual(["signOut local", `verifyOtp recovery ${HASH}`, "updateUser a new one at last"]);
  });

  it("says the link is spent when Auth refuses the token, and changes nothing", async () => {
    h.verifyError = { message: "Email link is invalid or has expired", status: 403, code: "otp_expired", name: "AuthApiError", __isAuthError: true };
    const thrown = await setNewPassword(HASH, "a new one at last").catch((err: unknown) => err);
    expect(linkSpent(thrown)).toBe(true);
    expect(h.calls).toEqual([`verifyOtp recovery ${HASH}`]);
    expect(LINK_SPENT).toBe(
      "That link has expired or has already been used. Ask for a new one: Sign in, then Forgot your password?",
    );
    // Our own sentence: the page shows it as it is.
    expect(errorMessage(new Error(LINK_SPENT), "fallback")).toBe(LINK_SPENT);
  });

  it("does not call a link spent when Auth could not be reached: the page's own words say to try again", async () => {
    const offline = { message: "Failed to fetch", status: 0, name: "AuthRetryableFetchError", __isAuthError: true };
    h.verifyError = offline;
    await expect(setNewPassword(HASH, "a new one at last")).rejects.toBe(offline);
    expect(linkSpent(offline)).toBe(false);
    expect(errorMessage(offline, "Your password is as it was.")).toBe("Your password is as it was.");
  });

  it("passes on Auth's reason for refusing a password, and a second try does not ask for the spent token again", async () => {
    const same = { message: "New password should be different from the old password.", status: 422, code: "same_password", name: "AuthApiError", __isAuthError: true };
    h.updateError = same;
    await expect(setNewPassword(HASH, "the old one")).rejects.toBe(same);
    expect(errorMessage(same, "fallback")).toBe("New password should be different from the old password.");
    h.calls = [];
    await setNewPassword(HASH, "another one");
    expect(h.calls).toEqual(["updateUser another one"]);
  });

  it("on the website, leaves the session the link opened", async () => {
    h.session = { user: { id: "recovered" } };
    await leaveAfterNewPassword();
    expect(h.calls).toEqual(["signOut local"]);
  });
});

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const flat = (s: string) => s.replace(/^> ?/gm, "").replace(/\s+/g, " ");

describe("the screens", () => {
  const signIn = code("app/(gate)/sign-in.tsx");
  const forgot = code("app/(gate)/forgot-password.tsx");
  const next = code("app/(gate)/new-password.tsx");

  it("Sign in has Forgot your password? under the password, a link to its own page", () => {
    expect(signIn).toMatch(
      /textContentType="password"\s*\/>\s*<Pressable[^>]*onPress=\{\(\) => router\.push\("\/\(gate\)\/forgot-password"\)\}\s+accessibilityRole="link"\s*>\s*<Text style=\{styles\.forgotText\}>Forgot your password\?<\/Text>/,
    );
    // Signing in is as it was.
    expect(signIn).toContain("supabase.auth.signInWithPassword({");
    expect(signIn).toContain('showAlert("Sign in failed", errorMessage(err, "Check your connection and try again."));');
  });

  it("A new password asks for the email, sends the link, and says the same whether or not an account uses it", () => {
    expect(forgot).toContain('eyebrow="Members"');
    expect(forgot).toContain('title="A new password"');
    expect(forgot).toContain('"Enter the email you joined with. We’ll send a link to choose a new password."');
    expect(forgot).toContain(
      '"If an account uses that email, a link to choose a new password is on its way. It works once, within the hour."',
    );
    expect(forgot).toContain('const wrong = email.trim() ? validateEmail(email) : "Enter your email.";');
    expect(forgot).toContain('<GateButton title="Send the link" variant="solid" onPress={submit} loading={busy} />');
    expect(forgot).toContain('<GateButton title="Back to sign in" variant="outline" onPress={backToSignIn} />');
    expect(forgot).toContain(
      'showAlert(\n        "Couldn’t send the link",\n        errorMessage(err, "The email couldn’t be sent just now. Try again in a minute, or write to support@vintagesocial.app."),\n      );',
    );
    expect(forgot).toContain("await sendPasswordReset(email);");
  });

  it("Choose a new password spends the token only when Save it is pressed", () => {
    expect(next).toContain("const tokenHash = resetLinkParams(useLocalSearchParams());");
    // Opening the page checks nothing: a mail scanner that opened the link has not used it.
    expect(next).not.toMatch(/verifyOtp|useEffect/);
    const submit = next.slice(next.indexOf("const submit = async () => {"), next.indexOf("const toSignIn"));
    expect(submit).toContain("await setNewPassword(tokenHash, password);");
    expect(next.match(/setNewPassword\(/g)).toHaveLength(1);
    expect(next).toContain('title="Choose a new password" blurb="At least 8 characters."');
    expect(next).toMatch(/label="New password"[^/]*secureTextEntry\s+autoComplete="new-password"\s+textContentType="newPassword"/);
    expect(next).toMatch(/label="The same again"[^/]*secureTextEntry\s+autoComplete="new-password"\s+textContentType="newPassword"/);
    expect(next).toContain('<GateButton title="Save it" variant="solid" onPress={submit} loading={busy} />');
    expect(next).toContain("password: validatePassword(password),");
    expect(next).toContain('again: password === again ? null : "The two passwords aren’t the same.",');
  });

  it("says a link that is not whole, or spent, is so, with no form", () => {
    expect(next).toContain('const INCOMPLETE = "This link isn’t complete. Ask for a new one: Sign in, then Forgot your password?";');
    expect(next).toMatch(/if \(!tokenHash \|\| spent\) \{\s*return \(\s*<GateLayout>\s*<GateHeading eyebrow="Members" title="Choose a new password" blurb=\{spent \? LINK_SPENT : INCOMPLETE\} \/>\s*<GateButton title="Sign in" variant="outline" onPress=\{toSignIn\} \/>\s*<\/GateLayout>/);
    expect(next).toMatch(/if \(linkSpent\(err\)\) \{\s*setSpent\(true\);\s*return;\s*\}/);
    expect(next).toContain('errorMessage(err, "Your password is as it was. Check your connection and try again."),');
  });

  it("goes in, in the app; on the website it signs out again and says where to sign in", () => {
    expect(next).toContain('const web = Platform.OS === "web";');
    expect(next).toMatch(
      /await setNewPassword\(tokenHash, password\);\s*if \(web\) \{\s*await leaveAfterNewPassword\(\);\s*setDone\(true\);\s*return;\s*\}\s*showAlert\("Your password is changed"\);\s*await enterApp\(\);/,
    );
    expect(next).toContain('blurb="Your password is changed. Sign in with it in VINTAGE."');
  });

  it("offers the app, on the website on an iPhone only, with the same link", () => {
    expect(next).toContain('const phone = web && typeof navigator !== "undefined" && onAnIPhone(navigator.userAgent);');
    expect(next).toMatch(
      /\{phone \? \(\s*<Text style=\{styles\.handoff\}>\s*Have VINTAGE on this phone\?\{" "\}\s*<Text\s+style=\{styles\.handoffLink\}\s+accessibilityRole="link"\s+onPress=\{\(\) => window\.location\.assign\(resetAppLink\(tokenHash\)\)\}\s*>\s*Open it there\.\s*<\/Text>\s*<\/Text>\s*\) : null\}/,
    );
  });

  it("both are pages at the door, with no header, and nothing shouts", () => {
    const layout = read("app/_layout.tsx");
    expect(layout).toContain('<Stack.Screen name="(gate)/forgot-password" options={{ headerShown: false }} />');
    expect(layout).toContain('<Stack.Screen name="(gate)/new-password" options={{ headerShown: false }} />');
    for (const src of [forgot, next]) {
      expect(src).toMatch(/^export \{ RecoverPageWithBack as ErrorBoundary \} from "@\/navigation\/Recover";$/m);
      expect(src).toMatch(/<GateLayout>/);
      expect(src).not.toMatch(/!["'`]|!\s*</);
    }
    expect(read("src/api/password.ts")).not.toMatch(/!"/);
  });
});

describe("what the owner sets, and what the documents say", () => {
  it("the local config allows the reset's addresses and keeps confirmations off", () => {
    const config = read("supabase/config.toml");
    expect(config).toContain('additional_redirect_urls = ["vintage://", "https://vintagesocial.app/new-password", "vintage://new-password"]');
    expect(config).toMatch(/\nenable_confirmations = false\n/);
    expect(config).not.toContain("enable them (and");
  });

  it("the launch guide's item 2 sets the email up, with a link that spends nothing when opened, and Confirm email off", () => {
    const guide = read("APP_STORE_LAUNCH.md");
    const release = guide.slice(guide.indexOf("#### Release 1.3"), guide.indexOf("### Step 5", guide.indexOf("#### Release 1.3")));
    const item = flat(release.slice(release.indexOf("2. **Email for new passwords.**"), release.indexOf("3. **Push version 6.**")));
    for (const words of [
      "Before 1.3 goes to App Review",
      "`OWNER:` Resend (resend.com), chosen 10 December 2026",
      "its DKIM signature for `vintagesocial.app` is what passes DMARC",
      "Click and open tracking stay off: click tracking rewrites the link",
      "never into this repository or a chat",
      "sender `no-reply@vintagesocial.app`, name `VINTAGE`",
      "Redirect URLs `https://vintagesocial.app/new-password` and `vintage://new-password`",
      "Subject `Choose a new password for VINTAGE`",
      '<a href="https://vintagesocial.app/new-password?token_hash={{ .TokenHash }}&type=recovery">Choose a new password</a>',
      "The link works once, within the hour. If you didn’t ask, leave this email: your password stays as it is.",
      "**Confirm email stays off**",
      "Email OTP Expiration stays 3600",
      "section 6's check 45",
    ]) {
      expect(item, words).toContain(words);
    }
    // Only inside the sentence that says why it is not used.
    expect(item.match(/ConfirmationURL/g)).toHaveLength(1);
    expect(item).toContain("never `{{ .ConfirmationURL }}`");
    expect(item).not.toContain("!");
    const back = flat(release.slice(release.indexOf("**Rollbacks.**")));
    expect(back).toContain("**Email (item 2):** **Authentication** → **Email Templates** → **Reset password** back to its default, and no Redirect URLs.");
    expect(back).toContain("**Email (item 2):** nothing: the sentence on the email delivery provider stays true while it sends nothing.");
  });

  it("B4 and the production README give the true reason Confirm email stays off, and the redirect URLs", () => {
    const b4 = flat(read("LAUNCH_READINESS.md"));
    expect(b4).toContain(
      "**B4. Confirm email must stay off, or sign-up breaks.** `submitApplication` and `joinWithInvite` call `supabase.auth.signUp` and go straight on as the new account. With Confirm email on, Supabase returns the new user but no session, so the next step runs signed out and is refused.",
    );
    expect(b4).toContain('build 64 says "This email already has an account. Sign in instead." on Apply. Keep it off. Resetting a password (1.3) does not need it.');
    expect(b4).toContain("switch **Confirm email** off. (See B4.)");
    const readme = flat(read("supabase/production/README.md"));
    for (const doc of [b4, readme]) expect(doc).not.toContain("Sign-up did not return a user");
    expect(readme).toContain("Supabase returns the new user but no session, so the next step runs signed out and is refused");
    expect(readme).toContain(
      "**Authentication → URL Configuration**: Site URL `https://vintagesocial.app`; Redirect URLs `https://vintagesocial.app/new-password` and `vintage://new-password` (1.3's password reset). No magic links or OAuth.",
    );
    expect(readme).not.toContain("never uses magic links, OAuth or password recovery flows");
  });

  it("the Privacy Policy says who sends the email, and only for that", () => {
    const kept = PRIVACY_POLICY.split(/\n\n+/);
    const where = kept[kept.indexOf("## Where it is kept") + 1];
    expect(where).toMatch(/Emails that let you choose a new password are sent through [^.]*our email delivery provider, which handles your email address only to send them\./);
    expect(where.indexOf("Emails that let you choose")).toBeGreaterThan(where.indexOf("hosted on Vercel"));
    expect(read("public/privacy.html")).toContain("Emails that let you choose a new password are sent through");
  });
});

describe("the email delivery provider is Resend, and the domain's own email is left alone", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const guide = readFileSync(path.join(root, "APP_STORE_LAUNCH.md"), "utf8").replace(/\s+/g, " ");
  const page = readFileSync(path.join(root, "public/privacy.html"), "utf8");

  it("names Resend in the Privacy Policy and in the built page", () => {
    const line = "Emails that let you choose a new password are sent through Resend, our email delivery provider, which handles your email address only to send them.";
    expect(PRIVACY_POLICY).toContain(line);
    expect(page).toContain(line);
  });

  it("gives Resend's SMTP settings without any key, and keeps the key out of the repository", () => {
    expect(guide).toContain("host `smtp.resend.com`, port `465`, username `resend`, password that key");
    expect(guide).toContain("never into this repository or a chat");
    expect(guide).not.toMatch(/\bre_[A-Za-z0-9_]{20,}/);
  });

  it("adds Resend's records beside the Microsoft 365 email without a second SPF or DMARC record", () => {
    expect(guide).toContain("the domain's DNS host, which is GoDaddy");
    expect(guide).toContain("keeps its MX, its SPF `v=spf1 include:secureserver.net -all` and its DMARC record (`p=quarantine`)");
    expect(guide).toContain("Add no second SPF or DMARC record");
    expect(guide).not.toContain("`v=DMARC1; p=none;`");
  });
});
