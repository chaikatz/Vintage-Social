import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 0057 (the first hundred keys), read as a file: its header says what,
 * why, what older builds see, what is kept, who may call what, the races,
 * the order and the way back, as 0050, 0051 and 0056 do; it is applied as
 * the others are (lock_timeout first, no transaction of its own); its four
 * tables are nobody's but through its functions, as circles and
 * circle_members (0050); each function runs as its owner with an empty
 * search path and is granted to exactly the role it is for; the door code
 * leaves the database only through the two functions that make the card;
 * nothing touches profiles or the member numbers; its way back is the one
 * its header lists; and the policy harness runs its test. What the
 * functions do is tested against PostgreSQL (supabase/tests/37_keys_0057.sql,
 * by npm run test:rls).
 */

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
/** A line of SQL without its comment: a -- outside quotes ('--' in a string is the string's). */
function uncommented(line: string): string {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "'") quoted = !quoted;
    else if (!quoted && line[i] === "-" && line[i + 1] === "-") return line.slice(0, i);
  }
  return line;
}
/** SQL without its comments. */
const sqlCode = (sql: string) => sql.split("\n").map(uncommented).join("\n");

const MIGRATION = "supabase/migrations/0057_the_first_hundred_keys.sql";
const ROLLBACK = "supabase/tests/0057_rollback.sql";
const HARNESS = "supabase/tests/37_keys_0057.sql";

const text = read(MIGRATION);
const header = text.slice(0, text.indexOf("set local lock_timeout"));
const headerWords = flat(header.replace(/^--[ \t]?/gm, ""));
const body = sqlCode(text.slice(header.length));

/** A function's whole statement in a file, from create to its closing $$;. */
function fn(sql: string, name: string): string {
  const at = sql.indexOf(`create or replace function ${name}(`);
  expect(at, name).toBeGreaterThanOrEqual(0);
  const open = sql.indexOf("$$", at);
  const close = sql.indexOf("$$;", open + 2);
  return sql.slice(at, close + 3);
}
/** Where a function's statement starts and ends in the body. */
function span(name: string): [number, number] {
  const statement = fn(body, name);
  const at = body.indexOf(statement);
  return [at, at + statement.length];
}

const TABLES = ["member_keys", "club_events", "event_entries", "wallet_registrations"] as const;

/** The nine for members and admins, and the five for the service role: name, argument types, volatility. */
const FOR_MEMBERS = [
  ["public.my_key", "", "stable"],
  ["public.report_my_key_lost", "", "volatile"],
  ["public.admin_list_keys", "", "stable"],
  ["public.admin_issue_key", "integer, uuid", "volatile"],
  ["public.admin_set_key_status", "integer, text", "volatile"],
  ["public.admin_create_event", "text, date", "volatile"],
  ["public.admin_list_events", "", "stable"],
  ["public.reception_admit", "uuid, text", "volatile"],
  ["public.reception_admit_member", "uuid, uuid", "volatile"],
] as const;
const FOR_THE_SERVICE_ROLE = [
  ["public.wallet_key_for_member", "uuid", "stable"],
  ["public.wallet_key_by_serial", "uuid", "stable"],
  ["public.wallet_register", "text, text, uuid", "volatile"],
  ["public.wallet_unregister", "text, uuid", "volatile"],
  ["public.wallet_updated_serials", "text, timestamptz", "stable"],
] as const;
const HELPERS = [
  ["private.new_door_code", "", "volatile"],
  ["private.key_record", "uuid", "stable"],
  ["private.admission", "uuid, text, uuid, uuid, timestamptz", "stable"],
  ["private.admit", "uuid, uuid, uuid, text", "volatile"],
] as const;
const ADMINS_ONLY = FOR_MEMBERS.filter(([name]) => /\.(admin|reception)_/.test(name));

