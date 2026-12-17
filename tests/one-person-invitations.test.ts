import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * An invitation for one person (release 1.3, migration 0053; the owner's
 * decision B).
 *
 * Each invitation is made for one person and lets one person in: spent
 * when they join, so a leaked one lets in one person, not fifty. Members
 * see and cancel their unused ones; one nobody uses lapses after 30 days;
 * who invited whom is recorded as before. Links already sent keep working
 * for older builds until a day the owner chooses (script 23), and 1.1 and
 * 1.2 keep their five answers. The allowance is never shown as a number
 * (decision A).
 */

const h = vi.hoisted(() => ({
  demo: false,
  calls: [] as unknown[][],
  answers: {} as Record<string, { data: unknown; error: unknown }>,
}));

vi.mock("@/lib/env", () => ({
  isDemoMode: () => h.demo,
  isSupabaseConfigured: () => true,
  requireEnv: () => ({ supabaseUrl: "https://proj.supabase.co", supabaseAnonKey: "anon-key" }),
}));

// Apply's portrait upload, which membership.ts also carries: not asked of here.
vi.mock("@/api/media", () => ({ prepareAvatar: vi.fn(), uploadFile: vi.fn() }));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: async (fn: string, args?: unknown) => {
      h.calls.push(args === undefined ? [fn] : [fn, args]);
      return h.answers[fn] ?? { data: null, error: { code: "PGRST202", message: `Could not find the function public.${fn}` } };
    },
  },
}));

const { INVITATIONS_NOT_READY, cancelInvitation, closeSharedLink, fetchMyInvitations, makeInvitation } = await import(
  "@/api/invitations"
);
const { redeemInviteLink } = await import("@/api/membership");
const { forgetRpcMissing } = await import("@/api/rpcMissing");
const { REDEEM_RESULTS, asRedeemResult, describeRedeem } = await import("@/utils/invitationReasons");
const { slugFromInput, describeSlugProblem } = await import("@/utils/inviteLink");
const { linkedCode } = await import("@/components/gate/door");
const demo = await import("@/demo/store");
const { DEMO_IDS } = await import("@/demo/fixtures");
const { default: invitePage } = await import("../api/invite");

const root = path.resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
/** The source without its comments, so prose is not taken for code. */
const code = (file: string) =>
  read(file)
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
/** SQL without its comments. */
const sql = (file: string) => read(file).replace(/--[^\n]*/g, "");
const flat = (text: string) => text.replace(/\s+/g, " ");

const MISSING = { code: "PGRST202", message: "Could not find the function" };

beforeEach(() => {
  h.demo = false;
  h.calls = [];
  h.answers = {};
  forgetRpcMissing();
});

describe("what taking up an invitation came to", () => {
  it("has nine answers: the five older builds know, and four 1.3 says truly", () => {
    expect([...REDEEM_RESULTS]).toEqual(["joined", "already_member", "unknown", "own", "closed", "used", "cancelled", "expired", "ended"]);
  });

  it("says each, quietly, and nothing when it worked", () => {
    expect(describeRedeem("joined")).toBeNull();
    expect(describeRedeem("already_member")).toBeNull();
    expect(describeRedeem("unknown")).toBe("That invitation isn’t one we know. Check it against what you were sent.");
    expect(describeRedeem("own")).toBe("That is your own invitation.");
    expect(describeRedeem("closed")).toBe("That invitation is no longer open: the member who sent it has no invitations left.");
    expect(describeRedeem("used")).toBe(
      "That invitation has been used. Each one lets in one person: ask the member who sent it for another.",
    );
    // Cancelled by its member, or by the admins taking an allowance down (admin_set_invite_quota): it blames nobody.
    expect(describeRedeem("cancelled")).toBe("That invitation has been cancelled. Ask the member who sent it for another.");
    expect(describeRedeem("expired")).toBe(
      "That invitation has lapsed: no one used it within 30 days. Ask the member who sent it for another.",
    );
    expect(describeRedeem("ended")).toBe("That link no longer lets anyone in. Ask the member who sent it for an invitation of your own.");
    for (const result of REDEEM_RESULTS) {
      const words = describeRedeem(result) ?? "";
      expect(words, result).not.toMatch(/!|exclusive/i);
      expect(words, result).not.toMatch(/\b\d+ invitations?\b/);
    }
  });

  it("takes anything it does not know as unknown", () => {
    expect(asRedeemResult("used")).toBe("used");
    expect(asRedeemResult("ended")).toBe("ended");
    expect(asRedeemResult("something new")).toBe("unknown");
    expect(asRedeemResult(null)).toBe("unknown");
  });
});

