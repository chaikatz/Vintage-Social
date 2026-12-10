import { beforeEach, describe, expect, it, vi } from "vitest";
import { code as screen } from "./helpers/screenSource";

/**
 * Applying, and joining by invitation, make the account first and then do
 * more. When a later step failed, trying again began by making the account
 * again and was refused ("User already registered"), and the person could
 * not apply at all. A try after a failure now carries on with the account
 * the first try made (src/api/membership.ts): the one signed in, when it
 * is the same email, or the one the typed password opens.
 */

type Row = Record<string, unknown>;

const h = vi.hoisted(() => ({
  session: null as null | { user: { id: string; email: string } },
  accounts: [] as { id: string; email: string; password: string }[],
  profiles: [] as { id: string; username: string; status?: string; avatar_url?: string | null }[],
  uploads: [] as string[],
  signedOut: 0,
  applications: [] as Row[],
  failApplicationInsert: 0,
  failRedeem: 0,
  redeemed: [] as string[],
  failAttest: 0,
  attested: [] as string[],
  calls: [] as string[],
  taken: new Set<string>(),
  noSession: false,
}));

vi.mock("@/lib/env", () => ({ isDemoMode: () => false }));
vi.mock("@/api/media", () => ({
  prepareAvatar: async (uri: string) => ({ uri }),
  uploadFile: async (_bucket: string, path: string) => {
    h.uploads.push(path);
    return path;
  },
}));
vi.mock("@/lib/supabase", () => {
  const table = (name: string) => {
    const filters: [string, unknown][] = [];
    const q: Record<string, unknown> = {};
    let patch: Row | null = null;
    q.select = () => q;
    q.eq = (c: string, v: unknown) => {
      filters.push([c, v]);
      return q;
    };
    q.order = () => q;
    q.limit = () => q;
    const rows = () => {
      const all = name === "applications" ? h.applications : (h.profiles as unknown as Row[]);
      return all.filter((r) => filters.every(([c, v]) => r[c] === v));
    };
    q.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
    q.update = (p: Row) => {
      patch = p;
      return q;
    };
    q.insert = async (row: Row) => {
      h.calls.push(`insert ${name}`);
      if (name === "applications" && h.failApplicationInsert > 0) {
        h.failApplicationInsert--;
        return { error: { message: "Network request failed" } };
      }
      h.applications.push({ ...row, created_at: new Date().toISOString() });
      return { error: null };
    };
    q.then = (resolve: (v: unknown) => unknown) => {
      if (patch) for (const r of rows()) Object.assign(r, patch);
      return Promise.resolve({ error: null }).then(resolve);
    };
    return q;
  };
  return {
    supabase: {
      from: table,
      rpc: async (fn: string, args: Row) => {
        h.calls.push(`rpc ${fn}`);
        if (fn === "username_available") return { data: !h.profiles.some((p) => p.username === args.p_username), error: null };
        if (fn === "attest_adult") {
          if (h.failAttest > 0) {
            h.failAttest--;
            return { data: null, error: { message: "Network request failed" } };
          }
          h.attested.push(`${h.session?.user.id} ${args.p_via}`);
          return { data: null, error: null };
        }
        // 1.3 takes up an invitation with redeem_invitation (0053); redeem_invite_link is its fallback.
        if (fn === "redeem_invitation") {
          if (h.failRedeem > 0) {
            h.failRedeem--;
            return { data: null, error: { message: "Network request failed" } };
          }
          const me = h.session!.user.id;
          const already = h.redeemed.includes(me);
          h.redeemed.push(me);
          return { data: already ? "already_member" : "joined", error: null };
        }
        throw new Error(`rpc ${fn}`);
      },
      auth: {
        getSession: async () => ({ data: { session: h.session } }),
        signUp: async ({ email, password, options }: { email: string; password: string; options: { data: { username: string } } }) => {
          h.calls.push("signUp");
          if (h.accounts.some((a) => a.email === email.toLowerCase())) {
            return { data: { user: null, session: null }, error: { message: "User already registered", code: "user_already_exists" } };
          }
          const user = { id: `u${h.accounts.length + 1}`, email: email.toLowerCase() };
          h.accounts.push({ ...user, password });
          h.profiles.push({ id: user.id, username: options.data.username, status: "applied" });
          // With Supabase's "Confirm email" on: the account is made, and no session comes back.
          if (h.noSession) return { data: { user, session: null }, error: null };
          h.session = { user };
          return { data: { user, session: h.session }, error: null };
        },
        signOut: async () => {
          h.signedOut++;
          h.session = null;
          return { error: null };
        },
        signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
          h.calls.push("signIn");
          const a = h.accounts.find((x) => x.email === email.toLowerCase() && x.password === password);
          if (!a) return { data: { user: null, session: null }, error: { message: "Invalid login credentials" } };
          h.session = { user: { id: a.id, email: a.email } };
          return { data: { user: h.session.user, session: h.session }, error: null };
        },
      },
    },
  };
});

