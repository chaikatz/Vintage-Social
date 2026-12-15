import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { USERNAME_WAIT_DAYS } from "@/utils/validation";
import { RESERVED_INVITE_WORDS, REVIEW_NAME, USERNAME_REFUSALS, bareName } from "@/utils/usernameChange";

/**
 * 0056 (a new username, the old one kept), read as a file: its header
 * says what, why, what older builds see, what is kept, who may call what,
 * the races, the order and the way back, as 0052-0055 do; it is applied
 * as the others are (lock_timeout first, no transaction of its own,
 * nothing for the service role or signed-out visitors, no grant of the
 * username column); its way back is the one its header lists; the policy
 * harness runs its test; and the app says what the server decides, in the
 * server's words. What the functions do is tested against PostgreSQL
 * (supabase/tests/36_usernames_0056.sql).
 */

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
/** A line of SQL without its comment: a -- outside quotes ('--' in a string, as translate's, is the string's). */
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

const MIGRATION = "supabase/migrations/0056_a_new_username_the_old_one_kept.sql";
const ROLLBACK = "supabase/tests/0056_rollback.sql";
const HARNESS = "supabase/tests/36_usernames_0056.sql";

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

describe("0056's header", () => {
  it("is the file's own, and says what, why, what older builds see, what is kept, security, races, order and the way back", () => {
    expect(text.split("\n")[0]).toBe("-- VINTAGE · 0056 · a new username, the old one kept");
    for (const section of ["What.", "Why.", "Older builds (1.1, 1.2, 1.3).", "What is kept.", "Security.", "Races.", "Order.", "lock_timeout, as in 0023.", "Rollback."]) {
      expect(headerWords, section).toContain(section);
    }
    // The owner's words, and the defaults chosen for them.
    expect(headerWords).toContain('"we need to allow users to change their usernames"');
    expect(headerWords).toContain("At most one change every 14 days");
    expect(headerWords).toContain("For 14 days after a change, the name left is the member's alone");
    // The approve paths, said to need nothing.
    expect(headerWords).toContain("an approval (decide_application) or an invitation taken up (0053, 0054) never changes a username");
    // The App Review account, and why.
    expect(headerWords).toContain("never the App Review account (its username, app_review, is what private.shared_link_kept and the owner's scripts 10, 13, 15, 17, 19, 20, 21 and 23 find it by)");
  });

  it("lists its way back exactly as the rollback file runs it", () => {
    const listed = header
      .split("\n")
      .map((l) => l.replace(/^--\s*/, ""))
      .filter((l) => /^drop (function|table) if exists /.test(l));
    const run = read(ROLLBACK)
      .split("\n")
      .filter((l) => /^drop (function|table) if exists /.test(l));
    expect(listed).toEqual([
      "drop function if exists public.username_now(text);",
      "drop function if exists public.my_username();",
      "drop function if exists public.change_username(text);",
      "drop function if exists private.username_refusal(text, uuid);",
      "drop function if exists private.username_held(text, uuid);",
      "drop function if exists private.username_wait();",
      "drop table if exists private.username_changes;",
    ]);
    expect(run).toEqual(listed);
  });
});

