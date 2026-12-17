import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { KEY_NOTE as PUSH_NOTE } from "../supabase/functions/push/logic";
import { KEY_NOTE, keyNumberText } from "@/utils/keys";

/**
 * 0058 (every member a key), read as a file: its header says what, why,
 * what older builds see, what is kept, who may call what, the races, the
 * order and the way back, as 0057 does; it is applied as the others are
 * (lock_timeout first, no transaction of its own); a key's Nº is any whole
 * number from 1; the two admin functions are 0057's but for the number they
 * take and the Nº in their refusals; the club gives a member their key
 * (their own number as its Nº, and the owner's note) only when they are an
 * approved member with a number, not a house account, who never held a key,
 * and while no live key holds that Nº; the trigger gives it the moment a
 * member is let in, after the number is written; the members approved now
 * are given theirs as it runs, in member number order; nothing else
 * changes (no policy, no grant widened, no new public function, the member
 * numbers' sequence untouched); its way back is the one its header lists;
 * and 0057's harness applies it after each 0057, and undoes it first.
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

const MIGRATION = "supabase/migrations/0058_every_member_a_key.sql";
const ROLLBACK = "supabase/tests/0058_rollback.sql";
const MIGRATION_57 = "supabase/migrations/0057_the_first_hundred_keys.sql";
const HARNESS_57 = "supabase/tests/37_keys_0057.sql";
const HARNESS_58 = "supabase/tests/38_keys_0058.sql";

const text = read(MIGRATION);
const header = text.slice(0, text.indexOf("set local lock_timeout"));
const headerWords = flat(header.replace(/^--[ \t]?/gm, ""));
const body = sqlCode(text.slice(header.length));
const back = sqlCode(read(ROLLBACK));
const body57 = (() => {
  const t = read(MIGRATION_57);
  return sqlCode(t.slice(t.indexOf("set local lock_timeout")));
})();

/** A function's whole statement in a file, from create to its closing $$;. */
function fn(sql: string, name: string): string {
  const at = sql.indexOf(`create or replace function ${name}(`);
  expect(at, name).toBeGreaterThanOrEqual(0);
  const open = sql.indexOf("$$", at);
  const close = sql.indexOf("$$;", open + 2);
  return sql.slice(at, close + 3);
}

/** The Nº as the refusals write it: three digits at least, the whole number past 999. */
const wholeNo = (v: string) => `lpad(${v}::text, greatest(3, char_length(${v}::text)), '0')`;

/** 0058's one refusal more, in admin_issue_key, after "They already hold" (its comment aside): another member's number. */
const ANOTHER_MEMBERS =
  "  if exists (select 1 from public.profiles p where p.member_no = p_key_no and p.id <> p_member) then\n" +
  `    raise exception '% is another member’s number.', 'Nº ' || ${wholeNo("p_key_no")};\n` +
  "  end if;\n";

/**
 * 0057's admin function, as 0058 has it: the number it takes, the Nº in its
 * refusals, and (admin_issue_key) another member's number refused, under a
 * comment of two lines.
 */
function as0058(statement57: string): string {
  const held = `    raise exception 'They already hold %.', 'Nº ' || ${wholeNo("v_held")};\n  end if;\n`;
  return statement57
    .replace(
      "if p_key_no is null or p_key_no not between 1 and 100 then\n    raise exception 'A key’s number is from 1 to 100.';",
      "if p_key_no is null or p_key_no < 1 then\n    raise exception 'A key’s number is a whole number from 1.';",
    )
    .replaceAll("lpad(p_key_no::text, 3, '0')", wholeNo("p_key_no"))
    .replaceAll("lpad(v_held::text, 3, '0')", wholeNo("v_held"))
    .replace(held, `${held}  \n  \n${ANOTHER_MEMBERS}`);
}

const ADMIN = [
  ["public.admin_issue_key", "integer, uuid"],
  ["public.admin_set_key_status", "integer, text"],
] as const;
const PRIVATE = [
  ["private.give_member_key", "uuid"],
  ["private.member_gets_their_key", ""],
] as const;

/** The way back, in its order: the header lists these, and the rollback file runs them. */
const WAY_BACK = [
  "drop trigger if exists profiles_member_gets_their_key on public.profiles;",
  "drop function if exists private.member_gets_their_key();",
  "drop function if exists private.give_member_key(uuid);",
];

