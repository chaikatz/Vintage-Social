import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { removalTarget, sameTarget } from "@/components/reportTargets";

/**
 * The admins' reports queue: every kind of report can be acted on, each
 * report is acted on once, and a refusal is said. Read from the source.
 */

const root = path.resolve(import.meta.dirname, "..");
function code(file: string): string {
  return readFileSync(path.join(root, file), "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const src = code("app/admin/reports.tsx");
// The actions of a report's own card (renderReport), not of a removal request's (RemovalCard).
const actionsAt = src.indexOf('{tab === "open" ? (\n          <View style={styles.actions}>');
const actions = src.slice(actionsAt, src.indexOf("</View>\n        ) : null}", actionsAt));

describe("a reported comment", () => {
  it("can be removed from the queue, which removes the comment and then resolves the report", () => {
    expect(actions).toMatch(
      /: item\.comment_id \? \(\s*<>\s*\{item\.comment \? \(\s*<Button title="View"[^>]*onPress=\{\(\) => openTarget\(item\)\}[^>]*\/>\s*\) : null\}\s*<Button\s+title="Remove comment"[\s\S]*?onPress=\{\(\) => remove\(item, "removeComment"\)\}/,
    );
    expect(src).toMatch(
      /if \(action === "removeComment" && report\.comment_id\) await removeComment\(report\.comment_id, note\);\s*removed\.current\.add\(target\);\s*\}\s*await resolveReport\(report\.id, "resolved", "Content removed"\);/,
    );
  });
});

describe("a reported member", () => {
  it("can be opened from the queue, by the name the report carries, or found by id when it has none", () => {
    expect(actions).toMatch(/: item\.profile_id \? \(\s*<Button title="View member"[^>]*onPress=\{\(\) => openMember\(item\)\}/);
    const open = src.slice(src.indexOf("const openMember = async"), src.indexOf("} catch (err)", src.indexOf("const openMember = async")));
    expect(open).toMatch(/if \(report\.member\) \{\s*router\.push\(`\/user\/\$\{report\.member\.username\}`\);\s*return;\s*\}/);
    expect(open.indexOf("report.member")).toBeLessThan(open.indexOf("fetchProfileById"));
    expect(src).toMatch(/const member = await fetchProfileById\(report\.profile_id\);\s*if \(member\) router\.push\(`\/user\/\$\{member\.username\}`\);/);
  });
});

describe("every action", () => {
  it("goes through the one mutation, which takes the report off the open list at once and puts it back if refused", () => {
    expect(src).not.toMatch(/const resolve = useMutation|removeReportedPost/);
    expect(src).toMatch(
      /onMutate: async \(\{ report, also \}\) => \{\s*const ids = \[report\.id, \.\.\.also\.map\(\(r\) => r\.id\)\];\s*setDeciding\(\(d\) => withIds\(d, ids\)\);\s*await queryClient\.cancelQueries\(\{ queryKey: openKey \}\);\s*const held = queryClient\.getQueryData<QueuePages<ReportWithRefs>>\(openKey\);\s*const order = rowsOf\(held\)\.map\(\(r\) => r\.id\);\s*const homes = pagesOf\(held, ids\);\s*queryClient\.setQueryData<QueuePages<ReportWithRefs>>\(openKey, \(pages\) => withoutRows\(pages, ids\)\);\s*return \{ order, homes \};/,
    );
    expect(src).toMatch(
      /onError: \(err, \{ report, also \}, ctx\) => \{\s*queryClient\.setQueryData<QueuePages<ReportWithRefs>>\(openKey, \(pages\) =>\s*withRowsBack\(pages, \[report, \.\.\.also\], ctx\?\.order \?\? \[\], ctx\?\.homes \?\? \{\}\),\s*\);\s*showAlert\(/,
    );
    // Every button goes through it: two removals by way of `remove`, and Dismiss.
    expect(actions.match(/onPress=\{\(\) => remove\(item, "remove(Post|Comment)"\)\}/g)).toHaveLength(2);
    expect(actions.match(/act\.mutate\(/g)).toHaveLength(1);
    // The others on the same thing are looked for in Due as well as on the list (src/components/reportTargets.ts).
    expect(src).toMatch(/const remove = \(report: ReportWithRefs, action: "removePost" \| "removeComment"\) =>\s*act\.mutate\(\{ report, action, also: sameTarget\(\[\.\.\.dueShown, \.\.\.listed\], report\) \}\);/);
  });

  it("keeps reports off the list while their action is on its way, whatever a read brings back", () => {
    expect(src).toMatch(
      /onSuccess: async \(_done, \{ report, also \}\) => \{\s*const ids = \[report\.id, \.\.\.also\.map\(\(r\) => r\.id\)\];\s*await queryClient\.cancelQueries\(\{ queryKey: openKey \}\);\s*queryClient\.setQueryData<QueuePages<ReportWithRefs>>\(openKey, \(pages\) => withoutRows\(pages, ids\)\);/,
    );
    expect(src).toMatch(/onSettled: \(_done, _err, \{ report, also \}\) => \{\s*setDeciding\(\(d\) => withoutIds\(d, \[report\.id, \.\.\.also\.map\(\(r\) => r\.id\)\]\)\);\s*return refresh\(\);/);
    expect(src).toMatch(/const rows = useMemo\(\(\) => rowsOf\(reports\.data\), \[reports\.data\]\);/);
    expect(src).toMatch(/const shown = undecided\(rows, deciding\);/);
    // What is due is drawn above the list, also without what is on its way, and left out of the list.
    expect(src).toMatch(/const dueShown = tab === "open" \? undecided\(due\.data, deciding\) : \[\];/);
    expect(src).toMatch(/const listed = notDue\(shown, dueShown\);/);
    expect(src).toMatch(/data=\{listed\}/);
    // And a decision taken from it leaves it there too, so it cannot come back between the decision and the next read.
    expect(src).toMatch(
      /queryClient\.setQueryData<QueuePages<ReportWithRefs>>\(openKey, \(pages\) => withoutRows\(pages, ids\)\);\s*await queryClient\.cancelQueries\(\{ queryKey: dueKey \}\);\s*queryClient\.setQueryData<ReportWithRefs\[\]>\(dueKey, \(list\) => list\?\.filter\(\(r\) => !ids\.includes\(r\.id\)\)\);\s*\},\s*onError:/,
    );
  });

  it("dismisses without removing anything", () => {
    const dismiss = src.slice(src.indexOf('if (action === "dismiss")'), src.indexOf("return;", src.indexOf('if (action === "dismiss")')));
    expect(dismiss).toMatch(/resolveReport\(report\.id, "dismissed", "No action needed"\)/);
    expect(dismiss).not.toMatch(/remove(Post|Comment)/);
  });
});

describe("several reports on the same photograph or comment", () => {
  const post = (id: string, postId: string) => ({ id, post_id: postId, comment_id: null });
  const comment = (id: string, commentId: string) => ({ id, post_id: null, comment_id: commentId });
  const member = (id: string) => ({ id, post_id: null, comment_id: null });

  it("are told apart by what a removal would act on", () => {
    expect(removalTarget(post("r1", "p1"))).toBe("post:p1");
    expect(removalTarget(comment("r2", "c1"))).toBe("comment:c1");
    expect(removalTarget(member("r3"))).toBeNull();
    // A photograph and a comment that happen to share an id are not the same thing.
    expect(removalTarget(post("r4", "x"))).not.toBe(removalTarget(comment("r5", "x")));
  });

  it("are found together, without the report acted on and without reports about other things", () => {
    const rows = [post("r1", "p1"), post("r2", "p1"), post("r3", "p2"), comment("r4", "c1"), comment("r5", "c1"), member("r6"), member("r7")];
    expect(sameTarget(rows, rows[0]).map((r) => r.id)).toEqual(["r2"]);
    expect(sameTarget(rows, rows[2])).toEqual([]);
    expect(sameTarget(rows, rows[4]).map((r) => r.id)).toEqual(["r4"]);
    // Reports about members are not closed together: each is read on its own.
    expect(sameTarget(rows, rows[5])).toEqual([]);
    expect(sameTarget(undefined, rows[0])).toEqual([]);
  });

  it("are closed together by one removal, which is never sent twice from the queue", () => {
    const fn = src.slice(src.indexOf("mutationFn: async"), src.indexOf("onMutate:"));
    // The content is removed only if this screen has not removed it already…
    expect(fn).toMatch(/const target = removalTarget\(report\);\s*if \(target && !removed\.current\.has\(target\) && !report\.comment\?\.removed_at\) \{/);
    // …and remembered once it has been, before its report is closed.
    expect(fn.indexOf("removed.current.add(target);")).toBeGreaterThan(fn.indexOf("await removeComment(report.comment_id, note);"));
    expect(fn.indexOf("removed.current.add(target);")).toBeLessThan(fn.indexOf('await resolveReport(report.id, "resolved", "Content removed");'));
    // The others on the same thing are closed with it, and one that fails to close does not undo the rest.
    expect(fn).toMatch(/await Promise\.allSettled\(also\.map\(\(r\) => resolveReport\(r\.id, "resolved", "Content removed"\)\)\);/);
    // Dismiss closes only its own report.
    expect(actions).toMatch(/act\.mutate\(\{ report: item, action: "dismiss", also: \[\] \}\)/);
  });
});

describe("the applications queue", () => {
  const apps = code("app/admin/applications.tsx");

  it("puts back the refused card alone, not the whole list as it was before the tap", () => {
    expect(apps).not.toMatch(/ctx\.before|const before =/);
    expect(apps).toMatch(
      /onMutate: async \(\{ app \}\) => \{\s*setDeciding\(\(ids\) => withIds\(ids, \[app\.id\]\)\);\s*const key = \["admin-apps", tab\];\s*await queryClient\.cancelQueries\(\{ queryKey: key \}\);\s*const held = queryClient\.getQueryData<QueuePages<ApplicationRow>>\(key\);\s*const order = rowsOf\(held\)\.map\(\(r\) => r\.id\);\s*const homes = pagesOf\(held, \[app\.id\]\);\s*queryClient\.setQueryData<QueuePages<ApplicationRow>>\(key, \(pages\) => withoutRows\(pages, \[app\.id\]\)\);\s*return \{ key, order, homes \};/,
    );
    expect(apps).toMatch(
      /onError: \(err, \{ app \}, ctx\) => \{\s*if \(ctx\) queryClient\.setQueryData<QueuePages<ApplicationRow>>\(ctx\.key, \(pages\) => withRowsBack\(pages, \[app\], ctx\.order, ctx\.homes\)\);/,
    );
  });

  it("keeps a card off the list while its decision is on its way, whatever a read brings back", () => {
    expect(apps).toMatch(
      /onSuccess: async \(_done, \{ app \}, ctx\) => \{\s*await queryClient\.cancelQueries\(\{ queryKey: ctx\.key \}\);\s*queryClient\.setQueryData<QueuePages<ApplicationRow>>\(ctx\.key, \(pages\) => withoutRows\(pages, \[app\.id\]\)\);/,
    );
    expect(apps).toMatch(/onSettled: \(_done, _err, \{ app \}\) => \{\s*setDeciding\(\(ids\) => withoutIds\(ids, \[app\.id\]\)\);\s*return queryClient\.invalidateQueries/);
    expect(apps).toMatch(/const rows = useMemo\(\(\) => rowsOf\(apps\.data\), \[apps\.data\]\);/);
    expect(apps).toMatch(/data=\{undecided\(rows, deciding\)\}/);
    expect(apps.match(/decide\.mutate\(\{ app: item, decision: "(approved|waitlisted|rejected)" \}\)/g)).toHaveLength(3);
  });
});

describe("a queue that could not be read", () => {
  it("says so in reports and applications, rather than calling it empty", () => {
    expect(src).toMatch(/reports\.isError && !reports\.data \? \(\s*<LoadFailed what="the reports" onRetry=\{\(\) => reports\.refetch\(\)\} \/>/);
    expect(code("app/admin/applications.tsx")).toMatch(/apps\.isError && !apps\.data \? \(\s*<LoadFailed what="the applications" onRetry=\{\(\) => apps\.refetch\(\)\} \/>/);
  });

  it("says so in members, where a failed read used to say 'No members found'", () => {
    const members = code("app/admin/members.tsx");
    expect(members).toMatch(
      /ListEmptyComponent=\{\s*members\.isError \? \(\s*<LoadFailed what="the members" onRetry=\{\(\) => members\.refetch\(\)\} \/>\s*\) : members\.isFetched \? \(\s*<EmptyState title="No members found" \/>/,
    );
  });
});