/** The way back, in its order: the spec's list, which the header and the rollback file both hold. */
const WAY_BACK = [
  "drop function if exists public.wallet_updated_serials(text, timestamptz);",
  "drop function if exists public.wallet_unregister(text, uuid);",
  "drop function if exists public.wallet_register(text, text, uuid);",
  "drop function if exists public.wallet_key_by_serial(uuid);",
  "drop function if exists public.wallet_key_for_member(uuid);",
  "drop function if exists public.reception_admit_member(uuid, uuid);",
  "drop function if exists public.reception_admit(uuid, text);",
  "drop function if exists public.admin_list_events();",
  "drop function if exists public.admin_create_event(text, date);",
  "drop function if exists public.admin_set_key_status(integer, text);",
  "drop function if exists public.admin_issue_key(integer, uuid);",
  "drop function if exists public.admin_list_keys();",
  "drop function if exists public.report_my_key_lost();",
  "drop function if exists public.my_key();",
  "drop function if exists private.admit(uuid, uuid, uuid, text);",
  "drop function if exists private.admission(uuid, text, uuid, uuid, timestamptz);",
  "drop function if exists private.key_record(uuid);",
  "drop function if exists private.new_door_code();",
  "drop table if exists public.wallet_registrations;",
  "drop table if exists public.event_entries;",
  "drop table if exists public.club_events;",
  "drop table if exists public.member_keys;",
];

const ADMIN_CHECK = `  if not public.is_admin((select auth.uid())) then
    raise exception 'Admins only' using errcode = '42501';
  end if;`;

describe("0057's header", () => {
  it("is the file's own, and says what, why, what older builds see, what is kept, security, races, order and the way back", () => {
    expect(text.split("\n")[0]).toBe("-- VINTAGE · 0057 · the first hundred keys");
    for (const section of [
      "What.",
      "Why.",
      "Older builds (1.1 to 1.4, build 75).",
      "What is kept.",
      "Security.",
      "Races.",
      "Order.",
      "lock_timeout, as in 0023.",
      "Rollback.",
    ]) {
      expect(headerWords, section).toContain(section);
    }
    expect(headerWords).toContain("Four tables, nine functions for members and admins, five for the service role, and four helpers");
    // Reception, not the door: that is the sign-in gate's name.
    expect(headerWords).toContain('(Reception, not "the door": the app\'s sign-in gate has that name.)');
    // What goes with an account, and the release gate it waits on.
    expect(headerWords).toContain("its admissions and Wallet registrations go with it (on delete cascade)");
    expect(headerWords).toContain("a key's row keeps its Nº but loses its holder");
    expect(headerWords).toContain("The Privacy Policy does not say this yet, and must before this file runs on production");
    // Where it comes in the order, and what a build sees before it.
    expect(headerWords).toContain("After 0056 (0055 is not needed, before or after).");
    expect(headerWords).toContain("Then deploy the wallet function, then wallet-pass, both with --no-verify-jwt (KEYS.md).");
    expect(headerWords).toContain(
      "A build-76 binary before this file shows no key line, Keys and Reception say they need 0057, and the Wallet button never shows.",
    );
    expect(headerWords).toContain("app_settings is not used: no secret is stored in the database.");
  });

  it("lists its way back exactly as the rollback file runs it", () => {
    const listed = header
      .split("\n")
      .filter((l) => /^--   drop /.test(l))
      .map((l) => l.replace(/^--\s*/, ""));
    const run = read(ROLLBACK)
      .split("\n")
      .filter((l) => /^drop (function|table) if exists /.test(l));
    expect(listed).toEqual(WAY_BACK);
    expect(run).toEqual(WAY_BACK);
    // Every function and table 0057 makes is one its way back drops, and nothing else.
    const made = [...body.matchAll(/create or replace function ((?:public|private)\.\w+)\(([^)]*)\)/g)].map(
      (m) => `drop function if exists ${m[1]}(${m[2].split(",").map((a) => a.trim().split(/\s+/)[1]).filter(Boolean).join(", ")});`,
    );
    const tables = [...body.matchAll(/create table if not exists (public\.\w+)/g)].map((m) => `drop table if exists ${m[1]};`);
    expect([...made, ...tables].sort()).toEqual([...WAY_BACK].sort());
  });

  it("the rollback file: lock_timeout first, no transaction of its own, nothing but the drops", () => {
    const back = sqlCode(read(ROLLBACK));
    expect(read(ROLLBACK).split("\n")[0]).toBe("-- VINTAGE · undo 0057 (the first hundred keys), should it ever be wanted");
    expect(back.trimStart().startsWith("set local lock_timeout = '5s';")).toBe(true);
    expect(back).not.toMatch(/^\s*(begin|commit|rollback)\s*;/im);
    const statements = back
      .split(";")
      .map((s) => flat(s))
      .filter(Boolean);
    expect(statements).toEqual(["set local lock_timeout = '5s'", ...WAY_BACK.map((l) => l.slice(0, -1))]);
  });
});