/** What the log says of a member given no key because a live key holds their number. */
const HELD_WARNING = "No key given to member %: a live key holds their number. Settle it in Admin → Keys.";

const TRIGGER = `create trigger profiles_member_gets_their_key
  after insert or update of status, member_no on public.profiles
  for each row
  when (new.status = 'approved' and new.member_no is not null and not new.is_house)
  execute function private.member_gets_their_key();`;

describe("0058's header", () => {
  it("is the file's own, and says what, why, what older builds see, what is kept, security, races, order and the way back", () => {
    expect(text.split("\n")[0]).toBe("-- VINTAGE · 0058 · every member a key");
    for (const section of [
      "What.",
      "Why.",
      "Older builds (1.1 to 1.4, builds 75 to 77).",
      "What is kept.",
      "Security.",
      "Races.",
      "Order.",
      "lock_timeout, as in 0023.",
      "Rollback.",
    ]) {
      expect(headerWords, section).toContain(section);
    }
    expect(headerWords).toContain("Every accepted member holds a key, given by the club itself: nobody issues keys by hand any more.");
    expect(headerWords).toContain("Its Nº is the member's own member number, any number from 1 (0057 numbered them 1 to 100).");
    expect(headerWords).toContain(`"You’ve received your Vintage Key."`);
    expect(headerWords).toContain("a member whose key was reported lost or revoked is the admins' to issue again, in Admin → Keys");
    expect(headerWords).toContain("The App Review account (approved, with no member number) is given none");
    // A key issued by hand never takes a member's number; one a member is given later is said, in the log and the app.
    expect(headerWords).toContain("admin_issue_key refuses one Nº more: another member's number");
    expect(headerWords).toContain("a warning in the database's log names the member's id");
    expect(headerWords).toContain("A Nº above every member's number is a later member's own: that member would be given none");
    // The order things go live in: the card's words for a Nº past 100 first, and 0058 before 0057's way back.
    expect(headerWords).toContain("After 0057. Deploy build 78's wallet-pass and wallet functions first");
    expect(headerWords).toContain("To undo 0057 after this file, undo this file first.");
    // No grant widened, no new public function, the numbers read and never written.
    expect(headerWords).toContain("No row-level security, policy or grant changes, and no function is added to public.");
    expect(headerWords).toContain("The member numbers, their sequence and assign_member_no are read, never written or called.");
    // An admission is never stopped by a key that cannot be given.
    expect(headerWords).toContain("A key that cannot be given for any other reason never stops a member being let in");
  });

  it("lists its way back exactly as the rollback file runs it, and the rollback stops above 100", () => {
    const listed = header
      .split("\n")
      .filter((l) => /^--   drop /.test(l))
      .map((l) => l.replace(/^--\s*/, ""));
    expect(listed).toEqual(WAY_BACK);
    const run = read(ROLLBACK)
      .split("\n")
      .filter((l) => /^drop (function|trigger) if exists /.test(l));
    expect(run).toEqual(WAY_BACK);
    // What 0058 makes is what its way back drops: its two functions in private, and its trigger.
    const made = [...body.matchAll(/create or replace function (private\.\w+)\(([^)]*)\)/g)].map(
      (m) => `drop function if exists ${m[1]}(${m[2].split(",").map((a) => a.trim().split(/\s+/)[1]).filter(Boolean).join(", ")});`,
    );
    const triggers = [...body.matchAll(/create trigger (\w+)\s+after [^;]* on (public\.\w+)/g)].map(
      (m) => `drop trigger if exists ${m[1]} on ${m[2]};`,
    );
    expect([...made, ...triggers].sort()).toEqual([...WAY_BACK].sort());
  });
});

