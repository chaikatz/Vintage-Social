import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Release 1.3's server half, as files: migration 0050 (one circle at a
 * time), the scripts the owner runs (19, 20, 21 and, on a later day, 22),
 * and the harness that runs them. What each does to the database is
 * proven on PostgreSQL by npm run test:rls (supabase/tests/29_one_circle_0050.sql,
 * 30_reviewer_posts_19.sql, and script 21 in both of its databases and
 * with a stand-in review account); these hold the files to the shape
 * every migration and script keeps.
 */

const root = path.join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
/** The SQL without its comments. */
const code = (sql: string) => sql.replace(/--[^\n]*/g, "");
const flat = (s: string) => s.replace(/\s+/g, " ");

const MIGRATION = "supabase/migrations/0050_one_circle_at_a_time.sql";
const sql = () => read(MIGRATION);
/** A function's whole definition, from create to its last grant or revoke. */
function definition(name: string): string {
  const text = code(sql());
  const from = text.indexOf(`create or replace function public.${name}(`);
  expect(from, name).toBeGreaterThanOrEqual(0);
  const body = text.indexOf("$$;", from);
  const end = text.indexOf("\n\n", body);
  return text.slice(from, end < 0 ? undefined : end);
}
/** A function's body, between its dollar quotes. */
const bodyOf = (name: string) => {
  const d = definition(name);
  return d.slice(d.indexOf("$$") + 2, d.lastIndexOf("$$"));
};

const WRITES = ["admin_set_circle(integer, text, integer)", "admin_mark_circle(integer, text[])", "admin_unmark_circle(uuid)"];
const FOUR = ["admin_launch()", ...WRITES];

describe("0050, as every migration is written", () => {
  it("opens with its name, says how to roll it back, sets lock_timeout first, opens no transaction, names no service role", () => {
    const text = sql();
    expect(text.split("\n")[0]).toBe("-- VINTAGE · 0050 · one circle at a time");
    expect(text).toMatch(/^-- Rollback/m);
    for (const words of ["-- What.", "-- Why.", "-- Not measured.", "-- Nothing about people outside the club.", "-- Security.", "-- Order."]) {
      expect(text, words).toContain(words);
    }
    const statements = code(text).trim();
    expect(statements.startsWith("set local lock_timeout = '5s';")).toBe(true);
    expect(code(text)).not.toMatch(/^\s*(begin|commit)\s*;/im);
    expect(text).not.toMatch(/\bservice_role\b/);
    expect(code(text)).not.toMatch(/grant [^;]* to [^;]*\banon\b/i);
  });

  it("writes its way back exactly, so the harness can run it as written", () => {
    const back = sql().slice(sql().indexOf("-- Rollback"), sql().indexOf("set local lock_timeout"));
    const lines = [
      "drop function if exists public.admin_launch();",
      "drop function if exists public.admin_set_circle(integer, text, integer);",
      "drop function if exists public.admin_mark_circle(integer, text[]);",
      "drop function if exists public.admin_unmark_circle(uuid);",
      "drop table if exists public.circle_members;",
      "drop table if exists public.circles;",
      "create or replace function public.founding_member_limit() returns integer language sql immutable set search_path = public as $$ select 10000 $$;",
      "delete from public.app_settings where key = 'founding_member_limit';",
    ];
    for (const line of lines) expect(back, line).toContain(`--   ${line}`);
    const harness = read("supabase/tests/29_one_circle_0050.sql");
    for (const line of lines) expect(harness, line).toContain(line);
  });
});

describe("0050: founding, a setting", () => {
  it("writes the setting only if it is missing, so the current value is not changed", () => {
    expect(code(sql())).toContain(
      "insert into public.app_settings (key, value) values ('founding_member_limit', to_jsonb(10000))\non conflict (key) do nothing;",
    );
    expect(code(sql())).not.toMatch(/update public\.app_settings/);
  });

  it("is stable, runs as its caller, reads its setting with 10000 to fall back on, and is nobody's to call", () => {
    const d = definition("founding_member_limit");
    expect(d).toMatch(/returns integer\s+language sql\s+stable\s+set search_path = public/);
    expect(d).not.toMatch(/security definer/);
    expect(d).toContain("where a.key = 'founding_member_limit'");
    expect(d).toContain("jsonb_typeof(a.value) = 'number' and (a.value #>> '{}') ~ '^[0-9]{1,9}$'");
    expect(d).toMatch(/10000\)\s*\$\$;/);
    expect(d).toContain("revoke execute on function public.founding_member_limit() from public, anon, authenticated;");
    expect(d).not.toMatch(/grant execute/);
  });

  it("keeps its signature, so the four welcomes read it unchanged, and its header names all four", () => {
    expect(code(sql())).not.toMatch(/function public\.(decide_application|redeem_invite_link|join_with_invite|redeem_invite)\(/);
    expect(code(sql())).not.toMatch(/drop function[^;]*founding_member_limit/);
    const header = flat(sql().slice(0, sql().indexOf("set local lock_timeout")).replace(/^--[ \t]*/gm, ""));
    expect(header).toContain(
      "the four that give a member a number and welcome them (decide_application, redeem_invite_link, and 0039's join_with_invite and redeem_invite)",
    );
    expect(header).toContain("every caller, those four and admin_launch, runs as its owner");
    expect(header).not.toContain("its two callers");
  });
});