describe("0057 is applied as the others are", () => {
  it("lock_timeout first, no transaction of its own, every function replaced, every table and index only if missing", () => {
    expect(body.trimStart().startsWith("set local lock_timeout = '5s';")).toBe(true);
    expect(body).not.toMatch(/^\s*(begin|commit|rollback)\s*;/im);
    expect(body).not.toMatch(/create function /);
    expect(body.match(/create or replace function /g)).toHaveLength(18);
    expect(body).not.toMatch(/create table (?!if not exists )/);
    expect(body).not.toMatch(/create (unique )?index (?!if not exists )/);
    expect(body.match(/create table if not exists /g)).toHaveLength(4);
    expect(body).toContain("create schema if not exists private;");
  });

  it("its four tables: row-level security on, nothing for members or signed-out visitors, no policies", () => {
    for (const table of TABLES) {
      expect(body, table).toContain(`create table if not exists public.${table} (`);
      expect(body, table).toContain(`alter table public.${table} enable row level security;`);
      expect(body, table).toContain(`revoke all on public.${table} from public, anon, authenticated;`);
    }
    expect(body).not.toMatch(/create policy/i);
    expect(body).not.toMatch(/grant [^;]* on (table )?public\.(member_keys|club_events|event_entries|wallet_registrations)\b/i);
  });

  it("each of the fourteen runs as its owner with an empty search path, and is granted to exactly the role it is for", () => {
    for (const [group, role] of [
      [FOR_MEMBERS, "authenticated"],
      [FOR_THE_SERVICE_ROLE, "service_role"],
    ] as const) {
      for (const [name, args, volatility] of group) {
        const statement = fn(body, name);
        expect(statement, name).toMatch(new RegExp(`\\n${volatility}\\nsecurity definer\\nset search_path = ''\\nas \\$\\$`));
        expect(body, name).toContain(`revoke execute on function ${name}(${args}) from public, anon, authenticated;`);
        expect(body, name).toContain(`grant execute on function ${name}(${args}) to ${role};`);
        // Granted once, to that role alone.
        const grants = [...body.matchAll(new RegExp(`grant execute on function ${name.replace(".", "\\.")}\\(`, "g"))];
        expect(grants, name).toHaveLength(1);
      }
    }
    // The service role is named only in its five grants, and nothing is granted to signed-out visitors or to everyone.
    const service = body.split("\n").filter((l) => /service_role/.test(l));
    expect(service).toEqual(FOR_THE_SERVICE_ROLE.map(([name, args]) => `grant execute on function ${name}(${args}) to service_role;`));
    expect(body).not.toMatch(/grant [^;]*\bto [^;]*\b(anon|public)\b/i);
  });

  it("the four helpers: in private, as their caller, an empty search path, nobody's to call", () => {
    for (const [name, args, volatility] of HELPERS) {
      const statement = fn(body, name);
      expect(statement, name).not.toMatch(/security definer/);
      expect(statement, name).toMatch(new RegExp(`\\n${volatility}\\nset search_path = ''\\nas \\$\\$`));
      expect(body, name).toContain(`revoke execute on function ${name}(${args}) from public, anon, authenticated;`);
      expect(body, name).not.toMatch(new RegExp(`grant [^;]* on function ${name.replace(".", "\\.")}\\(`));
    }
  });

  it("the seven for admins each start by refusing anyone but an admin, in the words the others use", () => {
    expect(ADMINS_ONLY).toHaveLength(7);
    for (const [name] of ADMINS_ONLY) {
      const statement = fn(body, name);
      expect(statement.slice(statement.indexOf("begin\n")), name).toMatch(
        new RegExp(`^begin\\n${ADMIN_CHECK.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n`),
      );
    }
    // And nothing else is an admin's.
    for (const [name] of [...FOR_THE_SERVICE_ROLE, ...HELPERS, ["public.my_key"], ["public.report_my_key_lost"]]) {
      expect(fn(body, name), name).not.toContain("is_admin");
    }
  });

  it("my_key and report_my_key_lost ask nothing, and are about the caller's own key alone", () => {
    const mine = fn(body, "public.my_key");
    expect(mine).toMatch(/^create or replace function public\.my_key\(\)/);
    expect(mine).toContain("where k.holder_id = auth.uid() and k.status = 'issued'");
    const lost = fn(body, "public.report_my_key_lost");
    expect(lost).toMatch(/^create or replace function public\.report_my_key_lost\(\)/);
    expect(lost).toContain("v_me  uuid := auth.uid();");
    expect(lost).toContain("where k.holder_id = v_me and k.status = 'issued'\n     for update;");
    expect(lost).toContain("where k.id = v_key;");
  });
});

