import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Invitations: who joined with your invitation, and the offer to hear
 * when the next one does.
 *
 * The list is a plain read of the profiles that name you as the one who
 * invited them, members only, newest first, fifty at most; nothing at all
 * in the demo, and nothing drawn while it is empty. The notice offer
 * (src/components/NoticeOffer.tsx) is put under the card only once an
 * invitation has actually gone out through the share sheet: never on
 * opening the page, never for a sheet put away unused or one that would
 * not open, and never as an alert.
 */

const h = vi.hoisted(() => ({
  demo: false,
  calls: [] as unknown[][],
  answer: { data: [] as unknown[] | null, error: null as unknown },
}));

vi.mock("@/lib/env", () => ({
  isDemoMode: () => h.demo,
  isSupabaseConfigured: () => true,
  requireEnv: () => ({ supabaseUrl: "https://proj.supabase.co", supabaseAnonKey: "anon-key" }),
}));

/** A query builder that writes down each step it is asked for, and answers with h.answer once awaited. */
vi.mock("@/lib/supabase", () => {
  const builder = (): Record<string, unknown> => {
    const chain: Record<string, unknown> = {};
    for (const step of ["select", "eq", "neq", "in", "is", "order", "limit", "range", "maybeSingle", "single"]) {
      chain[step] = (...args: unknown[]) => {
        h.calls.push([step, ...args]);
        return chain;
      };
    }
    chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(h.answer).then(resolve, reject);
    return chain;
  };
  return {
    supabase: {
      from: (table: string) => {
        h.calls.push(["from", table]);
        return builder();
      },
      rpc: (...args: unknown[]) => {
        h.calls.push(["rpc", ...args]);
        return builder();
      },
    },
  };
});

const { fetchJoinedWithMyInvitation } = await import("@/api/invitations");

const root = path.resolve(import.meta.dirname, "..");
/** The source without its comments, so prose is not taken for code. */
const code = (file: string) =>
  readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

beforeEach(() => {
  h.demo = false;
  h.calls = [];
  h.answer = { data: [], error: null };
});

