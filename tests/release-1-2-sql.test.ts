import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Release 1.2's server half, as files: migrations 0044-0049, the scripts
 * the owner runs (15, 16, 17, 18, and 12 and 10 as they change), and the
 * harness that runs them. What each does to the database is proven on
 * PostgreSQL by npm run test:rls (supabase/tests/23_invitations_0044.sql
 * to 28_presence_growth_0049.sql, and script 17 in both of its
 * databases); these hold the files to the shape every migration keeps.
 */

const root = path.join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
/** The SQL without its comments. */
const code = (sql: string) => sql.replace(/--[^\n]*/g, "");

const FILES = {
  "0044": "supabase/migrations/0044_invitations_make_a_pair.sql",
  "0045": "supabase/migrations/0045_house_accounts_for_their_followers.sql",
  "0046": "supabase/migrations/0046_removal_requests_reach_the_admins.sql",
  "0047": "supabase/migrations/0047_removed_photographs_held_privately.sql",
  "0048": "supabase/migrations/0048_age_confirmed.sql",
  "0049": "supabase/migrations/0049_presence_and_growth.sql",
} as const;
type N = keyof typeof FILES;
const sql = (n: N) => read(FILES[n]);

/** The tables each file makes. */
const TABLES: Record<N, string[]> = {
  "0044": [],
  "0045": ["private.house_viewers"],
  "0046": ["public.removal_requests", "public.removal_request_throttle"],
  "0047": ["public.held_files"],
  "0048": ["public.age_attestations"],
  "0049": ["public.member_days"],
};

/** The functions each file makes, and who may run them. */
const FUNCTIONS: Record<N, Record<string, string[]>> = {
  "0044": { "public.redeem_invite_link": ["authenticated"] },
  "0045": { "private.house_hidden_from_me": ["authenticated"], "private.house_hidden": ["authenticated"] },
  "0046": {
    "private.report_takes_the_clock": [],
    "public.file_removal_request": ["anon", "authenticated"],
    "public.remind_removal_requests": [],
    "public.purge_old_removal_records": [],
  },
  "0047": { "private.hold_removed_post": [], "public.delete_my_account": ["authenticated"] },
  "0048": { "public.attest_adult": ["authenticated"] },
  "0049": { "public.note_presence": ["authenticated"], "public.admin_growth": ["authenticated"] },
};

const NINE: [string, string][] = [
  ["posts", "posts: house accounts to their followers"],
  ["comments", "comments: house accounts to their followers"],
  ["follows", "follows: house accounts to their followers"],
  ["follows", "follows: no house account you cannot see"],
  ["era_edits", "era_edits: house accounts to their followers"],
  ["post_tags", "post_tags: house accounts to their followers"],
  ["profiles", "profiles: house accounts to their followers"],
  ["removal_requests", "removal_requests: admins read"],
  ["reports", "reports: removals only from the form"],
];

/** Each grant statement's functions (by name) and roles. */
function grants(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const m of code(text).matchAll(/grant execute on function ([^;]+?) to ([^;]+);/g)) {
    const roles = m[2].split(",").map((r) => r.trim()).sort();
    for (const f of m[1].matchAll(/([a-z_]+\.[a-z_]+)\(/g)) out.set(f[1], [...(out.get(f[1]) ?? []), ...roles].sort());
  }
  return out;
}