const { submitApplication, joinWithInvite, checkUsernameAvailable, ACCOUNT_EXISTS, SIGNUP_NEEDS_CONFIRMATION } = await import(
  "@/api/membership"
);

const application = {
  email: "Ada@Example.test",
  password: "correct horse",
  adult: true as const,
  fullName: "Ada",
  desiredUsername: "ada.l",
  avatarUri: "file:///portrait.jpg",
  socialHandle: "",
  city: "London",
  inviter: "",
  reason: "Photographs of engines, mostly, and the people who run them.",
};

beforeEach(() => {
  h.session = null;
  h.accounts = [];
  h.profiles = [];
  h.applications = [];
  h.uploads = [];
  h.signedOut = 0;
  h.failApplicationInsert = 0;
  h.failRedeem = 0;
  h.redeemed = [];
  h.failAttest = 0;
  h.attested = [];
  h.calls = [];
  h.noSession = false;
});

describe("a sign-up that comes back without a session (Confirm email on)", () => {
  it("says the true reason, and goes no further signed out", async () => {
    h.noSession = true;
    await expect(submitApplication(application)).rejects.toThrow(SIGNUP_NEEDS_CONFIRMATION);
    expect(h.calls).toEqual(["signUp"]);
    expect(h.applications.length).toBe(0);
    expect(SIGNUP_NEEDS_CONFIRMATION).toBe(
      "Your account was made, but it can’t be used until its email is confirmed, which VINTAGE doesn’t ask for. Write to support@vintagesocial.app.",
    );
    // Our own sentence: Apply and the invitation show it as it is.
    const { errorMessage } = await import("@/utils/errorMessage");
    expect(errorMessage(new Error(SIGNUP_NEEDS_CONFIRMATION), "Check your connection and try again.")).toBe(SIGNUP_NEEDS_CONFIRMATION);
  });

  it("and joining by invitation says the same", async () => {
    h.noSession = true;
    await expect(
      joinWithInvite({ email: application.email, password: application.password, adult: true, fullName: "Ada", desiredUsername: "ada.l", code: "bo-k" }),
    ).rejects.toThrow(SIGNUP_NEEDS_CONFIRMATION);
    expect(h.calls).not.toContain("rpc attest_adult");
    expect(h.calls).not.toContain("rpc redeem_invitation");
  });
});

describe("an application that failed part-way", () => {
  it("is finished by trying again, still signed in: one account, one application", async () => {
    h.failApplicationInsert = 1;
    await expect(submitApplication(application)).rejects.toBeTruthy();
    expect(h.accounts.length).toBe(1);
    expect(h.applications.length).toBe(0);
    // The form asks whether the name is free first: it is theirs.
    expect(await checkUsernameAvailable("ada.l")).toBe(true);
    await submitApplication(application);
    expect(h.accounts.length).toBe(1);
    expect(h.applications.length).toBe(1);
    expect(h.calls.filter((c) => c === "signUp").length).toBe(1);
  });

  it("and after the app was closed (signed out): the password they typed opens the account it made", async () => {
    h.failApplicationInsert = 1;
    await expect(submitApplication(application)).rejects.toBeTruthy();
    h.session = null;
    await submitApplication(application);
    expect(h.accounts.length).toBe(1);
    expect(h.applications.length).toBe(1);
    expect(h.calls).toContain("signIn");
  });

  it("a try after one that filed it does nothing more", async () => {
    await submitApplication(application);
    h.calls = [];
    await submitApplication(application);
    expect(h.applications.length).toBe(1);
    expect(h.calls).not.toContain("insert applications");
  });

  it("an email that has an account the typed password does not open is refused, as before", async () => {
    h.accounts.push({ id: "someone", email: "ada@example.test", password: "another" });
    await expect(submitApplication(application)).rejects.toMatchObject({ message: "User already registered" });
    expect(h.applications.length).toBe(0);
  });

  it("a name someone else has is still taken", async () => {
    h.profiles.push({ id: "someone", username: "ada.l" });
    expect(await checkUsernameAvailable("ada.l")).toBe(false);
    h.session = { user: { id: "u9", email: "x@example.test" } };
    h.profiles.push({ id: "u9", username: "x.y" });
    expect(await checkUsernameAvailable("ada.l")).toBe(false);
  });
});

