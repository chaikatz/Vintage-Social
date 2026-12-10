import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { code as screen } from "./helpers/screenSource";

/**
 * Release 1.3, unit F3: a no holds, and admins delete an account (0051).
 *
 * A rejected account takes up no invitation by any way in (the database
 * refuses it, so the waiting room no longer offers it), and an admin
 * deletes an account that is not an admin's or a house account's, asked
 * twice: suspended at once, then gone with its files within a few minutes
 * (push version 6's purge door, then finish_account_deletion). What the
 * SQL does is proven on PostgreSQL by npm run test:rls
 * (supabase/tests/31_refused_and_deleted_0051.sql, and verify 21's rows 17
 * to 21 in both of its databases); these hold the files to their shape,
 * and the app's parts to what they say and call.
 */

type Button = { text: string; style?: string; onPress?: () => unknown };
const h = vi.hoisted(() => ({
  demo: false,
  calls: [] as [string, unknown][],
  answer: { error: null } as { error: unknown },
  demoDeleted: [] as string[],
}));

vi.mock("@/lib/env", () => ({
  isDemoMode: () => h.demo,
  isSupabaseConfigured: () => true,
  requireEnv: () => ({ supabaseUrl: "https://proj.supabase.co/", supabaseAnonKey: "anon-key" }),
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: async (name: string, args: unknown) => {
      h.calls.push([name, args]);
      return h.answer;
    },
  },
}));
vi.mock("@/demo/store", () => ({ demoAdminDeleteAccount: (id: string) => void h.demoDeleted.push(id) }));
vi.mock("react-native", () => ({ Platform: { OS: "ios" }, Alert: { alert: () => undefined } }));

const { adminDeleteAccount, DELETE_NEEDS_0051 } = await import("@/api/moderation");
const { askDeleteAccount, canDeleteAccount, deletionStarted, DELETION_REASONS } = await import("@/utils/deleteAccountAsk");
const { errorMessage } = await import("@/utils/errorMessage");

const root = path.join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
/** The SQL without its comments. */
const sqlCode = (sql: string) => sql.replace(/--[^\n]*/g, "");
const flat = (s: string) => s.replace(/\s+/g, " ");

const MIGRATION = "supabase/migrations/0051_a_no_holds_and_admins_delete.sql";
const ROLLBACK = "supabase/tests/0051_rollback.sql";
const sql = () => read(MIGRATION);

const SUSPENDED = "  if v_status = 'suspended' then\n    raise exception 'This account is suspended';\n  end if;\n";
const REJECTED = "  if v_status = 'rejected' then\n    raise exception 'This account can’t take up an invitation.';\n  end if;\n";

/** A function's whole create-or-replace statement, from a file, to its closing dollar quote. */
function statement(text: string, signature: string): string {
  const from = text.indexOf(`create or replace function public.${signature}`);
  expect(from, signature).toBeGreaterThanOrEqual(0);
  const end = text.indexOf("\n$$;", from);
  return text.slice(from, end + "\n$$;".length);
}
const THREE = [
  ["redeem_invite_link(p_slug text)", "supabase/migrations/0044_invitations_make_a_pair.sql"],
  ["join_with_invite(p_slug text)", "supabase/migrations/0039_writes_only_what_the_app_writes.sql"],
  ["redeem_invite(p_code text)", "supabase/migrations/0039_writes_only_what_the_app_writes.sql"],
] as const;

beforeEach(() => {
  h.demo = false;
  h.calls.length = 0;
  h.answer = { error: null };
  h.demoDeleted.length = 0;
});

