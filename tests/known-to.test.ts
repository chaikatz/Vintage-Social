import { beforeEach, describe, expect, it, vi } from "vitest";
import { code } from "./helpers/screenSource";

/**
 * "Who do you know inside?" for the admins (1.3): the usernames an
 * applicant wrote, which of them are members', and the card's "Known to".
 * Being known never moves an application: the list keeps the order it is
 * read in, and a person decides. Reject asks first, because a flat no is
 * only for age, impersonation or spam.
 */

const h = vi.hoisted(() => ({
  demo: false,
  calls: [] as { table: string; select: string; filters: [string, string, unknown][] }[],
  members: new Set<string>(),
  broken: false,
}));

vi.mock("@/lib/env", () => ({
  isDemoMode: () => h.demo,
  isSupabaseConfigured: () => true,
  requireEnv: () => ({ supabaseUrl: "https://proj.supabase.co", supabaseAnonKey: "anon-key" }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => {
      const call = { table, select: "", filters: [] as [string, string, unknown][] };
      h.calls.push(call);
      const builder = {
        select(columns: string) {
          call.select = columns;
          return builder;
        },
        in(column: string, values: string[]) {
          call.filters.push(["in", column, values]);
          return builder;
        },
        eq(column: string, value: unknown) {
          call.filters.push(["eq", column, value]);
          return builder;
        },
        then(resolve: (value: unknown) => void) {
          if (h.broken) return resolve({ data: null, error: { code: "57014", message: "canceling statement" } });
          const asked = (call.filters.find(([op]) => op === "in")?.[2] ?? []) as string[];
          resolve({ data: asked.filter((n) => h.members.has(n)).map((username) => ({ username })), error: null });
        },
      };
      return builder;
    },
  },
}));

const { namesIn, knownToLine, MOST_NAMES } = await import("@/utils/knownTo");
const { fetchKnownMembers } = await import("@/api/moderation");

beforeEach(() => {
  h.demo = false;
  h.calls = [];
  h.members = new Set();
  h.broken = false;
});

describe("the names an applicant wrote", () => {
  it("reads usernames, with or without an @, between commas, slashes, & and +, and the word and", () => {
    expect(namesIn("@elena.marchetti, tomas_l and june.nakamura")).toEqual(["elena.marchetti", "tomas_l", "june.nakamura"]);
    expect(namesIn("ana/ben & cal + dee; eve")).toEqual(["ana", "ben", "cal", "dee", "eve"]);
    expect(namesIn("@Elena.Marchetti")).toEqual(["elena.marchetti"]);
    expect(namesIn("(@sam.okafor).")).toEqual(["sam.okafor"]);
    expect(namesIn("“margot.dubois”!")).toEqual(["margot.dubois"]);
  });

  it("leaves out a full name, as people write one, and anything a username cannot be", () => {
    expect(namesIn("Elena Marchetti")).toEqual([]);
    expect(namesIn("Elena Marchetti (@elena.marchetti)")).toEqual(["elena.marchetti"]);
    // A lowercase word could be a username, and is asked about, after the names written with "@": only a member's username is ever shown.
    expect(namesIn("my friend @elena.marchetti")).toEqual(["elena.marchetti", "friend"]);
    expect(namesIn("Inês")).toEqual([]);
    expect(namesIn("me, xy, a-very-long-name-that-is-not-a-username-at-all, .dot, dot.")).toEqual(["dot"]);
    expect(namesIn("")).toEqual([]);
    expect(namesIn(null)).toEqual([]);
    expect(namesIn(undefined)).toEqual([]);
  });

  it("keeps each once, at most five: those written with @ first, then those a username's marks, then the rest, each in the order written", () => {
    expect(MOST_NAMES).toBe(5);
    expect(namesIn("ana ana @ana ANA.")).toEqual(["ana"]);
    expect(namesIn("fay eve dee cal ben ana zed")).toEqual(["fay", "eve", "dee", "cal", "ben"]);
    expect(namesIn("fay eve dee.k cal @ben ana_2 zed")).toEqual(["ben", "dee.k", "ana_2", "fay", "eve"]);
  });

  it("reads every word before choosing, so a username after a sentence's ordinary words is never crowded out", () => {
    expect(namesIn("I know Elena from the darkroom class, and @june.nakamura")).toContain("june.nakamura");
    expect(namesIn("I know Elena from the darkroom class, and @june.nakamura")[0]).toBe("june.nakamura");
    expect(namesIn("Friends with my old classmate and her brother, @june.nakamura")[0]).toBe("june.nakamura");
    // Without its "@", a username's dot still puts it before the ordinary words.
    expect(namesIn("I know Elena from the darkroom class, and june.nakamura")[0]).toBe("june.nakamura");
    expect(namesIn("we met at the print fair last spring, tomas_l and @elena.marchetti")).toEqual(["elena.marchetti", "tomas_l", "met", "the", "print"]);
  });
});

describe("Known to", () => {
  it("names each member by their username, and nothing for none", () => {
    expect(knownToLine([])).toBeNull();
    expect(knownToLine(["a"])).toBe("Known to @a");
    expect(knownToLine(["a", "b"])).toBe("Known to @a and @b");
    expect(knownToLine(["a", "b", "c"])).toBe("Known to @a, @b and @c");
  });
});