describe("after a first try whose answer never came back (nobody signed in)", () => {
  // The account was made, with the name, but no session was kept: the
  // form's own check of the name must know it is theirs, from the email
  // and password typed beside it.
  const made = () => {
    h.accounts.push({ id: "u1", email: "ada@example.test", password: "correct horse" });
    h.profiles.push({ id: "u1", username: "ada.l", status: "applied" });
  };

  it("the name is theirs, and the retry files one application on that account", async () => {
    made();
    expect(await checkUsernameAvailable("ada.l")).toBe(false);
    expect(await checkUsernameAvailable("ada.l", { email: application.email, password: application.password })).toBe(true);
    await submitApplication(application);
    expect(h.accounts.length).toBe(1);
    expect(h.applications).toHaveLength(1);
    expect(h.applications[0]).toMatchObject({ user_id: "u1", desired_username: "ada.l" });
  });

  it("a password that does not open it leaves the name taken, and nobody signed in", async () => {
    made();
    expect(await checkUsernameAvailable("ada.l", { email: application.email, password: "wrong" })).toBe(false);
    expect(h.session).toBeNull();
  });

  it("a name that is someone else's stays taken, and the account the password opened is signed out of", async () => {
    made();
    h.profiles.push({ id: "someone", username: "bo.k", status: "approved" });
    expect(await checkUsernameAvailable("bo.k", { email: application.email, password: application.password })).toBe(false);
    expect(h.session).toBeNull();
    expect(h.signedOut).toBe(1);
  });

  it("the application names the account by the name it has, whatever was typed this time", async () => {
    made();
    await submitApplication({ ...application, desiredUsername: "ada.lovelace" });
    expect(h.applications).toHaveLength(1);
    expect(h.applications[0]).toMatchObject({ user_id: "u1", desired_username: "ada.l" });
  });

  it("signed in to another email's account, a name of that account's is not free for this sign-up", async () => {
    h.accounts.push({ id: "u7", email: "x@example.test", password: "pw" });
    h.profiles.push({ id: "u7", username: "ada.l", status: "applied" });
    h.session = { user: { id: "u7", email: "x@example.test" } };
    expect(await checkUsernameAvailable("ada.l", { email: application.email, password: application.password })).toBe(false);
    expect(await checkUsernameAvailable("ada.l")).toBe(true);
  });

  it("the invitation's retry, signed out, finds the name its own and takes up the invitation with that account", async () => {
    made();
    expect(await checkUsernameAvailable("ada.l", { email: application.email, password: application.password })).toBe(true);
    await joinWithInvite({ email: application.email, password: application.password, adult: true, fullName: "Ada", desiredUsername: "ada.l", code: "bo-k" });
    expect(h.accounts).toHaveLength(1);
    expect(h.redeemed).toEqual(["u1"]);
  });
});

/**
 * What the two forms at the door ask of the name. Without the email and
 * password typed beside it, the check above cannot know the name is the
 * person's own, and the retry stopped at "That username is taken." before
 * it could carry on. Read from the source (nothing here renders a screen).
 */