describe("0056 is applied as the others are", () => {
  it("lock_timeout first, no transaction of its own, nothing for the service role, nothing granted to signed-out visitors", () => {
    expect(body.trimStart().startsWith("set local lock_timeout = '5s';")).toBe(true);
    expect(body).not.toMatch(/^\s*(begin|commit|rollback)\s*;/im);
    expect(text).not.toMatch(/service_role/);
    expect(body).not.toMatch(/grant [^;]*\bto [^;]*\banon\b/i);
    // Idempotent: the table and its indexes if missing, every function replaced.
    expect(body).toMatch(/create table if not exists private\.username_changes/);
    expect(body.match(/create index if not exists/g)).toHaveLength(2);
    expect(body.match(/create function /g)).toBeNull();
  });

  it("history in private: row-level security on, no policies, nothing for anyone; held with the account and deleted with it", () => {
    expect(body).toMatch(/member_id\s+uuid not null references public\.profiles \(id\) on delete cascade,/);
    expect(body).toMatch(/alter table private\.username_changes enable row level security;/);
    expect(body).toMatch(/revoke all on private\.username_changes from public, anon, authenticated;/);
    expect(body).not.toMatch(/create policy/);
  });

  it("the three members' functions run as their owner with an empty search path, for members only", () => {
    for (const [name, args] of [["public.change_username", "text"], ["public.my_username", ""], ["public.username_now", "text"]] as const) {
      const statement = fn(body, name);
      expect(statement, name).toMatch(/\n\s*security definer\s*\n\s*set search_path = ''\s*\n/);
      expect(body, name).toContain(`revoke execute on function ${name}(${args}) from public, anon, authenticated;`);
      expect(body, name).toContain(`grant execute on function ${name}(${args}) to authenticated;`);
    }
    // The helpers: as their caller, an empty search path, nobody's to call.
    for (const [name, args] of [["private.username_wait", ""], ["private.username_held", "text, uuid"], ["private.username_refusal", "text, uuid"]] as const) {
      const statement = fn(body, name);
      expect(statement, name).not.toMatch(/security definer/);
      expect(statement, name).toMatch(/set search_path = ''/);
      expect(body, name).toContain(`revoke execute on function ${name}(${args}) from public, anon, authenticated;`);
    }
  });

  it("the change holds the member's own row, and turns two members' race for one name into the app's words", () => {
    const change = fn(body, "public.change_username");
    expect(change).toMatch(/from public\.profiles p where p\.id = v_me for update;/);
    expect(change).toMatch(/begin\s+update public\.profiles set username = v_name where id = v_me;\s+exception when unique_violation then\s+raise exception 'That username is taken\.';\s+end;/);
    // No lock of its own beyond the row.
    expect(body).not.toMatch(/advisory/);
  });

  it("no migration lets a member write a username themselves: 0039's column grant is as it was", () => {
    for (const file of readdirSync(path.join(root, "supabase/migrations")).filter((f) => f.endsWith(".sql"))) {
      for (const m of sqlCode(read(`supabase/migrations/${file}`)).matchAll(/grant\s+update\s*\(([^)]*)\)\s*on\s+public\.profiles/gi)) {
        expect(m[1], file).not.toMatch(/\busername\b/);
      }
      expect(sqlCode(read(`supabase/migrations/${file}`)), file).not.toMatch(/grant\s+(update|all)\s+on\s+(table\s+)?public\.profiles\s+to\s+[^;]*\b(authenticated|anon)\b/i);
    }
    expect(read("supabase/migrations/0039_writes_only_what_the_app_writes.sql")).toContain(
      "grant update (full_name, bio, avatar_url, city, is_private) on public.profiles to authenticated;",
    );
    expect(read("supabase/production/12_policies_read_once_verify.sql")).toContain(
      "'profiles: whole table false, file none, change avatar_url bio city full_name is_private, visitors none'",
    );
  });
});

describe("0056 restates two functions with one change each, and its way back puts them back", () => {
  const original = (file: string, name: string) => fn(read(file), name);

  it("username_available: 0002's, and a held name is taken, in one statement", () => {
    const was = original("supabase/migrations/0002_functions.sql", "public.username_available");
    const now = fn(body, "public.username_available");
    // The same signature, owner's rights and search path.
    expect(now.split("as $$")[0]).toBe(was.split("as $$")[0]);
    expect(flat(now)).toContain(
      "select not exists ( select 1 from public.profiles where username = lower(p_username) ) and not private.username_held(lower(p_username), auth.uid());",
    );
    // Its grants are kept by create or replace: none restated here.
    expect(body).not.toMatch(/on function public\.username_available/);
    expect(flat(fn(read(ROLLBACK), "public.username_available"))).toBe(flat(was));
  });

  it("handle_new_user: 0001's, but for the one condition, and no reserved list at sign-up", () => {
    const was = sqlCode(original("supabase/migrations/0001_schema.sql", "public.handle_new_user"));
    const now = sqlCode(fn(body, "public.handle_new_user"));
    const condition =
      "if exists (select 1 from public.profiles where username = v_username) or private.username_held(v_username, null) then";
    expect(now).toContain(condition);
    expect(flat(now.replace(condition, "if exists (select 1 from public.profiles where username = v_username) then"))).toBe(flat(was));
    expect(now).not.toMatch(/reserved/);
    expect(body).not.toMatch(/on function public\.handle_new_user/);
    expect(flat(sqlCode(fn(read(ROLLBACK), "public.handle_new_user")))).toBe(flat(was));
  });
});