describe("joining: redeem_invitation, and the older builds' door when the server has no 0053", () => {
  it("asks redeem_invitation with the code, and says its answer", async () => {
    h.answers.redeem_invitation = { data: "used", error: null };
    await expect(redeemInviteLink("k7mq-x2pd-9hrt")).resolves.toBe("used");
    expect(h.calls).toEqual([["redeem_invitation", { p_code: "k7mq-x2pd-9hrt" }]]);
  });

  it("falls back to redeem_invite_link once the function is missing, and does not ask again for a while", async () => {
    h.answers.redeem_invitation = { data: null, error: MISSING };
    h.answers.redeem_invite_link = { data: "joined", error: null };
    await expect(redeemInviteLink("chai")).resolves.toBe("joined");
    await expect(redeemInviteLink("chai")).resolves.toBe("joined");
    expect(h.calls).toEqual([
      ["redeem_invitation", { p_code: "chai" }],
      ["redeem_invite_link", { p_slug: "chai" }],
      ["redeem_invite_link", { p_slug: "chai" }],
    ]);
  });

  it("throws any other refusal as it came, without falling back", async () => {
    const refused = { code: "P0001", message: "This account can’t take up an invitation." };
    h.answers.redeem_invitation = { data: null, error: refused };
    await expect(redeemInviteLink("k7mq-x2pd-9hrt")).rejects.toBe(refused);
    expect(h.calls).toEqual([["redeem_invitation", { p_code: "k7mq-x2pd-9hrt" }]]);
  });

  it("is the one way the app takes up an invitation: the card, the waiting room and Apply's door all call it", () => {
    const membership = code("src/api/membership.ts");
    expect(membership).toMatch(/supabase\.rpc\("redeem_invitation", \{ p_code: code \}\)/);
    expect(membership).toMatch(/supabase\.rpc\("redeem_invite_link", \{ p_slug: code \}\)/);
    expect(membership).toMatch(/const result = await redeemInviteLink\(input\.code\);/);
    expect(membership).not.toMatch(/ensure_invite_link|set_invite_slug|rotate_invite_link|fetchInviteLink|setInviteSlug|rotateInviteLink/);
  });
});

describe("a member's own invitations (src/api/invitations.ts)", () => {
  it("reads my_invitations, whole", async () => {
    const answer = {
      unused: [{ id: "i1", code: "k7mq-x2pd-9hrt", created_at: "2026-12-09T10:00:00Z", expires_at: "2027-01-08T10:00:00Z" }],
      left: 49,
      shared: { slug: "chai", until: "2027-01-31T23:59:59Z" },
    };
    h.answers.my_invitations = { data: answer, error: null };
    await expect(fetchMyInvitations()).resolves.toEqual(answer);
    expect(h.calls).toEqual([["my_invitations"]]);
  });

  it("with no old link, none", async () => {
    h.answers.my_invitations = { data: { unused: [], left: 0, shared: null }, error: null };
    await expect(fetchMyInvitations()).resolves.toEqual({ unused: [], left: 0, shared: null });
  });

  it("says invitations aren't ready when the server has no 0053, and throws anything else as it came", async () => {
    expect(INVITATIONS_NOT_READY).toBe("Invitations aren’t ready on the server yet. Try again later.");
    await expect(fetchMyInvitations()).rejects.toThrow(INVITATIONS_NOT_READY);
    await expect(makeInvitation()).rejects.toThrow(INVITATIONS_NOT_READY);
    const refused = { code: "P0001", message: "Only approved members have invitations" };
    h.answers.my_invitations = { data: null, error: refused };
    await expect(fetchMyInvitations()).rejects.toBe(refused);
  });

  it("makes one with create_invitation, and hands back its id, code and when it lapses", async () => {
    h.answers.create_invitation = {
      data: [{ id: "i2", code: "abcd-efgh-jkmn", expires_at: "2027-01-08T10:00:00Z" }],
      error: null,
    };
    await expect(makeInvitation()).resolves.toEqual({ id: "i2", code: "abcd-efgh-jkmn", expires_at: "2027-01-08T10:00:00Z" });
    expect(h.calls).toEqual([["create_invitation"]]);
    const none = { code: "P0001", message: "You have no invitations left." };
    h.answers.create_invitation = { data: null, error: none };
    await expect(makeInvitation()).rejects.toBe(none);
  });

  it("cancels one by its id, and closes the old link", async () => {
    h.answers.cancel_invitation = { data: true, error: null };
    h.answers.close_shared_link = { data: null, error: null };
    await expect(cancelInvitation("i1")).resolves.toBe(true);
    await expect(closeSharedLink()).resolves.toBeUndefined();
    expect(h.calls).toEqual([["cancel_invitation", { p_id: "i1" }], ["close_shared_link"]]);
  });

  it("says false when there was nothing to cancel: used a moment before, or cancelled already", async () => {
    h.answers.cancel_invitation = { data: false, error: null };
    await expect(cancelInvitation("i1")).resolves.toBe(false);
  });
});

