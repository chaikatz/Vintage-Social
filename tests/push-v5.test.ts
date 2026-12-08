import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { holdPlan, invitationNote } from "../supabase/functions/push/logic";
import { routeForNotification } from "@/utils/pushRoute";

/**
 * Push function version 5 (release 1.2): the inviter's note opens the new
 * member's page, or Requests (0044), and three doors for a removed
 * photograph's files (0047): hold, release, unhold. What the doors do to
 * storage is the platform's; what is decided here is pure (logic.ts) and
 * tested as such, and the function's source is held to its shape.
 */

const root = path.join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const noComments = (s: string) => s.replace(/(^|[^:])\/\/.*$/gm, "$1");

const ana = "0a470000-0000-4000-8000-0000000000a1";
const ben = "0a470000-0000-4000-8000-0000000000a2";
const post = "0a471000-0000-4000-8000-000000000001";

describe("the inviter's note (0044)", () => {
  it("names the new member: their page", () => {
    expect(invitationNote("ana joined VINTAGE on your invitation.", "ana")).toBe("member");
    expect(invitationNote("ana joined VINTAGE on your invitation. You follow each other now.", "ana")).toBe("member");
  });

  it("they asked to follow a private inviter: Requests", () => {
    expect(invitationNote("ana joined VINTAGE on your invitation and asked to follow you.", "ana")).toBe("request");
  });

  it("names nobody across a block, and the welcome is not an inviter's note", () => {
    expect(invitationNote("Someone joined VINTAGE on your invitation.", null)).toBeNull();
    expect(invitationNote("Someone joined VINTAGE on your invitation.", "Someone")).toBeNull();
    expect(invitationNote("Welcome to VINTAGE. You are member no. 00012. You and ana follow each other.", null)).toBeNull();
  });

  it("a note that names someone else, or says something else, is not one", () => {
    expect(invitationNote("ben joined VINTAGE on your invitation.", "ana")).toBeNull();
    // A name that is the start of another's is not that name.
    expect(invitationNote("anabel joined VINTAGE on your invitation.", "ana")).toBeNull();
    expect(invitationNote("ana posted a photograph.", "ana")).toBeNull();
    expect(invitationNote("One of your posts was removed by the admins: ana joined VINTAGE on your invitation", "ana")).toBeNull();
  });

  it("opens where the phone sends it: the member's page, or Requests", () => {
    expect(routeForNotification({ kind: "moderation", username: "ana", actorId: ana })).toBe("/user/ana");
    expect(routeForNotification({ kind: "moderation", route: "/requests", actorId: ana })).toBe("/requests");
    expect(routeForNotification({ kind: "moderation", route: "/(tabs)/activity" })).toBe("/(tabs)/activity");
  });
});

describe("which files a hold moves (0047)", () => {
  it("the author's own photograph and thumbnail, into held under the photograph's id", () => {
    expect(holdPlan({ post_id: post, author_id: ana, media_path: `${ana}/1.jpg`, thumb_path: `${ana}/1_thumb.jpg` })).toEqual([
      { bucket: "media", from: `${ana}/1.jpg`, to: `${post}/media/1.jpg` },
      { bucket: "thumbnails", from: `${ana}/1_thumb.jpg`, to: `${post}/thumbnails/1_thumb.jpg` },
    ]);
  });

  it("a short film without a thumbnail: its film", () => {
    expect(holdPlan({ post_id: post, author_id: ana, media_path: `${ana}/2.mp4`, thumb_path: null })).toEqual([
      { bucket: "media", from: `${ana}/2.mp4`, to: `${post}/media/2.mp4` },
    ]);
  });

  it("never an address, in any case", () => {
    expect(holdPlan({ post_id: post, author_id: ana, media_path: "https://upload.wikimedia.org/x.jpg", thumb_path: "HTTPS://x.test/y.jpg" })).toEqual([]);
    expect(holdPlan({ post_id: post, author_id: ana, media_path: "file:///var/mobile/x.jpg", thumb_path: null })).toEqual([]);
  });

  it("never another member's folder, a bare name, or a path that climbs out", () => {
    expect(holdPlan({ post_id: post, author_id: ana, media_path: `${ben}/1.jpg`, thumb_path: `${ben}/1_thumb.jpg` })).toEqual([]);
    expect(holdPlan({ post_id: post, author_id: ana, media_path: "1.jpg", thumb_path: `/${ana}/1.jpg` })).toEqual([]);
    expect(holdPlan({ post_id: post, author_id: ana, media_path: `${ana}/../${ben}/1.jpg`, thumb_path: `${ana}/` })).toEqual([]);
  });

  it("is what release deletes and unhold moves back", () => {
    const plan = holdPlan({ post_id: post, author_id: ana, media_path: `${ana}/a/b.jpg`, thumb_path: null });
    expect(plan).toEqual([{ bucket: "media", from: `${ana}/a/b.jpg`, to: `${post}/media/b.jpg` }]);
  });
});