describe("0058 is applied as the others are", () => {
  it("lock_timeout first, no transaction of its own, every function replaced, the trigger made again", () => {
    expect(body.trimStart().startsWith("set local lock_timeout = '5s';")).toBe(true);
    expect(body).not.toMatch(/^\s*(begin|commit|rollback)\s*;/im);
    expect(body).not.toMatch(/create function /);
    expect(body.match(/create or replace function /g)).toHaveLength(4);
    expect(body).toContain("drop trigger if exists profiles_member_gets_their_key on public.profiles;\ncreate trigger profiles_member_gets_their_key");
    expect(body.match(/create trigger /g)).toHaveLength(1);
    // Nothing else is made.
    expect(body).not.toMatch(/create (table|unique index|index|schema|sequence|policy|view|type|extension)\b/i);
  });

  it("changes no policy, widens no grant, and adds no function to public", () => {
    expect(body).not.toMatch(/\b(create|alter|drop) policy\b/i);
    expect(body).not.toMatch(/row level security/i);
    expect(body).not.toMatch(/\bon (table )?public\.\w+ (to|from)\b/i);
    expect(body).not.toMatch(/\bservice_role\b/);
    // The public functions it replaces are 0057's two admin functions, and nothing else.
    const publicMade = [...body.matchAll(/create or replace function (public\.\w+)\(/g)].map((m) => m[1]);
    expect(publicMade).toEqual(ADMIN.map(([name]) => name));
    for (const [name] of ADMIN) expect(body57, name).toContain(`create or replace function ${name}(`);
    // Its grants: exactly 0057's two, to members.
    const grants = body.match(/\bgrant\b[^;]*;/g);
    expect(grants).toEqual(ADMIN.map(([name, args]) => `grant execute on function ${name}(${args}) to authenticated;`));
    expect(body).not.toMatch(/grant [^;]*\bto [^;]*\b(anon|public)\b/i);
  });

  it("each of the four runs as its owner with an empty search path; the two in private are nobody's to call", () => {
    for (const [name, args] of [...ADMIN, ...PRIVATE]) {
      const statement = fn(body, name);
      expect(statement, name).toMatch(/\nsecurity definer\nset search_path = ''\nas \$\$/);
      expect(body, name).toContain(`revoke execute on function ${name}(${args}) from public, anon, authenticated;`);
    }
    for (const [name] of PRIVATE) {
      expect(body, name).not.toMatch(new RegExp(`grant [^;]* on function ${name.replace(".", "\\.")}\\(`));
    }
    expect(fn(body, "private.give_member_key")).toMatch(/\nreturns boolean\nlanguage plpgsql\nvolatile\nsecurity definer\n/);
    expect(fn(body, "private.member_gets_their_key")).toMatch(/\nreturns trigger\nlanguage plpgsql\nsecurity definer\n/);
  });

  it("never touches the member numbers' sequence, assign_member_no, or a profile", () => {
    expect(body).not.toMatch(/member_no_seq|nextval|setval|assign_member_no/);
    expect(body).not.toMatch(/(update|delete from|insert into) public\.profiles|alter table public\.profiles/);
    // The door code leaves through none of the four.
    expect(body).not.toMatch(/'door_code'|to_jsonb\(k\)|row_to_json/);
  });
});

describe("a key's Nº: any whole number from 1", () => {
  it("0057's check, by its name, replaced by one of the same name", () => {
    expect(body).toContain(
      "alter table public.member_keys drop constraint if exists member_keys_key_no_check;\n" +
        "alter table public.member_keys add constraint member_keys_key_no_check check (key_no >= 1);",
    );
    // The name PostgreSQL gives 0057's column check.
    expect(body57).toContain("key_no            integer not null check (key_no between 1 and 100),");
    expect(body57).toContain("create table if not exists public.member_keys (");
  });

  it("the two admin functions are 0057's, but for the number they take, the Nº in their refusals, and another member's number", () => {
    for (const [name, args] of ADMIN) {
      const was = fn(body57, name);
      const now = fn(body, name);
      expect(now, name).toBe(as0058(was));
      expect(now, name).not.toBe(was);
      // Granted as 0057 grants them, once.
      expect(body, name).toContain(`revoke execute on function ${name}(${args}) from public, anon, authenticated;\ngrant execute on function ${name}(${args}) to authenticated;`);
      expect(body.match(new RegExp(`grant execute on function ${name.replace(".", "\\.")}\\(`, "g")), name).toHaveLength(1);
    }
    // Nothing of 1 to 100 is left in them.
    expect(body).not.toMatch(/between 1 and 100|from 1 to 100|, 3, '0'\)/);
    // Still the note when an admin issues by name, in the owner's words.
    expect(fn(body, "public.admin_issue_key")).toContain(`values (p_member, 'moderation', '${KEY_NOTE}');`);
  });

  it("refuses an admin another member's number, even with no key under it: every member's key is their own number", () => {
    const issue = fn(body, "public.admin_issue_key");
    expect(issue).toContain(ANOTHER_MEMBERS);
    expect(fn(body57, "public.admin_issue_key")).not.toContain("is another member’s number");
    // After the member's own checks, before anything is written; admin_set_key_status is untouched by it.
    expect(issue.indexOf(ANOTHER_MEMBERS)).toBeGreaterThan(issue.indexOf("raise exception 'They already hold %.'"));
    expect(issue.indexOf(ANOTHER_MEMBERS)).toBeLessThan(issue.indexOf("insert into public.member_keys"));
    expect(fn(body, "public.admin_set_key_status")).not.toContain("member_no");
    // Its words, as the app and the demo say them.
    for (const n of [12, 1204]) expect(`${keyNumberText(n)} is another member’s number.`).toMatch(/^Nº (012|1204) is another member’s number\.$/);
  });

  it("the Nº in a refusal is written as the app and the Wallet card write it, whole past 999", () => {
    // lpad(s, greatest(3, length(s)), '0') is padStart(3, '0'): lpad alone would cut 1204 to 120.
    const sqlLike = (n: number) => "Nº " + "0".repeat(Math.max(0, Math.max(3, String(n).length) - String(n).length)) + String(n);
    for (const n of [1, 7, 14, 99, 100, 101, 999, 1000, 1204, 123456]) expect(sqlLike(n)).toBe(keyNumberText(n));
    expect(body.match(/'Nº ' \|\| lpad\((p_key_no|v_held)::text, greatest\(3, char_length\(\1::text\)\), '0'\)/g)).toHaveLength(6);
  });

  it("every refusal is one the app knows, in its words", () => {
    const sentences = [
      "raise exception 'Admins only' using errcode = '42501';",
      "raise exception 'A key’s number is a whole number from 1.';",
      "raise exception 'Only an approved member can hold a key.';",
      `raise exception '% is already issued.', 'Nº ' || ${wholeNo("p_key_no")};`,
      `raise exception 'They already hold %.', 'Nº ' || ${wholeNo("v_held")};`,
      `raise exception '% isn’t issued.', 'Nº ' || ${wholeNo("p_key_no")};`,
      `raise exception '% is another member’s number.', 'Nº ' || ${wholeNo("p_key_no")};`,
      "raise exception 'A key is marked lost or revoked.';",
    ];
    for (const s of sentences) expect(body, s).toContain(s);
    const raised = [...body.matchAll(/raise exception '((?:[^']|'')*)'/g)].map((m) => m[1]);
    for (const words of raised) expect(sentences.some((s) => s.includes(`'${words}'`)), words).toBe(true);
    expect(body).not.toMatch(/denied|rejected|invalid/i);
  });
});