describe("the door code", () => {
  it("is VK1 and two random UUIDs in upper-case hexadecimal, never the member number", () => {
    expect(flat(fn(body, "private.new_door_code"))).toContain(
      "select 'VK1' || upper(replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', ''))",
    );
    expect(body).toContain("door_code         text not null unique check (door_code ~ '^VK1[0-9A-F]{64}$'),");
    expect(fn(body, "private.new_door_code")).not.toMatch(/member_no|key_no|random\(\)/);
    // A new key's code is always a new one.
    expect(fn(body, "public.admin_issue_key")).toContain("values (p_key_no, p_member, 'issued', private.new_door_code(), now(), v_me, now(), v_me, now())");
  });

  it("leaves the database only through the two functions that make the card", () => {
    const allowed = [span("public.wallet_key_for_member"), span("public.wallet_key_by_serial")];
    const at = [...body.matchAll(/'door_code'/g)].map((m) => m.index!);
    expect(at).toHaveLength(2);
    for (const i of at) expect(allowed.some(([from, to]) => i > from && i < to), `'door_code' at ${i}`).toBe(true);
    // Nothing else hands over a whole row.
    expect(body).not.toMatch(/to_jsonb\(k\)|row_to_json|to_json\(k\)|jsonb_populate/);
  });

  it("is read at Reception trimmed and in capitals, so a card read in any case finds its key", () => {
    expect(fn(body, "public.reception_admit")).toContain("v_code   text := upper(btrim(coalesce(p_code, '')));");
    expect(fn(body, "public.reception_admit")).toContain("where k.door_code = v_code;");
  });
});

