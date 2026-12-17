import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { KEY_NOTE as PUSH_NOTE, isKeyNote as pushIsKeyNote } from "../supabase/functions/push/logic";
import { KEY_NOTE, isKeyNote } from "@/utils/keys";
import { routeForNotification } from "@/utils/pushRoute";

/**
 * "You’ve received your Vintage Key.": when the club issues a member their
 * key (0057's admin_issue_key), they are sent an Activity note in the
 * owner's words; the push function (version 8) pushes it and it opens
 * their key, in the notice and in Activity.
 */
const root = path.resolve(import.meta.dirname, "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

describe("the key note", () => {
  it("is the owner's words, the same in the app, the push function and the migration", () => {
    expect(KEY_NOTE).toBe("You’ve received your Vintage Key.");
    expect(PUSH_NOTE).toBe(KEY_NOTE);
    const sql = read("supabase/migrations/0057_the_first_hundred_keys.sql");
    const issue = sql.slice(sql.indexOf("create or replace function public.admin_issue_key"), sql.indexOf("revoke execute on function public.admin_issue_key"));
    expect(issue).toContain(`insert into public.activity (recipient_id, type, message)\n  values (p_member, 'moderation', '${KEY_NOTE}');`);
    // Filed after the key is issued, before the record is returned.
    expect(issue.indexOf("insert into public.activity")).toBeGreaterThan(issue.indexOf("end;\n"));
    expect(issue.indexOf("insert into public.activity")).toBeLessThan(issue.indexOf("return private.key_record(v_key);"));
  });

  it("is recognised exactly, and nothing else is", () => {
    for (const is of [isKeyNote, pushIsKeyNote]) {
      expect(is(KEY_NOTE)).toBe(true);
      expect(is(` ${KEY_NOTE}\n`)).toBe(true);
      expect(is("Welcome to VINTAGE. You are member no. 00012.")).toBe(false);
      expect(is("You’ve received your Vintage Key. And more")).toBe(false);
      expect(is(null)).toBe(false);
      expect(is(undefined)).toBe(false);
    }
  });

  it("is pushed by version 8 and opens the key, before the other admin notes are judged", () => {
    const serve = read("supabase/functions/push/index.ts");
    const moderation = serve.slice(serve.indexOf('case "moderation": {'));
    expect(moderation.indexOf("isKeyNote(")).toBeGreaterThan(0);
    expect(moderation.indexOf("isKeyNote(")).toBeLessThan(moderation.indexOf("Welcome to VINTAGE"));
    expect(moderation).toContain('data.route = "/key";');
    expect(serve).toContain("// Version 8 (the first hundred keys)");
    expect(routeForNotification({ kind: "moderation", route: "/key" })).toBe("/key");
  });

  it("opens the key from Activity too", () => {
    const activity = read("app/(tabs)/activity.tsx");
    expect(activity).toContain('if (item.type === "moderation" && isKeyNote(item.message)) router.push("/key");');
  });
});
