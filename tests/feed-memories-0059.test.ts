import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FEED_MEMORIES_MAX } from "@/utils/feedMemories";

/**
 * 0059 (one year ago today), read as a file: its header says what, why,
 * what older builds see, who may call what, and the way back, as 0057 and
 * 0058 do; it is applied as the others are (lock_timeout first, no
 * transaction of its own); feed_memories is the feed's own read (feed_page,
 * 0025): as the caller, under every policy, their own posts and those of
 * the members they follow, live ones, planned with the values in hand; of
 * those, the posts of today's date in an earlier year in the caller's zone
 * (one PostgreSQL knows, else UTC), newest first, six at most, the feed's
 * own rows, read a year at a time, newest first, back to the oldest post of
 * the caller's own feed, and no further than six; the days asked for are
 * pure date arithmetic, with 29 February's
 * rule; members only, nothing for a signed-out visitor; nothing else
 * changes (no table, policy, row-level security or other grant; the member
 * numbers untouched); its way back is the one its header lists; and its own
 * harness runs after 0058's, applies it again twice, and rolls back. What
 * PostgreSQL makes of it is supabase/tests/39_feed_memories_0059.sql.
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

const MIGRATION = "supabase/migrations/0059_one_year_ago_today.sql";
const ROLLBACK = "supabase/tests/0059_rollback.sql";
const HARNESS = "supabase/tests/39_feed_memories_0059.sql";

const text = read(MIGRATION);
const header = text.slice(0, text.indexOf("set local lock_timeout"));
const headerWords = flat(header.replace(/^--[ \t]?/gm, ""));
const body = sqlCode(text.slice(header.length));
const back = sqlCode(read(ROLLBACK));
const feedPage = sqlCode(read("supabase/migrations/0025_feed_page.sql"));

/** A function's whole statement, from create to its closing $$;. */
function fn(sql: string, name: string): string {
  const at = sql.indexOf(`create or replace function ${name}(`);
  expect(at, name).toBeGreaterThanOrEqual(0);
  const open = sql.indexOf("$$", at);
  const close = sql.indexOf("$$;", open + 2);
  return sql.slice(at, close + 3);
}

const memories = fn(body, "public.feed_memories");
const days = fn(body, "private.memory_days");

/** The way back, in its order: the header lists these, and the rollback file runs them. */
const WAY_BACK = ["drop function if exists public.feed_memories(text);", "drop function if exists private.memory_days(date, integer);"];

describe("0059's header", () => {
  it("is the file's own, and says what, why, what older builds see, security and the way back", () => {
    expect(text.split("\n")[0]).toBe("-- VINTAGE · 0059 · one year ago today");
    for (const section of ["What.", "Why.", "Older builds (1.1 to 1.4, builds 75 to 78).", "Security.", "lock_timeout, as in 0023.", "Rollback."]) {
      expect(headerWords, section).toContain(section);
    }
    expect(headerWords).toContain("public.feed_memories(p_tz text): the posts of the caller's own home feed that went up on today's date in an earlier year");
    expect(headerWords).toContain("A post of 29 February is remembered on 28 February in a year that has no 29th; in a year that has one, on the 29th.");
    expect(headerWords).toContain("one listed in pg_timezone_names, and otherwise (unknown, empty, null, longer than 64 characters) UTC");
    expect(headerWords).toContain("It returns the feed's own rows (setof public.posts)");
    // The owner's words, and where the app reads it.
    expect(headerWords).toContain("\"posts that are from a year ago today should show up on the feed in a unique way");
    expect(headerWords).toContain("src/hooks/useFeedMemories.ts");
    // A build that reaches members first: no memories, no error.
    expect(headerWords).toContain("until this file is applied, the answer is \"no such function\", which build 79 reads as no memories (src/api/memories.ts)");
    expect(headerWords).toContain("feed_memories is SECURITY INVOKER, as feed_page is");
    expect(headerWords).toContain("No table, column, row, policy or other grant is touched; no row-level security is changed. The member numbers and their sequence are not read.");
  });

  it("lists its way back exactly as the rollback file runs it, and nothing else", () => {
    const listed = header
      .split("\n")
      .map((l) => l.replace(/^--\s*/, "").trim())
      .filter((l) => l.startsWith("drop "));
    expect(listed).toEqual(WAY_BACK);
    const ran = back
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("set local"));
    expect(ran).toEqual(WAY_BACK);
    expect(back).toMatch(/^\s*set local lock_timeout = '5s';/);
    expect(read(ROLLBACK).split("\n")[0]).toBe("-- VINTAGE · undo 0059 (one year ago today), should it ever be wanted");
  });
});