describe("0050: circles, members only, admins only", () => {
  it("makes its two tables with exactly these columns, nothing that could hold anyone outside the club", () => {
    const text = code(sql());
    expect(text).toContain(`create table if not exists public.circles (
  id         integer generated always as identity primary key,
  name       text not null check (char_length(name) between 1 and 40),
  target     integer not null check (target between 1 and 1000),
  created_at timestamptz not null default now()
);`);
    expect(text).toContain(`create table if not exists public.circle_members (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  circle_id  integer not null references public.circles (id) on delete cascade,
  marked_at  timestamptz not null default now()
);`);
    expect(text).toContain("create unique index if not exists circles_name_idx on public.circles (lower(name));");
    expect(text).toContain("create index if not exists circle_members_circle_idx on public.circle_members (circle_id);");
    expect(text.match(/create table/g)).toHaveLength(2);
  });

  it("turns row-level security on, takes every privilege away, and makes no policy", () => {
    const text = code(sql());
    for (const table of ["circles", "circle_members"]) {
      expect(text).toContain(`alter table public.${table} enable row level security;`);
      expect(text).toContain(`revoke all on public.${table} from public, anon, authenticated;`);
    }
    expect(text).toContain("revoke all on sequence public.circles_id_seq from public, anon, authenticated;");
    expect(text).not.toMatch(/create policy/i);
  });

  it("writes them only through three functions and reads them through one, each run as its owner with an empty search path, for members to call and admins alone to pass", () => {
    for (const signature of FOUR) {
      const name = signature.slice(0, signature.indexOf("("));
      const d = definition(name);
      expect(d, name).toMatch(/security definer\s+set search_path = ''/);
      expect(d, name).toContain("if not public.is_admin((select auth.uid())) then\n    raise exception 'Admins only' using errcode = '42501';");
      const args = signature.slice(signature.indexOf("("));
      expect(d, name).toContain(`revoke execute on function public.${name}${args.replace(/, /g, ", ")} from public, anon, authenticated;`);
      expect(d, name).toContain(`grant execute on function public.${name}${args} to authenticated;`);
      expect(d, name).not.toMatch(/to [^;]*\banon\b/);
    }
    expect(definition("admin_launch")).toMatch(/returns jsonb\s+language plpgsql\s+stable/);
    for (const w of WRITES) expect(definition(w.slice(0, w.indexOf("("))), w).toMatch(/language plpgsql\s+volatile/);
  });

  it("says each refusal in words an admin can read", () => {
    const text = code(sql());
    for (const words of [
      "A circle’s name is 1 to 40 characters.",
      "A circle holds between 1 and 1000 people.",
      "No such circle.",
      "There is a circle by that name.",
      "At most 200 names at a time.",
    ]) {
      expect(text, words).toContain(`raise exception '${words}';`);
    }
    expect(bodyOf("admin_set_circle")).toContain("exception when unique_violation then");
  });

  it("marks approved members who are not house accounts, moved from any other circle, and keeps nothing of a name it did not find", () => {
    const body = bodyOf("admin_mark_circle");
    expect(body).toContain("lower(regexp_replace(btrim(x), '^@', ''))");
    expect(body).toContain("where p.username = any (v_names) and p.status = 'approved' and not p.is_house;");
    expect(body).toContain("on conflict (profile_id) do update set circle_id = excluded.circle_id, marked_at = now()");
    // The names it did not find are handed back: the only table it writes is circle_members, and only members' ids.
    expect(body.match(/insert into public\.(\w+)/g)).toEqual(["insert into public.circle_members"]);
    expect(body).toContain("'not_found', to_jsonb(array(");
  });
});