describe("what 0057 answers: the shapes the app and the edge functions read (src/types/keys.ts, wallet-pass/logic.ts)", () => {
  /** The JSON keys a function builds, as 'key', value pairs. */
  const keys = (name: string) => [...new Set([...fn(body, name).matchAll(/'([a-z_]+)', /g)].map((m) => m[1]))].sort();

  it("MyKey, KeyRecord (with its holder) and Admission (with its member)", () => {
    expect(keys("public.my_key")).toEqual(["id", "issued_at", "key_no"]);
    expect(keys("private.key_record")).toEqual(
      [
        // KeyRecord
        "id", "key_no", "status", "holder", "issued_at", "issued_by", "status_changed_at", "created_at", "has_chip",
        // KeyHolder
        "username", "full_name", "avatar_url", "member_no",
      ].sort(),
    );
    expect(keys("private.admission")).toEqual(
      ["outcome", "member", "key_no", "key_status", "key_status_at", "entered_at", "admitted", "id", "username", "full_name", "avatar_url"].sort(),
    );
    // The issuing admin by username; a chip as whether there is one.
    expect(fn(body, "private.key_record")).toContain("'issued_by', i.username,");
    expect(fn(body, "private.key_record")).toContain("'has_chip', k.chip_uid is not null)");
  });

  it("ClubEvent, from both the evening made and the list", () => {
    const event = ["admitted", "created_at", "held_on", "id", "name"];
    expect(keys("public.admin_create_event")).toEqual(event);
    expect(keys("public.admin_list_events")).toEqual(event);
    expect(fn(body, "public.admin_create_event")).toContain("'admitted', 0)");
    expect(flat(fn(body, "public.admin_list_events"))).toContain("order by c.held_on desc, c.created_at desc limit 100) e");
  });

  it("PassKey, from both wallet functions; and the device's changed cards", () => {
    const pass = ["door_code", "full_name", "id", "issued_at", "key_no", "live", "pass_updated_at", "username"];
    expect(keys("public.wallet_key_for_member")).toEqual(pass);
    expect(keys("public.wallet_key_by_serial")).toEqual(pass);
    expect(keys("public.wallet_updated_serials")).toEqual(["last_updated", "serials"]);
    // A member's card only while they are an approved member, never a house account's.
    expect(flat(fn(body, "public.wallet_key_for_member"))).toContain(
      "where k.holder_id = p_profile and k.status = 'issued' and p.status = 'approved' and not p.is_house",
    );
    // By serial, live or not; with no holder, no name.
    const bySerial = flat(fn(body, "public.wallet_key_by_serial"));
    expect(bySerial).toContain("'username', coalesce(p.username, ''),");
    expect(bySerial).toContain("'live', k.status = 'issued' and k.holder_id is not null and coalesce(p.status = 'approved' and not p.is_house, false),");
    expect(bySerial).toContain("left join public.profiles p on p.id = k.holder_id where k.id = p_serial");
    // The tag is the latest change among all the device's cards.
    expect(flat(fn(body, "public.wallet_updated_serials"))).toContain("and k.pass_updated_at > coalesce(p_since, '-infinity'::timestamptz)), '[]'::jsonb),");
  });

  it("registering answers created, exists or unknown, never an error for what Apple sends", () => {
    const register = fn(body, "public.wallet_register");
    expect(register).toContain("returning (xmax = 0) into v_new;");
    expect(register).toContain("return case when v_new then 'created' else 'exists' end;");
    expect(register.match(/return 'unknown';/g)).toHaveLength(2);
    expect(register).not.toMatch(/raise /);
    expect(flat(register)).toContain(
      "if p_device is null or char_length(p_device) not between 1 and 128 or p_push_token is null or char_length(p_push_token) not between 1 and 256 or p_serial is null then return 'unknown';",
    );
    expect(fn(body, "public.wallet_unregister")).toContain("return found;");
  });
});

