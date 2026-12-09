import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PURGE_BUCKETS, purgeBatches } from "../supabase/functions/push/logic";

/**
 * Push function version 6 (release 1.3): the purge door. An account the
 * admins delete (0051, admin_delete_account) is suspended at once; this
 * door removes its files from the three buckets a member owns, then has
 * the database delete the account (finish_account_deletion, the service
 * role's alone). What the door does to storage is the platform's; what is
 * decided here is pure (logic.ts) and tested as such, and the function's
 * source is held to its shape.
 */

const root = path.join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const noComments = (s: string) => s.replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("the purge door's pure parts", () => {
  it("empties the three buckets a member owns, the ones the app empties for a member's own deletion, and never held", () => {
    expect([...PURGE_BUCKETS]).toEqual(["media", "thumbnails", "avatars"]);
    const buckets = read("src/api/account.ts").match(/const BUCKETS: Bucket\[\] = \[([^\]]+)\]/)?.[1];
    expect(buckets?.split(",").map((b) => b.trim().replace(/"/g, ""))).toEqual([...PURGE_BUCKETS]);
    expect(PURGE_BUCKETS as readonly string[]).not.toContain("held");
  });

  it("removes a folder's files a hundred at a time, each once", () => {
    const names = Array.from({ length: 250 }, (_, i) => `u/${i}.jpg`);
    const batches = purgeBatches(names);
    expect(batches.map((b) => b.length)).toEqual([100, 100, 50]);
    expect(batches.flat()).toEqual(names);
    expect(purgeBatches(["u/a.jpg", "u/a.jpg", "u/b.jpg"])).toEqual([["u/a.jpg", "u/b.jpg"]]);
    expect(purgeBatches([])).toEqual([]);
    expect(purgeBatches(names, 1000)).toHaveLength(1);
  });
});

describe("the push function, version 6", () => {
  const fn = () => read("supabase/functions/push/index.ts");
  const code = () => noComments(fn());
  const purge = () => code().slice(code().indexOf("async function handlePurge("));

  it("has eight doors, and says so, with its way back", () => {
    expect(fn()).toContain("// One function, eight doors:");
    expect(fn()).toContain('//   { kind: "purge", id }     an account the admins delete (0051)');
    expect(code()).toMatch(/type Kind = "activity" \| "post" \| "report" \| "memories" \| "hold" \| "release" \| "unhold" \| "purge";/);
    const cases = [...code().matchAll(/case "(\w+)":\s+return json\(await handle\w+\(/g)].map((m) => m[1]);
    expect(cases).toEqual(["activity", "post", "report", "memories", "hold", "release", "unhold", "purge"]);
    expect(code()).toMatch(/case "purge":\s+return json\(await handlePurge\(String\(payload\.id \?\? ""\)\)\);/);
    // The way back is version 5, the 1.2 branch's, only after 0051's job is stopped.
    expect(fn()).toContain("// Version 6 (release 1.3): the purge door. The way back is version 5, the\n// repository's push function at 7fd2fd0");
    expect(fn()).toContain("// (--no-verify-jwt), and only after 0051's job (vintage-deletion-retry)\n// is unscheduled");
  });

  it("touches only an account whose deletion is recorded and not done, before it lists anything", () => {
    const src = purge();
    expect(src).toMatch(/\.from\("account_deletions"\)\s*\.select\("profile_id, done_at"\)\s*\.eq\("profile_id", id\)\s*\.maybeSingle\(\);/);
    const refused = src.indexOf('if (!row || row.done_at) return { purged: false, reason: "not being deleted" };');
    expect(refused).toBeGreaterThan(0);
    expect(refused).toBeLessThan(src.indexOf("for (const bucket of PURGE_BUCKETS)"));
    // A record that cannot be read is not taken for none: nothing is removed, and the job asks again.
    expect(src.indexOf('return { purged: false, reason: "read failed" };')).toBeLessThan(refused);
  });

  it("empties each of the three folders before the database deletes the account, and never touches held", () => {
    const src = purge();
    const loop = src.indexOf("for (const bucket of PURGE_BUCKETS)");
    const finish = src.indexOf('admin.rpc("finish_account_deletion", { p_profile_id: id })');
    expect(loop).toBeGreaterThan(0);
    expect(finish).toBeGreaterThan(loop);
    expect(src).toMatch(/if \(!\(await emptyFolder\(bucket, id\)\)\) \{[\s\S]*?return \{ purged: false, reason: "files left" \};\s*\}/);
    expect(src).not.toContain('"held"');
    const helpers = code().slice(code().indexOf("async function folderFiles("), code().indexOf("async function handlePurge("));
    expect(helpers).not.toContain('"held"');
    // Listed a thousand at a time by page, removed in batches, listed again, at most three rounds, then once more.
    expect(helpers).toMatch(/\.list\(id, \{ limit: PURGE_LIST, offset: page \* PURGE_LIST, sortBy: \{ column: "name", order: "asc" \} \}\)/);
    expect(helpers).toMatch(/for \(const batch of purgeBatches\(paths\)\) \{\s*const \{ error \} = await admin\.storage\.from\(bucket\)\.remove\(batch\);\s*if \(error\) return false;\s*\}/);
    expect(code()).toMatch(/const PURGE_ROUNDS = 3;/);
    expect(code()).toMatch(/const PURGE_LIST = 1000;/);
    expect(helpers).toMatch(/const left = await folderFiles\(bucket, id\);\s*return left !== null && left\.length === 0;/);
    // A page that cannot be read is not an empty folder.
    expect(helpers).toMatch(/if \(error\) return null;/);
    expect(helpers).toMatch(/if \(paths === null\) return false;/);
  });

  it("says ids and buckets in its logs, never a file's name", () => {
    const logs = [...purge().matchAll(/console\.(?:log|warn|error)\(`([^`]*)`\)/g)].map((m) => m[1]);
    expect(logs.length).toBeGreaterThanOrEqual(3);
    for (const line of logs) expect(line, line).not.toMatch(/\$\{(?:paths|batch|name|f\.name)/);
  });

  it("sits after the held-file doors, at the end", () => {
    const src = code();
    expect(src.indexOf("async function handlePurge(")).toBeGreaterThan(src.indexOf("async function handleUnhold("));
  });
});