describe("a member given their key", () => {
  const give = fn(body, "private.give_member_key");
  const flatGive = flat(give);

  it("only an approved member with a number who is not a house account; their own number as its Nº", () => {
    expect(flatGive).toContain(
      "select p.member_no into v_no from public.profiles p where p.id = p_member and p.status = 'approved' and not p.is_house and p.member_no is not null; if v_no is null then return false; end if;",
    );
  });

  it("never to a member who ever held a key (lost or revoked are the admins'), nor while a live key holds the Nº, which the log says", () => {
    // Any row of theirs, whatever its status.
    expect(flatGive).toContain("if exists (select 1 from public.member_keys k where k.holder_id = p_member) then return false; end if;");
    expect(flatGive).toContain(
      `if exists (select 1 from public.member_keys k where k.key_no = v_no and k.status in ('made', 'issued')) then raise warning '${HELD_WARNING}', p_member; return false; end if;`,
    );
  });

  it("names in its warning the member's id alone, never their name or number", () => {
    const warnings = [...give.matchAll(/raise warning '((?:[^']|'')*)',([^;]*);/g)];
    expect(warnings).toHaveLength(2);
    for (const [, words, args] of warnings) {
      expect(words).toBe(HELD_WARNING);
      expect(args.trim()).toBe("p_member");
    }
  });

  it("issued now by the club (no admin), with a new door code; the indexes decide a race, and the loser tells nobody", () => {
    expect(flatGive).toContain(
      "begin insert into public.member_keys (key_no, holder_id, status, door_code, issued_at, issued_by, status_changed_at, status_changed_by, pass_updated_at) values (v_no, p_member, 'issued', private.new_door_code(), now(), null, now(), null, now()); exception when unique_violation then " +
        `if not exists (select 1 from public.member_keys k where k.holder_id = p_member and k.status = 'issued') then raise warning '${HELD_WARNING}', p_member; end if; return false; end;`,
    );
    // The note only after the key is in, and true only then.
    const note = give.indexOf("insert into public.activity");
    expect(note).toBeGreaterThan(give.indexOf("exception when unique_violation then"));
    expect(give.indexOf("return true;")).toBeGreaterThan(note);
    expect(give.match(/return false;/g)).toHaveLength(4);
    expect(give.match(/return true;/g)).toHaveLength(1);
  });

  it("is told in the owner's words, the same in the app, the push function and 0057", () => {
    expect(PUSH_NOTE).toBe(KEY_NOTE);
    expect(give).toContain(`insert into public.activity (recipient_id, type, message)\n  values (p_member, 'moderation', '${KEY_NOTE}');`);
    expect(fn(body57, "public.admin_issue_key")).toContain(`values (p_member, 'moderation', '${KEY_NOTE}');`);
    // Exactly two notes in the file: the admins' and the club's.
    expect(body.match(new RegExp(`'${KEY_NOTE}'`, "g"))).toHaveLength(2);
  });
});

