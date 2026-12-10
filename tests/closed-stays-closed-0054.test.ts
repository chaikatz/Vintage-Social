import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Release 1.3: a closed link stays closed, and five more corrections
 * found in review (0054). What the SQL does is proven on PostgreSQL by
 * npm run test:rls (supabase/tests/34_closed_stays_closed_0054.sql, two
 * sessions at one moment among its checks, and verify 21's rows 29 to
 * 32); these hold the files to their shape: the header, the way back put
 * together from the files before it, word for word, and the order the
 * ways back must be run in.
 */

const root = path.join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
/** The SQL without its comments. */
const sqlCode = (sql: string) => sql.replace(/--[^\n]*/g, "");
const flat = (s: string) => s.replace(/\s+/g, " ");

const MIGRATION = "supabase/migrations/0054_a_closed_link_stays_closed.sql";
const ROLLBACK = "supabase/tests/0054_rollback.sql";
const HARNESS = "supabase/tests/34_closed_stays_closed_0054.sql";

/** A function's whole create-or-replace statement, from a file, to its closing dollar quote. */
function statement(text: string, signature: string): string {
  const from = text.indexOf(`create or replace function ${signature}`);
  expect(from, signature).toBeGreaterThanOrEqual(0);
  const end = text.indexOf("\n$$;", from);
  return text.slice(from, end + "\n$$;".length);
}

/** What 0054 restates, and the file that made each as it was before. */
const RESTATED = [
  ["private.shared_link_open(p_owner uuid)", "supabase/migrations/0053_one_invitation_one_person.sql"],
  ["private.invitations_held(p_owner uuid)", "supabase/migrations/0053_one_invitation_one_person.sql"],
  ["private.take_up_invitation(p_code text)", "supabase/migrations/0053_one_invitation_one_person.sql"],
  ["public.join_with_invite(p_slug text)", "supabase/migrations/0053_one_invitation_one_person.sql"],
  ["public.my_invitations()", "supabase/migrations/0053_one_invitation_one_person.sql"],
  ["public.close_shared_link()", "supabase/migrations/0053_one_invitation_one_person.sql"],
  ["public.set_invite_slug(p_slug text)", "supabase/migrations/0013_invite_slug_message.sql"],
  ["public.rotate_invite_link()", "supabase/migrations/0012_invite_links.sql"],
  ["public.redeem_invite(p_code text)", "supabase/migrations/0051_a_no_holds_and_admins_delete.sql"],
  ["public.admin_delete_account(p_profile_id uuid, p_reason text)", "supabase/migrations/0051_a_no_holds_and_admins_delete.sql"],
  ["public.post_notice_claim(p_post uuid, p_followers uuid[])", "supabase/migrations/0052_one_notice_of_new_photographs_an_hour.sql"],
  ["public.post_notice_digest(p_limit integer)", "supabase/migrations/0052_one_notice_of_new_photographs_an_hour.sql"],
] as const;