describe("the refusals, in the admins' and members' words", () => {
  it("every sentence the app shows as written", () => {
    const sentences = [
      "raise exception 'Admins only' using errcode = '42501';",
      "raise exception 'A key’s number is from 1 to 100.';",
      "raise exception 'Only an approved member can hold a key.';",
      "raise exception '% is already issued.', 'Nº ' || lpad(p_key_no::text, 3, '0');",
      "raise exception 'They already hold %.', 'Nº ' || lpad(v_held::text, 3, '0');",
      "raise exception '% isn’t issued.', 'Nº ' || lpad(p_key_no::text, 3, '0');",
      "raise exception 'A key is marked lost or revoked.';",
      "raise exception 'You don’t hold a key.';",
      "raise exception 'An evening’s name is 1 to 60 characters.';",
      "raise exception 'Choose the evening’s date.';",
      "raise exception 'No such evening.';",
      "raise exception 'No such member.';",
    ];
    for (const s of sentences) expect(body, s).toContain(s);
    // Each raise is one of them: the curly apostrophe, never a straight one in the words.
    const raised = [...body.matchAll(/raise exception '((?:[^']|'')*)'/g)].map((m) => m[1]);
    for (const words of raised) expect(sentences.some((s) => s.includes(`'${words}'`)), words).toBe(true);
    // Never the words a door would use.
    expect(body).not.toMatch(/denied|rejected|invalid/i);
  });

  it("two admins at one moment: the partial unique indexes decide, and the loser is told in the admins' words", () => {
    const issue = flat(fn(body, "public.admin_issue_key"));
    expect(issue).toContain(
      "exception when unique_violation then select k.key_no into v_held from public.member_keys k where k.holder_id = p_member and k.status = 'issued'; if v_held is not null then raise exception 'They already hold %.', 'Nº ' || lpad(v_held::text, 3, '0'); end if; raise exception '% is already issued.', 'Nº ' || lpad(p_key_no::text, 3, '0'); end;",
    );
    // Only an approved member who is not a house account; no member number needed.
    expect(issue).toContain("where p.id = p_member and p.status = 'approved' and not p.is_house) then");
    // A key made and not handed over is the same row, held while it is handed over.
    expect(issue).toContain("where k.key_no = p_key_no and k.status = 'made' for update;");
    // A status change holds the live row.
    expect(flat(fn(body, "public.admin_set_key_status"))).toContain(
      "where k.key_no = p_key_no and k.status in ('made', 'issued') for update;",
    );
  });

  it("two hosts at one moment: one admission for each member and evening, the second told since when", () => {
    const admit = flat(fn(body, "private.admit"));
    expect(admit).toContain(
      "insert into public.event_entries (event_id, profile_id, key_id, method, admitted_by) values (p_event, p_member, p_key, p_method, auth.uid()) on conflict (event_id, profile_id) do nothing returning entered_at into v_at;",
    );
    expect(admit).toContain("return private.admission(p_event, 'admitted', p_member, p_key, v_at);");
    expect(admit).toContain("return private.admission(p_event, 'already_in', p_member, p_key, v_at);");
    expect(flat(fn(body, "public.reception_admit"))).toContain("return private.admit(p_event, v_holder, v_key, 'card');");
    expect(flat(fn(body, "public.reception_admit_member"))).toContain("return private.admit(p_event, p_member, v_key, 'by_hand');");
  });
});