describe("fetchJoinedWithMyInvitation", () => {
  it("reads the members who name you as their inviter: five columns, members only, newest first, fifty at most", async () => {
    const rows = [
      { id: "m2", username: "cy.moss", full_name: null, avatar_url: null, approved_at: "2026-12-07T10:00:00Z" },
      { id: "m1", username: "ben.ito", full_name: "Ben Ito", avatar_url: "m1/a.jpg", approved_at: "2026-11-30T10:00:00Z" },
    ];
    h.answer = { data: rows, error: null };
    await expect(fetchJoinedWithMyInvitation("me")).resolves.toEqual(rows);
    expect(h.calls).toEqual([
      ["from", "profiles"],
      ["select", "id, username, full_name, avatar_url, approved_at"],
      ["eq", "invited_by", "me"],
      ["eq", "status", "approved"],
      ["order", "approved_at", { ascending: false }],
      ["limit", 50],
    ]);
  });

  it("is a plain read of a table: no database function", () => {
    const all = code("src/api/invitations.ts");
    const start = all.indexOf("export async function fetchJoinedWithMyInvitation(");
    const source = all.slice(start, all.indexOf("\n}\n", start) + 2);
    expect(source.length).toBeGreaterThan(100);
    expect(source).not.toMatch(/\.rpc\(/);
    expect(source).toMatch(
      /supabase\s*\.from\("profiles"\)\s*\.select\("id, username, full_name, avatar_url, approved_at"\)\s*\.eq\("invited_by", myId\)\s*\.eq\("status", "approved"\)\s*\.order\("approved_at", \{ ascending: false \}\)\s*\.limit\(50\)/,
    );
  });

  it("gives an empty list for nobody, and throws what the database refused", async () => {
    h.answer = { data: null, error: null };
    await expect(fetchJoinedWithMyInvitation("me")).resolves.toEqual([]);
    const refused = { code: "42501", message: "permission denied", details: null, hint: null };
    h.answer = { data: null, error: refused };
    await expect(fetchJoinedWithMyInvitation("me")).rejects.toBe(refused);
  });

  it("asks nothing in the demo, and nothing without a member", async () => {
    h.demo = true;
    await expect(fetchJoinedWithMyInvitation("me")).resolves.toEqual([]);
    h.demo = false;
    await expect(fetchJoinedWithMyInvitation("")).resolves.toEqual([]);
    expect(h.calls).toEqual([]);
  });
});

describe("Invitations", () => {
  const invites = code("app/invites.tsx");

  it("reads who joined under its own key, for the member signed in", () => {
    expect(invites).toMatch(
      /const joined = useQuery\(\{\s*queryKey: \["joined-with-my-invitation", myId\],\s*queryFn: \(\) => fetchJoinedWithMyInvitation\(myId\),\s*enabled: Boolean\(myId\),\s*\}\);/,
    );
    // Above the page's loading return, as every hook of the page is.
    expect(invites.indexOf("const joined = useQuery(")).toBeLessThan(invites.indexOf("if (mine.isLoading || !mine.data)"));
    expect(invites.indexOf("const [sent, setSent] = useState(false);")).toBeLessThan(invites.indexOf("if (mine.isLoading || !mine.data)"));
  });

  it("shows the section only when someone has joined: a face, a name and when, each opening their page", () => {
    const section = invites.slice(invites.indexOf("{joined.data && joined.data.length > 0 ? ("), invites.indexOf("{shared ? ("));
    expect(section).toMatch(/^\{joined\.data && joined\.data\.length > 0 \? \(\s*<View style=\{styles\.joined\}>/);
    expect(section).toMatch(/<Text style=\{\[styles\.sectionLabel, styles\.joinedLabel\]\}>Joined with your invitation<\/Text>/);
    expect(section).toMatch(
      /<UserRow\s+key=\{member\.id\}\s+username=\{member\.username\}\s+avatarPath=\{member\.avatar_url\}\s+title=\{member\.full_name\}\s+subtitle=\{member\.approved_at \? postAge\(member\.approved_at\) : null\}\s+onPress=\{\(\) => router\.push\(`\/user\/\$\{member\.username\}`\)\}\s*\/>/,
    );
    // Nothing at all otherwise: no heading over an empty list, no "nobody yet".
    expect(section).toMatch(/<\/View>\s*\) : null\}\s*$/);
    expect(invites.match(/Joined with your invitation/g)).toHaveLength(1);
    // Under the card and what an invitation is, never in place of them.
    expect(invites.indexOf("<View style={styles.card}>")).toBeLessThan(invites.indexOf("{joined.data && joined.data.length > 0 ? ("));
    expect(invites.indexOf("<Text style={styles.note}>")).toBeLessThan(invites.indexOf("{joined.data && joined.data.length > 0 ? ("));
  });

  it("keeps the card as it was drawn", () => {
    // tests/invitation-card.test.ts pins its stock, edge and shadow, and the ballroom drawn under its words.
    expect(invites).toMatch(
      /<View style=\{styles\.card\}>\s*<InvitationDrawing radius=\{radii\.sm\} \/>\s*<Wordmark style=\{styles\.cardBrand\} tagline="Members only" \/>/,
    );
  });
});

describe("the notice offer on Invitations", () => {
  const invites = code("app/invites.tsx");

  it("makes an invitation for one person, then hands its link alone to the sheet, and says so if the sheet will not open", () => {
    const send = invites.slice(invites.indexOf("const sendOne = async () =>"), invites.indexOf("const copy = async"));
    expect(send).toMatch(/made = await makeInvitation\(\);/);
    expect(send).toMatch(/await waitOnInviteSheet\(Share\.share\(inviteShareContent\(inviteUrl\(made\.code\), Platform\.OS\)\), \{/);
    expect(send.indexOf("makeInvitation()")).toBeLessThan(send.indexOf("Share.share("));
    expect(send).toMatch(
      /\} catch \{\s*showAlert\("Couldn’t open sharing", "Your invitation is made\. Copy it under Not used yet and send it yourself\."\);\s*\}/,
    );
    expect(send).toMatch(
      /\} catch \(err\) \{\s*showAlert\("Couldn’t make an invitation", errorMessage\(err, "No invitation was made\. Try again in a moment\."\)\);\s*return;\s*\}/,
    );
  });

  it("is due only once the share sheet says the invitation went somewhere; a sheet put away cancels it", () => {
    const send = invites.slice(invites.indexOf("const sendOne = async () =>"), invites.indexOf("const copy = async"));
    // On the sheet's own answer, however late it comes (src/utils/inviteSheet.ts; tests/invite-sheet-wait.test.ts).
    expect(send).toMatch(/shared: \(\) => setSent\(true\),/);
    expect(send).toMatch(/dismissed: \(\) => cancelInvitation\(id\)\.catch\(\(\) => undefined\)\.then\(refresh\),/);
    // The one place it is set, and only ever to true.
    expect(invites.match(/setSent\(/g)).toEqual(["setSent("]);
    expect(invites).not.toMatch(/setSent\(false\)/);
    // The button sends through it; nothing else sends.
    expect(invites).toMatch(/onPress=\{sendOne\}/);
    expect(invites).toMatch(/<Text style=\{styles\.wordText\}>Send an invitation<\/Text>/);
    expect(invites.match(/Share\.share\(/g)).toHaveLength(1);
  });

  it("is drawn directly under the card, for the member signed in, and never as an alert", () => {
    expect(invites).toMatch(
      /<\/View>\s*\{sent && myId \? <NoticeOffer userId=\{myId\} moment="invitation" \/> : null\}\s*<View style=\{styles\.actions\}>/,
    );
    expect(invites.match(/<NoticeOffer\b/g)).toHaveLength(1);
    expect(invites).toMatch(/^import \{ NoticeOffer \} from "@\/components\/NoticeOffer";$/m);
    // The send's alerts are about the invitation: the offer asks nothing by alert.
    const send = invites.slice(invites.indexOf("const sendOne"), invites.indexOf("const copy = async"));
    expect(send).not.toMatch(/Alert\.alert|askForNotices|requestPermissionsAsync/);
  });

  it("as the share sheet reports it: a share that went out is sharedAction, one put away is not", () => {
    // The two answers React Native's Share resolves with (iOS reports a dismissal; Android always says shared).
    const rn = readFileSync(path.join(root, "node_modules/react-native/Libraries/Share/Share.js"), "utf8");
    expect(rn).toMatch(/static sharedAction: 'sharedAction' = 'sharedAction';/);
    expect(rn).toMatch(/static dismissedAction: 'dismissedAction' = 'dismissedAction';/);
  });
});