describe("in the demo, as the database does it", () => {
  beforeEach(() => {
    h.demo = true;
    demo.demoReset();
  });

  const applicant = (name: string) =>
    demo.demoSubmitApplication({
      fullName: name,
      desiredUsername: name.toLowerCase().replace(/ /g, "."),
      avatarUri: null,
      socialHandle: "",
      city: "",
      inviter: "",
      reason: "Testing one-person invitations.",
    });

  it("an invitation lets one person in: the second is told it has been used", async () => {
    demo.demoSignIn("elena@example.com");
    const made = await makeInvitation();
    expect(made.code).toMatch(/^[a-km-np-z2-9]{4}-[a-km-np-z2-9]{4}-[a-km-np-z2-9]{4}$/);
    const mine = await fetchMyInvitations();
    expect(mine.unused.map((i) => i.code)).toEqual([made.code]);
    expect(demo.demoInviteOwner(made.code)).toEqual({ inviter: "Elena Marchetti", open: true });

    applicant("First Person");
    await expect(redeemInviteLink(made.code)).resolves.toBe("joined");
    expect(demo.demoCurrentProfile()?.invited_by).toBe(DEMO_IDS.elena);
    expect(demo.demoInviteOwner(made.code)).toEqual({ inviter: null, open: false });

    applicant("Second Person");
    await expect(redeemInviteLink(made.code)).resolves.toBe("used");
    expect(demo.demoCurrentProfile()?.status).toBe("applied");
  });

  it("a cancelled one is told so, and frees its place", async () => {
    demo.demoSignIn("elena@example.com");
    const before = (await fetchMyInvitations()).left;
    const made = await makeInvitation();
    expect((await fetchMyInvitations()).left).toBe(before - 1);
    await expect(cancelInvitation(made.id)).resolves.toBe(true);
    await expect(cancelInvitation(made.id)).resolves.toBe(false);
    expect((await fetchMyInvitations()).left).toBe(before);
    expect((await fetchMyInvitations()).unused).toEqual([]);
    applicant("Third Person");
    await expect(redeemInviteLink(made.code)).resolves.toBe("cancelled");
  });

  it("typed without its hyphens, in capitals, it is the same invitation", async () => {
    demo.demoSignIn("elena@example.com");
    const made = await makeInvitation();
    applicant("Fourth Person");
    await expect(redeemInviteLink(made.code.replace(/-/g, "").toUpperCase())).resolves.toBe("joined");
  });

  it("an old shared link still lets people in, and once closed, nobody: ended, as 0054 answers it", async () => {
    demo.demoSignIn("elena@example.com");
    const mine = await fetchMyInvitations();
    expect(mine.shared?.slug).toBe("elena-marchetti");
    await closeSharedLink();
    expect((await fetchMyInvitations()).shared).toBeNull();
    expect(demo.demoInviteOwner("elena-marchetti")).toEqual({ inviter: null, open: false });
    applicant("Fifth Person");
    await expect(redeemInviteLink("elena-marchetti")).resolves.toBe("ended");
  });

  it("an admin's lower total cancels the newest invitations not used yet, only as many as no longer fit", async () => {
    demo.demoSignIn("elena@example.com");
    const before = await fetchMyInvitations();
    const joined = demo.demoCurrentProfile()!.invite_quota - before.left;
    // Room for three first: a higher total cancels nothing.
    demo.demoSetInviteQuota(DEMO_IDS.elena, joined + 5);
    expect((await fetchMyInvitations()).left).toBe(5);
    const first = await makeInvitation();
    const second = await makeInvitation();
    const third = await makeInvitation();
    // Still room for all three: nothing is cancelled.
    demo.demoSetInviteQuota(DEMO_IDS.elena, joined + 3);
    expect((await fetchMyInvitations()).unused.map((i) => i.id).sort()).toEqual([first.id, second.id, third.id].sort());
    // One too many: the newest goes.
    demo.demoSetInviteQuota(DEMO_IDS.elena, joined + 2);
    let mine = await fetchMyInvitations();
    expect(mine.unused.map((i) => i.id).sort()).toEqual([first.id, second.id].sort());
    expect(mine.left).toBe(0);
    applicant("Sixth Person");
    await expect(redeemInviteLink(third.code)).resolves.toBe("cancelled");
    // None: every one not used yet goes, and the members let in stay.
    demo.demoSignIn("elena@example.com");
    demo.demoSetInviteQuota(DEMO_IDS.elena, 0);
    mine = await fetchMyInvitations();
    expect(mine.unused).toEqual([]);
    expect(mine.left).toBe(0);
    await expect(cancelInvitation(first.id)).resolves.toBe(false);
  });

  it("with none left, it says so and makes nothing", async () => {
    demo.demoSignIn("elena@example.com");
    let left = (await fetchMyInvitations()).left;
    while (left > 0) {
      await makeInvitation();
      left -= 1;
    }
    await expect(makeInvitation()).rejects.toThrow("You have no invitations left.");
    expect((await fetchMyInvitations()).left).toBe(0);
  });
});