describe("asking an admin twice before an account is deleted", () => {
  const alerts: { title: string; message?: string; buttons?: Button[] }[] = [];
  const alert = (title: string, message?: string, buttons?: Button[]) => void alerts.push({ title, message, buttons });
  beforeEach(() => {
    alerts.length = 0;
  });

  it("first says what goes, for good, and asks why", () => {
    askDeleteAccount("rex.k", () => undefined, alert);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].title).toBe("Delete rex.k’s account?");
    expect(alerts[0].message).toBe(
      "Their photographs, messages and everything else of theirs are deleted, and it can’t be undone. Why are you deleting it?",
    );
    expect(alerts[0].buttons!.map((b) => [b.text, b.style ?? "default"])).toEqual([
      ["Under 18", "default"],
      ["Impersonation or spam", "default"],
      ["Something else", "default"],
      ["Cancel", "cancel"],
    ]);
  });

  it("each answer is one of the three reasons the database keeps", () => {
    expect(DELETION_REASONS.map((r) => r.reason)).toEqual(["under_18", "impersonation_or_spam", "other"]);
    const checked = sqlCode(sql()).match(/check \(reason in \(([^)]+)\)\)/)?.[1];
    expect(checked).toBe("'under_18', 'impersonation_or_spam', 'other'");
  });

  it("then asks again, for good, with the CyberTipline reminder, and deletes only on Delete for good", () => {
    for (const [i, { text, reason }] of DELETION_REASONS.entries()) {
      const chosen: string[] = [];
      alerts.length = 0;
      askDeleteAccount("rex.k", (r) => void chosen.push(r), alert);
      alerts[0].buttons![i].onPress!();
      expect(chosen, text).toEqual([]);
      expect(alerts).toHaveLength(2);
      expect(alerts[1].title).toBe("Delete rex.k for good?");
      expect(alerts[1].message).toBe("If they are in a report to the CyberTipline, save their details first (Safety operations, section 3).");
      expect(alerts[1].buttons!.map((b) => [b.text, b.style])).toEqual([
        ["Delete for good", "destructive"],
        ["Cancel", "cancel"],
      ]);
      alerts[1].buttons![1].onPress?.();
      expect(chosen, text).toEqual([]);
      alerts[1].buttons![0].onPress!();
      expect(chosen, text).toEqual([reason]);
    }
  });

  it("Cancel at the first question asks nothing more", () => {
    const chosen: string[] = [];
    askDeleteAccount("rex.k", (r) => void chosen.push(r), alert);
    alerts[0].buttons![3].onPress?.();
    expect(alerts).toHaveLength(1);
    expect(chosen).toEqual([]);
  });

  it("says, once asked for, that the account is suspended now and gone within minutes", () => {
    expect(deletionStarted("rex.k")).toEqual([
      "Being deleted",
      "rex.k is suspended now. Their account and everything of theirs are gone within a few minutes.",
    ]);
    for (const words of deletionStarted("rex.k")) expect(words).not.toMatch(/!/);
  });
});

describe("who Members offers Delete for", () => {
  const as = (status: string, role = "member", is_house = false) =>
    canDeleteAccount({ status, role, is_house } as Parameters<typeof canDeleteAccount>[0]);

  it("an account that is not approved: suspended, applied, waitlisted, rejected", () => {
    for (const status of ["suspended", "applied", "waitlisted", "rejected"]) expect(as(status), status).toBe(true);
  });

  it("never an approved member (suspended first), an admin's, or a house account's", () => {
    expect(as("approved")).toBe(false);
    expect(as("suspended", "admin")).toBe(false);
    expect(as("suspended", "member", true)).toBe(false);
  });
});

