import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { adminKey } from "../supabase/functions/push/logic";

/**
 * 0043: Supabase's legacy anon and service_role keys stop working at the
 * end of 2026. The push function reads the database with the project's
 * secret key, runs with the platform's JWT check off, and the database
 * asks it with the push hook's secret and no key. What the database sends
 * is proven on PostgreSQL by npm run test:rls (supabase/tests/22_push_0043.sql);
 * this holds the files to it.
 */
const root = path.resolve(import.meta.dirname, "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const sqlCode = (sql: string) => sql.replace(/--[^\n]*/g, "");
const noComments = (ts: string) => ts.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const FILE = "supabase/migrations/0043_push_without_the_legacy_key.sql";

describe("adminKey: the key the push function reads the database with", () => {
  it("takes the project's secret key named default", () => {
    expect(adminKey(JSON.stringify({ default: "sb_secret_one", other: "sb_secret_two" }), "eyJ.legacy")).toEqual({
      key: "sb_secret_one",
      kind: "secret",
    });
  });

  it("takes another secret key when none is named default: each has the same rights", () => {
    expect(adminKey(JSON.stringify({ automations: "sb_secret_two" }), "eyJ.legacy")).toEqual({ key: "sb_secret_two", kind: "secret" });
    expect(adminKey(JSON.stringify({ default: "", automations: "sb_secret_two" }), undefined)).toEqual({ key: "sb_secret_two", kind: "secret" });
  });

  it("falls back to the legacy service key only when there is no secret key", () => {
    for (const none of [undefined, null, "", "{}", "not json", "[]", '["sb_secret_x"]', '{"default": 12}', '{"default": "  "}', "null"]) {
      expect(adminKey(none, "eyJ.legacy"), String(none)).toEqual({ key: "eyJ.legacy", kind: "legacy" });
    }
  });

  it("says none when it has neither, rather than a key that is not one", () => {
    expect(adminKey(undefined, undefined)).toEqual({ key: "", kind: "none" });
    expect(adminKey("{}", "")).toEqual({ key: "", kind: "none" });
    expect(adminKey("{}", "   ")).toEqual({ key: "", kind: "none" });
  });
});

describe("the push function, version 4", () => {
  const fn = () => noComments(read("supabase/functions/push/index.ts"));

  it("reads the database with the secret key first, the legacy service key after", () => {
    expect(fn()).toMatch(
      /const dbKey = adminKey\(Deno\.env\.get\("SUPABASE_SECRET_KEYS"\), Deno\.env\.get\("SUPABASE_SERVICE_ROLE_KEY"\)\);/,
    );
    expect(fn()).toMatch(/const admin = createClient\(\s*Deno\.env\.get\("SUPABASE_URL"\) \?\? "",\s*dbKey\.key,/);
    // The legacy service key is read in one place: as adminKey's fallback.
    expect(fn().match(/Deno\.env\.get\("SUPABASE_SERVICE_ROLE_KEY"\)/g)).toHaveLength(1);
    expect(fn().indexOf("const dbKey = adminKey(")).toBeLessThan(fn().indexOf("const admin = createClient("));
  });

  it("says which key it has, and never the key", () => {
    const logs = [...fn().matchAll(/console\.(log|warn|error)\(([^;]*)\);/g)].map((m) => m[2]);
    const keyLogs = logs.filter((l) => /key/i.test(l));
    expect(keyLogs.length).toBeGreaterThanOrEqual(3);
    for (const l of logs) expect(l).not.toMatch(/dbKey\.key|Deno\.env/);
    expect(fn()).toMatch(/if \(dbKey\.kind === "secret"\) console\.log\("push: the database key is the project's secret key"\);/);
  });

  it("still refuses any call without the hook's secret before anything else", () => {
    const serve = fn().slice(fn().indexOf("Deno.serve("));
    const check = serve.indexOf("if (!(await hookSecret.admits(given)))");
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(serve.indexOf("await req.json()"));
  });

  it("keeps the environment out of logic.ts, and no key in either file", () => {
    expect(read("supabase/functions/push/logic.ts")).not.toMatch(/Deno\.env/);
    for (const f of ["supabase/functions/push/index.ts", "supabase/functions/push/logic.ts", "supabase/config.toml", FILE]) {
      expect(read(f), f).not.toMatch(/sb_secret_[A-Za-z0-9]|sb_publishable_[A-Za-z0-9]|eyJhbGciOi/);
    }
  });

  it("runs with the platform's JWT check off, in the config and in the deploy command", () => {
    expect(read("supabase/config.toml")).toMatch(/\n\[functions\.push\]\nverify_jwt = false\n/);
    const doc = read("APP_STORE_LAUNCH.md");
    expect(doc).toContain("`npx supabase functions deploy push --project-ref scfwowqsqrnzpknzurmm --no-verify-jwt`");
    expect(doc).not.toMatch(/functions deploy push --project-ref scfwowqsqrnzpknzurmm`/);
  });

  it("is run in the guide only after version 4 is live, and the guide says how to tell", () => {
    const flat = (s: string) => s.replace(/\s+/g, " ");
    const doc = flat(read("APP_STORE_LAUNCH.md"));
    expect(doc).toContain("every later file, in number order, **except `0043_push_without_the_legacy_key.sql`**, which waits for item 5");
    expect(doc).toContain("Deploy version 4 **first**, then run 0043");
    expect(doc).toContain("\"the database key is the project's secret key\"");
    expect(doc).toContain("`--no-verify-jwt` takes 0043's calls as they are");
    expect(flat(read(FILE).replace(/^-- ?/gm, ""))).toContain("redeploy version 3 (the repository's push function before 0043) WITH the JWT check off (--no-verify-jwt)");
  });
});

describe("0043: push_event asks with the secret and no key", () => {
  const sql = () => sqlCode(read(FILE));
  const fnBody = () => sql().slice(sql().indexOf("create or replace function public.push_event"));

  it("replaces push_event with one that sends the secret, and no Authorization or key", () => {
    expect(sql().match(/create or replace function public\.push_event\(p_kind text, p_id uuid\)/g)).toHaveLength(1);
    expect(fnBody()).toMatch(/language plpgsql volatile security definer set search_path = public, extensions/);
    expect(fnBody()).toMatch(
      /headers := jsonb_build_object\(\s*'Content-Type', 'application\/json',\s*'x-push-secret', v_hook->>'secret'\s*\),/,
    );
    expect(fnBody()).not.toMatch(/Authorization|apikey|v_hook->>'key'|Bearer/);
    expect(fnBody()).toMatch(/body {4}:= jsonb_build_object\('kind', p_kind, 'id', p_id\),\s*timeout_milliseconds := 5000/);
  });

  it("asks nothing without an address or a secret", () => {
    expect(fnBody()).toMatch(
      /if v_hook is null\s+or coalesce\(v_hook->>'url', ''\) = ''\s+or coalesce\(v_hook->>'secret', ''\) = '' then\s+return;/,
    );
  });

  it("never fails its caller, and says so in the log", () => {
    expect(fnBody()).toMatch(/exception when others then\s+raise warning 'push_event\(%, %\) could not ask the push function: %', p_kind, p_id, sqlerrm;\s+end;/);
  });

  it("leaves it nobody's to call, touches nothing else, and gives its way back", () => {
    expect(sql()).toContain("revoke execute on function public.push_event(text, uuid) from public, anon, authenticated;");
    expect(sql()).not.toMatch(/\bgrant\b|\bdrop\b|\bdelete\b|\bupdate\b|\binsert\b|alter table|create policy/i);
    const header = read(FILE);
    expect(header).toContain("deploy version 4 of the push function (JWT check off) first");
    expect(header).toContain("0040_blocks_messages_and_files.sql again");
  });

  it("is proven by the policy harness, after 0042's test", () => {
    const runner = read("supabase/tests/run.mjs");
    expect(runner).toMatch(/"21_likes_0042\.sql",\s+"22_push_0043\.sql",\s+\]\) \{/);
    const test = read("supabase/tests/22_push_0043.sql");
    expect(test.match(/\\ir \.\.\/migrations\/0043_push_without_the_legacy_key\.sql/g)).toHaveLength(3);
    expect(test).toContain("\\ir ../migrations/0040_blocks_messages_and_files.sql");
    expect(test.trim().endsWith("rollback;")).toBe(true);
  });
});