describe("0059 is applied as the others are", () => {
  it("sets lock_timeout first, and has no transaction of its own", () => {
    expect(body.trimStart().startsWith("set local lock_timeout = '5s';")).toBe(true);
    expect(body).not.toMatch(/^\s*(begin|commit|rollback)\s*;/im);
  });

  it("is idempotent: both functions replaced, their grants restated", () => {
    const creates = body.match(/create (or replace )?function [a-z_.]+\(/g) ?? [];
    expect(creates).toEqual(["create or replace function private.memory_days(", "create or replace function public.feed_memories("]);
    expect(body).not.toMatch(/create (table|index|policy|trigger|type|schema|sequence|view)\b/i);
  });
});

describe("feed_memories is the feed's own read", () => {
  it("runs as the caller, stable, with an empty search_path, and gives the feed's own rows", () => {
    expect(memories).toMatch(
      /create or replace function public\.feed_memories\(p_tz text\)\nreturns setof public\.posts\nlanguage plpgsql\nstable\nsecurity invoker\nset search_path = ''\nas \$\$/,
    );
    expect(feedPage).toMatch(/returns setof public\.posts\nlanguage plpgsql\nstable\nsecurity invoker/);
    expect(body).not.toMatch(/security definer/i);
  });

  it("gives nothing to a caller with no member, and reads the zone PostgreSQL knows, else UTC", () => {
    expect(memories).toMatch(/v_me\s+uuid := auth\.uid\(\);/);
    expect(memories).toMatch(/if v_me is null then\s*return;\s*end if;/);
    expect(memories).toMatch(/v_tz\s+text := 'UTC';/);
    expect(memories).toMatch(
      /if p_tz is not null and char_length\(p_tz\) between 1 and 64\s+and exists \(select 1 from pg_catalog\.pg_timezone_names z where z\.name = p_tz\) then\s+v_tz := p_tz;\s+end if;/,
    );
    expect(memories).toMatch(/v_today := \(now\(\) at time zone v_tz\)::date;/);
  });

  it("reads who the caller follows as feed_page does, and their posts and the caller's own, live ones only", () => {
    const follows = /select coalesce\(array_agg\(f\.followee_id\), '\{\}'::uuid\[\]\) \|\| v_me\s+into v_authors\s+from public\.follows f\s+where f\.follower_id = v_me\s+and f\.status = 'accepted';/;
    expect(memories).toMatch(follows);
    expect(feedPage).toMatch(follows);
    expect(memories).toMatch(/where p\.removed_at is null\s+and p\.author_id = any \(\$1\)/);
    expect(feedPage).toMatch(/where p\.removed_at is null\s+and p\.author_id = any \(\$1\)/);
  });

  it("asks for each year's day as times, local midnight to the next, a year at a time, each planned with its own values in hand", () => {
    expect(memories).toMatch(/from private\.memory_days\(v_today, extract\(year from \(v_oldest at time zone v_tz\)\)::integer\) d;/);
    expect(memories).toMatch(/array_agg\(d\.from_day::timestamp at time zone v_tz order by d\.from_day desc\)/);
    expect(memories).toMatch(/array_agg\(d\.to_day::timestamp at time zone v_tz order by d\.from_day desc\)/);
    expect(memories).toMatch(/for v_i in 1 \.\. coalesce\(cardinality\(v_from\), 0\) loop\s+return query execute/);
    expect(memories).toMatch(/and p\.author_id = any \(\$1\)\s+and p\.created_at >= \$2\s+and p\.created_at < \$3/);
    expect(memories).toMatch(/using v_authors, v_from\[v_i\], v_to\[v_i\], v_left;/);
    // Never the whole feed read at once with the days as a filter on it (what 0025 took out of feed_page).
    expect(memories).not.toMatch(/join unnest\(/);
    expect(memories.match(/return query execute/g)).toHaveLength(1);
  });

  it("gives the newest first, six at most, Home's own limit, and stops reading once six are found", () => {
    expect(memories).toMatch(/v_left\s+integer := 6;/);
    expect(memories).toMatch(/order by p\.created_at desc, p\.id desc\s+limit \$4'/);
    expect(memories).toMatch(
      /get diagnostics v_found = row_count;\s+v_left := v_left - v_found;\s+exit when v_left <= 0;\s+end loop;/,
    );
    expect(FEED_MEMORIES_MAX).toBe(6);
  });

  it("goes back to the oldest live post of the caller's own feed, one look a member, through the same policies", () => {
    expect(memories).toMatch(
      /select min\(o\.created_at\)\s+into v_oldest\s+from unnest\(v_authors\) as a\(id\)\s+cross join lateral \(\s+select p\.created_at\s+from public\.posts p\s+where p\.author_id = a\.id\s+and p\.removed_at is null\s+order by p\.created_at\s+limit 1\s+\) o;/,
    );
    // Who is read is known first, and the club's oldest post is never looked for.
    expect(memories.indexOf("into v_authors")).toBeLessThan(memories.indexOf("into v_oldest"));
    expect(memories).not.toMatch(/where p\.removed_at is null\s+order by p\.created_at\s+limit 1;/);
    expect(headerWords).toContain("from last year back to the year of the oldest live post of the caller's own feed (a hundred years at most)");
  });
});

describe("the days asked for", () => {
  it("are pure date arithmetic: dates in, dates out, as the caller, with an empty search_path", () => {
    expect(days).toMatch(
      /create or replace function private\.memory_days\(p_today date, p_since integer\)\nreturns table \(from_day date, to_day date\)\nlanguage plpgsql\nimmutable\nset search_path = ''\nas \$\$/,
    );
    expect(days).not.toMatch(/\bfrom public\.|\bselect\b/);
  });

  it("are last year's back to the oldest year, a hundred years at most, newest first", () => {
    expect(days).toMatch(/for v_y in reverse \(v_year - 1\) \.\. greatest\(coalesce\(p_since, v_year\), v_year - 100\) loop/);
  });

  it("keep 29 February for the years that had one, and give it to the 28th of a year that has none", () => {
    expect(days).toMatch(/v_leap := v_y % 4 = 0 and \(v_y % 100 <> 0 or v_y % 400 = 0\);/);
    expect(days).toMatch(
      /if v_month = 2 and v_day = 29 then\s+continue when not v_leap;\s+from_day := make_date\(v_y, 2, 29\);\s+to_day := from_day \+ 1;/,
    );
    expect(days).toMatch(
      /elsif v_month = 2 and v_day = 28\s+and not \(v_year % 4 = 0 and \(v_year % 100 <> 0 or v_year % 400 = 0\)\) then\s+from_day := make_date\(v_y, 2, 28\);\s+to_day := make_date\(v_y, 3, 1\);/,
    );
    expect(days).toMatch(/else\s+from_day := make_date\(v_y, v_month, v_day\);\s+to_day := from_day \+ 1;\s+end if;/);
  });
});

describe("who may call what", () => {
  it("members only, both of them; a signed-out visitor neither", () => {
    const grants = body.match(/^(grant|revoke)\b[^;]*;/gm) ?? [];
    expect(grants).toEqual([
      "revoke execute on function private.memory_days(date, integer) from public, anon, authenticated;",
      "grant execute on function private.memory_days(date, integer) to authenticated;",
      "revoke execute on function public.feed_memories(text) from public, anon, authenticated;",
      "grant execute on function public.feed_memories(text) to authenticated;",
    ]);
    expect(body).not.toMatch(/to (public|anon)\b/i);
  });

  it("changes no table, policy, row-level security or other grant, and leaves the member numbers alone", () => {
    expect(body).not.toMatch(/\b(alter|drop) (table|policy|function)\b/i);
    expect(body).not.toMatch(/row level security|\bpolicy\b/i);
    expect(body).not.toMatch(/\b(insert into|update|delete from)\b/i);
    expect(body).not.toMatch(/member_no|assign_member_no|_seq\b|nextval|setval/i);
  });
});

describe("0059's own harness (supabase/tests/39_feed_memories_0059.sql)", () => {
  const harness = read(HARNESS);
  const runner = read("supabase/tests/run.mjs");

  it("runs after 0058's, before the staging runbook", () => {
    expect(runner).toContain('for (const file of ["39_feed_memories_0059.sql"]) {');
    expect(runner.indexOf('"39_feed_memories_0059.sql"')).toBeGreaterThan(runner.indexOf('"38_keys_0058.sql"'));
    expect(runner.indexOf('"39_feed_memories_0059.sql"')).toBeLessThan(runner.indexOf("The staging runbook is SQL a person pastes by hand"));
  });

  it("is one transaction that rolls back", () => {
    const sql = sqlCode(harness).trim();
    expect(sql.startsWith("begin;")).toBe(true);
    expect(sql.endsWith("rollback;")).toBe(true);
    expect(harness).toMatch(/raise exception '% 0059 memories checks FAILED', v_failed;/);
    expect(harness).toMatch(/raise notice '0059 memories checks passed';/);
  });

  it("checks against the feed itself, in several zones, and the days on fixed dates", () => {
    expect(harness).toMatch(/select f\.id from public\.feed_page\(100\) f/);
    for (const zone of ["UTC", "Pacific/Kiritimati", "Pacific/Pago_Pago", "Asia/Kolkata", "America/Los_Angeles", "Europe/Lisbon"]) {
      expect(harness, zone).toContain(`('${zone}')`);
    }
    for (const today of ["2027-02-28", "2028-02-29", "2028-02-28", "2026-03-01", "2026-12-31", "2226-06-01"]) {
      expect(harness, today).toContain(`'${today}'`);
    }
    expect(harness).toContain("'a signed-out visitor cannot ask', 'DENIED'");
  });

  it("takes 0059 away by its way back, twice, and applies it again, twice", () => {
    expect(harness.match(/^\\ir 0059_rollback\.sql$/gm)).toHaveLength(2);
    expect(harness.match(/^\\ir \.\.\/migrations\/0059_one_year_ago_today\.sql$/gm)).toHaveLength(2);
    expect(harness.indexOf("\\ir 0059_rollback.sql")).toBeLessThan(harness.indexOf("\\ir ../migrations/0059_one_year_ago_today.sql"));
    // Asked for once it is gone: "no such function", which the app reads as no memories.
    expect(harness).toContain("'ERROR:42883'");
  });
});

describe("the app and the database name the same function", () => {
  it("by its name and its one argument", () => {
    expect(read("src/api/memories.ts")).toMatch(/export const FEED_MEMORIES = "feed_memories";/);
    expect(read("src/api/memories.ts")).toMatch(/\.rpc\(FEED_MEMORIES, \{ p_tz: day\.tz \}\)/);
    expect(read("src/types/db.ts")).toMatch(/feed_memories: \{\s*Args: \{ p_tz: string \};\s*Returns: PostRow\[\];\s*\};/);
  });
});

describe("never a house account's", () => {
  it("leaves out the house accounts' posts, whose sample dates are made up", () => {
    expect(body).toMatch(
      /select coalesce\(array_agg\(a\.id\), '\{\}'::uuid\[\]\)\s+into v_authors\s+from unnest\(v_authors\) as a\(id\)\s+where not exists \(select 1 from public\.profiles pr where pr\.id = a\.id and pr\.is_house\);/,
    );
    // Before the oldest post is looked for, so the years are the members' own.
    expect(body.indexOf("pr.is_house")).toBeLessThan(body.indexOf("into v_oldest"));
    const harness = read("supabase/tests/39_feed_memories_0059.sql");
    expect(harness).toMatch(/'g9 1y house'/);
    expect(harness).toMatch(/set is_house = true where id = 'e5900000-0000-4000-8000-000000000009'/);
  });
});