describe("0054_a_closed_link_stays_closed.sql", () => {
  const text = () => read(MIGRATION);
  const header = () => flat(text().slice(0, text().indexOf("set local lock_timeout")).replace(/^--[ \t]?/gm, ""));

  it("opens with its name, says what, why, older builds, what is kept, security, order and its way back; lock_timeout first; no transaction", () => {
    expect(text().split("\n")[0]).toBe("-- VINTAGE · 0054 · a closed link stays closed");
    for (const words of ["What.", "Why.", "Older builds (1.1, 1.2).", "What is kept.", "Security.", "Order.", "Rollback."]) {
      expect(header(), words).toContain(words);
    }
    expect(sqlCode(text()).trim().startsWith("set local lock_timeout = '5s';")).toBe(true);
    expect(sqlCode(text())).not.toMatch(/^\s*(begin|commit)\s*;/im);
    expect(header()).toContain("Rollback. supabase/tests/0054_rollback.sql");
    expect(header()).toContain("undo in the reverse of the order applied (0054, then 0053, then 0052 and 0051)");
  });

  it("closes a link by marking it, never by deleting it, and a closed link lets no one in, first of all", () => {
    const body = sqlCode(text());
    expect(body).toContain("alter table public.invite_links add column if not exists closed_at timestamptz;");
    const close = statement(text(), "public.close_shared_link()");
    expect(close).toContain("update public.invite_links l set closed_at = coalesce(l.closed_at, now()) where l.owner_id = v_user;");
    expect(close).not.toMatch(/delete from public\.invite_links/);
    const open = statement(text(), "private.shared_link_open(p_owner uuid)");
    expect(open.indexOf("l.closed_at is not null")).toBeLessThan(open.indexOf("private.shared_link_kept(p_owner)"));
    for (const fn of ["public.set_invite_slug(p_slug text)", "public.rotate_invite_link()"]) {
      expect(statement(text(), fn), fn).toContain("raise exception 'Your old link is closed.';");
    }
  });

  it("keeps the App Review account's link: shown to nobody to close, refused a close", () => {
    const kept = statement(text(), "private.shared_link_kept(p_owner uuid)");
    expect(kept).toContain("a.key = 'shared_links_kept'");
    expect(kept).toContain("p.username = 'app_review' and not p.is_house");
    expect(statement(text(), "public.close_shared_link()")).toContain("raise exception 'This link is kept open.';");
    expect(statement(text(), "public.my_invitations()")).toContain("and not private.shared_link_kept(v_user) then");
  });

  it("holds the joiner's row in each way in, before anything is read", () => {
    expect(statement(text(), "private.take_up_invitation(p_code text)")).toContain(
      "select p.status into v_status from public.profiles p where p.id = v_user for update;",
    );
    for (const fn of ["public.join_with_invite(p_slug text)", "public.redeem_invite(p_code text)"]) {
      expect(statement(text(), fn), fn).toContain("select status into v_status from public.profiles where id = v_user for update;");
    }
  });

  it("counts the old codes in the one allowance, as create_invite does", () => {
    expect(statement(text(), "private.invitations_held(p_owner uuid)")).toContain(
      "(select count(*) from public.invites v\n           where v.created_by = p_owner and v.used_by is null and v.used_at is null)::integer",
    );
  });

  it("owes each photograph by name, counts only those, and keeps them out of the API", () => {
    const body = sqlCode(text());
    expect(body).toContain("create table if not exists private.post_notices_owed (");
    expect(body).toContain("alter table private.post_notices_owed enable row level security;");
    expect(body).toContain("revoke all on private.post_notices_owed from public, anon, authenticated;");
    expect(statement(text(), "public.post_notice_claim(p_post uuid, p_followers uuid[])")).toContain("insert into private.post_notices_owed (follower_id, post_id)");
    const digest = statement(text(), "public.post_notice_digest(p_limit integer)");
    expect(digest).toContain("join private.post_notices_owed o on o.follower_id = d.follower_id");
    expect(digest).not.toContain("p.created_at > d.told_through");
    expect(digest).toContain("delete from private.post_notices_owed o");
  });

  it("refuses to delete a member who is not suspended first", () => {
    expect(statement(text(), "public.admin_delete_account(p_profile_id uuid, p_reason text)")).toContain(
      "  if v_profile.status = 'approved' then\n    raise exception 'A member is suspended first, in Members.';\n  end if;",
    );
  });

  it("grants nothing new: every function keeps its grants, and the helper is nobody's", () => {
    const body = sqlCode(text());
    expect(body).not.toMatch(/to anon\b/);
    expect(body).toMatch(/revoke execute on function\s+private\.shared_link_kept\(uuid\),/);
    expect(body).not.toMatch(/grant [^;]*private\./);
  });
});

describe("its way back, supabase/tests/0054_rollback.sql", () => {
  const file = () => read(ROLLBACK);

  it("puts back each function word for word as the file before it made it, with its grants, and opens no transaction", () => {
    expect(sqlCode(file()).trim().startsWith("set local lock_timeout = '5s';")).toBe(true);
    expect(sqlCode(file())).not.toMatch(/^\s*(begin|commit)\s*;/im);
    for (const [signature, from] of RESTATED) {
      expect(statement(file(), signature), signature).toBe(statement(read(from), signature));
    }
    expect(sqlCode(file())).not.toMatch(/to [^;]*\banon\b/);
  });

  it("then drops what 0054 added, the links their members closed with it", () => {
    const body = sqlCode(file());
    const lastFunction = body.lastIndexOf("create or replace function");
    for (const line of [
      "drop function if exists private.shared_link_kept(uuid);",
      "alter table public.invite_links drop column if exists closed_at;",
      "drop table if exists private.post_notices_owed;",
    ]) {
      expect(body.indexOf(line), line).toBeGreaterThan(lastFunction);
    }
    expect(body).toContain("execute 'delete from public.invite_links where closed_at is not null';");
  });

  it("is run by the harness as written, twice, then 0054 again; and before 0053's in 31 and 33", () => {
    const test = read(HARNESS);
    expect(test.match(/\\ir 0054_rollback\.sql/g)).toHaveLength(2);
    expect(test.lastIndexOf("\\ir ../migrations/0054_a_closed_link_stays_closed.sql")).toBeGreaterThan(test.lastIndexOf("\\ir 0054_rollback.sql"));
    expect(test.trim().endsWith("rollback;")).toBe(true);
    for (const [other, before] of [
      ["supabase/tests/33_one_person_0053.sql", "\\ir 0053_rollback.sql"],
      ["supabase/tests/31_refused_and_deleted_0051.sql", "\\ir 0053_rollback.sql"],
    ] as const) {
      const t = read(other);
      expect(t.indexOf("\\ir 0054_rollback.sql"), other).toBeGreaterThan(0);
      expect(t.indexOf("\\ir 0054_rollback.sql"), other).toBeLessThan(t.lastIndexOf(before));
    }
  });
});