describe("adminDeleteAccount", () => {
  it("asks the database with the account and the reason", async () => {
    await adminDeleteAccount("p1", "under_18");
    expect(h.calls).toEqual([["admin_delete_account", { p_profile_id: "p1", p_reason: "under_18" }]]);
  });

  it("before 0051 (no such function), says it needs the migration", async () => {
    for (const code of ["PGRST202", "42883"]) {
      h.answer = { error: { code, message: "Could not find the function public.admin_delete_account" } };
      await expect(adminDeleteAccount("p1", "other")).rejects.toThrow(DELETE_NEEDS_0051);
    }
    expect(DELETE_NEEDS_0051).toBe("Deleting an account needs migration 0051.");
    expect(errorMessage(new Error(DELETE_NEEDS_0051), "Nothing was deleted. Try again in a moment.")).toBe(DELETE_NEEDS_0051);
  });

  it("passes the database's refusal on, which the admin reads as it is", async () => {
    const refusal = { code: "P0001", message: "An admin’s account isn’t deleted from here." };
    h.answer = { error: refusal };
    await expect(adminDeleteAccount("p1", "other")).rejects.toBe(refusal);
    expect(errorMessage(refusal, "Nothing was deleted. Try again in a moment.")).toBe("An admin’s account isn’t deleted from here.");
  });

  it("in the demo, deletes from the demo's own store and asks no database", async () => {
    h.demo = true;
    await adminDeleteAccount("demo-user-dex", "impersonation_or_spam");
    expect(h.demoDeleted).toEqual(["demo-user-dex"]);
    expect(h.calls).toEqual([]);
  });
});

describe("the demo's deletion", () => {
  it("takes the account and everything of its own, and refuses an admin's", async () => {
    const store = await vi.importActual<typeof import("@/demo/store")>("@/demo/store");
    const { DEMO_IDS } = await import("@/demo/fixtures");
    store.demoReset();
    expect(store.demoFetchMembers("").some((p) => p.id === DEMO_IDS.dex)).toBe(true);
    store.demoAdminDeleteAccount(DEMO_IDS.dex);
    expect(store.demoFetchMembers("").some((p) => p.id === DEMO_IDS.dex)).toBe(false);
    expect(store.demoFetchApplications("pending").some((a) => a.user_id === DEMO_IDS.dex)).toBe(false);
    expect(() => store.demoAdminDeleteAccount(DEMO_IDS.admin)).toThrow("An admin’s account isn’t deleted from here.");
    expect(() => store.demoAdminDeleteAccount("demo-user-nobody")).toThrow("No such account.");
    store.demoReset();
  });
});