describe("a member let in is given their key", () => {
  const trigger = fn(body, "private.member_gets_their_key");

  it("after the write that makes them an approved member with a number, not a house account", () => {
    expect(body).toContain(TRIGGER);
    // After the status or the number: assign_member_no writes the number after the status, so the trigger sees it.
    expect(body).not.toMatch(/before (insert|update)[^;]*on public\.profiles/);
  });

  it("unless they were one already; and a key that cannot be given never stops the admission", () => {
    expect(flat(trigger)).toContain(
      "if tg_op = 'UPDATE' then if old.status = 'approved' and old.member_no is not null and not old.is_house then return null; end if; end if;",
    );
    expect(flat(trigger)).toContain(
      "begin perform private.give_member_key(new.id); exception when others then raise warning 'No key given to member %: % (%)', new.id, sqlerrm, sqlstate; end; return null;",
    );
    // The warning names the member's id, never their name or number.
    expect(trigger).not.toMatch(/new\.(username|full_name|member_no)\b[^;]*warning|warning[^;]*new\.(username|full_name|member_no)/);
  });

  it("the members approved now: each given theirs as it runs, in member number order, after the trigger is made", () => {
    const at = body.indexOf("do $give$");
    expect(at).toBeGreaterThan(body.indexOf(TRIGGER));
    const block = flat(body.slice(at, body.indexOf("$give$;", at + 9) + 7));
    expect(block).toContain(
      "for v_member in select p.id from public.profiles p where p.status = 'approved' and not p.is_house and p.member_no is not null order by p.member_no loop if private.give_member_key(v_member) then v_given := v_given + 1; end if; end loop;",
    );
    expect(block).toContain("raise notice '0058: % members given their key', v_given;");
    // It writes nothing itself: every key and note is give_member_key's.
    expect(block).not.toMatch(/insert into|update public|delete from/);
    // The order of the file: the check, the admin functions, the give, the trigger, then the members.
    const order = [
      "alter table public.member_keys drop constraint",
      "create or replace function public.admin_issue_key(",
      "create or replace function public.admin_set_key_status(",
      "create or replace function private.give_member_key(",
      "create or replace function private.member_gets_their_key(",
      "create trigger profiles_member_gets_their_key",
      "do $give$",
    ].map((s) => body.indexOf(s));
    expect(order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1]))).toBe(true);
  });
});