describe("0050: admin_launch", () => {
  it("names neither the opening days nor likes: nothing a member opens or looks at", () => {
    const body = bodyOf("admin_launch");
    expect(body).not.toMatch(/member_days|likes/);
    expect(body).toContain("from public.follows f");
    expect(body).toContain("from public.posts p");
  });

  it("counts members as admin_growth does (0049): approved, not house accounts, not left out, not invited by one who is", () => {
    const body = flat(bodyOf("admin_launch"));
    expect(body).toContain(
      "where p.status = 'approved' and not p.is_house and not (p.id = any (v_excluded)) and not coalesce(p.invited_by = any (v_excluded), false)",
    );
    expect(body).toContain("where a.key = 'growth_excluded'");
  });

  it("gives the screen's shape: founding, circles, invitations with the step and who is out, applications, newcomers", () => {
    const body = flat(bodyOf("admin_launch"));
    for (const key of ["'as_of'", "'founding'", "'limit', public.founding_member_limit()", "'last_number'", "'circles'", "'marked'", "'members'", "'invitations'", "'step', public.default_invite_quota()", "'out_total'", "'out'", "'applications'", "'due'", "'late'", "'oldest_days'", "'newcomers'", "'friends_posts'"]) {
      expect(body, key).toContain(key);
    }
    expect(body).toContain("where t.used >= 1 and t.used >= r.invite_quota");
    expect(body).toContain("order by last_at desc, username limit 200");
  });

  it("lists who is out of invitations by when they ran out, never by followers or posts, and not one an admin took down", () => {
    const body = flat(bodyOf("admin_launch"));
    const out = body.slice(body.indexOf("out_of as ("), body.indexOf("newcomers as ("));
    expect(out).not.toMatch(/follows|mutual|post_count|posts/);
    expect(out).toContain("select r.id, r.username, r.full_name, r.avatar_url, r.invite_quota, t.used, t.last_at");
    expect(body).toContain("max(coalesce(x.approved_at, x.created_at)) as last_at");
    expect(body).toContain("'invite_quota', o.invite_quota, 'used', o.used)");
    expect(body).toContain("order by o.last_at desc, o.username");
    // admin_set_invite_quota's note (0016): the latest one, when it took the allowance down, leaves the member out.
    expect(read("supabase/migrations/0016_invitations_and_places.sql")).toContain("'Invitations set to ' || p_quota || ' (was ' || v_old || ').'");
    expect(out).toContain("regexp_match(ma.note, '^Invitations set to ([0-9]+) \\(was ([0-9]+)\\)\\.$')");
    expect(out).toContain("select (m.v[1])::integer < (m.v[2])::integer");
    expect(out).toContain("order by ma.created_at desc limit 1");
    expect(out).toContain("and not coalesce((");
    expect(body).toContain("where r.joined_at > v_now - interval '30 days'");
    expect(body).toContain("order by joined_at desc, username limit 100");
    expect(body).toContain("from public.applications a where a.status = 'pending'");
    expect(body).toContain("count(*) filter (where w.days between 5 and 6)");
    expect(body).toContain("count(*) filter (where w.days >= 7)");
  });
});