describe("the ways back, in the reverse of the order applied", () => {
  /** The first statement after lock_timeout, and the first that changes anything. */
  const guardOf = (rel: string) => {
    const body = sqlCode(read(rel));
    const guard = body.indexOf("do $order$");
    expect(guard, rel).toBeGreaterThan(body.indexOf("set local lock_timeout = '5s';"));
    for (const first of ["drop ", "create or replace", "select cron.unschedule"]) {
      const at = body.indexOf(first);
      if (at >= 0) expect(guard, `${rel}: ${first}`).toBeLessThan(at);
    }
    return body.slice(guard, body.indexOf("$order$;") + "$order$;".length);
  };

  it("0053's stops at once while 0054 is there", () => {
    const guard = guardOf("supabase/tests/0053_rollback.sql");
    expect(guard).toContain("to_regprocedure('private.shared_link_kept(uuid)') is not null");
    expect(guard).toContain("raise exception 'Undo 0054 first: supabase/tests/0054_rollback.sql.';");
  });

  it("0051's stops at once while 0053 is there", () => {
    const guard = guardOf("supabase/tests/0051_rollback.sql");
    expect(guard).toContain("if to_regclass('public.invitations') is not null then");
    expect(guard).toContain("raise exception 'Undo 0053 first: supabase/tests/0053_rollback.sql.';");
  });

  it("the harness checks each stops and changes nothing", () => {
    expect(read("supabase/tests/31_refused_and_deleted_0051.sql")).toContain(
      "while 0053 is there, its way back stops at once and changes nothing",
    );
    expect(read(HARNESS)).toContain("while 0054 is there, 0053''s way back stops at once and changes nothing");
  });

  it("the guide and the headers say the order", () => {
    const guide = flat(read("APP_STORE_LAUNCH.md"));
    expect(guide).toContain(
      "**The order:** undo in the reverse of the order applied: 0054 before 0053, 0053 before 0051 (0051's file puts back 0044's `redeem_invite_link` and 0039's `join_with_invite`, which would also undo 0053's), and 0052 before push version 6.",
    );
    expect(guide).toContain("**0054:** paste `supabase/tests/0054_rollback.sql` whole into the SQL Editor, before any other way back of 1.3's.");
    const said = (rel: string) => flat(read(rel).replace(/^--[ \t]?/gm, ""));
    expect(said("supabase/migrations/0051_a_no_holds_and_admins_delete.sql")).toContain("Undo in the reverse of the order applied: 0054 and 0053 before 0051");
    expect(said("supabase/migrations/0052_one_notice_of_new_photographs_an_hour.sql")).toContain("and after 0054's way back (supabase/tests/0054_rollback.sql)");
    expect(said("supabase/migrations/0053_one_invitation_one_person.sql")).toContain("after 0054's (supabase/tests/0054_rollback.sql)");
  });
});

describe("the Privacy Policy keeps what 0054 keeps", () => {
  it("says when a closed link was closed is kept, and which photographs a notice is to count", async () => {
    const { PRIVACY_POLICY } = await import("@/legal/documents");
    expect(PRIVACY_POLICY).toContain("If you close the link you shared before version 1.3, we keep when you closed it, so that it stays closed.");
    expect(PRIVACY_POLICY).toContain("with the new photographs it is to count until it is sent, and nothing else.");
    expect(read("public/privacy.html")).toContain("we keep when you closed it, so that it stays closed.");
    const legal = flat(read("APP_STORE_LAUNCH.md"));
    expect(legal).toContain('and out of its "Who invited you." paragraph "If you close the link you shared before version 1.3, we keep when you closed it, so that it stays closed. "');
  });
});

describe("the production steps", () => {
  it("apply 0054 at once after 0053, in item 7, and verify it in rows 29 to 32", () => {
    const guide = flat(read("APP_STORE_LAUNCH.md"));
    const item7 = guide.slice(guide.indexOf("7. **`0053_one_invitation_one_person.sql`**"), guide.indexOf("8. **`supabase/production/19_reviewer_posts.sql`.**"));
    expect(item7).toContain("Then, at once, **`0054_a_closed_link_stays_closed.sql`**, in the SQL Editor:");
    const verify = read("supabase/production/21_release_1_3_verify.sql");
    for (const n of [29, 30, 31, 32]) expect(verify).toMatch(new RegExp(`select ${n}, '0054: `));
  });

  it("script 23 counts only the links still open, with or without 0054's column", () => {
    expect(read("supabase/production/23_shared_links_until.sql")).toContain(
      "(select count(*) from public.invite_links l where to_jsonb(l) ->> 'closed_at' is null) as members_with_a_shared_link,",
    );
  });
});