describe("0058's way back (supabase/tests/0058_rollback.sql)", () => {
  it("lock_timeout first, no transaction of its own; stops, changing nothing, while a key is numbered above 100", () => {
    expect(read(ROLLBACK).split("\n")[0]).toBe("-- VINTAGE · undo 0058 (every member a key), should it ever be wanted");
    expect(back.trimStart().startsWith("set local lock_timeout = '5s';")).toBe(true);
    expect(back).not.toMatch(/^\s*(begin|commit|rollback)\s*;/im);
    const check = back.indexOf("do $check$");
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(back.indexOf("drop "));
    expect(check).toBeLessThan(back.indexOf("create or replace function"));
    expect(check).toBeLessThan(back.indexOf("alter table"));
    const block = flat(back.slice(check, back.indexOf("$check$;", check + 10)));
    expect(block).toContain("select count(*)::integer into v_over from public.member_keys k where k.key_no > 100; if v_over > 0 then raise exception");
    expect(block).toContain("Nothing was changed.");
  });

  it("puts back 0057's two admin functions exactly, with their grants, and 0057's check by the same name", () => {
    for (const [name, args] of ADMIN) {
      expect(fn(back, name), name).toBe(fn(body57, name));
      expect(back, name).toContain(`revoke execute on function ${name}(${args}) from public, anon, authenticated;\ngrant execute on function ${name}(${args}) to authenticated;`);
    }
    expect(back).toContain(
      "alter table public.member_keys drop constraint if exists member_keys_key_no_check;\n" +
        "alter table public.member_keys add constraint member_keys_key_no_check check (key_no between 1 and 100);",
    );
    // Its statements, in order.
    const statements = back
      .replace(/do \$check\$[\s\S]*?\$check\$;/, "do $check$;")
      .replace(/create or replace function [\s\S]*?\$\$;/g, (f) => f.slice(0, f.indexOf("(")) + ";")
      .split(";")
      .map((s) => flat(s))
      .filter(Boolean);
    expect(statements).toEqual([
      "set local lock_timeout = '5s'",
      "do $check$",
      ...WAY_BACK.map((l) => l.slice(0, -1)),
      "create or replace function public.admin_issue_key",
      "revoke execute on function public.admin_issue_key(integer, uuid) from public, anon, authenticated",
      "grant execute on function public.admin_issue_key(integer, uuid) to authenticated",
      "create or replace function public.admin_set_key_status",
      "revoke execute on function public.admin_set_key_status(integer, text) from public, anon, authenticated",
      "grant execute on function public.admin_set_key_status(integer, text) to authenticated",
      "alter table public.member_keys drop constraint if exists member_keys_key_no_check",
      "alter table public.member_keys add constraint member_keys_key_no_check check (key_no between 1 and 100)",
    ]);
  });
});