describe("0044-0049, each as every migration is written", () => {
  for (const n of Object.keys(FILES) as N[]) {
    it(`${n}: says what and why, how to roll it back, takes its locks briefly, opens no transaction, never names the service role`, () => {
      const text = sql(n);
      expect(text.split("\n")[0]).toMatch(new RegExp(`^-- VINTAGE · ${n} · `));
      expect(text).toMatch(/^-- Rollback/m);
      expect(code(text).split(";").map((s) => s.trim()).find(Boolean)).toBe("set local lock_timeout = '5s'");
      expect(code(text)).not.toMatch(/^\s*(begin|commit)\s*;/im);
      expect(text).not.toMatch(/service_role/);
    });

    it(`${n}: every table it makes has row-level security on and is taken from every role first`, () => {
      const made = [...code(sql(n)).matchAll(/create table if not exists ([a-z_]+\.[a-z_]+)/g)].map((m) => m[1]);
      expect(made.sort()).toEqual([...TABLES[n]].sort());
      for (const t of made) {
        expect(code(sql(n)), t).toContain(`alter table ${t} enable row level security;`);
        expect(code(sql(n)), t).toContain(`revoke all on ${t} from public, anon, authenticated;`);
      }
    });

    it(`${n}: every function runs as its owner with its search_path set, is taken from every role, and is granted only as listed`, () => {
      const text = code(sql(n));
      const made = [...text.matchAll(/create or replace function ([a-z_]+\.[a-z_]+)\(/g)].map((m) => m[1]);
      expect(made.sort()).toEqual(Object.keys(FUNCTIONS[n]).sort());
      for (const f of made) {
        const head = text.slice(text.indexOf(`create or replace function ${f}(`), text.indexOf("$$", text.indexOf(`create or replace function ${f}(`)));
        expect(head, f).toMatch(/security definer/);
        // 0044 keeps 0016's search_path; every new function has an empty one.
        expect(head, f).toMatch(n === "0044" ? /set search_path = public/ : /set search_path = ''/);
        expect(text, f).toMatch(new RegExp(`revoke execute on function [^;]*${f.replace(".", "\\.")}\\([^;]*from public, anon, authenticated;`));
        expect(grants(text).get(f) ?? [], f).toEqual(FUNCTIONS[n][f]);
      }
    });
  }

  it("grants a signed-out visitor nothing but file_removal_request", () => {
    for (const n of Object.keys(FILES) as N[]) {
      for (const m of code(sql(n)).matchAll(/grant [^;]*;/g)) {
        if (/\banon\b/.test(m[0])) expect(m[0], n).toMatch(/^grant execute on function public\.file_removal_request\(/);
      }
    }
  });

  it("0044 redefines no invitation function but redeem_invite_link, and neither notify_follow nor claim_push_token", () => {
    const text = code(sql("0044"));
    for (const name of ["join_with_invite", "redeem_invite", "create_invite", "notify_follow", "claim_push_token"]) {
      expect(text, name).not.toMatch(new RegExp(`function public\\.${name}\\(`));
    }
    expect(text).toMatch(/create or replace function public\.redeem_invite_link\(p_slug text\)\nreturns text\nlanguage plpgsql volatile security definer set search_path = public/);
    // The pair's follows, through 0038's trigger, and the notes the push function routes.
    expect(text).toContain("insert into public.follows (follower_id, followee_id) values (v_user, v_owner) on conflict (follower_id, followee_id) do nothing;");
    expect(text).toContain("insert into public.follows (follower_id, followee_id) values (v_owner, v_user) on conflict (follower_id, followee_id) do nothing;");
    expect(text).toContain("' joined VINTAGE on your invitation and asked to follow you.'");
    expect(text).toContain("'Someone joined VINTAGE on your invitation.'");
  });

  it("0045's and 0046's policies: restrictive with no role named, the caller read once, no apostrophe in a name", () => {
    for (const [table, name] of NINE) {
      expect(name).not.toMatch(/'/);
      const file = table === "removal_requests" || table === "reports" ? sql("0046") : sql("0045");
      expect(file, name).toContain(`drop policy if exists "${name}" on public.${table};`);
      const create = code(file).slice(code(file).indexOf(`create policy "${name}" on public.${table}`));
      const statement = create.slice(0, create.indexOf(";"));
      expect(statement, name).not.toMatch(/\bto\s+(anon|authenticated|public)\b/);
      if (name !== "removal_requests: admins read") expect(statement, name).toMatch(/as restrictive/);
      expect(statement.replace(/\(select auth\.uid\(\)\)/g, ""), name).not.toMatch(/auth\.uid\(\)/);
      // The hidden house accounts, read once a statement (an InitPlan), never row by row.
      expect(statement.replace(/\(select private\.house_hidden_from_me\(\)\)/g, ""), name).not.toMatch(/house_hidden_from_me/);
      if (file === sql("0045") && table !== "profiles") expect(statement, name).toContain("(select private.house_hidden_from_me())");
    }
    expect(code(sql("0046"))).toContain(
      'create policy "removal_requests: admins read" on public.removal_requests\n  for select using ((select public.is_admin((select auth.uid()))));',
    );
  });

  it("0046: the website's form, with the signature the website calls", () => {
    expect(code(sql("0046"))).toContain(
      "create or replace function public.file_removal_request(p_key text, p_client text, p_kind text, p_email text, p_name text, p_acting_for text, p_relationship text, p_locations text, p_description text, p_work text, p_good_faith boolean, p_accurate boolean, p_signature text, p_statement_version text, p_suspect boolean)\n  returns table(reference text, remove_by timestamptz, outcome text)",
    );
    const text = code(sql("0046"));
    expect(text).toContain("raise exception 'Not the website' using errcode = '42501';");
    for (const field of ["kind", "email", "name", "acting_for", "relationship", "locations", "description", "good_faith", "work", "accurate", "signature", "statement_version"]) {
      expect(text, field).toContain(`raise exception 'invalid:${field}' using errcode = '22023';`);
    }
    expect(text).toContain("perform pg_advisory_xact_lock(hashtext('vintage.removal_request'));");
    expect(text).toContain("v_client := case when p_client ~ '^[a-f0-9]{64}$' then p_client else '' end;");
    expect(text).toContain("select cron.schedule('vintage-removal-reminders', '7 * * * *', $$select public.remind_removal_requests()$$);");
    expect(text).toContain("select cron.schedule('vintage-removal-purge', '23 4 * * *', $$select public.purge_old_removal_records()$$);");
    // The reasons the queue and the clock share with the app's report reasons.
    expect(text).toContain("case v_kind when 'intimate' then 'Intimate image shared without consent'");
    expect(text).toContain("if new.remove_by is null and new.reason = 'Intimate image shared without consent' then new.remove_by := now() + interval '48 hours'; end if; return new;");
    // Both rollbacks, and which needs the owner's approval.
    expect(sql("0046")).toMatch(/^-- Rollback, functional \(keeps every record; the owner may run it\):$/m);
    expect(sql("0046")).toMatch(/^-- Rollback, full \(deletes every removal request and its report; only with\n-- the owner's explicit approval/m);
  });

  it("0046: refuses past a ceiling that bounds a day, after the same request's answer and before anything is written", () => {
    const text = code(sql("0046"));
    const fn = text.slice(text.indexOf("create or replace function public.file_removal_request("), text.indexOf("revoke execute on function public.file_removal_request("));
    const ceiling =
      "  if (v_client <> '' and (select count(*) from public.removal_request_throttle t where t.client_hash = v_client and t.at > now() - interval '1 day') >= 30)\n" +
      "     or (select count(*) from public.removal_requests q where q.received_at > now() - interval '1 day') >= 500 then\n" +
      "    raise exception 'busy' using errcode = '53400';\n" +
      "  end if;";
    expect(fn).toContain(ceiling);
    // After the same request is answered with its reference, before the code, the request or the report is written.
    expect(fn.indexOf("outcome := 'already_received';")).toBeLessThan(fn.indexOf(ceiling));
    for (const write of ["insert into public.removal_request_throttle", "insert into public.removal_requests", "insert into public.reports"]) {
      expect(fn.indexOf(ceiling), write).toBeLessThan(fn.indexOf(write));
    }
    // 53400 is a 503 from PostgREST, which the website answers with the request as an email.
    expect(read("api/takedown.ts")).toMatch(/any 5xx \(a 503 when past the ceiling\): the form cannot reach us/);
    expect(sql("0046")).not.toMatch(/Nothing is ever refused/);
  });

  it("0046: requests marked possibly automated never make the hour quiet for the rest, and no flood makes an intimate one quiet", () => {
    const text = code(sql("0046"));
    expect(text).toContain(
      "    or (v_kind <> 'intimate' and (select count(*) from public.reports r left join public.removal_requests q on q.id = r.removal_request_id\n" +
        "         where r.target_type = 'removal' and r.created_at > now() - interval '1 hour' and not coalesce(q.suspect, false)) >= 10);",
    );
  });

  it("0046: reminds of an intimate request filed quietly once it is an hour old, those marked possibly automated last", () => {
    const text = code(sql("0046"));
    const fn = text.slice(text.indexOf("create or replace function public.remind_removal_requests("), text.indexOf("revoke execute on function public.remind_removal_requests("));
    expect(fn).toContain(
      "  select r.id into v_id from public.reports r\n" +
        "    left join public.removal_requests q on q.id = r.removal_request_id\n" +
        "   where r.status = 'open' and r.remove_by is not null\n" +
        "     and (r.remove_by < now() + interval '24 hours'\n" +
        "          or (r.reminded_at is null and (r.pushed_at is null or r.pushed_at = r.created_at) and r.created_at < now() - interval '1 hour'))\n" +
        "     and (r.reminded_at is null or r.reminded_at < now() - interval '6 hours')\n" +
        "   order by coalesce(q.suspect, false), (r.reminded_at is null) desc, r.remove_by\n" +
        "   limit 1 for update of r skip locked;",
    );
    // A quiet filing sets pushed_at in the same statement as created_at's default, so the two are equal.
    expect(text).toMatch(/case when v_quiet then now\(\) else null end/);
  });

  it("0046: the functional way back keeps the year's purge; the full one keeps what 1.2's Reports reads until no 1.2 build is in use", () => {
    const head = sql("0046").slice(0, sql("0046").indexOf("set local lock_timeout"));
    const functional = head.slice(head.indexOf("-- Rollback, functional"), head.indexOf("-- Rollback, full"));
    expect(functional).toContain("--   select cron.unschedule(jobid) from cron.job where jobname = 'vintage-removal-reminders';");
    expect(functional).not.toMatch(/vintage-removal-purge'\);|drop function if exists public\.purge_old_removal_records/);
    const full = head.slice(head.indexOf("-- Rollback, full"));
    const records = full.indexOf("--   delete from public.removal_requests;");
    const schema = full.indexOf("--   alter table public.reports drop column if exists removal_request_id;");
    expect(records).toBeGreaterThan(0);
    expect(full.indexOf("--   update public.reports set remove_by = null, reminded_at = null where remove_by is not null or reminded_at is not null;")).toBeLessThan(records);
    expect(full.indexOf("-- Only once no app whose Reports reads removal_requests is in use")).toBeGreaterThan(records);
    expect(full.indexOf("-- Only once no app whose Reports reads removal_requests is in use")).toBeLessThan(schema);
    expect(full.indexOf("--   select cron.unschedule(jobid) from cron.job where jobname = 'vintage-removal-purge';")).toBeLessThan(schema);
    expect(full.indexOf("--   drop function if exists public.purge_old_removal_records();")).toBeLessThan(schema);
    // 1.2's Reports reads both, for every tab.
    const moderation = read("src/api/moderation.ts");
    expect(moderation).toMatch(/removal_request:removal_requests!reports_removal_request_id_fkey/);
    expect(moderation).toMatch(/\.not\("remove_by", "is", null\)/);
  });

  it("stops every job by a select from cron.job, which does nothing once it is gone, in every header and the launch guide", () => {
    const guide = read("APP_STORE_LAUNCH.md");
    for (const [where, text] of [...(Object.keys(FILES) as N[]).map((n) => [n, sql(n)] as const), ["APP_STORE_LAUNCH.md", guide] as const]) {
      expect(text, where).not.toMatch(/cron\.unschedule\('/);
    }
    // Every job 0044-0049 schedules is stopped in its own header's way back, and in the launch guide.
    for (const n of Object.keys(FILES) as N[]) {
      const head = sql(n).slice(0, sql(n).indexOf("set local lock_timeout"));
      for (const m of code(sql(n)).matchAll(/select cron\.schedule\('([a-z-]+)'/g)) {
        const stop = `select cron.unschedule(jobid) from cron.job where jobname = '${m[1]}';`;
        expect(head, `${n} ${m[1]}`).toContain(`--   ${stop}`);
        expect(guide, `${n} ${m[1]}`).toContain(stop);
      }
    }
  });

  it("0047: the private bucket and the trigger that asks for the hold", () => {
    const text = code(sql("0047"));
    expect(text).toContain("insert into storage.buckets (id, name, public) values ('held','held', false) on conflict (id) do nothing;");
    expect(text).not.toMatch(/create policy/);
    expect(text).toContain("create trigger posts_removed_files_held after update of removed_at on public.posts for each row when (old.removed_at is null and new.removed_at is not null) execute function private.hold_removed_post();");
    expect(text).toContain("perform public.push_event('hold', new.id);");
  });

  it("0047: a removal that finds its record unreleased writes it again and asks for the hold, keeping preserve and the longer keep", () => {
    const text = code(sql("0047"));
    expect(text).toContain(
      "  on conflict (post_id) do update\n" +
        "     set held_at = null, author_id = excluded.author_id, media_type = excluded.media_type,\n" +
        "         media_path = excluded.media_path, thumb_path = excluded.thumb_path,\n" +
        "         keep_until = greatest(public.held_files.keep_until, excluded.keep_until)\n" +
        "   where public.held_files.released_at is null;\n" +
        "  get diagnostics v_rows = row_count;\n" +
        "  if v_rows > 0 and (v_media is not null or v_thumb is not null) then",
    );
    expect(text).not.toMatch(/on conflict \(post_id\) do nothing/);
    expect(sql("0047")).not.toMatch(/a second\n-- removal finds it there and does nothing/);
  });

  it("0047: restates delete_my_account as 0018 made it, but for an empty search_path and a delete kept to the member's own buckets", () => {
    const body = (text: string, from: string, to: string) =>
      code(text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from))))
        .split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() !== "").join("\n");
    const start = "create or replace function public.delete_my_account()";
    const end = "revoke execute on function public.delete_my_account()";
    const before = body(read("supabase/migrations/0018_launch_compliance.sql"), start, end);
    const after = body(sql("0047"), start, end);
    const scoped = "delete from storage.objects where bucket_id in ('avatars', 'media', 'thumbnails') and (storage.foldername(name))[1] = v_user::text;";
    expect(before).toContain("language plpgsql volatile security definer set search_path = public\n");
    expect(before).toContain("delete from storage.objects where (storage.foldername(name))[1] = v_user::text;");
    expect(after).toBe(
      before
        .replace("set search_path = public\n", "set search_path = ''\n")
        .replace("delete from storage.objects where (storage.foldername(name))[1] = v_user::text;", scoped),
    );
    // The three are the buckets the app empties (src/api/account.ts), and held is never among them.
    const buckets = read("src/api/account.ts").match(/const BUCKETS: Bucket\[\] = \[([^\]]+)\]/)?.[1];
    expect(buckets?.split(",").map((b) => b.trim().replace(/"/g, "")).sort()).toEqual(["avatars", "media", "thumbnails"]);
    // No later migration makes it again, so 0047's is the one that runs.
    const later = readdirSync(path.join(root, "supabase/migrations")).filter((f) => /^\d{4}_.*\.sql$/.test(f) && f >= "0048");
    expect(later.length).toBeGreaterThan(0);
    for (const f of later) expect(code(read(`supabase/migrations/${f}`)), f).not.toMatch(/function public\.delete_my_account\(/);
    // Its way back leaves it in place: it deletes less, never more.
    const back = sql("0047").slice(sql("0047").indexOf("-- Rollback"), sql("0047").indexOf("set local lock_timeout"));
    expect(back).not.toMatch(/drop function if exists public\.delete_my_account/);
    expect(back).toContain("Leave delete_my_account as this\n-- file makes it");
  });

  it("0047: the daily release and the retry of a hold not done, stopped first in its way back", () => {
    const text = code(sql("0047"));
    expect(text).toContain("select cron.schedule('vintage-held-release', '37 5 * * *', $$select public.push_event('release', null)$$);");
    expect(text).toContain(
      "select cron.schedule('vintage-hold-retry', '*/10 * * * *', $$select public.push_event('hold', h.post_id) from public.held_files h join public.posts p on p.id = h.post_id and p.removed_at is not null where h.held_at is null and h.released_at is null and (h.media_path is not null or h.thumb_path is not null) and h.created_at < now() - interval '5 minutes' limit 50$$);",
    );
    const back = sql("0047").slice(sql("0047").indexOf("-- Rollback"), sql("0047").indexOf("set local lock_timeout"));
    const trigger = back.indexOf("--   drop trigger if exists posts_removed_files_held on public.posts;");
    for (const job of ["vintage-held-release", "vintage-hold-retry"]) {
      const stop = back.indexOf(`--   select cron.unschedule(jobid) from cron.job where jobname = '${job}';`);
      expect(stop, job).toBeGreaterThan(0);
      expect(stop, job).toBeLessThan(trigger);
    }
    // Applying it turns the automatic deletion on, and says so.
    expect(sql("0047")).toContain("-- Applying this file turns that automatic deletion on.");
    // A released record is cleared down: its author may be none.
    expect(text).toMatch(/\n  author_id   uuid,\n/);
  });

  it("0049: the purge job, and the two settings written only if missing", () => {
    const text = code(sql("0049"));
    // Who is counted: not an excluded account, nor anyone an excluded account invited (App Review's test joins).
    expect(text).toContain(
      "     where p.status = 'approved' and not p.is_house and not (p.id = any (v_excluded))\n       and not coalesce(p.invited_by = any (v_excluded), false)\n",
    );
    expect(text).toContain("select cron.schedule('vintage-member-days-purge', '41 3 * * *', $$delete from public.member_days where day < (now() at time zone 'utc')::date - 366$$);");
    expect(text).toContain("insert into public.app_settings (key, value) values ('presence_since', 'null'::jsonb) on conflict (key) do nothing;");
    expect(text).toMatch(/\('growth_excluded', coalesce\(\(select jsonb_agg\(id\) from public\.profiles where username = 'app_review'\), '\[\]'::jsonb\)\)\non conflict \(key\) do nothing;/);
    expect(text).toContain("raise exception 'Admins only' using errcode = '42501';");
  });
});

describe("the harness runs them", () => {
  const runner = () => read("supabase/tests/run.mjs");

  it("runs 23 to 28 after the house seed and before staging, the run list still ending at 22", () => {
    const r = runner();
    expect(r).toMatch(/"21_likes_0042\.sql",\s+"22_push_0043\.sql",\s+\]\) \{/);
    const block = r.slice(r.indexOf('"23_invitations_0044.sql"'));
    expect(block).toMatch(/^"23_invitations_0044\.sql",\s+"24_house_0045\.sql",\s+"25_removal_0046\.sql",\s+"26_held_0047\.sql",\s+"27_age_0048\.sql",\s+"28_presence_growth_0049\.sql",\s+\]\) \{/);
    expect(r.indexOf('"23_invitations_0044.sql"')).toBeGreaterThan(r.indexOf("03_house_seed.sql"));
    expect(r.indexOf('"23_invitations_0044.sql"')).toBeLessThan(r.indexOf("The staging runbook"));
    for (const n of [23, 24, 25, 26, 27, 28]) {
      const file = readFileSync(path.join(root, "supabase/tests", block.match(new RegExp(`"(${n}_[a-z_0-9]+\\.sql)"`))![1]), "utf8");
      expect(file.trim().endsWith("rollback;"), String(n)).toBe(true);
      // Each applies its migration three times.
      expect(file.match(/\\ir \.\.\/migrations\/004\d_[a-z_]+\.sql/g)?.length, String(n)).toBeGreaterThanOrEqual(3);
    }
  });

  it("then 16 with a test key, 17 in 26 rows every one ok, and 15 without error on the bare database, in the first database", () => {
    const r = runner();
    expect(r).toContain(`readFileSync(releaseKey, "utf8").replace("'PASTE_KEY_HERE'", "'test-removal-request-key'")`);
    const first = r.slice(r.indexOf('"28_presence_growth_0049.sql"'), r.indexOf("The staging runbook"));
    expect(first).toMatch(/psql\(\["-U", "vintage_owner", "-q", "-f", testKeyFile\]/);
    expect(first).toMatch(/psql\(\["-U", "vintage_owner", "-A", "-F", "\|", "-f", releaseVerify\]/);
    expect(first).toContain("r.status !== 0 || rows.length !== 26 || failing.length > 0 || errors.length > 0");
    expect(first).toMatch(/psql\(\["-U", "vintage_owner", "-A", "-F", "\|", "-f", houseReach\]/);
    expect(first).toContain("r.status !== 0 || rows.length !== 16 || errors.length > 0");
  });

  it("and 15 read as the gate it is: every row ok with the review account as production has it, rows 3 and 16 f when broken", () => {
    const r = runner();
    const first = r.slice(r.indexOf('"28_presence_growth_0049.sql"'), r.indexOf("The staging runbook"));
    const gate = first.slice(first.indexOf('const gate = join(dir, "15_house_reach_gate.sql");'));
    expect(gate.length).toBeGreaterThan(0);
    // One transaction, rolled back, so the staging steps and the second database see nothing of it.
    expect(gate.indexOf('"begin;"')).toBeGreaterThan(0);
    // The source writes psql's backslash as two characters.
    const broken = gate.indexOf('"\\\\echo gate-broken"');
    expect(broken).toBeGreaterThan(gate.indexOf('"begin;"'));
    expect(gate.indexOf('"rollback;"')).toBeGreaterThan(broken);
    // The review account as 10 leaves it (5 invitations) and following every house account, accepted.
    expect(read("supabase/production/10_reviewer_account.sql")).toMatch(/invite_quota = 5\b/);
    expect(gate).toContain("update public.profiles set status = 'approved', invite_quota = 5 where username = 'app_review';");
    expect(gate).toContain("and h.is_house;");
    expect(gate).toContain("set status = 'accepted' where follower_id = (select id from public.profiles where username = 'app_review') and status = 'pending';");
    // Every row t as production has it; a house like and one invitation left read f on rows 3 and 16.
    expect(gate).toContain('const notOk = asProduction.filter((l) => !l.endsWith("|t"));');
    expect(gate).toContain('row(broken, 3).endsWith("|f")');
    expect(gate).toContain('row(broken, 16) === "16|app_review has at least 2 invitations left|no|yes|f"');
    expect(gate).toContain('row(asProduction, 16) === "16|app_review has at least 2 invitations left|yes|yes|t"');
    expect(gate).toContain("asProduction.length !== 16 || notOk.length > 0 || broken.length !== 16 || !caught || errors.length > 0");
    // Row 16's words are 15's own.
    expect(read("supabase/production/15_house_reach_check.sql")).toContain("select 16, 'app_review has at least 2 invitations left',");
  });

  it("and 16 and 17 again in the 0038-first database, which applies every migration too", () => {
    const r = runner();
    const second = r.slice(r.indexOf('const alone = "vintage_0038_first";'));
    expect(second).toMatch(/psqlOn\(alone, \["-U", "vintage_owner", "-q", "-f", testKeyFile\]/);
    expect(second).toMatch(/psqlOn\(alone, \["-U", "vintage_owner", "-A", "-F", "\|", "-f", releaseVerify\]/);
    expect(second).toContain("r.status !== 0 || rows.length !== 26 || failing.length > 0 || errors.length > 0");
    expect(r.match(/rows\.length !== 26/g)).toHaveLength(2);
    // Verify 12 still first, and still in 70 rows, twice.
    expect(r.match(/rows\.length !== (\d+)/)?.[1]).toBe("70");
    expect(r.match(/rows\.length !== 70/g)).toHaveLength(2);
  });

  it("knows 1.2's nine policies: 08 as made after 0023, verify 12 leaving them out of rows 4 and 6", () => {
    const rewrite = read("supabase/tests/08_policy_rewrite.sql");
    for (const [table, name] of NINE) expect(rewrite, name).toContain(`('${table}', '${name}')`);
    const verify = code(read("supabase/production/12_policies_read_once_verify.sql"));
    const list = `and policyname not in (${NINE.map(([, name]) => `'${name}'`).join(",")})`;
    const row4 = verify.slice(verify.indexOf("select 4, 'policies on public'"), verify.indexOf("select 5,"));
    const row6 = verify.slice(verify.indexOf("select 6, 'restrictive policies"), verify.indexOf("select 7,"));
    expect(row4).toContain(list);
    expect(row6).toContain(list);
    expect(read("supabase/production/12_policies_read_once_verify.sql").split("\n")[0]).toMatch(/verify 0023-0042 /);
    // 08's definer exceptions name release 1.2's four public functions.
    for (const f of ["file_removal_request(text,text,text,text,text,text,text,text,text,text,boolean,boolean,text,text,boolean)", "attest_adult(text)", "note_presence()", "admin_growth()"]) {
      expect(rewrite).toContain(`'${f}'`);
    }
  });
});

describe("the owner's scripts", () => {
  it("17: read-only, 26 rows, ends with its table and never raises", () => {
    const text = code(read("supabase/production/17_release_1_2_verify.sql"));
    // Nothing written: no such word outside its quoted privilege names and labels.
    expect(text.replace(/'(?:[^']|'')*'/g, "''")).not.toMatch(/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b/i);
    expect(text).not.toMatch(/\braise\b/i);
    expect(text).not.toMatch(/cron\.job/);
    const rows = [...text.matchAll(/select (\d+)(?: as n)?, '/g)].map((m) => Number(m[1]));
    expect(rows).toEqual(Array.from({ length: 26 }, (_, i) => i + 1));
    const statements = text.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);
    expect(statements[statements.length - 1]).toMatch(/^with checks as \(/);
    expect(statements[statements.length - 1]).toMatch(/select n, what, found, expected, coalesce\(found = expected, false\) as ok from checks order by n;?$/);
    expect(text).toMatch(/select 24, 'policies on public', count\(\*\)::text, '95'/);
    expect(text).toMatch(/select 25, 'restrictive policies on public', count\(\*\)::text, '36'/);
  });

  it("15: one read-only select, every row ok before 0045", () => {
    const raw = read("supabase/production/15_house_reach_check.sql");
    expect(raw).toMatch(/run before 0045; every row must read ok/i);
    const text = code(raw);
    expect(text).not.toMatch(/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b/i);
    expect(text.split(";").map((s) => s.trim()).filter(Boolean)).toHaveLength(1);
    expect(text).toContain("select n, what, found, expected, (expected = 'info' or found = expected) as ok from checks order by n;");
    expect([...text.matchAll(/select (\d+)(?: as n)?, '/g)].map((m) => Number(m[1]))).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    // Row 9 leaves out whom 0045 shows every house account: the admins and app_review.
    const house0045 = read(FILES["0045"]);
    expect(house0045).toContain("and not public.is_admin((select auth.uid()))");
    expect(house0045).toContain("where username = 'app_review' and not is_house on conflict (user_id) do nothing;");
    expect(text).toContain("exempt as (select m.id from members m where public.is_admin(m.id) or m.id in (select id from review)),");
    const row9 = text.slice(text.indexOf("select 9, "), text.indexOf("select 10, "));
    expect(row9).toContain("c.user_b in (select id from members) and c.user_b not in (select id from exempt)");
    expect(row9).toContain("c.user_a in (select id from members) and c.user_a not in (select id from exempt)");
    expect(row9).toMatch(/, '0'\n\s*union all $/);
    // Row 11 still asks for every house account, and says what to do when it reads fewer.
    const row11 = text.slice(text.indexOf("select 11, "), text.indexOf("select 12, "));
    expect(row11).toContain(
      "'house accounts app_review follows (if fewer, as 50: sign in as app_review, follow in the app the missing ones that are not private, and run this again. Never tap Follow on a private one: see the header)'",
    );
    expect(row11).toContain(", (select count(*) from house)::text");
    expect(raw).toContain("-- Do not use 10_reviewer_account.sql for it: it refuses an account that\n-- already exists.");
    expect(read("supabase/production/10_reviewer_account.sql")).toContain("raise exception 'reviewer already exists';");
    // A private house account cannot be followed from the app: the request waits for an account that
    // cannot sign in, and row 6 then fails. The header lists is_private and says to stop and ask.
    const header = raw.slice(0, raw.indexOf("with house as")).replace(/^--[ \t]*/gm, "").replace(/\s+/g, " ");
    expect(header).toContain("select h.username, h.is_private from public.profiles h where h.is_house and not exists");
    expect(header).toContain("Sign in as app_review in the app and follow the missing ones that are not private.");
    expect(header).toContain(
      "If one is private, do not tap Follow: it files a request that nobody can accept (a house account cannot sign in), and row 6 then fails (tap Requested to take it back). Stop and ask instead: only an SQL insert of an accepted follow, with the owner's OK, as the loop in 10_reviewer_account.sql does, can add it.",
    );
    expect(text).toContain("select 6, 'members'' requests waiting on house accounts'");
    expect(read("src/api/profiles.ts")).toContain('const asked: FollowStatus = target?.is_private ? "pending" : "accepted";');
    expect(read("supabase/migrations/0038_follows_respect_private_accounts.sql")).toContain("new.status := case when coalesce(v_private, false) then 'pending' else 'accepted' end;");
    expect(read("supabase/production/08_house_accounts.sql")).toContain("-- None of them can sign in:");
    expect(read("supabase/production/10_reviewer_account.sql")).toContain(
      "insert into public.follows (follower_id, followee_id, status) values (v_id, v_house, 'accepted') on conflict do nothing;",
    );
    const readme = read("supabase/production/README.md").replace(/\s+/g, " ");
    const guide = read("APP_STORE_LAUNCH.md").replace(/\s+/g, " ");
    for (const [where, doc] of [["README", readme], ["B3", guide.slice(guide.indexOf("**B3. SQL:"), guide.indexOf("**B4. SQL:"))], ["check 34", guide.slice(guide.indexOf("34. House accounts."), guide.indexOf("35. Growth."))]] as const) {
      expect(doc, where).toContain("the missing ones that are not private");
      expect(doc, where).toContain("no house account can accept the request");
      expect(doc, where).toContain("Stop and ask instead");
      expect(doc, where).not.toContain("follow the missing ones in the app");
    }
  });

  it("16: only the key's hash, from a placeholder, never a key", () => {
    const text = read("supabase/production/16_removal_request_key.sql");
    expect(text).toContain("encode(sha256(convert_to('PASTE_KEY_HERE', 'UTF8')), 'hex')");
    expect(text).toContain("'removal_request_key'");
    expect(text).not.toMatch(/[0-9a-f]{32,}/);
  });

  it("18: the files of photographs already removed, as 0047's trigger records them, safe to run again", () => {
    const text = code(read("supabase/production/18_hold_already_removed.sql"));
    expect(text).toMatch(/where p\.removed_at is not null\non conflict \(post_id\) do nothing;/);
    expect(text).toMatch(/select public\.push_event\('hold', post_id\) from public\.held_files\n where held_at is null and released_at is null/);
  });

  it("10: the review account among the house viewers, made or found", () => {
    const text = read("supabase/production/10_reviewer_account.sql");
    const line = "if to_regclass('private.house_viewers') is not null then execute 'insert into private.house_viewers (user_id) values ($1) on conflict (user_id) do nothing' using v_id; end if;";
    expect(text.split(line).length - 1).toBe(2);
    expect(text).toMatch(/where is_house and status = 'approved' order by post_count desc limit 12 loop/);
  });

  it("the README names 1.2's scripts after its opening lines, which keep their one exception", () => {
    const readme = read("supabase/production/README.md");
    const flat = readme.replace(/\s+/g, " ");
    expect(flat.slice(0, 600)).toContain("with one exception: `13_restore_unsplash_house_photos.sql` is not a step.");
    const section = flat.slice(flat.indexOf("## Release 1.2 (migrations 0044-0049)"));
    expect(flat.indexOf("## Release 1.2 (migrations 0044-0049)")).toBeGreaterThan(600);
    expect(section).toContain("Release 1.2's scripts run in the order of step 4 of `APP_STORE_LAUNCH.md`");
    for (const f of ["15_house_reach_check.sql", "16_removal_request_key.sql", "17_release_1_2_verify.sql", "18_hold_already_removed.sql"]) {
      expect(section).toContain(f);
    }
    // Required on every release of 1.2, because the published Privacy Policy promises it (APP_STORE_LAUNCH item 8).
    expect(section).toContain("`18_hold_already_removed.sql` runs once on every release of 1.2");
    expect(section).not.toMatch(/18_hold_already_removed\.sql` runs only if/);
  });
});