describe("the tables", () => {
  it("hold their rules: a Nº from 1 to 100, the door code's pattern, the chip's, and one admission for each member and evening", () => {
    expect(body).toContain("key_no            integer not null check (key_no between 1 and 100),");
    expect(body).toContain("status            text not null default 'issued' check (status in ('made', 'issued', 'lost', 'revoked')),");
    expect(body).toContain("chip_uid          text unique check (chip_uid ~ '^[0-9A-F]{14}$'),");
    expect(body).toContain("chip_key_version  smallint check (chip_key_version between 1 and 255),");
    expect(body).toContain("last_counter      integer check (last_counter between 0 and 16777215),");
    expect(body).toContain(
      "create unique index if not exists member_keys_live_no_idx on public.member_keys (key_no) where status in ('made', 'issued');",
    );
    expect(body).toContain(
      "create unique index if not exists member_keys_live_holder_idx on public.member_keys (holder_id) where status = 'issued' and holder_id is not null;",
    );
    expect(body).toContain("method      text not null check (method in ('card', 'by_hand', 'key')),");
    expect(body).toContain("  unique (event_id, profile_id)\n);");
    expect(body).toContain("  primary key (device_library_id, key_id)\n);");
    expect(body).toContain("name       text not null check (char_length(name) between 1 and 60),");
  });

  it("go with an account as the header says: admissions and registrations with it, a key without its holder, an admin's id set null", () => {
    for (const line of body.split("\n").filter((l) => l.includes("references public.profiles (id)"))) {
      expect(line).toMatch(/references public\.profiles \(id\) on delete (set null|cascade),?$/);
    }
    const onDelete = (table: string, column: string) => {
      const block = body.slice(body.indexOf(`create table if not exists public.${table} (`), body.indexOf("\n);", body.indexOf(`create table if not exists public.${table} (`)));
      return block.match(new RegExp(`\\n\\s*${column}\\s+uuid[^\\n]*on delete (set null|cascade)`))?.[1] ?? null;
    };
    expect(onDelete("member_keys", "holder_id")).toBe("set null");
    expect(onDelete("member_keys", "issued_by")).toBe("set null");
    expect(onDelete("member_keys", "status_changed_by")).toBe("set null");
    expect(onDelete("club_events", "created_by")).toBe("set null");
    expect(onDelete("event_entries", "profile_id")).toBe("cascade");
    expect(onDelete("event_entries", "admitted_by")).toBe("set null");
    expect(onDelete("event_entries", "event_id")).toBe("cascade");
    expect(onDelete("event_entries", "key_id")).toBe("set null");
    expect(onDelete("wallet_registrations", "profile_id")).toBe("cascade");
    expect(onDelete("wallet_registrations", "key_id")).toBe("cascade");
    // No check ties an issued key to a holder: it would stop an account's deletion.
    expect(body).not.toMatch(/check \([^)]*holder_id is not null/);
  });

  it("every foreign key has an index that starts with it (verify script 12, row 12)", () => {
    for (const table of TABLES) {
      const start = body.indexOf(`create table if not exists public.${table} (`);
      const block = body.slice(start, body.indexOf("\n);", start));
      const keyed = [...block.matchAll(/\n\s*(\w+)\s+uuid[^\n]*\breferences\b/g)].map((m) => m[1]);
      expect(keyed.length, table).toBeGreaterThan(0);
      for (const column of keyed) {
        const indexed =
          new RegExp(`create (unique )?index if not exists \\w+ on public\\.${table} \\(${column}[,)]`).test(body) ||
          new RegExp(`\\n\\s*(unique|primary key) \\(${column}[,)]`).test(block);
        expect(indexed, `${table}.${column}`).toBe(true);
      }
    }
  });
});

describe("0057 leaves the member numbers and the profiles alone", () => {
  it("never draws a number, never changes a profile, its policies or grants, and stores no secret in app_settings", () => {
    expect(body).not.toMatch(
      /member_no_seq|nextval|setval|assign_member_no|alter table public\.profiles|update public\.profiles|on public\.profiles|app_settings/,
    );
    // A key's Nº is the one the admin gives, never the member's number read and written for them.
    expect(fn(body, "public.admin_issue_key")).not.toMatch(/member_no/);
  });
});

describe("the policy harness", () => {
  it("runs 0057's test after 0056's, before the staging runbook", () => {
    const runner = read("supabase/tests/run.mjs");
    expect(runner).toContain('for (const file of ["37_keys_0057.sql"]) {');
    expect(runner.indexOf('"37_keys_0057.sql"')).toBeGreaterThan(runner.indexOf('"36_usernames_0056.sql"'));
    expect(runner.indexOf('"37_keys_0057.sql"')).toBeLessThan(runner.indexOf("The staging runbook is SQL a person pastes by hand"));
  });

  it("the test begins a transaction and rolls it back, ends in its verdict, and checks the member numbers' sequence", () => {
    const harness = read(HARNESS);
    expect(harness).toMatch(/^begin;$/m);
    expect(harness.trimEnd().endsWith("rollback;")).toBe(true);
    expect(harness).toContain("raise notice '0057 keys checks passed';");
    expect(harness).toContain("create temp table k57_seq as select last_value, is_called from public.member_no_seq;");
    expect(harness).toContain("('member_no_seq is as it was before this file'");
    // Applied over itself, its way back twice, and again.
    expect(harness.match(/\\ir \.\.\/migrations\/0057_the_first_hundred_keys\.sql/g)).toHaveLength(2);
    expect(harness.match(/\\ir 0057_rollback\.sql/g)).toHaveLength(2);
    // As the service role, as the edge functions call.
    expect(harness).toContain("execute 'set local role service_role';");
    // An account deleted.
    expect(harness).toContain("delete from auth.users where id = :'ana';");
  });
});