describe("0057's harness, with 0058 after it", () => {
  const harness = read(HARNESS_57);

  it("applies 0058 after each 0057, and undoes 0058 before 0057's way back", () => {
    const apply57 = "\\ir ../migrations/0057_the_first_hundred_keys.sql\n\\ir ../migrations/0058_every_member_a_key.sql";
    expect(harness.split(apply57)).toHaveLength(3);
    expect(harness.match(/\\ir \.\.\/migrations\/0058_every_member_a_key\.sql/g)).toHaveLength(2);
    expect(harness).toContain("\\ir 0058_rollback.sql\n\\ir 0057_rollback.sql\n\\ir 0057_rollback.sql");
    expect(harness.match(/\\ir 0058_rollback\.sql/g)).toHaveLength(1);
  });

  it("sets aside the keys 0058 gave the members earlier files let in, inside its own transaction, before its story", () => {
    const aside = harness.indexOf("\ndelete from public.member_keys;\n");
    expect(harness.match(/^delete from public\.member_keys;$/gm)).toHaveLength(1);
    expect(aside).toBeGreaterThan(harness.indexOf("\\ir ../migrations/0058_every_member_a_key.sql"));
    expect(aside).toBeGreaterThan(harness.indexOf("('0057 over itself, then 0058:"));
    expect(aside).toBeLessThan(harness.indexOf("\\set admin"));
    expect(harness.indexOf("begin;")).toBeLessThan(aside);
    expect(harness.trimEnd().endsWith("rollback;")).toBe(true);
    // And at its end, the keys 0058 gives again are those members' own numbers, given by the club.
    expect(harness).toContain(
      "'18|' || (select count(*)::text from public.profiles where status = 'approved' and not is_house and member_no is not null) || '|0|0|0',",
    );
    expect(harness).toContain("(select coalesce(bool_and(k.status = 'issued' and k.issued_by is null and k.key_no = p.member_no), true)::text");
  });

  it("asks the number's refusals in 0058's words, and no longer refuses 101", () => {
    expect(harness).toContain("'ERROR:A key’s number is a whole number from 1.|ERROR:A key’s number is a whole number from 1.|ERROR:A key’s number is a whole number from 1.'");
    expect(harness).toContain("format('select public.admin_issue_key(-1, %L)::text', :'ben')");
    expect(harness).not.toContain("A key’s number is from 1 to 100.");
    expect(harness).not.toMatch(/admin_issue_key\(101,|values \(101,/);
  });
});

describe("0058's own harness (supabase/tests/38_keys_0058.sql)", () => {
  const harness = read(HARNESS_58);
  const code = sqlCode(harness);

  it("runs after 0057's, before the staging runbook, in one transaction that rolls back, ending in its verdict", () => {
    const runner = read("supabase/tests/run.mjs");
    expect(runner).toContain('for (const file of ["38_keys_0058.sql"]) {');
    expect(runner.indexOf('"38_keys_0058.sql"')).toBeGreaterThan(runner.indexOf('"37_keys_0057.sql"'));
    expect(runner.indexOf('"38_keys_0058.sql"')).toBeLessThan(runner.indexOf("The staging runbook is SQL a person pastes by hand"));
    expect(harness).toMatch(/^begin;$/m);
    expect(harness.trimEnd().endsWith("rollback;")).toBe(true);
    expect(harness).toContain("raise exception '% 0058 keys checks FAILED', v_failed;");
    expect(harness).toContain("raise notice '0058 keys checks passed';");
  });

  it("lets members in by every way in the app has, and loses, revokes, suspends and reinstates as the app does", () => {
    for (const call of [
      "public.decide_application(",
      "public.join_with_invite(",
      "public.redeem_invitation(",
      "public.report_my_key_lost()",
      "public.admin_set_key_status(",
      "public.admin_set_suspension(",
      "public.admin_issue_key(",
    ]) {
      expect(code, call).toContain(call);
    }
  });

  it("asks each thing the header promises", () => {
    for (const name of [
      "each holds one key, live, their own number as its Nº, given by the club, with one note",
      "the status written again, another column, the link again: still one key and one note each",
      "approved again, each with the key they had and no other, and no new note (the admins issue it again)",
      "no number, no key: the App Review account, and a house account (numbered never)",
      "the give fails: Fay is let in all the same, with her number and her welcome, and no key or note is left",
      "Col is let in, given that number, and no key: it is held; no note",
      "another member''s number is refused, theirs lost or with no key under it",
      "0058 again: Pre is given theirs, and Fay hers (she never held one); Ned, suspended, none; nobody else anything",
      "0058 a third time: no key and no note",
      "Ned reinstated, never having held one: given his own, with its note",
      "every key the club gave: issued, no admin''s, its holder''s own number; nobody holds two",
    ]) {
      expect(harness, name).toContain(`('${name}'`);
    }
  });

  it("makes the give fail by refusing the key's note alone (the welcome still goes), for that one admission", () => {
    const made = harness.indexOf("create trigger k58_refuse_key_note before insert on public.activity");
    const fay = harness.indexOf("('fay approved'");
    const dropped = harness.indexOf("drop trigger k58_refuse_key_note on public.activity;");
    expect(made).toBeGreaterThan(0);
    expect(fay).toBeGreaterThan(made);
    expect(dropped).toBeGreaterThan(fay);
    expect(harness).toContain(`if new.message = '${KEY_NOTE}' then`);
  });

  it("applies 0058 twice more, reads the next member number without drawing it, and never touches the sequence", () => {
    expect(harness.match(/\\ir \.\.\/migrations\/0058_every_member_a_key\.sql/g)).toHaveLength(2);
    expect(code).toContain("select (last_value + case when is_called then 1 else 0 end) as next_no from public.member_no_seq");
    expect(code).not.toMatch(/nextval|setval|assign_member_no|alter sequence/);
    // The trigger off for two admissions only, as before 0058, and on again before 0058 runs.
    const off = harness.indexOf("alter table public.profiles disable trigger profiles_member_gets_their_key;");
    const on = harness.indexOf("alter table public.profiles enable trigger profiles_member_gets_their_key;");
    expect(off).toBeGreaterThan(0);
    expect(on).toBeGreaterThan(off);
    expect(on).toBeLessThan(harness.indexOf("\\ir ../migrations/0058_every_member_a_key.sql"));
  });
});