describe("the forms at the door", () => {
  for (const [file, send] of [
    ["app/(gate)/apply.tsx", "submitApplication"],
    ["app/(gate)/invite.tsx", "joinWithInvite"],
  ] as const) {
    it(`${file} checks the name with the email and password it then signs up with`, () => {
      const src = screen(file);
      const submit = src.slice(src.indexOf("const submit = async"), src.indexOf("} catch (err)", src.indexOf("const submit = async")));
      expect(submit.match(/checkUsernameAvailable\(/g)).toHaveLength(1);
      expect(submit).toContain("const available = await checkUsernameAvailable(username, { email, password });");
      expect(submit).toMatch(new RegExp(`await ${send}\\(\\{\\s*email,\\s*password,`));
      expect(submit.indexOf("checkUsernameAvailable(")).toBeLessThan(submit.indexOf(`await ${send}(`));
    });
  }
});

describe("an email whose account is past the door", () => {
  // A member let in by invitation has no application of their own. The
  // Apply form, given their email and password, must not file one for
  // them (an admin who approved it would lift a suspension), nor put a
  // new portrait over theirs.
  for (const status of ["approved", "suspended", "waitlisted", "rejected"]) {
    it(`(${status}) files nothing, keeps its portrait, and is signed out of again`, async () => {
      h.accounts.push({ id: "m1", email: "ada@example.test", password: "correct horse" });
      h.profiles.push({ id: "m1", username: "ada.l", status, avatar_url: "m1/avatar.jpg" });
      await expect(submitApplication(application)).rejects.toMatchObject({ message: ACCOUNT_EXISTS });
      expect(h.applications).toHaveLength(0);
      expect(h.uploads).toHaveLength(0);
      expect(h.profiles[0]).toMatchObject({ status, avatar_url: "m1/avatar.jpg" });
      expect(h.session).toBeNull();
      expect(h.calls).not.toContain("insert applications");
    });
  }

  it("and the same when already signed in to it", async () => {
    h.accounts.push({ id: "m1", email: "ada@example.test", password: "correct horse" });
    h.profiles.push({ id: "m1", username: "ada.l", status: "suspended", avatar_url: "m1/avatar.jpg" });
    h.session = { user: { id: "m1", email: "ada@example.test" } };
    await expect(submitApplication(application)).rejects.toMatchObject({ message: ACCOUNT_EXISTS });
    expect(h.applications).toHaveLength(0);
    expect(h.uploads).toHaveLength(0);
    expect(h.profiles[0].avatar_url).toBe("m1/avatar.jpg");
    expect(h.session).toBeNull();
  });

  it("signed in to another email's account, the sign-up makes a new account and files on that, not the one signed in", async () => {
    h.accounts.push({ id: "x1", email: "x@example.test", password: "pw" });
    h.profiles.push({ id: "x1", username: "x.y", status: "applied" });
    h.session = { user: { id: "x1", email: "x@example.test" } };
    await submitApplication(application);
    expect(h.accounts).toHaveLength(2);
    expect(h.applications).toHaveLength(1);
    expect(h.applications[0].user_id).not.toBe("x1");
  });
});

describe("joining by invitation, after a try that failed part-way", () => {
  const invite = { email: "bo@example.test", password: "hunter22", adult: true as const, fullName: "Bo", desiredUsername: "bo", code: "ada-l" };

  it("carries on with the account the first try made, and takes up the invitation once", async () => {
    h.failRedeem = 1;
    await expect(joinWithInvite(invite)).rejects.toBeTruthy();
    expect(h.accounts.length).toBe(1);
    await joinWithInvite(invite);
    expect(h.accounts.length).toBe(1);
    expect(h.redeemed).toEqual(["u1"]);
  });

  it("an invitation already taken up by that account (the answer lost) is done, not a failure", async () => {
    await joinWithInvite(invite);
    await joinWithInvite(invite);
    expect(h.redeemed).toEqual(["u1", "u1"]);
    expect(h.accounts.length).toBe(1);
  });
});

/**
 * 18 or over, as the box on the form says it: recorded against the account
 * (attest_adult, with the server's time) as soon as there is one, before
 * anything else is done with it. A word that did not reach the database
 * stops the flow, and the next try carries on with the same account.
 */
describe("the word that the member is 18 or over", () => {
  it("is recorded for an application, right after the account is made, before the application is filed", async () => {
    await submitApplication(application);
    expect(h.attested).toEqual(["u1 apply"]);
    expect(h.calls.indexOf("rpc attest_adult")).toBeGreaterThan(h.calls.indexOf("signUp"));
    expect(h.calls.indexOf("rpc attest_adult")).toBeLessThan(h.calls.indexOf("insert applications"));
  });

  it("is recorded for an invitation, before the invitation is taken up", async () => {
    await joinWithInvite({ email: "bo@example.test", password: "hunter22", adult: true, fullName: "Bo", desiredUsername: "bo", code: "ada-l" });
    expect(h.attested).toEqual(["u1 invite"]);
    expect(h.calls.indexOf("rpc attest_adult")).toBeGreaterThan(h.calls.indexOf("signUp"));
    expect(h.calls.indexOf("rpc attest_adult")).toBeLessThan(h.calls.indexOf("rpc redeem_invitation"));
  });

  it("stops the flow when it does not arrive, and the next try says it again on the same account", async () => {
    h.failAttest = 1;
    await expect(submitApplication(application)).rejects.toBeTruthy();
    expect(h.applications).toHaveLength(0);
    await submitApplication(application);
    expect(h.accounts).toHaveLength(1);
    expect(h.applications).toHaveLength(1);
    expect(h.attested).toEqual(["u1 apply"]);

    h.failAttest = 1;
    const bo = { email: "bo@example.test", password: "hunter22", adult: true as const, fullName: "Bo", desiredUsername: "bo", code: "ada-l" };
    await expect(joinWithInvite(bo)).rejects.toBeTruthy();
    expect(h.redeemed).toEqual([]);
    await joinWithInvite(bo);
    expect(h.accounts).toHaveLength(2);
    expect(h.redeemed).toEqual(["u2"]);
    expect(h.attested).toEqual(["u1 apply", "u2 invite"]);
  });
});