describe("a one-person code is read wherever a code is read, on every build", () => {
  const CODE = "k7mq-x2pd-9hrt";

  it("from a link, a paste, the app's scheme, or on its own", () => {
    expect(slugFromInput("https://vintagesocial.app/i/k7mq-x2pd-9hrt")).toBe(CODE);
    expect(slugFromInput("vintage://invite/k7mq-x2pd-9hrt")).toBe(CODE);
    expect(slugFromInput("  K7MQ-X2PD-9HRT ")).toBe(CODE);
    expect(describeSlugProblem(CODE)).toBeNull();
    expect(linkedCode(CODE)).toBe(CODE);
    // What Paste takes (src/components/gate/PasteInvitation.tsx): the code read from what was copied, if it is one.
    expect(code("src/components/gate/PasteInvitation.tsx")).toMatch(
      /export function pastedCode\(text: string\): string \| null \{\s*const slug = slugFromInput\(text\);\s*return slug && !describeSlugProblem\(slug\) \? slug : null;\s*\}/,
    );
    expect(slugFromInput("Elena’s invitation: https://vintagesocial.app/i/k7mq-x2pd-9hrt")).toBe(CODE);
  });

  it("the web page's own pattern takes it", () => {
    expect(read("api/invite.ts")).toContain("const SLUG = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;");
    expect(/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(CODE)).toBe(true);
  });
});