describe("the review account's photographs (19)", () => {
  const text = () => read("supabase/production/19_reviewer_posts.sql");
  const seed = () => read("supabase/production/08_house_accounts.sql");
  const photos = () =>
    (JSON.parse(read("seed/photos.json")) as { photos: { url: string; licence: string; descriptionUrl: string }[] }).photos;
  const SOURCES = [
    "00000024-0000-4000-8001-000000000002",
    "0000004b-0000-4000-8001-000000000001",
    "0000007f-0000-4000-8001-000000000004",
  ];

  it("copies three house photographs, each in the seed, from Wikimedia Commons, public domain or CC0, its page named in the header", () => {
    for (const id of SOURCES) {
      expect(text(), id).toContain(id);
      const row = seed().split("\n").find((l) => l.trimStart().startsWith(`('${id}',`));
      expect(row, id).toBeDefined();
      const url = row!.match(/'photo', '([^']+)'/)?.[1];
      expect(url, id).toMatch(/^https:\/\/(upload|thumb)\.wikimedia\.org\//);
      const photo = photos().find((p) => p.url === url);
      expect(photo, id).toBeDefined();
      expect(["Public domain", "CC0"], id).toContain(photo!.licence);
      expect(text(), id).toContain(`--      ${photo!.descriptionUrl}`);
    }
  });

  it("stops before adding anything without the review account or a good source, adds each once, and says how to undo it", () => {
    const t = text();
    expect(t.split("\n")[0]).toMatch(/^-- VINTAGE · production · /);
    expect(code(t)).not.toMatch(/^\s*(begin|commit)\s*;/im);
    // No psql variable: it is pasted into the SQL editor as it is.
    expect(code(t)).not.toMatch(/(?<![:\w]):['"]?[a-z_]+/);
    expect(t).toContain("raise exception 'There is no App Review account (10_reviewer_account.sql makes it).';");
    expect(code(t).indexOf("raise exception")).toBeLessThan(code(t).indexOf("insert into public.posts"));
    expect(code(t)).toContain("^https://(upload|thumb)\\.wikimedia\\.org/");
    // Its file and its thumbnail both, as 21's row 16 holds them, before anything is added.
    expect(code(t)).toContain("select p.removed_at, p.media_path, p.thumb_path, a.is_house into v_row");
    expect(code(t)).toContain(
      "if v_row.media_path !~ '^https://(upload|thumb)\\.wikimedia\\.org/'\n       or coalesce(v_row.thumb_path, v_row.media_path) !~ '^https://(upload|thumb)\\.wikimedia\\.org/' then",
    );
    expect(code(t)).toContain("insert into public.posts (id, author_id, media_type, media_path, thumb_path, width, height, filter_id, show_date_stamp, caption, taken_at, location, lat, lng, created_at)");
    // The place each shows, with its point, for the review account's Map and Places (the review notes).
    for (const place of ["'Joshua Tree', 33.8734, -115.9010", "'Vaduz', 47.1410, 9.5209"]) {
      expect(code(t), place).toContain(place);
    }
    // The third is Joshua Tree again, at the first one's point (neither Commons nor Flickr geotags it).
    expect(code(t).split("'Joshua Tree', 33.8734, -115.9010").length - 1).toBe(2);
    expect(read("supabase/production/21_release_1_3_verify.sql")).toContain("and p.location is not null and p.lat is not null and p.lng is not null");
    expect(code(t)).toContain("on conflict (id) do nothing;");
    for (const caption of [
      "Joshua Tree. Public domain, from Wikimedia Commons.",
      "Near Vaduz. Public domain, from Wikimedia Commons.",
      "Joshua Tree National Park. Public domain, from Wikimedia Commons.",
    ]) {
      expect(t, caption).toContain(`'${caption}'`);
    }
    expect(t).toContain(
      "--   delete from public.posts where id in ('0a190000-0000-4000-8000-000000000001', '0a190000-0000-4000-8000-000000000002', '0a190000-0000-4000-8000-000000000003');",
    );
  });
});

describe("the invitations each member is given (20) and closing founding (22)", () => {
  it("20 sets 50, raises approved members to 50 and takes nobody down, with its undo", () => {
    const t = read("supabase/production/20_invitation_allowance.sql");
    const body = code(t);
    expect(t.split("\n")[0]).toBe("-- VINTAGE · production · invitations per member (release 1.3)");
    expect(flat(t)).toContain("Nobody is taken down: a member an admin gave more keeps more.");
    expect(t).toContain("-- No Activity note is filed.");
    // Builds 1.1 and 1.2 show their member the number: the header never says only admins see it.
    const words = flat(t.replace(/^--[ \t]?/gm, ""));
    expect(words).toContain('builds 1.1 and 1.2 show their member "N invitations left · X of N taken up" until they update');
    expect(t).not.toMatch(/admins only, never to members|Nobody is told/);
    // The App Review account keeps its 5, and the shared links' fifty until they close are said.
    expect(words).toContain("and the App Review account, which keeps its own 5 (10_reviewer_account.sql)");
    expect(words).toContain("lets in as many as their allowance, now 50.");
    expect(body).not.toMatch(/^\s*(begin|commit)\s*;/im);
    expect(body).not.toMatch(/public\.activity/);
    expect(body).toContain("insert into public.app_settings (key, value, updated_at) values ('default_invite_quota', to_jsonb(50), now())");
    // The record for the undo is written before anyone is raised, and a later run never changes what it keeps.
    const record = body.indexOf("values ('invite_quota_before_50',");
    const raise = body.indexOf("update public.profiles p set invite_quota = 50");
    expect(record).toBeGreaterThan(0);
    expect(raise).toBeGreaterThan(record);
    expect(body).toContain("on conflict (key) do update set value = excluded.value || public.app_settings.value;");
    // Only ever up to 50: one assignment, and only of members below it, approved, not house accounts.
    expect(body.match(/set invite_quota\s*=/g)).toHaveLength(1);
    expect(flat(body.slice(raise))).toMatch(/^update public\.profiles p set invite_quota = 50 where p\.status = 'approved' and not p\.is_house and p\.username <> 'app_review' and p\.invite_quota < 50 and not coalesce\(/);
    expect(body.match(/p\.username <> 'app_review'/g)).toHaveLength(3);
    // Left as they are: a member whose allowance an admin last took down (0050's Launch test, word for word), in both places.
    const withdrawn = "regexp_match(ma.note, '^Invitations set to ([0-9]+) \\(was ([0-9]+)\\)\\.$')";
    expect(read(MIGRATION)).toContain(withdrawn);
    expect(body.split(withdrawn)).toHaveLength(3);
    expect(body.split("select (m.v[1])::integer < (m.v[2])::integer")).toHaveLength(3);
    // The undo, which harness 29 runs as written.
    const lines = t.split("\n");
    const at = lines.indexOf("-- Undo (one run):");
    expect(at).toBeGreaterThan(0);
    const undo: string[] = [];
    for (const line of lines.slice(at + 1)) {
      if (!line.startsWith("--   ")) break;
      undo.push(line.replace(/^--\s+/, ""));
    }
    expect(undo).toHaveLength(6);
    expect(undo[0]).toBe("update public.profiles p set invite_quota = (b.value ->> p.id::text)::integer");
    // Unused invitations beyond what each member then has, cancelled as admin_set_invite_quota cancels them.
    expect(undo[2]).toMatch(/^update public\.invitations set cancelled_at = now\(\) where id in \(/);
    expect(undo[2]).toContain("private.invitations_held(i.created_by) - p.invite_quota as over");
    expect(undo[3]).toBe("insert into public.app_settings (key, value, updated_at) values ('default_invite_quota', to_jsonb(10), now())");
    expect(undo[5]).toBe("delete from public.app_settings where key = 'invite_quota_before_50';");
    expect(flat(read("supabase/tests/29_one_circle_0050.sql"))).toContain(flat(undo.join(" ")));
  });

  it("22 needs 0050, only ever lowers the cut-off to the last number given, and says how to undo it", () => {
    const t = read("supabase/production/22_close_founding.sql");
    expect(t.split("\n")[0]).toMatch(/^-- VINTAGE · production · close founding/);
    expect(code(t)).not.toMatch(/^\s*(begin|commit)\s*;/im);
    expect(t).toContain("raise exception 'Apply 0050_one_circle_at_a_time.sql first.';");
    expect(code(t)).toContain("if v_limit <= v_last then");
    expect(code(t)).toContain("update public.app_settings set value = to_jsonb(v_last), updated_at = now() where key = 'founding_member_limit';");
    expect(code(t).match(/update public\.app_settings/g)).toHaveLength(1);
    expect(t).toContain("--   update public.app_settings set value = to_jsonb(10000), updated_at = now() where key = 'founding_member_limit';");
    expect(t).toContain("Founding closed at no. %: everyone let in from now on is a member, not a founding member.");
  });
});

describe("verify 21", () => {
  const text = () => read("supabase/production/21_release_1_3_verify.sql");
  const rows = () => [...code(text()).matchAll(/select (\d+)(?: as n)?, '((?:[^']|'')*)'/g)].map((m) => [Number(m[1]), m[2]] as const);

  it("numbers its 32 rows, one each, in order, and reads only", () => {
    expect(rows().map(([n]) => n)).toEqual(Array.from({ length: 32 }, (_, i) => i + 1));
    expect(code(text())).not.toMatch(/\b(insert|update|delete)\b\s+(into\s+)?public\./i);
    expect(code(text())).toContain("select n, what, found, expected, coalesce(found = expected, false) as ok from checks order by n;");
  });

  it("holds the totals as release 1.2 left them, and the new member's allowance at 50", () => {
    const labels = new Map(rows());
    expect(labels.get(10)).toBe("policies on public");
    expect(labels.get(11)).toBe("restrictive policies on public");
    expect(labels.get(14)).toBe("the invitations a new member is given (20_invitation_allowance.sql)");
    expect(flat(code(text()))).toContain("from public.app_settings a where a.key = 'default_invite_quota'), 'missing'), '50' union all");
    expect(flat(text().replace(/^--[ \t]*/gm, ""))).toContain("Row 14 reads 50 once `20_invitation_allowance.sql` has run (before it, production's 10).");
    expect(text()).not.toMatch(/circle one|sets 3/);
    expect(flat(code(text()))).toContain("from pg_policies where schemaname = 'public' union all");
    expect(text()).toMatch(/count\(\*\)::text, '95'/);
    expect(text()).toMatch(/count\(\*\)::text, '36'/);
  });
});

describe("the harness runs them", () => {
  const runner = () => read("supabase/tests/run.mjs");

  it("runs 29, 30, 31, 32, 33 and 34, then 21 in 32 rows, after Release 1.2's block and before the staging runbook", () => {
    const r = runner();
    const at = r.indexOf('"29_one_circle_0050.sql"');
    expect(at).toBeGreaterThan(r.indexOf('const gate = join(dir, "15_house_reach_gate.sql");'));
    expect(at).toBeLessThan(r.indexOf("The staging runbook"));
    expect(r.slice(at)).toMatch(
      /^"29_one_circle_0050\.sql", "30_reviewer_posts_19\.sql", "31_refused_and_deleted_0051\.sql", "32_post_notices_0052\.sql", "33_one_person_0053\.sql", "34_closed_stays_closed_0054\.sql"\]\) \{/,
    );
    for (const file of ["29_one_circle_0050.sql", "30_reviewer_posts_19.sql", "31_refused_and_deleted_0051.sql", "32_post_notices_0052.sql", "33_one_person_0053.sql", "34_closed_stays_closed_0054.sql"]) {
      const t = read(`supabase/tests/${file}`);
      expect(t.trim().endsWith("rollback;"), file).toBe(true);
      expect(t, file).toContain("checks passed");
    }
    expect(read("supabase/tests/29_one_circle_0050.sql").match(/\\ir \.\.\/migrations\/0050_one_circle_at_a_time\.sql/g)?.length).toBeGreaterThanOrEqual(4);
    expect(read("supabase/tests/29_one_circle_0050.sql")).toContain("\\ir ../production/20_invitation_allowance.sql");
    expect(read("supabase/tests/29_one_circle_0050.sql")).toContain("\\ir ../production/22_close_founding.sql");
    expect(read("supabase/tests/30_reviewer_posts_19.sql")).toContain("\\ir ../production/19_reviewer_posts.sql");
    // 21 in both databases, every row ok; and with the review account, before 19 (row 15 f) and after it.
    expect(r.match(/rows\.length !== 32 \|\| failing\.length > 0 \|\| errors\.length > 0/g)).toHaveLength(2);
    expect(r).toContain('(l.startsWith("15|") ? l.endsWith("|f") : l.endsWith("|t"))');
    expect(r).toContain("before.length !== 32 || withPosts.length !== 32 || !beforeOk || !afterOk || errors.length > 0");
    const second = r.slice(r.indexOf('const alone = "vintage_0038_first";'));
    expect(second).toMatch(/psqlOn\(alone, \["-U", "vintage_owner", "-A", "-F", "\|", "-f", release13Verify\]/);
    // 20 before 21 in both databases, as production runs them (21's row 14 reads what 20 sets).
    expect(r).toContain('const allowance = join(here, "..", "production", "20_invitation_allowance.sql");');
    const main = r.slice(r.indexOf('"34_closed_stays_closed_0054.sql"]) {'), r.indexOf("The staging runbook"));
    const mainTwenty = main.indexOf('psql(["-U", "vintage_owner", "-q", "-f", allowance]');
    expect(mainTwenty).toBeGreaterThan(0);
    expect(mainTwenty).toBeLessThan(main.indexOf('psql(["-U", "vintage_owner", "-A", "-F", "|", "-f", release13Verify]'));
    const secondTwenty = second.indexOf('psqlOn(alone, ["-U", "vintage_owner", "-q", "-f", allowance]');
    expect(secondTwenty).toBeGreaterThan(0);
    expect(secondTwenty).toBeLessThan(second.indexOf('psqlOn(alone, ["-U", "vintage_owner", "-A", "-F", "|", "-f", release13Verify]'));
    // Verify 12 still first, in 70 rows, twice; 17 still 26, twice.
    expect(r.match(/rows\.length !== (\d+)/)?.[1]).toBe("70");
    expect(r.match(/rows\.length !== 70/g)).toHaveLength(2);
    expect(r.match(/rows\.length !== 26/g)).toHaveLength(2);
  });

  it("lets 08 know the four definer functions 0050 publishes on purpose", () => {
    const rewrite = read("supabase/tests/08_policy_rewrite.sql");
    for (const fn of ["'admin_launch()'", "'admin_set_circle(integer,text,integer)'", "'admin_mark_circle(integer,text[])'", "'admin_unmark_circle(uuid)'"]) {
      expect(rewrite, fn).toContain(fn);
    }
  });

  it("the production README names 1.3's scripts after its opening, which keeps its one exception", () => {
    const readme = flat(read("supabase/production/README.md"));
    expect(readme.slice(0, 600)).toContain("with one exception: `13_restore_unsplash_house_photos.sql` is not a step.");
    const at = readme.indexOf("## Release 1.3 (migrations 0050-0054)");
    expect(at).toBeGreaterThan(readme.indexOf("## Release 1.2 (migrations 0044-0049)"));
    const section = readme.slice(at);
    expect(section).toContain("Release 1.3's scripts run in the order of step 4's \"Release 1.3\" in `APP_STORE_LAUNCH.md`");
    for (const f of ["19_reviewer_posts.sql", "20_invitation_allowance.sql", "21_release_1_3_verify.sql", "22_close_founding.sql", "23_shared_links_until.sql"]) {
      expect(section, f).toContain(f);
    }
    expect(section).toContain("the day circle two opens");
    // Row 14 as 21's header says it: 50, and nothing about a later 3.
    expect(section).toContain("Every `ok` must read true. Row 14 reads 50.");
    expect(section).toContain("every member is given 50 invitations: new members from now on, and every approved member who is not a house account and has fewer is raised to 50.");
    expect(section).not.toMatch(/circle one joins|sets 3/);
    expect(flat(read("APP_STORE_LAUNCH.md"))).not.toContain("row 14 reads 3");
  });
});

describe("0052, one notice of new photographs an hour, as every migration is written", () => {
  const FILE = "supabase/migrations/0052_one_notice_of_new_photographs_an_hour.sql";
  const text = () => read(FILE);
  const sqlOnly = () => code(text());
  /** The header's words, its comment marks taken out. */
  const said = () => flat(text().replace(/^--[ \t]*/gm, ""));
  const ROLLBACK = [
    "select cron.unschedule(jobid) from cron.job where jobname = 'vintage-post-digest';",
    "drop function if exists public.post_notice_digest(integer);",
    "drop function if exists public.post_notice_claim(uuid, uuid[]);",
    "drop table if exists private.post_notices;",
  ];

  it("opens with its name, says what, why, what does not change, what is kept, security, order and its way back; lock_timeout first; no transaction", () => {
    expect(text().split("\n")[0]).toBe("-- VINTAGE · 0052 · one notice of new photographs an hour");
    for (const words of ["-- What.", "-- Why.", "-- Not changed.", "-- What is kept.", "-- Security.", "-- Order.", "-- Rollback"]) {
      expect(text(), words).toContain(words);
    }
    expect(sqlOnly().trim().startsWith("set local lock_timeout = '5s';")).toBe(true);
    expect(sqlOnly()).not.toMatch(/^\s*(begin|commit)\s*;/im);
    // Activity is untouched, and the per-member switch still decides.
    expect(sqlOnly()).not.toMatch(/public\.activity/);
    expect(said()).toContain("a new photograph files no Activity row, and still files none.");
    expect(said()).toContain('"mara posted 4 photographs."');
  });

  it("keeps three times a member, in private, out of the API, gone with the account", () => {
    const t = sqlOnly();
    expect(t).toContain(
      "create table if not exists private.post_notices (\n  follower_id  uuid primary key references public.profiles (id) on delete cascade,\n  told_at      timestamptz not null,\n  told_through timestamptz not null,\n  owed_since   timestamptz\n);",
    );
    expect(t).toContain("create index if not exists post_notices_due_idx on private.post_notices (told_at) where owed_since is not null;");
    expect(t).toContain("alter table private.post_notices enable row level security;");
    expect(t).toContain("revoke all on private.post_notices from public, anon, authenticated;");
    expect(t).not.toMatch(/create policy/);
    expect(t).not.toMatch(/create table if not exists public\./);
  });

  it("both functions run as their owner with an empty search path, for the service role alone", () => {
    const t = sqlOnly();
    for (const [name, sig] of [
      ["post_notice_claim(p_post uuid, p_followers uuid[])", "post_notice_claim(uuid, uuid[])"],
      ["post_notice_digest(p_limit integer)", "post_notice_digest(integer)"],
    ]) {
      const at = t.indexOf(`create or replace function public.${name}`);
      expect(at, name).toBeGreaterThan(0);
      const head = t.slice(at, t.indexOf("as $$", at));
      expect(head, name).toMatch(/volatile\s+security definer\s+set search_path = ''/);
      expect(t, sig).toContain(`revoke execute on function public.${sig} from public, anon, authenticated;\ngrant execute on function public.${sig} to service_role;`);
    }
    expect(t).not.toMatch(/grant [^;]* to [^;]*\b(anon|authenticated)\b/i);
  });

  it("tells now only those told nothing in the last hour and owed nothing, as from an hour back at most, and owes the rest", () => {
    const t = sqlOnly();
    const body = t.slice(t.indexOf("create or replace function public.post_notice_claim("), t.indexOf("revoke execute on function public.post_notice_claim"));
    expect(body).toContain("select greatest(p.created_at, now() - interval '1 hour') into v_at from public.posts p where p.id = p_post;");
    expect(body).toContain("where exists (select 1 from public.profiles pr where pr.id = f.id)");
    expect(body).toMatch(/on conflict \(follower_id\) do update\s+set told_at = now\(\), told_through = greatest\(n\.told_through, excluded\.told_through\)\s+where n\.told_at <= now\(\) - interval '1 hour' and n\.owed_since is null/);
    expect(body).toMatch(/set owed_since = coalesce\(n\.owed_since, now\(\)\)\s+where n\.follower_id = any \(p_followers\)\s+and not \(n\.follower_id = any \(v_now\)\)/);
  });

  it("the digest takes those due, counts only what a notice may count, and names at most two", () => {
    const t = sqlOnly();
    const body = t.slice(t.indexOf("create or replace function public.post_notice_digest("), t.indexOf("revoke execute on function public.post_notice_digest"));
    expect(body).toContain("returns table (follower_id uuid, names text[], authors integer, photographs integer, films integer)");
    expect(body).toMatch(/where n\.owed_since is not null\s+and n\.told_at <= now\(\) - interval '1 hour'\s+order by n\.owed_since, n\.follower_id\s+limit least\(greatest\(coalesce\(p_limit, 1\), 1\), 1000\)\s+for update skip locked/);
    for (const words of [
      "join public.follows f on f.follower_id = d.follower_id and f.status = 'accepted'",
      "where p.created_at > d.told_through",
      "and p.created_at <= now()",
      "and p.notified_at is not null",
      "and p.removed_at is null",
      "and a.status = 'approved'",
      "and not a.is_house",
      "where (b.blocker_id = d.follower_id and b.blocked_id = p.author_id)",
      "or (b.blocker_id = p.author_id and b.blocked_id = d.follower_id))",
      "(array_agg(l.username order by l.at desc, l.username))[1:2] as names",
      "set told_at = now(), told_through = greatest(n.told_through, s.through), owed_since = null",
    ]) {
      expect(body, words).toContain(words);
    }
    // Owed nothing that is still there: owed cleared, its last notice left as it was.
    expect(body).toMatch(/cleared as \(\s*update private\.post_notices n\s+set owed_since = null\s+from due d\s+where n\.follower_id = d\.follower_id\s+and not exists \(select 1 from summary s where s\.follower_id = d\.follower_id\)/);
  });

  it("asks the push function every ten minutes, only when someone is due", () => {
    expect(sqlOnly()).toContain(
      "select cron.schedule('vintage-post-digest', '*/10 * * * *', $$select public.push_event('post_digest', null) where exists (select 1 from private.post_notices n where n.owed_since is not null and n.told_at <= now() - interval '1 hour')$$);",
    );
  });

  it("writes its way back in its header, safe to run twice, and the harness runs those lines as written, twice", () => {
    const back = text().slice(text().indexOf("-- Rollback"), text().indexOf("set local lock_timeout"));
    for (const line of ROLLBACK) expect(back, line).toContain(`--   ${line}`);
    expect(flat(back.replace(/^--[ \t]*/gm, ""))).toContain("Version 6 then tells every follower of every photograph at once again (its fallback)");
    const test = read("supabase/tests/32_post_notices_0052.sql");
    const twice = ROLLBACK.join("\n") + "\n" + ROLLBACK.join("\n") + "\n";
    expect(test).toContain(twice);
    expect(test.match(/\\ir \.\.\/migrations\/0052_one_notice_of_new_photographs_an_hour\.sql/g)).toHaveLength(3);
    for (const words of [
      "OK:d52.fia:{d52.ben}:1:1:0",
      "OK:d52.fia:{d52.cy,d52.ana}:2:3:1",
      "OK:d52.fia:{d52.ben,d52.cy}:3:3:0",
      '{"id": null, "kind": "post_digest"}',
      "vintage-post-digest|*/10 * * * *",
      "told 61m|through 90s|owes nothing",
      "told 61m|through 3600s|owes nothing",
      "NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE,NO PRIVILEGE",
    ]) {
      expect(test, words).toContain(words);
    }
  });

  it("verify 21 reads 0052 in rows 22 to 24, and row 8 asks of its two functions too", () => {
    const t = read("supabase/production/21_release_1_3_verify.sql");
    const rows = new Map([...code(t).matchAll(/select (\d+)(?: as n)?, '((?:[^']|'')*)'/g)].map((m) => [Number(m[1]), m[2]] as const));
    expect(rows.get(22)).toBe("0052: post_notice_claim and post_notice_digest run as their owner with an empty search path, for the service role alone");
    expect(rows.get(23)).toBe("0052: post_notices is in private, out of the API: row-level security on, nothing for members or visitors");
    expect(rows.get(24)).toBe("0052: the digest job");
    expect(flat(code(t))).toContain("'admin_delete_account', 'finish_account_deletion', 'post_notice_claim', 'post_notice_digest',");
    expect(t).toContain("'vintage-post-digest|*/10 * * * *'");
    expect(t).toContain("to_regclass('private.post_notices')");
  });

  it("declares both functions as the push function's alone, and the app calls neither", () => {
    const db = read("src/types/db.ts");
    expect(db).toContain("post_notice_claim: { Args: { p_post: string; p_followers: string[] }; Returns: string[] };");
    expect(db).toMatch(/post_notice_digest: \{\s*Args: \{ p_limit: number \};/);
    for (const dir of ["src", "app"]) {
      const grep = (rel: string): string[] =>
        readdirSync(path.join(root, rel)).flatMap((f) => {
          const full = `${rel}/${f}`;
          return statSync(path.join(root, full)).isDirectory() ? grep(full) : /\.(ts|tsx)$/.test(f) ? [full] : [];
        });
      for (const file of grep(dir)) {
        if (file === "src/types/db.ts") continue;
        expect(read(file), file).not.toMatch(/post_notice_(claim|digest)/);
      }
    }
  });

  it("the Privacy Policy says what is kept, and the website's copy says the same", async () => {
    const { PRIVACY_POLICY } = await import("@/legal/documents");
    const words =
      "Since release 1.3, whichever version of the app you use, notices of new photographs come at most once an hour: the first at once, and the rest together in one notice an hour later. For this we keep, with your account, when you were last sent one, up to when it told you, and since when another has been waiting, with the new photographs it is to count until it is sent, and nothing else. These are deleted with your account.";
    const token = PRIVACY_POLICY.slice(PRIVACY_POLICY.indexOf("\n\nDevice token. "), PRIVACY_POLICY.indexOf("\n\nSharing outside VINTAGE. "));
    expect(token).toContain("It is deleted when you sign out. " + words);
    expect(read("public/privacy.html")).toContain("since when another has been waiting, with the new photographs it is to count until it is sent, and nothing else. These are deleted with your account.");
    // The notices are the server's, on every build: never "from version 1.3", which means the 1.3 app alone.
    expect(token).not.toContain("From version 1.3, notices");
    const guide = flat(read("APP_STORE_LAUNCH.md"));
    expect(guide).toContain('take out of the Privacy Policy\'s "Device token." paragraph everything from "Since release 1.3, whichever version of the app you use, notices of new photographs come at most once an hour" to its end.');
    expect(guide).toContain('**0054:** take out of the Privacy Policy\'s "Device token." paragraph ", with the new photographs it is to count until it is sent", and out');
  });
});