describe("the push function, version 5", () => {
  const fn = () => read("supabase/functions/push/index.ts");
  const code = () => noComments(fn());

  it("has seven doors, and says so", () => {
    expect(fn()).toContain("// One function, seven doors:");
    expect(code()).toMatch(/type Kind = "activity" \| "post" \| "report" \| "memories" \| "hold" \| "release" \| "unhold";/);
    const cases = [...code().matchAll(/case "(\w+)":\s+return json\(await handle\w+\(/g)].map((m) => m[1]);
    expect(cases).toEqual(["activity", "post", "report", "memories", "hold", "release", "unhold"]);
    expect(code()).toMatch(/case "hold":\s+return json\(await handleHold\(String\(payload\.id \?\? ""\)\)\);/);
    expect(code()).toMatch(/case "release":\s+return json\(await handleRelease\(\)\);/);
    expect(code()).toMatch(/case "unhold":\s+return json\(await handleUnhold\(String\(payload\.id \?\? ""\)\)\);/);
  });

  it("routes the inviter's note by what it says, the welcome and the rest to Activity", () => {
    const moderation = code().slice(code().indexOf('case "moderation":'), code().indexOf("default:", code().indexOf('case "moderation":')));
    expect(moderation).toMatch(/if \(!\/\^Welcome to VINTAGE\|invitation\/i\.test\(String\(claimed\.message \?\? ""\)\)\)/);
    expect(moderation).toMatch(/body = String\(claimed\.message\);/);
    expect(moderation).toMatch(
      /const joined = invitationNote\(body, who\);\s+if \(joined === "member"\) data\.username = who!;\s+else if \(joined === "request"\) data\.route = "\/requests";\s+else data\.route = "\/\(tabs\)\/activity";/,
    );
  });

  it("places hold, release and unhold after settleReceipts, never between the report door and the memories", () => {
    const src = code();
    const report = src.indexOf("async function handleReport");
    const memories = src.indexOf("async function handleMemories");
    const settle = src.indexOf("async function settleReceipts");
    for (const name of ["handleHold", "handleRelease", "handleUnhold"]) {
      const at = src.indexOf(`async function ${name}(`);
      expect(at, name).toBeGreaterThan(settle);
      expect(at > report && at < memories, name).toBe(false);
    }
  });

  it("moves files inside storage, to and from the private bucket", () => {
    const src = code();
    const hold = src.slice(src.indexOf("async function handleHold("), src.indexOf("async function handleRelease("));
    expect(hold).toMatch(/\.from\("held_files"\)[\s\S]*\.is\("held_at", null\)/);
    expect(hold).toMatch(/if \(!post\?\.removed_at\) return/);
    expect(hold).toMatch(/admin\.storage\.from\(step\.bucket\)\.move\(step\.from, step\.to, \{ destinationBucket: "held" \}\)/);
    expect(hold).toMatch(/\.update\(\{ held_at: new Date\(\)\.toISOString\(\) \}\)/);
    const release = src.slice(src.indexOf("async function handleRelease("), src.indexOf("async function handleUnhold("));
    expect(release).toMatch(/\.not\("held_at", "is", null\)\s*\.is\("released_at", null\)\s*\.eq\("preserve", false\)\s*\.lt\("keep_until", now\)/);
    expect(release).toMatch(/\.limit\(RELEASE_A_RUN\)/);
    expect(src).toMatch(/const RELEASE_A_RUN = 100;/);
    expect(release).toMatch(/admin\.storage\.from\("held"\)\.remove\(paths\)/);
    expect(release).toMatch(/\.update\(\{ released_at: now \}\)/);
    const unhold = src.slice(src.indexOf("async function handleUnhold("));
    expect(unhold).toMatch(/if \(!post \|\| post\.removed_at\) return/);
    expect(unhold).toMatch(/admin\.storage\.from\("held"\)\.move\(step\.to, step\.from, \{ destinationBucket: step\.bucket \}\)/);
    expect(unhold).toMatch(/\.from\("held_files"\)\.delete\(\)\.eq\("post_id", postId\)/);
    // Every move names the bucket it goes to; nothing is downloaded or uploaded.
    expect(src.match(/\.move\(/g)?.length).toBe(2);
    expect(src.match(/destinationBucket:/g)?.length).toBe(2);
    expect(src).not.toMatch(/\.download\(|\.upload\(/);
  });

  it("logs ids and counts, never a path or a key", () => {
    const logs = [...code().matchAll(/console\.(log|warn|error)\(([^;]*)\);/g)].map((m) => m[2]);
    const held = logs.filter((l) => /hold|release/.test(l));
    expect(held.length).toBeGreaterThanOrEqual(5);
    for (const l of logs) {
      expect(l).not.toMatch(/\bstep\b|\bpaths?\b|media_path|thumb_path|\.from\b|\.to\b|dbKey|Deno\.env|secret\)/);
    }
  });

  it("keeps every earlier pin: the actor, Requests, the report door, the secret first", () => {
    const src = fn();
    expect(src).toMatch(/if \(actor\) data\.actorId = actor;/);
    expect(src).toMatch(/case "follow_request":[\s\S]{0,120}data\.route = "\/requests";/);
    expect(src.indexOf('case "message":')).toBeLessThan(src.indexOf('case "moderation":'));
    expect(src).toMatch(/from "\.\/logic\.ts"/);
    expect(noComments(src).match(/chunk\(userIds, IDS_PER_READ\)/g)?.length).toBe(2);
    const serve = src.slice(src.indexOf("Deno.serve("));
    expect(serve.indexOf("if (!(await hookSecret.admits(given)))")).toBeLessThan(serve.indexOf("await req.json()"));
    expect(read("supabase/functions/push/logic.ts")).not.toMatch(/Deno\.env/);
  });
});