describe("the admins' screens", () => {
  const members = () => screen("app/admin/members.tsx");
  const applications = () => screen("app/admin/applications.tsx");

  it("Members: Delete only where canDeleteAccount says, asked twice, after Warn and Suspend", () => {
    const src = members();
    expect(src).toMatch(
      /\{canDeleteAccount\(item\) \? \(\s*<Button title="Delete" variant="danger" small onPress=\{\(\) => askDeleteAccount\(item\.username, \(reason\) => remove\.mutate\(\{ member: item, reason \}\)\)\} \/>\s*\) : null\}/,
    );
    expect(src.indexOf('<Button title="Delete"')).toBeGreaterThan(src.indexOf('"Reinstate" : "Suspend"'));
    expect(src).toMatch(/mutationFn: \(\{ member, reason \}: \{ member: ProfileRow; reason: DeletionReason \}\) => adminDeleteAccount\(member\.id, reason\)/);
    expect(src).toMatch(/onSuccess: \(_done, \{ member \}\) => \{\s*refresh\(\);\s*showAlert\(\.\.\.deletionStarted\(member\.username\)\);\s*\}/);
    expect(src).toContain('onError: (err) => showAlert("Couldn’t delete the account", errorMessage(err, "Nothing was deleted. Try again in a moment.")),');
  });

  it("Applications: Delete account on every card not yet approved, asked twice, and the applications read again", () => {
    const src = applications();
    expect(src).toMatch(
      /\{tab !== "approved" \? \(\s*<Text\s+style=\{styles\.delete\}\s+accessibilityRole="button"\s+onPress=\{\(\) => askDeleteAccount\(item\.desired_username, \(reason\) => remove\.mutate\(\{ app: item, reason \}\)\)\}\s*>\s*Delete account\s*<\/Text>\s*\) : null\}/,
    );
    expect(src).toMatch(/mutationFn: \(\{ app, reason \}: \{ app: ApplicationRow; reason: DeletionReason \}\) => adminDeleteAccount\(app\.user_id, reason\)/);
    expect(src).toContain("onSuccess: (_done, { app }) => showAlert(...deletionStarted(app.desired_username)),");
    expect(src).toContain('onError: (err) => showAlert("Couldn’t delete the account", errorMessage(err, "Nothing was deleted. Try again in a moment.")),');
    expect(src).toContain('onSettled: () => queryClient.invalidateQueries({ queryKey: ["admin-apps"] }),');
    expect(src).toMatch(/delete: \{ fontSize: 13, color: colors\.danger,/);
  });

  it("Reject is only for an impersonation or spam; someone under 18 is deleted", () => {
    const src = applications();
    expect(src).toContain(
      '"A flat no is only for an impersonation or spam. Someone under 18 is deleted instead: Delete account. Anyone else can be waitlisted: their screen says their circle isn’t open yet."',
    );
    expect(src).not.toMatch(/only for someone under 18/);
    expect(read("app/admin/applications.tsx")).toContain("// A flat no is only for an impersonation or spam; someone under 18 is deleted instead");
    expect(read("app/(gate)/pending.tsx")).toContain("only for an impersonation or spam; someone under 18 is deleted");
    expect(read("app/(gate)/pending.tsx")).not.toMatch(/only for someone under 18/);
  });

  it("the waiting room no longer offers a rejected account an invitation, and says why", () => {
    const room = read("src/components/gate/waitingRoom.ts");
    expect(room).toContain("A rejected account\n * is refused by the database (0051), as a suspended one is, so the\n * waiting room does not offer it.");
    expect(room).not.toContain("The database lets a rejected applicant in by invitation too.");
    expect(room).toContain('return state === "applied" || state === "waitlisted" || state === "none";');
  });

  it("declares both functions, and the app calls only the admins' one", () => {
    const db = read("src/types/db.ts");
    expect(db).toContain("admin_delete_account: { Args: { p_profile_id: string; p_reason: string }; Returns: undefined };");
    expect(db).toContain("finish_account_deletion: { Args: { p_profile_id: string }; Returns: string };");
    // The service role's alone: no part of the app names it.
    for (const file of readdirSync(path.join(root, "src/api"))) expect(read(`src/api/${file}`), file).not.toContain("finish_account_deletion");
  });
});

describe("0051, as every migration is written", () => {
  it("opens with its name, says what, why, why two steps, what is kept, security, order and its way back; lock_timeout first; no transaction", () => {
    const text = sql();
    expect(text.split("\n")[0]).toBe("-- VINTAGE · 0051 · a no holds, and admins delete an account");
    for (const words of ["-- What.", "-- Why.", "-- Why two steps.", "-- What is kept.", "-- Older builds.", "-- Security.", "-- Order.", "-- Rollback."]) {
      expect(text, words).toContain(words);
    }
    expect(sqlCode(text).trim().startsWith("set local lock_timeout = '5s';")).toBe(true);
    expect(sqlCode(text)).not.toMatch(/^\s*(begin|commit)\s*;/im);
    expect(sqlCode(text)).not.toMatch(/grant [^;]* to [^;]*\banon\b/i);
    // The service role is named once, for the push function's own call.
    expect(sqlCode(text).match(/\bservice_role\b/g)).toHaveLength(1);
    expect(sqlCode(text)).toContain("grant execute on function public.finish_account_deletion(uuid) to service_role;");
    // delete_my_account is 0047's still (tests/release-1-2-sql.test.ts holds that).
    expect(sqlCode(text)).not.toMatch(/function public\.delete_my_account\(/);
  });

  it("restates the three ways in as their files made them, with the refusal right after the suspended check", () => {
    for (const [signature, file] of THREE) {
      const before = statement(read(file), signature);
      const after = statement(sql(), signature);
      expect(before.split(SUSPENDED), signature).toHaveLength(2);
      expect(after, signature).toBe(before.replace(SUSPENDED, SUSPENDED + REJECTED));
    }
    // Verify 12 row 60 reads join_with_invite's and redeem_invite's suspended check, word for word.
    const verify12 = read("supabase/production/12_policies_read_once_verify.sql");
    expect(verify12).toContain("p.prosrc ~ 'if v_status = ''suspended'' then\\s+[a-z]+ exception ''This account is suspended'''");
    // And keeps their grants: members only.
    expect(sqlCode(sql())).toContain(
      "revoke execute on function public.redeem_invite_link(text) from public, anon, authenticated;\ngrant execute on function public.redeem_invite_link(text) to authenticated;",
    );
    expect(sqlCode(sql())).toContain(
      "revoke execute on function public.join_with_invite(text), public.redeem_invite(text) from public, anon, authenticated;\ngrant execute on function public.join_with_invite(text), public.redeem_invite(text) to authenticated;",
    );
  });

  it("keeps a record with no foreign key on the account, nothing for members, and an index for each read", () => {
    const text = sqlCode(sql());
    expect(text).toContain("create table if not exists public.account_deletions (\n  profile_id uuid primary key,\n");
    expect(text).toContain("  admin_id   uuid references public.profiles (id) on delete set null,");
    expect(text).toContain("create index if not exists account_deletions_admin_idx on public.account_deletions (admin_id);");
    expect(text).toContain("create index if not exists account_deletions_pending_idx on public.account_deletions (asked_at) where done_at is null;");
    expect(text).toContain("alter table public.account_deletions enable row level security;");
    expect(text).toContain("revoke all on public.account_deletions from public, anon, authenticated;");
    expect(text).not.toMatch(/create policy/);
    // Nothing of what the account was: no name, username, email or anything it posted.
    const table = text.slice(text.indexOf("create table if not exists public.account_deletions"), text.indexOf(");", text.indexOf("create table if not exists public.account_deletions")));
    expect(table).not.toMatch(/name|email|caption|media/);
  });

  it("admin_delete_account: admins only, every refusal before anything is written, then suspended and the purge asked for", () => {
    const text = sqlCode(sql());
    const body = text.slice(text.indexOf("create or replace function public.admin_delete_account("), text.indexOf("revoke execute on function public.admin_delete_account"));
    expect(body).toMatch(/language plpgsql\s+volatile\s+security definer\s+set search_path = ''/);
    const order = [
      "raise exception 'Admins only' using errcode = '42501';",
      "raise exception 'Say why the account is deleted.';",
      "raise exception 'Your own account is deleted from Settings → Delete account.';",
      "raise exception 'No such account.';",
      "raise exception 'An admin’s account isn’t deleted from here.';",
      "raise exception 'A house account isn’t deleted from here.';",
      "on conflict (profile_id) do nothing;",
      "update public.profiles set status = 'suspended' where id = p_profile_id;",
      "perform public.push_event('purge', p_profile_id);",
    ];
    const at = order.map((words) => body.indexOf(words));
    for (const [i, n] of at.entries()) expect(n, order[i]).toBeGreaterThan(0);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // No note to the account, and nothing in moderation_actions, which goes with the account.
    expect(body).not.toMatch(/public\.activity|public\.moderation_actions/);
    expect(text).toContain("revoke execute on function public.admin_delete_account(uuid, text) from public, anon, authenticated;\ngrant execute on function public.admin_delete_account(uuid, text) to authenticated;");
  });

  it("finish_account_deletion: what delete_my_account does, for the account asked about, and only then", () => {
    const text = sqlCode(sql());
    const body = text.slice(text.indexOf("create or replace function public.finish_account_deletion("), text.indexOf("revoke execute on function public.finish_account_deletion"));
    expect(body).toMatch(/language plpgsql\s+volatile\s+security definer\s+set search_path = ''/);
    expect(body.indexOf("return 'not asked';")).toBeLessThan(body.indexOf("delete from auth.users"));
    expect(body.indexOf("return 'done already';")).toBeLessThan(body.indexOf("delete from auth.users"));
    expect(body.indexOf("raise exception 'An admin’s account isn’t deleted from here.';")).toBeLessThan(body.indexOf("delete from auth.users"));
    // 0047's releases and its storage backstop, word for word but for whose account.
    const mine = read("supabase/migrations/0047_removed_photographs_held_privately.sql");
    const own = mine.slice(mine.indexOf("create or replace function public.delete_my_account()"), mine.indexOf("revoke execute on function public.delete_my_account()"));
    const lines = sqlCode(own)
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^(update public\.|delete from public\.moderation_actions|and not exists|delete from storage\.objects|perform set_config|delete from auth\.users)/.test(l));
    expect(lines.length).toBe(11);
    for (const line of lines) expect(body, line).toContain(line.replace(/v_user/g, "p_profile_id"));
    expect(body).not.toMatch(/'held'/);
    expect(body.indexOf("delete from auth.users where id = p_profile_id;")).toBeLessThan(body.indexOf("set done_at = now()"));
    expect(text).toContain("revoke execute on function public.finish_account_deletion(uuid) from public, anon, authenticated;");
  });

  it("asks again every ten minutes for a deletion not done, and stops that job first in its way back", () => {
    expect(sqlCode(sql())).toContain(
      "select cron.schedule('vintage-deletion-retry', '*/10 * * * *', $$select public.push_event('purge', d.profile_id) from public.account_deletions d where d.done_at is null and d.asked_at < now() - interval '5 minutes' order by d.asked_at limit 20$$);",
    );
    const back = sql().slice(sql().indexOf("-- Rollback."), sql().indexOf("set local lock_timeout"));
    const lines = [
      "select cron.unschedule(jobid) from cron.job where jobname = 'vintage-deletion-retry';",
      "drop function if exists public.admin_delete_account(uuid, text);",
      "drop function if exists public.finish_account_deletion(uuid);",
      "drop table if exists public.account_deletions;",
    ];
    for (const line of lines) expect(back, line).toContain(`--   ${line}`);
    expect(back).toContain("--   select count(*) from public.account_deletions where done_at is null;");
    expect(back).toContain("supabase/tests/0051_rollback.sql");
    const file = read(ROLLBACK);
    let last = -1;
    for (const line of lines) {
      const at = file.indexOf(`\n${line}\n`);
      expect(at, line).toBeGreaterThan(last);
      last = at;
    }
  });
});

describe("its way back, supabase/tests/0051_rollback.sql", () => {
  it("puts the three ways in back exactly as 0044 and 0039 made them, with their grants, and opens no transaction", () => {
    const file = read(ROLLBACK);
    expect(sqlCode(file).trim().startsWith("set local lock_timeout = '5s';")).toBe(true);
    expect(sqlCode(file)).not.toMatch(/^\s*(begin|commit)\s*;/im);
    for (const [signature, from] of THREE) expect(statement(file, signature), signature).toBe(statement(read(from), signature));
    expect(sqlCode(file)).not.toContain("rejected");
    expect(sqlCode(file)).toContain("grant execute on function public.redeem_invite_link(text) to authenticated;");
    expect(sqlCode(file)).toContain("grant execute on function public.join_with_invite(text), public.redeem_invite(text) to authenticated;");
    expect(sqlCode(file)).not.toMatch(/to [^;]*\banon\b/);
  });
});

describe("the harness and the owner's check", () => {
  it("runs 31 after 30, which applies 0051, its way back twice, and 0051 again", () => {
    const runner = read("supabase/tests/run.mjs");
    expect(runner).toContain('"29_one_circle_0050.sql", "30_reviewer_posts_19.sql", "31_refused_and_deleted_0051.sql"');
    const test = read("supabase/tests/31_refused_and_deleted_0051.sql");
    expect(test.match(/\\ir \.\.\/migrations\/0051_a_no_holds_and_admins_delete\.sql/g)).toHaveLength(3);
    // Once while 0053 is there (it stops, changing nothing), then twice after 0054's and 0053's ways back.
    expect(test.match(/\\ir 0051_rollback\.sql/g)).toHaveLength(3);
    expect(test.trim().endsWith("rollback;")).toBe(true);
    expect(test).toContain("checks passed");
    for (const words of [
      "ERROR:This account can’t take up an invitation.",
      "ERROR:This account is suspended",
      "OK:joined",
      "ERROR:Admins only",
      "OK:not asked",
      "OK:deleted",
      "OK:done already",
      "vintage-deletion-retry|*/10 * * * *",
    ]) {
      expect(test, words).toContain(words);
    }
    // 18 applies 0051 after 0039 and 0041 again, as the files run in order.
    const writes = read("supabase/tests/18_writes_0039.sql");
    expect(writes.match(/\\ir \.\.\/migrations\/0041_member_number_shown_by_choice\.sql\n\\ir \.\.\/migrations\/0051_a_no_holds_and_admins_delete\.sql/g)).toHaveLength(2);
    // 04: the rejected fixture is refused, and an applicant made for it fills the allowance.
    const links = read("supabase/tests/04_invite_links.sql");
    expect(links).toContain("('a rejected applicant cannot join on a link with room left', 'This account can’t take up an invitation.', v_err),");
  });

  it("lets 08 know the definer function 0051 publishes on purpose, and only that one", () => {
    const rewrite = read("supabase/tests/08_policy_rewrite.sql");
    expect(rewrite).toContain("'admin_delete_account(uuid,text)'");
    expect(rewrite).not.toContain("'finish_account_deletion(uuid)'");
  });

  it("verify 21 reads 0051 in rows 17 to 21, and row 8 asks of its two functions too", () => {
    const text = read("supabase/production/21_release_1_3_verify.sql");
    const rows = new Map([...sqlCode(text).matchAll(/select (\d+)(?: as n)?, '((?:[^']|'')*)'/g)].map((m) => [Number(m[1]), m[2]] as const));
    expect(rows.get(17)).toBe("0051: the ways in refuse a rejected account as well as a suspended one");
    expect(rows.get(18)).toBe("0051: admin_delete_account runs as its owner with an empty search path, members only; finish_account_deletion is the service role''s alone");
    expect(rows.get(19)).toBe("0051: account_deletions: row-level security on, no policies, nothing for members or visitors");
    expect(rows.get(20)).toBe("0051: no account deletion has waited more than an hour (push version 6 finishes each)");
    expect(rows.get(21)).toBe("0051: the deletion retry job");
    expect(flat(sqlCode(text))).toContain("'admin_unmark_circle', 'admin_delete_account', 'finish_account_deletion',");
    expect(text).toContain("'vintage-deletion-retry|*/10 * * * *'");
    expect(text).toContain("where d.done_at is null and d.asked_at < now() - interval ''1 hour''");
  });
});

describe("the documents", () => {
  const between = (text: string, from: string, to: string) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from) + from.length));

  it("SAFETY_OPERATIONS: under 18 is deleted; never before a CyberTipline case's details are saved; a repeat infringer from Members", () => {
    const doc = read("SAFETY_OPERATIONS.md");
    const csam = flat(between(doc, "\n## 3. ", "\n## 4. "));
    const save = csam.indexOf("select a.id as account_id");
    const never = csam.indexOf("Never delete an account in a CyberTipline case until its details are saved (above)");
    expect(never).toBeGreaterThan(save);
    expect(never).toBeLessThan(csam.indexOf("Suspend the account"));
    expect(flat(between(doc, "\n## 4. ", "\n## 5. "))).toContain(
      "delete it from Admin → Members (1.3: Delete, reason Something else), or as `APP_STORE_LAUNCH.md` step 10 describes.",
    );
  });

  it("the Privacy Policy says what an admin's deletion keeps, and the website's copy says the same", async () => {
    const { PRIVACY_POLICY } = await import("@/legal/documents");
    const words =
      "If the admins delete an account (for example someone under 18, an impersonation, spam, or a member removed for breaking the Terms), it is suspended at once and then deleted with everything listed above. We keep a record that they did: when, why, the status it had, and its internal id and membership number, never its name, email or anything it posted.";
    const choices = between(PRIVACY_POLICY, "## Your choices", "## Children");
    expect(choices).toContain(words);
    expect(choices.indexOf(words)).toBeGreaterThan(choices.indexOf("Delete my account on that screen"));
    expect(read("public/privacy.html")).toContain("If the admins delete an account (for example someone under 18, an impersonation, spam, or a member removed for breaking the Terms)");
    // Under 18: suspended and deleted, as the Children section and the Terms already said.
    expect(PRIVACY_POLICY).toContain("If we learn that an account belongs to someone under 18, we suspend it and delete it.");
  });

  it("the launch guide: push version 6, then 0050, then 0051, before 19; Delete in the app at step 10; each way back", () => {
    const guide = read("APP_STORE_LAUNCH.md");
    const release = flat(between(guide, "#### Release 1.3", "### Step 5"));
    const order = [
      "**The website, with the 1.3 Privacy Policy and Terms.**",
      "**Push version 6.**",
      "**`0050_one_circle_at_a_time.sql`**",
      "**`0051_a_no_holds_and_admins_delete.sql`**",
      "**`supabase/production/19_reviewer_posts.sql`.**",
    ];
    const at = order.map((words) => release.indexOf(words));
    for (const [i, n] of at.entries()) expect(n, order[i]).toBeGreaterThanOrEqual(0);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(release).toContain("`git worktree add ../push-v5 7fd2fd0`");
    expect(release).toContain("paste `supabase/tests/0051_rollback.sql` whole into the SQL Editor");
    expect(release).toContain('take out the Privacy Policy\'s paragraph that starts "If the admins delete an account"');
    const step10 = flat(between(guide, "### Step 10", "\n---\n"));
    expect(step10).toContain(
      "from 1.3 an admin deletes an account in the app: Admin → Members → (the account) → Delete, or Delete account on an application; the account must not be an admin or a house account, and a member is suspended first.",
    );
    expect(step10.indexOf("from 1.3 an admin deletes an account in the app")).toBeLessThan(step10.indexOf("**whatever the account's status**"));
    // The item numbers the scripts' headers give.
    // (The email for new passwords, F2, is item 2: 0052 is item 6 and 0053 item 7, 19 is item 8, 21 item 10, 23 item 12, 22 item 13.)
    expect(read("supabase/production/19_reviewer_posts.sql")).toContain('"Release 1.3", item 8)');
    expect(read("supabase/production/21_release_1_3_verify.sql")).toContain('-- 1.3", item 10).');
    expect(read("supabase/production/22_close_founding.sql")).toContain('"Release 1.3" (item 13)');
  });

  it("the production README names 0051, push version 6 and 21's rows (thirty-two from 0054)", () => {
    const readme = flat(read("supabase/production/README.md"));
    const section = readme.slice(readme.indexOf("## Release 1.3 (migrations 0050-0054)"));
    expect(section).toContain("Push function version 6 is deployed before 0051");
    expect(section).toContain("its way back is `supabase/tests/0051_rollback.sql`, once no deletion is waiting.");
    expect(section).toContain("one table of 32 rows. Every `ok` must read true. Row 14 reads 50. Row 20 counts the deletions");
  });
});
