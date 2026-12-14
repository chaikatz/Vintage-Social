import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * "Confirm email" must stay off (LAUNCH_READINESS.md B4, the production
 * README's Auth settings). With it on, Supabase returns the new user but
 * no session. From 1.3, sign-up then stops and says so ("Your account was
 * made, but it can’t be used until its email is confirmed …"), before
 * anything is asked of the server signed out; the behaviour itself is
 * tested in tests/membership-resume.test.ts. These tests hold the docs to
 * what the code does and says. (Ported from release 1.2's test of the same
 * name, which held the docs to 1.2's connection message.)
 */

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  expect(from, `"${start}"`).toBeGreaterThanOrEqual(0);
  const to = text.indexOf(end, from + start.length);
  return text.slice(from, to < 0 ? undefined : to);
};

const membership = read("src/api/membership.ts");
/** The sentence the app shows, as the code writes it. */
const message = (() => {
  const m = membership.match(/export const SIGNUP_NEEDS_CONFIRMATION =\s+"([^"]+)";/);
  if (!m) throw new Error("SIGNUP_NEEDS_CONFIRMATION is not in src/api/membership.ts as a string");
  return m[1];
})();

describe("sign-up with Confirm email on, as the code has it", () => {
  it("throws when no user comes back, and stops with its own sentence when no session does", () => {
    const signUp = between(membership, "async function signUp(", "\n}\n");
    expect(signUp).toMatch(
      /if \(error\) throw error;\s+const user = data\.user;\s+if \(!user\) throw new Error\("Sign-up did not return a user\.[^"]*"\);\s+if \(!data\.session\) throw new Error\(SIGNUP_NEEDS_CONFIRMATION\);/,
    );
    expect(message).toBe(
      "Your account was made, but it can’t be used until its email is confirmed, which VINTAGE doesn’t ask for. Write to support@vintagesocial.app.",
    );
  });

  it("asks nothing of the server as the new account before sign-up has a session: the 18-or-over record comes after", () => {
    const apply = between(membership, "export async function submitApplication(", "\n}\n");
    expect(apply.indexOf("await signUpOrResume(")).toBeGreaterThan(0);
    expect(apply.indexOf("await signUpOrResume(")).toBeLessThan(apply.indexOf('await attestAdult("apply");'));
    const join = between(membership, "export async function joinWithInvite(", "\n}\n");
    expect(join.indexOf("await signUpOrResume(")).toBeGreaterThan(0);
    expect(join.indexOf("await signUpOrResume(")).toBeLessThan(join.indexOf('await attestAdult("invite");'));
    expect(join.indexOf('await attestAdult("invite");')).toBeLessThan(join.indexOf("await redeemInviteLink("));
    // Both are members-only, so a signed-out call would be refused.
    const sql = read("supabase/migrations/0048_age_confirmed.sql");
    expect(sql).toContain("grant execute on function public.attest_adult(text) to authenticated;");
    expect(sql).not.toMatch(/grant execute on function public\.attest_adult\(text\) to [^;]*anon/);
  });

  it("shows the sentence on Apply and on the invitation as it is, through the screens' errorMessage", () => {
    expect(read("app/(gate)/apply.tsx")).toContain(
      'showAlert("Application failed", errorMessage(err, "Your application didn’t reach us. Check your connection and try again."));',
    );
    expect(read("app/(gate)/invite.tsx")).toContain('showAlert("Couldn’t join", errorMessage(err, "Check your connection and try again."));');
  });
});

describe("the docs say what people see", () => {
  const b4 = () => flat(between(read("LAUNCH_READINESS.md"), "**B4.", "**B5."));
  const auth = () => flat(between(read("supabase/production/README.md"), "## Auth settings", "\n---\n"));

  it("LAUNCH_READINESS B4 quotes 1.3's sentence as the code has it, and the reason", () => {
    const text = b4();
    expect(text).toContain("With Confirm email on, Supabase returns the new user but no session, so the next step runs signed out and is refused.");
    expect(text).toContain(`1.3 says so ("${message}")`);
    expect(text).toContain('build 64 says "This email already has an account. Sign in instead." on Apply. Keep it off.');
    expect(text).not.toContain("Sign-up did not return a user");
    expect(text).not.toContain("returns no user");
  });

  it("the production README says the same, and keeps it a hard requirement", () => {
    const text = auth();
    expect(text).toContain("**Confirm email: OFF.**");
    expect(text).toContain("Supabase returns the new user but no session, so the next step runs signed out and is refused");
    // The README quotes the sentence's opening, as the code writes it.
    const opening = message.slice(0, message.indexOf(", which"));
    expect(text).toContain(`1.3 says so ("${opening} …")`);
    expect(text).toContain("This is a hard requirement, not a preference.");
    expect(text).not.toContain('fails with "Sign-up did not return a user."');
    expect(text).not.toContain("returns no user");
  });

  it("the launch guide keeps it off on production day, and for good", () => {
    const guide = flat(read("APP_STORE_LAUNCH.md"));
    expect(guide).toContain("**Confirm email stays off.**");
    expect(guide).toContain("**Always.** Never turn Confirm email on.");
  });
});