describe("the invitation page with a one-person code (api/invite.ts)", () => {
  const ask = vi.fn();
  beforeEach(() => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = "https://stub.test";
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = "stub";
    delete process.env.VINTAGE_INSTALL_URL;
    ask.mockReset();
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      const { p_slug } = JSON.parse(init.body) as { p_slug: string };
      ask(p_slug);
      const rows = p_slug === "k7mq-x2pd-9hrt" ? [{ inviter: "Elena Marchetti", open: true }] : [{ inviter: null, open: false }];
      return { ok: true, json: async () => rows } as unknown as Response;
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  async function get(slug: string) {
    let status = 0;
    let body = "";
    const res = {
      setHeader: () => undefined,
      status(s: number) {
        status = s;
        return this;
      },
      send(b: string) {
        body = b;
      },
    };
    await invitePage({ query: { slug }, headers: { "x-forwarded-host": "vintagesocial.app" } } as never, res as never);
    return { status, body };
  }

  it("a live one names its member and shows the code to type", async () => {
    const page = await get("k7mq-x2pd-9hrt");
    expect(ask).toHaveBeenCalledWith("k7mq-x2pd-9hrt");
    expect(page.status).toBe(200);
    expect(page.body).toContain("Elena Marchetti invited you to VINTAGE.");
    expect(page.body).toContain('<span class="code">k7mq-x2pd-9hrt</span>');
  });

  it("a used, cancelled or lapsed one is no longer open, as an unknown one is: 404", async () => {
    const page = await get("abcd-efgh-jkmn");
    expect(page.status).toBe(404);
    expect(page.body).toContain("This invitation is no longer open.");
    expect(page.body).not.toContain("Elena");
  });
});

describe("Invitations (app/invites.tsx)", () => {
  const invites = code("app/invites.tsx");

  it("reads the member's own invitations, under a key that is theirs", () => {
    expect(invites).toMatch(
      /const mine = useQuery\(\{ queryKey: \["my-invitations", myId\], queryFn: fetchMyInvitations, enabled: Boolean\(myId\) \}\);/,
    );
    expect(invites).toContain('<LoadFailed what="your invitations" onRetry={() => mine.refetch()} />');
    expect(invites).toMatch(/notReady \? \(\s*<Text style=\{styles\.notReady\}>\{INVITATIONS_NOT_READY\}<\/Text>/);
  });

  it("shows no number: not the allowance, not what is left, not what was taken up", () => {
    const jsx = invites.slice(invites.indexOf("return (\n    <Screen padded={false}>"));
    expect(jsx).not.toMatch(/\{\s*left\s*\}|allowance|\{\s*used\s*\}|taken up/);
    expect(invites).not.toMatch(/styles\.allowance/);
    expect(invites).not.toMatch(/\b\d+ invitations?\b/);
    // Only whether another can be made.
    expect(invites).toContain("const canMake = left > 0;");
    expect(invites).toContain(
      '"Each invitation lets one person in. Make one for someone you know, and send it to them. One nobody uses lapses after 30 days."',
    );
    // None to send: said truly, whether the places are waiting under Not used yet or there are none.
    expect(invites).toMatch(
      /: unused\.length > 0\s*\? "Every invitation you were given is used or waiting under Not used yet\. Cancel one to make another, or the admins can give you more\."\s*: "You have no invitations to send\. The admins can give you more\."/,
    );
    expect(invites).not.toContain("You have used every invitation you were given");
  });

  it("the card is for one person, with no address on it", () => {
    expect(invites).toMatch(/<Text style=\{styles\.cardEyebrow\}>By invitation<\/Text>\s*<Text style=\{styles\.cardFor\}>For one person you know\.<\/Text>/);
    expect(invites).not.toMatch(/styles\.cardLink/);
  });

  it("says so when there was nothing to cancel, used or cancelled already, and reads who joined again", () => {
    expect(invites).toMatch(
      /onSuccess: \(done\) => \{\s*refresh\(\);\s*queryClient\.invalidateQueries\(\{ queryKey: \["joined-with-my-invitation", myId\] \}\);\s*if \(!done\) showAlert\("Nothing to cancel", "Someone joined with that invitation, or it was cancelled already\."\);\s*\},/,
    );
    // Cancelled on another phone, or by an admin's lower total, nobody used it.
    expect(invites).not.toContain('"Already used"');
  });

  it("tells an admin that a total below what the member holds cancels their newest invitations not used yet", () => {
    expect(code("app/admin/members.tsx")).toContain(
      "`They have ${member.invite_quota} now. Enter the new total. If it is less than they have used and hold, their newest invitations not used yet are cancelled until it fits.`",
    );
    expect(code("app/admin/members.tsx")).not.toContain("A lower one cancels");
  });

  it("Send an invitation is off when none is left, and makes one per tap", () => {
    expect(invites).toMatch(/disabled=\{!canMake \|\| making\}/);
    expect(invites).toMatch(/if \(making \|\| !canMake\) return;\s*setMaking\(true\);/);
    expect(invites).toMatch(/finally \{\s*setMaking\(false\);\s*refresh\(\);\s*\}/);
  });

  it("lists the ones not used yet, each to copy again or to cancel, asked first", () => {
    expect(invites).toMatch(/\{unused\.length > 0 \? \(\s*<View style=\{styles\.unused\}>\s*<Text style=\{styles\.sectionLabel\}>Not used yet<\/Text>/);
    expect(invites).toContain("Made {invitationDay(invitation.created_at)} · lapses {invitationDay(invitation.expires_at)}");
    expect(invites).toContain("await Clipboard.setStringAsync(inviteUrl(invitation.code));");
    expect(invites).toMatch(
      /showAlert\("Cancel this invitation\?", "Its link stops working, and you can make another\.", \[\s*\{ text: "Keep it", style: "cancel" \},\s*\{ text: "Cancel invitation", style: "destructive", onPress: \(\) => cancel\.mutate\(invitation\.id\) \},\s*\]\)/,
    );
  });

  it("shows the old link only while it lets people in, and closes it, asked first", () => {
    expect(invites).toMatch(/\{shared \? \(\s*<View style=\{styles\.oldLink\}>/);
    expect(invites).toContain("from before invitations were made one at a time, still lets people in");
    expect(invites).toContain('shared.until ? `until ${invitationDay(shared.until, { utc: true })}` : "for now"');
    // With none to send, the old link lets no one in (take_up_invitation answers closed), and says so.
    expect(invites).toMatch(
      /\{canMake\s*\? `\$\{inviteUrlLabel\(shared\.slug\)\}, from before invitations were made one at a time, still lets people in/,
    );
    expect(invites).toContain(": `${inviteUrlLabel(shared.slug)}, from before invitations were made one at a time, lets no one in while you have no invitations to send.`}");
    expect(invites).toMatch(
      /showAlert\("Close your old link\?", "No one else can join through it\. Everyone who already joined stays yours\.", \[\s*\{ text: "Keep it", style: "cancel" \},\s*\{ text: "Close it", style: "destructive", onPress: \(\) => close\.mutate\(\) \},\s*\]\)/,
    );
  });

  it("no longer changes, replaces or copies a shared address", () => {
    expect(invites).not.toMatch(/setInviteSlug|rotateInviteLink|fetchInviteLink|Replace with a new link|Change the address|inviteLinkIsWeb|TextInput/);
    expect(read("src/utils/inviteLink.ts")).not.toMatch(/export function inviteLinkIsWeb/);
  });

  it("offers nothing to print: the card is on the screen (the owner's decision C)", () => {
    expect(invites).not.toMatch(/[Pp]rint(ed)? (an? )?invitation|Ask for a print|expo-print/);
  });
});

describe("0053_one_invitation_one_person.sql", () => {
  const FILE = "supabase/migrations/0053_one_invitation_one_person.sql";
  const header = () => read(FILE).slice(0, read(FILE).indexOf("set local lock_timeout"));
  const body = () => sql(FILE);

  it("says what, why, the shared links, one allowance, who invited whom, older builds, security, order and the way back", () => {
    const text = flat(header().replace(/^--[ \t]?/gm, ""));
    expect(read(FILE).split("\n")[0]).toBe("-- VINTAGE · 0053 · an invitation for one person");
    for (const part of [
      "What. public.invitations: one row for each person a member invites",
      "Why. A link shared with everyone let in as many people as it had invitations: a link that leaked let in fifty. Now an invitation that leaks lets in one.",
      "The shared links (the owner's decision B).",
      "supabase/production/23_shared_links_until.sql",
      "app_settings('shared_links_kept')",
      "One allowance. private.invitations_held(member) = the members who joined on their invitations + their live unused one-person invitations",
      "Who invited whom. profiles.invited_by, as before, and the invitation's used_by and used_at.",
      "Nothing about the person invited. An invitation holds no name, email or note about the person it is for",
      "Older builds (1.1, 1.2). Every function they call keeps its signature and its answers",
      "Security.",
      "Order. After 0051 and push version 6.",
      "Rollback. supabase/tests/0053_rollback.sql",
    ]) {
      expect(text, part).toContain(part);
    }
  });

  it("maps the new answers to the five older builds know", () => {
    expect(flat(body())).toContain(
      "return case v_answer when 'used' then 'closed' when 'expired' then 'closed' when 'cancelled' then 'unknown' when 'ended' then 'unknown' else v_answer end;",
    );
    expect(flat(header())).toContain("used, expired");
    expect(flat(header())).toContain("cancelled, ended");
  });

  it("keeps no recipient: the table's columns", () => {
    const table = body().slice(body().indexOf("create table if not exists public.invitations"), body().indexOf(");", body().indexOf("create table if not exists public.invitations")));
    expect(table).not.toMatch(/name|email|phone|note|recipient/);
    expect(table).toContain("check (code ~ '^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$')");
    expect(table).toContain("check (used_at is null or cancelled_at is null)");
  });

  it("lapses in 30 days, and refuses one past the allowance", () => {
    expect(body()).toContain("values (v_code, v_user, now() + interval '30 days')");
    expect(body()).toContain("raise exception 'You have no invitations left.';");
  });

  it("is spent once: the invitation's row held, then used, cancelled or lapsed said before anything is written", () => {
    const core = body().slice(body().indexOf("create or replace function private.take_up_invitation"), body().indexOf("revoke execute on function\n  private.new_invitation_code()"));
    expect(core).toMatch(/from public\.invitations i where i\.id = v_inv\s+for update;/);
    expect(core.indexOf("return 'used';")).toBeLessThan(core.indexOf("update public.invitations set used_by = v_user, used_at = now() where id = v_inv;"));
    expect(core.indexOf("return 'cancelled';")).toBeLessThan(core.indexOf("update public.profiles"));
    expect(core.indexOf("return 'expired';")).toBeLessThan(core.indexOf("update public.profiles"));
    // And 0051's refusals, before anything is read.
    expect(core).toContain("if v_status = 'rejected' then\n    raise exception 'This account can’t take up an invitation.';");
    // The pair and the named notes, as 0044 files them (17_release_1_2_verify.sql row 1 reads these).
    for (const words of ["insert into public.follows", "joined VINTAGE on your invitation", "follow_request"]) expect(core).toContain(words);
  });

  it("grants the five to members only, the helpers to nobody, and keeps the page's lookup for visitors", () => {
    const b = body();
    for (const fn of ["create_invitation()", "my_invitations()", "cancel_invitation(uuid)", "redeem_invitation(text)", "close_shared_link()"]) {
      expect(b, fn).toContain(`revoke execute on function public.${fn} from public, anon, authenticated;`);
      expect(b, fn).toContain(`grant execute on function public.${fn} to authenticated;`);
    }
    expect(b).toMatch(/revoke execute on function\s+private\.new_invitation_code\(\),\s+private\.invitation_by_code\(text\),\s+private\.invitations_held\(uuid\),\s+private\.shared_link_open\(uuid\),\s+private\.take_up_invitation\(text\)\s+from public, anon, authenticated;/);
    expect(b).toContain("grant execute on function public.invite_link_owner(text) to anon, authenticated;");
    expect(b).toContain("revoke all on public.invitations from public, anon, authenticated;");
    expect(b).toContain("alter table public.invitations enable row level security;");
    expect(b).not.toMatch(/create policy/);
  });

  it("keeps the lines verify 12 row 60 reads, in join_with_invite and create_invite", () => {
    const b = body();
    expect(b).toMatch(/if v_status = 'approved' then\s+return false;/);
    expect(b).toMatch(/if v_status = 'suspended' then\s+raise exception 'This account is suspended'/);
    expect(b).toMatch(/from public\.profiles where id = v_user for update;/);
    expect(b).toContain("i.used_by is null and i.used_at is null");
  });

  it("its way back puts every function back as the file before it made it, then drops what it added", () => {
    const back = sql("supabase/tests/0053_rollback.sql");
    for (const line of [
      "drop function if exists public.create_invitation();",
      "drop function if exists public.my_invitations();",
      "drop function if exists public.cancel_invitation(uuid);",
      "drop function if exists public.redeem_invitation(text);",
      "drop function if exists public.close_shared_link();",
      "drop function if exists private.take_up_invitation(text);",
      "drop function if exists private.invitations_held(uuid);",
      "drop function if exists private.shared_link_open(uuid);",
      "drop function if exists private.invitation_by_code(text);",
      "drop function if exists private.new_invitation_code();",
      "drop table if exists public.invitations;",
    ]) {
      expect(back, line).toContain(line);
      expect(header(), line).toContain(line);
    }
    for (const fn of ["redeem_invite_link(p_slug text)", "join_with_invite(p_slug text)", "create_invite()", "invite_slug_status(p_slug text)", "ensure_invite_link()", "invite_link_owner(p_slug text)", "admin_set_invite_quota(p_profile_id uuid, p_quota integer)"]) {
      expect(back, fn).toContain(`create or replace function public.${fn}`);
    }
    // The functions it restores call none of 0053's helpers.
    for (const restored of back.split("create or replace function").slice(1)) {
      expect(restored.slice(0, restored.indexOf("$$;"))).not.toMatch(/private\.|public\.invitations/);
    }
    // The harness runs it as written, twice, then 0053 again.
    const test = read("supabase/tests/33_one_person_0053.sql");
    expect(test.match(/\\ir 0053_rollback\.sql/g)).toHaveLength(2);
    expect(test.lastIndexOf("\\ir ../migrations/0053_one_invitation_one_person.sql")).toBeGreaterThan(test.indexOf("\\ir 0053_rollback.sql"));
  });
});

describe("the harness (supabase/tests/33_one_person_0053.sql)", () => {
  const test = read("supabase/tests/33_one_person_0053.sql");

  it("tries an invitation used twice, a cancelled one, a lapsed one, an old link past its day, and the older builds' door", () => {
    for (const words of [
      "the same invitation, by a second account: used",
      "a cancelled invitation: cancelled",
      "a lapsed one: expired",
      "a live one-person code joins by the older builds'' door",
      "a used one: closed, the answer those builds know",
      "past the day, a shared link lets no one in: ended to 1.3",
      "unknown to 1.1 and 1.2",
      "the App Review account''s link is still open",
      "a one-person invitation is not touched by the day",
      "script 23 as committed, with no day written: its refusal, and nothing written",
      "script 23 before 0053: its refusal",
    ]) {
      expect(test, words).toContain(words);
    }
    expect(test.trim().endsWith("rollback;")).toBe(true);
  });

  it("runs script 23 itself, from run.mjs's copy dated yesterday", () => {
    expect(test).toContain("\\ir ../production/23_shared_links_until.sql");
    expect(test.match(/\\i :links23/g)?.length).toBeGreaterThanOrEqual(3);
    const runner = read("supabase/tests/run.mjs");
    expect(runner).toContain('readFileSync(linksUntil, "utf8").replace("\'PASTE_DATE_HERE\'", `\'${yesterday}\'`)');
    expect(runner).toContain('"-v", `links23=${linksUntilTest}`');
  });
});

describe("23_shared_links_until.sql", () => {
  const FILE = "supabase/production/23_shared_links_until.sql";

  it("is headed as the owner's scripts are, with its undo", () => {
    const t = read(FILE);
    expect(t.split("\n")[0]).toBe("-- VINTAGE · production · the day the shared invitation links close (release 1.3)");
    expect(t).toContain("-- Undo (opens every shared link again): delete from public.app_settings where key in ('shared_links_until', 'shared_links_kept');");
    expect(t).toContain("never before 1.3 is on the App Store");
    expect(t).toContain("The App Review account's link is kept open");
  });

  it("writes nothing without a day, or before 0053", () => {
    const b = sql(FILE);
    expect(b).toContain("v_day  text := 'PASTE_DATE_HERE';");
    expect(b.match(/PASTE_DATE_HERE/g)).toHaveLength(4);
    expect(b).toContain("raise exception 'Write the day in place of PASTE_DATE_HERE.';");
    expect(b).toContain("if to_regprocedure('public.redeem_invitation(text)') is null then\n    raise exception 'Apply 0053_one_invitation_one_person.sql first.';");
    expect(b.indexOf("Apply 0053")).toBeLessThan(b.indexOf("insert into public.app_settings"));
  });

  it("closes at the end of the day in UTC, and keeps the App Review account's link", () => {
    const b = sql(FILE);
    expect(b).toContain("to_jsonb(v_day || 'T23:59:59Z')");
    expect(b).toContain("where p.username = 'app_review' and not p.is_house");
    expect(b).not.toMatch(/\bbegin;|\bcommit;/);
  });
});

describe("the owner's checks read 0053", () => {
  const rowsOf = (file: string) =>
    new Map([...sql(file).matchAll(/select (\d+)(?: as n)?, '((?:[^']|'')*)'/g)].map((m) => [Number(m[1]), m[2]] as const));

  it("verify 21 reads it in rows 25 to 28, row 8 asks of its five functions, and row 17 reads its core", () => {
    const FILE = "supabase/production/21_release_1_3_verify.sql";
    const rows = rowsOf(FILE);
    expect(rows.get(25)).toBe("0053: invitations: row-level security on, no policies, nothing for members or visitors");
    expect(rows.get(26)).toBe(
      "0053: create_invitation, my_invitations, cancel_invitation, redeem_invitation and close_shared_link run as their owner with an empty search path, members only",
    );
    expect(rows.get(27)).toBe("0053: the app''s old join path takes up the same invitations (redeem_invite_link calls private.take_up_invitation)");
    expect(rows.get(28)).toBe("0053: the shared links'' closing day is none, or a day (23_shared_links_until.sql)");
    const text = flat(sql(FILE));
    expect(text).toContain("'create_invitation', 'my_invitations', 'cancel_invitation', 'redeem_invitation', 'close_shared_link')");
    expect(text).toContain(
      "where ((n.nspname = 'public' and p.proname in ('join_with_invite', 'redeem_invite')) or (n.nspname = 'private' and p.proname = 'take_up_invitation'))",
    );
  });

  it("verify 17's row 1 reads the pair in the core once redeem_invite_link runs it, as before 0053 in its own source", () => {
    const text = flat(sql("supabase/production/17_release_1_2_verify.sql"));
    expect(text).toContain("or (p.prosrc like '%private.take_up_invitation(%'");
    expect(text).toContain("where c.oid = to_regprocedure('private.take_up_invitation(text)')");
  });

  it("15's row 16 counts the review account's unused invitations once 0053 is there, still in one SELECT", () => {
    const text = flat(sql("supabase/production/15_house_reach_check.sql"));
    expect(text).toContain("case when to_regclass('public.invitations') is null then 0 else");
    expect(text).toContain("query_to_xml(format('select count(*) as n from public.invitations i where i.created_by = %L and i.used_at is null and i.cancelled_at is null and i.expires_at > now()', r.id)");
    expect(text.match(/;\s*/g)).toHaveLength(1);
  });

  it("08 knows the five definer functions 0053 publishes on purpose; 10 knows its five helpers", () => {
    const rewrite = read("supabase/tests/08_policy_rewrite.sql");
    for (const fn of ["'create_invitation()'", "'my_invitations()'", "'cancel_invitation(uuid)'", "'redeem_invitation(text)'", "'close_shared_link()'"]) {
      expect(rewrite, fn).toContain(fn);
    }
    expect(read("supabase/tests/10_rollback_0023.sql")).toContain(
      // (0057's key_record and new_door_code, by name, among them.)
      "invitation_by_code,invitations_held,key_record,new_door_code,new_invitation_code,notify_message,post_across_a_block,push_hook_keeps_a_secret,report_takes_the_clock,shared_link_kept,shared_link_open,take_up_invitation",
    );
  });

  it("18 applies 0053 after 0051 each time it puts 0039 back", () => {
    const t = read("supabase/tests/18_writes_0039.sql");
    expect(t.match(/\\ir \.\.\/migrations\/0051_a_no_holds_and_admins_delete\.sql\n\\ir \.\.\/migrations\/0053_one_invitation_one_person\.sql/g)).toHaveLength(2);
  });
});

describe("declared for the app", () => {
  it("db.ts declares the five, and unsignedRead holds my_invitations back as a member's read", () => {
    const db = read("src/types/db.ts");
    expect(db).toContain("create_invitation: { Args: Record<string, never>; Returns: { id: string; code: string; expires_at: string }[] };");
    expect(db).toContain("my_invitations: { Args: Record<string, never>; Returns: unknown };");
    expect(db).toContain("cancel_invitation: { Args: { p_id: string }; Returns: boolean };");
    expect(db).toContain("redeem_invitation: { Args: { p_code: string }; Returns: string };");
    expect(db).toContain("close_shared_link: { Args: Record<string, never>; Returns: undefined };");
    expect(read("src/lib/unsignedRead.ts")).toMatch(/\/\/ Invitations: a member's own invitations \(migration 0053\), nothing for\n\s*\/\/ a visitor\.\n\s*"my_invitations",/);
  });
});
