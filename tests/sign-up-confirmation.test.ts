import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * "Confirm email" must stay off (LAUNCH_READINESS.md B4, the production
 * README's Auth settings). The docs used to say that with it on Supabase
 * returns no user and the flow throws "Sign-up did not return a user." The
 * code says otherwise: Supabase returns the user with no session, signUp
 * goes on, and the next request is made signed out and refused, so people
 * see a connection message, or on build 64 "This email already has an
 * account". These tests hold the docs to what the code does.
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

describe("sign-up with Confirm email on, as the code has it", () => {
  const membership = read("src/api/membership.ts");

  it("throws only when no user comes back, and goes on without a session", () => {
    const signUp = between(membership, "async function signUp(", "\n}\n");
    expect(signUp).toMatch(/if \(error\) throw error;\s+const user = data\.user;\s+if \(!user\) throw new Error\("Sign-up did not return a user\./);
    // Nothing looks at the session signUp handed back.
    expect(signUp).not.toMatch(/data\.session/);
  });

  it("asks the server next as the new account: the 18-or-over record on 1.2, which a signed-out request may not call", () => {
    const apply = between(membership, "export async function submitApplication(", "\n}\n");
    expect(apply).toMatch(/await signUpOrResume\([\s\S]*?\);\s+[\s\S]*?await attestAdult\("apply"\);/);
    const join = between(membership, "export async function joinWithInvite(", "\n}\n");
    expect(join).toMatch(/await signUpOrResume\([\s\S]*?\);\s+[\s\S]*?await attestAdult\("invite"\);/);
    const sql = read("supabase/migrations/0048_age_confirmed.sql");
    expect(sql).toContain("revoke execute on function public.attest_adult(text) from public, anon, authenticated;");
    expect(sql).toContain("grant execute on function public.attest_adult(text) to authenticated;");
    expect(sql).not.toMatch(/grant execute on function public\.attest_adult\(text\) to [^;]*anon/);
    // Taking up the invitation, build 64's next request, is members-only too.
    expect(read("supabase/migrations/0044_invitations_make_a_pair.sql")).toContain(
      "grant execute on function public.redeem_invite_link(text) to authenticated;",
    );
  });

  it("shows the screens' own fallbacks, since a refusal's words are the database's", () => {
    expect(read("src/utils/errorMessage.ts")).toMatch(/const TECHNICAL =\s+\/[^\n]*permission denied/);
    expect(read("app/(gate)/apply.tsx")).toContain(
      'showAlert("Application failed", errorMessage(err, "Your application didn’t reach us. Check your connection and try again."));',
    );
    expect(read("app/(gate)/invite.tsx")).toContain('showAlert("Couldn’t join", errorMessage(err, "Check your connection and try again."));');
    // Build 64 reads the profile next, signed out: no read policy lets it see a row, so the account looks taken.
    expect(membership).toContain('export const ACCOUNT_EXISTS = "This email already has an account. Sign in instead.";');
    const policies = read("supabase/migrations/0023_policies_read_once.sql");
    expect(policies).toMatch(/create policy "profiles: read own" on public\.profiles\s+for select using \(id = \(select auth\.uid\(\)\)\);/);
    expect(policies).toMatch(/create policy "profiles: members read members" on public\.profiles\s+for select using \(\s+\(select public\.is_active_member\(\(select auth\.uid\(\)\)\)\)/);
  });
});

describe("the docs say what people see", () => {
  const b4 = () => flat(between(read("LAUNCH_READINESS.md"), "**B4.", "**B5."));
  const auth = () => flat(between(read("supabase/production/README.md"), "## Auth settings", "\n---\n"));

  it("LAUNCH_READINESS B4 gives each build's message and the reason", () => {
    const text = b4();
    expect(text).toContain("With confirmations on, Supabase returns the new user but no session, so the next request is made signed out and refused.");
    expect(text).toContain("On 1.2 that request is the 18-or-over record (`attest_adult`)");
    expect(text).toContain(
      "\"Application failed: Your application didn’t reach us. Check your connection and try again.\" on Apply, or \"Couldn’t join: Check your connection and try again.\" on the invitation.",
    );
    expect(text).toContain(
      "On build 64 Apply says \"This email already has an account. Sign in instead.\", and the invitation \"Check your connection and try again.\"",
    );
    expect(text).toContain("Nothing says why.");
    expect(text).not.toContain("Sign-up did not return a user");
    expect(text).not.toContain("returns no user");
  });

  it("the production README says the same in one bullet, and keeps it a hard requirement", () => {
    const text = auth();
    expect(text).toContain("**Confirm email: OFF.**");
    expect(text).toContain("Supabase returns the new user but no session, so the next request is made signed out and refused");
    expect(text).toContain("on 1.2 Apply says \"Your application didn’t reach us. Check your connection and try again.\"");
    expect(text).toContain("on build 64 Apply says \"This email already has an account. Sign in instead.\"");
    expect(text).toContain("This is a hard requirement, not a preference.");
    expect(text).not.toContain('fails with "Sign-up did not return a user."');
    expect(text).not.toContain("returns no user");
  });
});