describe("which names are members' (fetchKnownMembers)", () => {
  it("asks nothing for no names", async () => {
    expect(await fetchKnownMembers([])).toEqual([]);
    expect(h.calls).toEqual([]);
  });

  it("reads usernames only, of approved members who are not house accounts, in the order given, and writes nothing", async () => {
    h.members = new Set(["ben", "ana"]);
    expect(await fetchKnownMembers(["ana", "kim", "ben", "ana"])).toEqual(["ana", "ben"]);
    expect(h.calls).toEqual([
      {
        table: "profiles",
        select: "username",
        filters: [
          ["in", "username", ["ana", "kim", "ben"]],
          ["eq", "status", "approved"],
          ["eq", "is_house", false],
        ],
      },
    ]);
  });

  it("asks a hundred names at a time, side by side", async () => {
    const names = Array.from({ length: 230 }, (_, i) => `name${i}`);
    h.members = new Set(["name7", "name150", "name229"]);
    expect(await fetchKnownMembers(names)).toEqual(["name7", "name150", "name229"]);
    expect(h.calls.map((c) => (c.filters[0][2] as string[]).length)).toEqual([100, 100, 30]);
  });

  it("throws what the database said, for the card to say it could not check", async () => {
    h.broken = true;
    await expect(fetchKnownMembers(["ana"])).rejects.toMatchObject({ code: "57014" });
  });

  it("in the demo, knows the demo's approved members and nobody waiting", async () => {
    h.demo = true;
    expect(await fetchKnownMembers(["elena.marchetti", "ruby.calloway", "nobody.here", "june.nakamura"])).toEqual([
      "elena.marchetti",
      "june.nakamura",
    ]);
    expect(h.calls).toEqual([]);
  });
});

describe("the admins' Applications card", () => {
  const src = code("app/admin/applications.tsx");

  it("reads which names are members' once for the cards shown, for admins only", () => {
    expect(src).toContain("const names = useMemo(() => [...new Set(rows.flatMap((r) => namesIn(r.inviter)))].sort(), [rows]);");
    expect(src).toContain(
      'const known = useQuery({\n    queryKey: ["admin-known", names],\n    queryFn: () => fetchKnownMembers(names),\n    enabled: isAdmin,\n    placeholderData: keepPreviousData,\n  });',
    );
  });

  it("never orders the list by who is known: it is drawn in the order it is read", () => {
    expect(src).toMatch(/data=\{undecided\(rows, deciding\)\}/);
    // The one sort is of the names, for the read's key.
    expect(src.match(/\.sort\(/g)).toHaveLength(1);
    expect(src).not.toMatch(/\b(known|members)\b[^\n]*\b(sort|order|filter)\(/);
    // What is known is used in two places only: the card's line, and saying it could not check.
    expect(src.match(/\bmembers\.has\(/g)).toHaveLength(1);
    expect(src).toContain("const knownTo = knownToLine(named.filter((n) => members.has(n)));");
    expect(src).toContain("{knownTo ? <Text style={[styles.meta, styles.known]}>{knownTo}</Text> : null}");
    expect(src).toContain("{known.isError && named.length > 0 ? <Text style={styles.meta}>Couldn’t check who they know just now.</Text> : null}");
    expect(src).toMatch(/known: \{ color: colors\.ink \}/);
  });

  it("says what the applicant wrote in their words, as who they say they know", () => {
    expect(src).toContain("<NamedWords words={(name) => `says they know ${name}`} name={item.inviter} size={12} />");
    expect(src).not.toContain("invited by");
  });

  it("on the queue still to be answered, says how long each has waited, marked from the fifth day", () => {
    expect(src).toContain('const waiting = tab === "pending" ? waitingLine(item.created_at, now) : null;');
    expect(src).toContain('<Text style={waiting.flag === "late" ? styles.late : waiting.flag === "due" ? styles.due : undefined}>{waiting.text}</Text>');
    expect(src).toMatch(/due: \{ color: colors\.accent \}/);
    expect(src).toMatch(/late: \{ color: colors\.danger \}/);
    // Every other tab keeps its age.
    expect(src).toContain("postAge(item.created_at)");
  });

  it("asks before a flat no, in the owner's words; Approve and Waitlist stay one tap", () => {
    // From 1.3 someone under 18 is deleted, not rejected (0051, SAFETY_OPERATIONS.md section 1).
    expect(src).toMatch(
      /showAlert\(\s*"Reject this application\?",\s*"A flat no is only for an impersonation or spam\. Someone under 18 is deleted instead: Delete account\. Anyone else can be waitlisted: their screen says their circle isn’t open yet\.",\s*\[\s*\{ text: "Reject", style: "destructive", onPress: \(\) => decide\.mutate\(\{ app: item, decision: "rejected" \}\) \},\s*\{ text: "Cancel", style: "cancel" \},\s*\],\s*\)/,
    );
    expect(src).toMatch(/title="Approve"\s+small\s+onPress=\{\(\) => decide\.mutate\(\{ app: item, decision: "approved" \}\)\}/);
    expect(src).toMatch(/title="Waitlist"\s+variant="secondary"\s+small\s+onPress=\{\(\) => decide\.mutate\(\{ app: item, decision: "waitlisted" \}\)\}/);
  });
});
