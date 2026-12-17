import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

/**
 * Build 76's four parts agree (the members' keys): the app's calls
 * and 0057's functions (supabase/migrations/0057_the_first_hundred_keys.sql,
 * with 0058's two admin functions, which take any Nº from 1),
 * the app's types and the database's JSON, the door code's pattern on
 * both sides, the Nº as the app and the Wallet card write it
 * (supabase/functions/wallet-pass/logic.ts), what wallet-pass answers and
 * what the app reads of it, and the native parts the app's screens use
 * (src/wallet, src/components/keys, modules/vintage-wallet).
 */

vi.mock("@/lib/env", () => ({
  isDemoMode: () => false,
  isSupabaseConfigured: () => true,
  requireEnv: () => ({ supabaseUrl: "https://proj.supabase.co", supabaseAnonKey: "anon-key" }),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

const { walletAnswer } = await import("@/api/keys");
const { DOOR_CODE, keyNumberText } = await import("@/utils/keys");

const root = path.resolve(import.meta.dirname, "..");

// The other parts' modules, by path: each part's own tests type-check them, and this file is read by tsc
// on its own (a part built apart from the others has no copy of them).
const load = (file: string) => import(/* @vite-ignore */ path.join(root, file)) as Promise<unknown>;
const server = (await load("supabase/functions/wallet-pass/logic.ts")) as {
  keyNumberText: (n: number) => string;
  NOT_READY: { error: string };
};
const { SCAN_REPEAT_MS, isRepeat } = (await load("src/components/keys/scanRepeat.ts")) as {
  SCAN_REPEAT_MS: number;
  isRepeat: (last: { text: string; at: number } | null, text: string, now: number) => boolean;
};
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
/** TypeScript without its comments. */
const tsCode = (file: string) =>
  read(file)
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
/** SQL without its comments. */
const sql = read("supabase/migrations/0057_the_first_hundred_keys.sql").replace(/--.*$/gm, "");
/** 0058 (every member a key) without its comments: admin_issue_key and admin_set_key_status as they are now. */
const sql58 = read("supabase/migrations/0058_every_member_a_key.sql").replace(/--.*$/gm, "");
const api = tsCode("src/api/keys.ts");
const types = tsCode("src/types/keys.ts");

/** One SQL function's text, from its create to its closing $$. */
function sqlFunction(name: string): string {
  const start = sql.indexOf(`create or replace function ${name}(`);
  expect(start, name).toBeGreaterThan(-1);
  return sql.slice(start, sql.indexOf("$$;", start));
}

/** The parameter names of a SQL function, in order. */
function sqlParams(name: string): string[] {
  const head = sqlFunction(name);
  const inside = head.slice(head.indexOf("(") + 1, head.indexOf(")"));
  return inside.trim() ? inside.split(",").map((p) => p.trim().split(/\s+/)[0]) : [];
}

/** The keys of each jsonb_build_object in a SQL function, outermost first. */
function jsonKeys(body: string): string[][] {
  const out: string[][] = [];
  for (let at = body.indexOf("jsonb_build_object("); at >= 0; at = body.indexOf("jsonb_build_object(", at + 1)) {
    const args: string[] = [];
    let depth = 0;
    let quoted = false;
    let cur = "";
    for (let i = at + "jsonb_build_object".length; i < body.length; i++) {
      const c = body[i];
      if (quoted) {
        cur += c;
        if (c === "'") quoted = false;
        continue;
      }
      if (c === "'") {
        quoted = true;
        cur += c;
        continue;
      }
      if (c === "(" && ++depth === 1) continue;
      if (c === ")" && --depth === 0) {
        args.push(cur.trim());
        break;
      }
      if (c === "," && depth === 1) {
        args.push(cur.trim());
        cur = "";
        continue;
      }
      cur += c;
    }
    out.push(args.filter((_, i) => i % 2 === 0).map((k) => k.replace(/^'|'$/g, "")));
  }
  return out;
}

/** The field names of one of the app's interfaces in src/types/keys.ts. */
function fields(name: string): string[] {
  const body = types.match(new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
  expect(body, name).not.toBe("");
  return [...body.matchAll(/^\s+(\w+)\??:/gm)].map((m) => m[1]);
}

describe("the app's calls and 0057's functions", () => {
  const calls = [...api.matchAll(/\.rpc\("([a-z_]+)"(?:, \{([^}]*)\})?\)/g)].map((m) => ({
    name: m[1],
    args: m[2] ? [...m[2].matchAll(/(p_\w+):/g)].map((a) => a[1]) : [],
  }));

  it("are the nine the app may call, each called", () => {
    expect(calls.map((c) => c.name).sort()).toEqual(
      [
        "admin_create_event",
        "admin_issue_key",
        "admin_list_events",
        "admin_list_keys",
        "admin_set_key_status",
        "my_key",
        "reception_admit",
        "reception_admit_member",
        "report_my_key_lost",
      ].sort(),
    );
  });

  it("name each function's parameters as the database does, in its order", () => {
    for (const call of calls) expect(call.args, call.name).toEqual(sqlParams(`public.${call.name}`));
  });

  it("are each granted to members, never to the service role alone, and none of the service role's is called", () => {
    for (const call of calls) {
      expect(sql, call.name).toMatch(new RegExp(`grant execute on function public\\.${call.name}\\([^)]*\\) to authenticated;`));
      expect(sql, call.name).not.toMatch(new RegExp(`grant execute on function public\\.${call.name}\\([^)]*\\) to service_role;`));
    }
    expect(api).not.toMatch(/wallet_key_for_member|wallet_key_by_serial|wallet_register|wallet_unregister|wallet_updated_serials/);
  });
});

describe("the app's types and the database's JSON", () => {
  it("a member's own key", () => {
    expect(jsonKeys(sqlFunction("public.my_key"))).toEqual([fields("MyKey")]);
  });

  it("a key as Admin → Keys shows it, and its holder", () => {
    const [record, holder] = jsonKeys(sqlFunction("private.key_record"));
    expect(record).toEqual(fields("KeyRecord"));
    expect(holder).toEqual(fields("KeyHolder"));
  });

  it("an admission, and the member it names", () => {
    const [admission, member] = jsonKeys(sqlFunction("private.admission"));
    expect(admission).toEqual(fields("Admission"));
    expect(member).toEqual(fields("AdmittedMember"));
  });

  it("an evening, made or listed", () => {
    expect(jsonKeys(sqlFunction("public.admin_create_event"))).toEqual([fields("ClubEvent")]);
    expect(jsonKeys(sqlFunction("public.admin_list_events"))).toEqual([fields("ClubEvent")]);
  });

  it("a key's statuses and Reception's outcomes", () => {
    expect(sql).toContain("check (status in ('made', 'issued', 'lost', 'revoked'))");
    expect(types).toContain('export type KeyStatus = "made" | "issued" | "lost" | "revoked";');
    for (const outcome of ["admitted", "already_in", "unknown_code", "key_not_live", "not_a_member"]) {
      expect(types).toContain(`"${outcome}"`);
      expect(sql, outcome).toContain(`'${outcome}'`);
    }
  });

  it("never carry a door code to the app", () => {
    expect(types).not.toMatch(/door/i);
    for (const fn of ["public.my_key", "private.key_record", "private.admission", "public.admin_list_events", "public.admin_create_event"]) {
      expect(sqlFunction(fn), fn).not.toContain("'door_code'");
    }
  });
});

describe("the door code", () => {
  it("is the same pattern in the database and the app", () => {
    const check = sql.match(/door_code\s+text not null unique check \(door_code ~ '([^']+)'\)/)?.[1];
    expect(check).toBe(DOOR_CODE.source);
    // VK1 and two random UUIDs without their dashes, upper-cased: 3 + 64 characters.
    expect(sqlFunction("private.new_door_code")).toContain(
      "'VK1' || upper(replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', ''))",
    );
    expect(DOOR_CODE.test("VK1" + "0".repeat(32) + "F".repeat(32))).toBe(true);
  });
});

describe("the Nº", () => {
  it("is written the same by the app and the Wallet card, any number from 1", () => {
    for (let n = 1; n <= 1000; n++) expect(server.keyNumberText(n)).toBe(keyNumberText(n));
    for (const n of [1204, 9999, 12345, 123456]) expect(server.keyNumberText(n)).toBe(keyNumberText(n));
  });

  it("and by the database's refusals (0058), whole past 999, in the same words as the demo's", () => {
    // 0058's two admin functions write the Nº at least three digits and never cut short, as keyNumberText does.
    expect(sql58).toContain("'Nº ' || lpad(p_key_no::text, greatest(3, char_length(p_key_no::text)), '0')");
    expect(sql58).toContain("'Nº ' || lpad(v_held::text, greatest(3, char_length(v_held::text)), '0')");
    expect(keyNumberText(1204)).toBe("Nº 1204");
    // A key's number: a whole number from 1, in 0058's words, which the demo says too; 0057's 1 to 100 is no longer the app's.
    expect(sql58).toContain("'A key’s number is a whole number from 1.'");
    expect(api).toContain('"A key’s number is a whole number from 1."');
    expect(api).not.toContain("A key’s number is from 1 to 100.");
    expect(sql58).toMatch(/add constraint member_keys_key_no_check check \(key_no >= 1\)/);
    for (const sentence of [
      "You don’t hold a key.",
      "Only an approved member can hold a key.",
      "A key is marked lost or revoked.",
      "An evening’s name is 1 to 60 characters.",
      "Choose the evening’s date.",
      "No such evening.",
      "No such member.",
    ]) {
      expect(sql, sentence).toContain(`'${sentence}'`);
      expect(api, sentence).toContain(`"${sentence}"`);
    }
    expect(sql).toContain("raise exception '% is already issued.'");
    expect(api).toContain("`${keyNumberText(keyNo)} is already issued.`");
    expect(sql).toContain("raise exception 'They already hold %.'");
    expect(api).toContain("`They already hold ${keyNumberText(held.key_no)}.`");
    expect(sql).toContain("raise exception '% isn’t issued.'");
    expect(api).toContain("`${keyNumberText(keyNo)} isn’t issued.`");
  });
});

describe("wallet-pass and the key screen", () => {
  const index = tsCode("supabase/functions/wallet-pass/index.ts");
  const answer = (status: number, body: unknown) =>
    Object.assign(new Error("Edge Function returned a non-2xx status code"), {
      context: new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
    });

  it("is the function the app invokes", () => {
    expect(api).toContain('supabase.functions.invoke("wallet-pass", { body: {} })');
    expect(read("supabase/config.toml")).toMatch(/\[functions\.wallet-pass\]\s*verify_jwt = false/);
  });

  it("its 503 is not ready to the app", async () => {
    expect(server.NOT_READY).toEqual({ error: "wallet_not_ready" });
    expect(index).toContain("json(503, NOT_READY)");
    expect(index).not.toMatch(/json\(503, (?!NOT_READY\))/);
    expect(await walletAnswer(null, answer(503, server.NOT_READY))).toEqual({ kind: "not_ready" });
  });

  it("its 403 is no key to the app", async () => {
    const noKey = index.match(/const NO_KEY = \{ error: "([a-z_]+)" \} as const;/)?.[1];
    expect(noKey).toBe("no_key");
    expect(index).toContain("json(403, NO_KEY)");
    expect(index).not.toMatch(/json\(403, (?!NO_KEY\))/);
    expect(await walletAnswer(null, answer(403, { error: noKey }))).toEqual({ kind: "no_key" });
  });

  it("its card is what the app hands to Wallet", async () => {
    expect(index).toMatch(/json\(200, \{ pass: base64\(pkpass\), serial: key\.id \}\)/);
    expect(await walletAnswer({ pass: "UEsDBA==", serial: "k1" }, null)).toEqual({ kind: "ready", pass: "UEsDBA==", serial: "k1" });
  });
});

describe("the native parts the screens use", () => {
  it("the Wallet module's types", () => {
    const mod = tsCode("modules/vintage-wallet/index.ts");
    expect(mod).toMatch(/export interface VintageWalletModule \{/);
    expect(mod).toMatch(/isAvailable\(\): boolean;/);
    expect(mod).toMatch(/addPass\(pass: string\): Promise<boolean>;/);
    expect(mod).toMatch(/containsPass\(pass: string\): Promise<boolean>;/);
    expect(mod).toMatch(/export interface AddPassButtonNativeProps \{/);
  });

  it("Wallet's three calls, and Apple's button", () => {
    const wallet = tsCode("src/wallet/wallet.ts");
    expect(wallet).toMatch(/export function canAddToWallet\(\): boolean \{/);
    expect(wallet).toMatch(/export async function addToWallet\(pass: string\): Promise<boolean> \{/);
    expect(wallet).toMatch(/export async function isInWallet\(pass: string\): Promise<boolean> \{/);
    const button = tsCode("src/wallet/AddToWalletButton.tsx");
    expect(button).toMatch(/export interface AddToWalletButtonProps \{/);
    expect(button).toMatch(/export function AddToWalletButton\(/);
    expect(tsCode("app/key.tsx")).toContain('import { addToWallet, canAddToWallet, isInWallet } from "@/wallet/wallet";');
  });

  it("the card scanner, which hands on each card once", () => {
    const scanner = tsCode("src/components/keys/CardScanner.tsx");
    expect(scanner).toMatch(/export interface CardScannerProps \{/);
    expect(scanner).toMatch(/export function CardScanner\(/);
    expect(scanner).toMatch(/onCode: \(text: string\) => void;/);
    expect(scanner).toMatch(/active: boolean;/);
    expect(SCAN_REPEAT_MS).toBe(2500);
    expect(isRepeat({ text: "a", at: 0 }, "a", 1000)).toBe(true);
    expect(isRepeat({ text: "a", at: 0 }, "a", SCAN_REPEAT_MS)).toBe(false);
    expect(isRepeat(null, "a", 0)).toBe(false);
  });
});
