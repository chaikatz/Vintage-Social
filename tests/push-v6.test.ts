import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { postDigestBody, postDigestData, PURGE_BUCKETS, purgeBatches, rpcMissing } from "../supabase/functions/push/logic";
import { routeForNotification } from "../src/utils/pushRoute";

/**
 * Push function version 6 (release 1.3): the purge door. An account the
 * admins delete (0051, admin_delete_account) is suspended at once; this
 * door removes its files from the three buckets a member owns, then has
 * the database delete the account (finish_account_deletion, the service
 * role's alone). What the door does to storage is the platform's; what is
 * decided here is pure (logic.ts) and tested as such, and the function's
 * source is held to its shape.
 *
 * And at most one notice of new photographs an hour (0052): the first at
 * once, as version 5 told it; a follower told in the last hour is owed
 * one notice instead (post_notice_claim), which the post_digest door
 * sends once the hour is up (post_notice_digest), in words by username,
 * never a count of people. What the database decides is proven on
 * PostgreSQL by supabase/tests/32_post_notices_0052.sql.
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

  it("has nine doors, and says so, with its way back", () => {
    expect(fn()).toContain("// One function, nine doors:");
    expect(fn()).toContain('//   { kind: "purge", id }     an account the admins delete (0051)');
    expect(fn()).toContain('//   { kind: "post_digest" }   0052\'s job, every ten minutes while someone');
    expect(code()).toMatch(/type Kind = "activity" \| "post" \| "report" \| "memories" \| "hold" \| "release" \| "unhold" \| "purge" \| "post_digest";/);
    const cases = [...code().matchAll(/case "(\w+)":\s+return json\(await handle\w+\(/g)].map((m) => m[1]);
    expect(cases).toEqual(["activity", "post", "report", "memories", "hold", "release", "unhold", "purge", "post_digest"]);
    expect(code()).toMatch(/case "purge":\s+return json\(await handlePurge\(String\(payload\.id \?\? ""\)\)\);/);
    expect(code()).toMatch(/case "post_digest":\s+return json\(await handleDigest\(\)\);/);
    // The way back is version 5, the 1.2 branch's, only after 0051's job is stopped and 0052 is rolled back.
    expect(fn()).toContain("// Version 6 (release 1.3): the purge door, and at most one notice of new\n// photographs an hour (0052).");
    expect(fn()).toContain("// at once, as version 5 told them. The way back is version 5, the\n// repository's push function at 7fd2fd0");
    expect(fn()).toContain("// (--no-verify-jwt), and only after 0051's job (vintage-deletion-retry)\n// is unscheduled");
    expect(fn()).toContain("And only after 0052's\n// way back (its header's lines, which stop vintage-post-digest)");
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

describe("a combined notice of new photographs, in words", () => {
  const row = (names: string[], authors: number, photographs: number, films: number) => ({ names, authors, photographs, films });

  it("names one member, two, or two and others, by username, and says how many photographs and films", () => {
    expect(postDigestBody(row(["mara"], 1, 4, 0))).toBe("mara posted 4 photographs.");
    expect(postDigestBody(row(["mara"], 1, 1, 0))).toBe("mara posted a photograph.");
    expect(postDigestBody(row(["mara"], 1, 0, 1))).toBe("mara posted a short film.");
    expect(postDigestBody(row(["mara"], 1, 0, 2))).toBe("mara posted 2 short films.");
    expect(postDigestBody(row(["mara", "ben"], 2, 3, 1))).toBe("mara and ben posted 3 photographs and a short film.");
    expect(postDigestBody(row(["mara", "ben"], 2, 1, 2))).toBe("mara and ben posted a photograph and 2 short films.");
    expect(postDigestBody(row(["mara", "ben"], 3, 9, 0))).toBe("mara, ben and others posted 9 photographs.");
    expect(postDigestBody(row(["mara", "ben"], 12, 30, 4))).toBe("mara, ben and others posted 30 photographs and 4 short films.");
  });

  it("never counts people, never exclaims, and holds up to a row with less in it than it should", () => {
    const bodies = [
      postDigestBody(row(["mara", "ben"], 12, 30, 4)),
      postDigestBody(row(["mara"], 3, 3, 0)),
      postDigestBody(row([], 2, 2, 0)),
      postDigestBody(row(["mara"], 1, 0, 0)),
    ];
    for (const body of bodies) {
      expect(body).not.toContain("!");
      expect(body).not.toMatch(/\b\d+ (members|people|others)\b/);
      expect(body.endsWith(".")).toBe(true);
    }
    // Only one name came back for three members: that name alone, no count.
    expect(postDigestBody(row(["mara"], 3, 3, 0))).toBe("mara posted 3 photographs.");
    expect(postDigestBody(row([], 2, 2, 0))).toBe("Someone you follow posted 2 photographs.");
    expect(postDigestBody(row(["mara"], 1, 0, 0))).toBe("mara posted a photograph.");
  });

  it("opens one member's page, or Home for more than one, on every build", () => {
    expect(postDigestData(row(["mara"], 1, 4, 0))).toEqual({ kind: "post", username: "mara" });
    expect(postDigestData(row(["mara", "ben"], 2, 3, 1))).toEqual({ kind: "post", route: "/(tabs)" });
    expect(postDigestData(row([], 1, 1, 0))).toEqual({ kind: "post", route: "/(tabs)" });
    expect(routeForNotification(postDigestData(row(["mara"], 1, 4, 0)))).toBe("/user/mara");
    expect(routeForNotification(postDigestData(row(["mara", "ben"], 2, 3, 1)))).toBe("/(tabs)");
    // 1.1 and 1.2 read the same data the same way: an explicit route wins, then a username.
    const route = read("src/utils/pushRoute.ts");
    expect(route).toMatch(/const route = str\(data\.route\);\s*\/\/ An explicit route wins[^\n]*\n\s*if \(route && route\.startsWith\("\/"\)\) return route;/);
    expect(route).toMatch(/const username = str\(data\.username\);\s*if \(username\) return `\/user\/\$\{username\}`;/);
  });

  it("knows a function that is not there yet from any other failure", () => {
    expect(rpcMissing({ code: "PGRST202" })).toBe(true);
    expect(rpcMissing({ code: "42883" })).toBe(true);
    expect(rpcMissing({ code: "42501" })).toBe(false);
    expect(rpcMissing({ message: "timeout" })).toBe(false);
    expect(rpcMissing(null)).toBe(false);
  });
});

describe("the push function, version 6: new photographs at most one notice an hour", () => {
  const fn = () => read("supabase/functions/push/index.ts");
  const code = () => noComments(fn());
  const post = () => code().slice(code().indexOf("async function handlePost("), code().indexOf("async function tellNowOf("));
  const claim = () => code().slice(code().indexOf("async function tellNowOf("), code().indexOf("const DIGEST_A_ROUND"));
  const digest = () => code().slice(code().indexOf("async function handleDigest("), code().indexOf("async function handleReport("));

  it("asks who to tell now only about followers who want it and have a device, and tells only those", () => {
    const src = post();
    const wanted = src.indexOf("const wanted = ids.filter((uid) => (prefs.get(uid) ?? DEFAULT_PREFS).posts);");
    const reachable = src.indexOf("const reachable = wanted.filter((uid) => (tokens.get(uid) ?? []).length > 0);");
    const asked = src.indexOf("const tellNow = await tellNowOf(post.id, reachable, claim);");
    expect(wanted).toBeGreaterThan(0);
    expect(reachable).toBeGreaterThan(wanted);
    expect(asked).toBeGreaterThan(reachable);
    expect(src).toMatch(/for \(const uid of tellNow\) \{\s*for \(const to of tokens\.get\(uid\) \?\? \[\]\) \{\s*messages\.push\(\{ to, body, data: \{ kind: "post", postId: post\.id \}, sound: null \}\);/);
    expect(src).not.toMatch(/for \(const uid of wanted\)/);
    // The first notice says what version 5 said, and the house accounts still wake nobody.
    expect(src).toContain('if (!author || author.is_house) return { sent: 0, reason: "house" };');
    expect(src).toContain("const body = place ? `${author.username} posted ${what} from ${place}.` : `${author.username} posted ${what}.`;");
    expect(src).toContain("return { sent: total.sent, failed: total.failed, owed: total.owed };");
  });

  it("calls post_notice_claim, and on any failure tells every one of them at once, as version 5 did", () => {
    const src = claim();
    expect(src).toContain('admin.rpc("post_notice_claim", { p_post: postId, p_followers: followers })');
    expect(src).toMatch(/if \(error\) \{[\s\S]*?return followers;\s*\}/);
    // A missing function (before 0052, after its way back) is said nowhere; another failure once a photograph.
    expect(src).toMatch(/if \(!rpcMissing\(error\) && !claim\.warned\) \{\s*claim\.warned = true;\s*console\.warn\(/);
    expect(src).toMatch(/const now = new Set\(\(data \?\? \[\]\) as string\[\]\);\s*return followers\.filter\(\(uid\) => now\.has\(uid\)\);/);
  });

  it("sends the combined notices in bounded rounds, to those who want them, by the words above", () => {
    const src = digest();
    expect(code()).toMatch(/const DIGEST_A_ROUND = 500;/);
    expect(code()).toMatch(/const DIGEST_ROUNDS = 20;/);
    expect(src).toMatch(/for \(let round = 0; round < DIGEST_ROUNDS; round \+= 1\) \{/);
    expect(src).toContain('admin.rpc("post_notice_digest", { p_limit: DIGEST_A_ROUND })');
    expect(src).toContain("if (rows.length < DIGEST_A_ROUND) break;");
    expect(src).toContain("const wanted = rows.filter((r) => (prefs.get(r.follower_id) ?? DEFAULT_PREFS).posts);");
    expect(src).toMatch(/const body = postDigestBody\(row\);\s*const opens = postDigestData\(row\);\s*for \(const to of tokens\.get\(row\.follower_id\) \?\? \[\]\) messages\.push\(\{ to, body, data: opens, sound: null \}\);/);
    // Nothing is read a second way: no offsets, no ranges.
    expect(src).not.toMatch(/\.range\(|offset/);
    // Its logs say counts, never a member's name.
    for (const [, line] of src.matchAll(/console\.(?:log|warn|error)\(`([^`]*)`\)/g)) expect(line).not.toMatch(/names|username/);
  });

  it("Settings says so under New photographs", () => {
    expect(read("app/settings.tsx")).toContain('["posts", "New photographs", "Someone you follow posted. At most one notice an hour."],');
  });
});