describe("the app and the server say the same", () => {
  it("the wait: 14 days in both", () => {
    expect(USERNAME_WAIT_DAYS).toBe(14);
    expect(flat(fn(body, "private.username_wait"))).toContain("as $$ select interval '14 days' $$;");
  });

  it("the reserved words: the invitation links' list (0012) and the review account's, every dot and underscore taken out, wherever they stand", () => {
    const list = read("supabase/migrations/0012_invite_links.sql").match(/create or replace function public\.reserved_invite_slugs\(\)[\s\S]*?select array\[([\s\S]*?)\]/)![1];
    expect([...RESERVED_INVITE_WORDS]).toEqual([...list.matchAll(/'([^']+)'/g)].map((m) => m[1]));
    const refusal = flat(fn(body, "private.username_refusal"));
    expect(refusal).toContain(
      "when translate(p_name, '._', '') = 'appreview' or translate(p_name, '._', '') in (select translate(s.word, '-', '') from unnest(public.reserved_invite_slugs()) s(word)) then 'reserved'",
    );
    // Not one reading dots and underscores as hyphens, which let _admin and app_review_ through.
    expect(refusal).not.toMatch(/'--'/);
    expect(bareName(REVIEW_NAME)).toBe("appreview");
  });

  it("a house account's or an admin's name with a dot moved is taken; an admin's own is theirs", () => {
    expect(flat(fn(body, "private.username_refusal"))).toContain(
      "where (h.is_house or h.role = 'admin') and h.id is distinct from p_member and translate(h.username, '._', '') = translate(p_name, '._', '')) then 'taken'",
    );
  });

  it("a name held for the member is asked first, before the rule: sign-up may have given it a dot first or last", () => {
    const refusal = flat(fn(body, "private.username_refusal"));
    const own = refusal.indexOf("when exists (select 1 from private.username_changes c where c.member_id = p_member");
    expect(own).toBeGreaterThan(0);
    expect(own).toBeLessThan(refusal.indexOf("then 'format'"));
    expect(refusal.indexOf("select case")).toBeLessThan(own);
  });

  it("username_now: to an admin, whoever has the name now; to a member, only a name nobody has", () => {
    expect(flat(fn(body, "public.username_now"))).toContain(
      "and (a.admin or not exists (select 1 from public.profiles q where q.username = a.name))",
    );
  });

  it("every refusal the server writes is one the app knows, word for word", () => {
    const change = fn(body, "public.change_username");
    for (const [key, words] of Object.entries(USERNAME_REFUSALS)) {
      expect(change, key).toContain(`raise exception '${words.replace(/'/g, "''")}'`);
    }
    expect(change).toContain("message = 'You can change your username again on ' || to_char(v_next at time zone 'UTC', 'FMDD FMMonth') || '.',");
  });

  it("the rule: the sign-up check, and no dot first or last, as the app's own", () => {
    expect(fn(body, "private.username_refusal")).toContain(
      "when p_name is null or p_name !~ '^[a-z0-9_.]{3,24}$' or left(p_name, 1) = '.' or right(p_name, 1) = '.'",
    );
    expect(read("supabase/migrations/0001_schema.sql")).toContain("check (username ~ '^[a-z0-9_.]{3,24}$')");
  });
});

describe("the policy harness", () => {
  it("runs 0056's test after release 1.3's, and the test ends in its verdict and rolls back", () => {
    const runner = read("supabase/tests/run.mjs");
    expect(runner).toContain('for (const file of ["36_usernames_0056.sql"]) {');
    expect(runner.indexOf('"36_usernames_0056.sql"')).toBeGreaterThan(runner.indexOf('"34_closed_stays_closed_0054.sql"'));
    expect(runner.indexOf('"36_usernames_0056.sql"')).toBeLessThan(runner.indexOf("The staging runbook is SQL a person pastes by hand"));
    const harness = read(HARNESS);
    expect(harness).toMatch(/^begin;$/m);
    expect(harness.trimEnd().endsWith("rollback;")).toBe(true);
    expect(harness).toContain("raise notice '0056 username checks passed';");
    // Two sessions at once, by dblink, to the server's own socket and port.
    expect(harness).toContain("current_setting('unix_socket_directories')");
    expect(harness).toContain("current_setting('port')");
    // Applied over itself, its way back twice, and again.
    expect(harness.match(/\\ir \.\.\/migrations\/0056_a_new_username_the_old_one_kept\.sql/g)).toHaveLength(2);
    expect(harness.match(/\\ir 0056_rollback\.sql/g)).toHaveLength(2);
  });

  it("08 and 10 know 0056's functions: three for members' own use in public, three helpers in private", () => {
    expect(read("supabase/tests/08_policy_rewrite.sql")).toContain(
      "and p.oid::regprocedure::text not in ('change_username(text)', 'my_username()', 'username_now(text)')",
    );
    expect(read("supabase/tests/10_rollback_0023.sql")).toContain("take_up_invitation,username_held,username_refusal,username_wait'");
  });
});
