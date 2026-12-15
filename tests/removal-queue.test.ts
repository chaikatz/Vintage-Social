import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { deadlineWords } from "@/utils/removalDeadline";
import { firstUsername } from "@/utils/removalWhere";
import { notDue, removalTarget, sameTarget } from "@/components/reportTargets";
import type { RemovalRequestRow } from "@/types/db";
import { code } from "./helpers/screenSource";

/**
 * Removal requests from the website's form (0046), and the 48-hour clock,
 * as the admins' queue shows them: what is due, above the open list and
 * never lost on a page not yet read; a card of its own for a request; and
 * the reason that starts the clock when a member reports in the app.
 */

// The clock, pinned before anything reads it: Wednesday 9 December 2026, 10:00 UTC,
// a day after the request below came in and a day before it is due. The app's
// minute clock reads the time once, as it loads, so it is set here, not per test.
vi.hoisted(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T10:00:00.000Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

// What the card is drawn with, stood in for. Each button is drawn as its title, and
// what it does when pressed is kept by its title, to be pressed here.
const pressed = vi.hoisted(() => ({ buttons: {} as Record<string, () => void> }));
const calls = vi.hoisted(() => ({
  alerts: [] as { title: string; message?: string; buttons?: { text: string; style?: string; onPress?: () => void }[] }[],
  prompts: [] as { title: string; message?: string; onSubmit: (value: string) => void; fallback?: string }[],
  // The prompt as iOS draws it: its buttons, and the text its field opens with.
  iosPrompts: [] as {
    title: string;
    message?: string;
    buttons: { text: string; style?: string; onPress?: (value?: string) => void }[];
    kind?: string;
    value?: string;
  }[],
}));
// The platform the card is drawn on: iOS, where the app ships, unless a test says otherwise.
const platform = vi.hoisted(() => ({ OS: "ios" }));
vi.mock("react-native", () => ({
  Platform: Object.assign(platform, { select: (choices: { ios?: unknown; default?: unknown }) => choices.ios ?? choices.default }),
  Alert: {
    prompt: (title: string, message: string | undefined, buttons: (typeof calls.iosPrompts)[number]["buttons"], kind?: string, value?: string) =>
      calls.iosPrompts.push({ title, message, buttons, kind, value }),
  },
  DynamicColorIOS: (pair: { light: string; dark: string }) => pair.light,
  StyleSheet: { create: <T,>(sheet: T) => sheet },
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => {} }) },
  View: "View",
  Text: "Text",
  Pressable: "Pressable",
  FlatList: "FlatList",
  Modal: "Modal",
  useWindowDimensions: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
}));
vi.mock("@/components/Button", async () => {
  const { createElement } = await import("react");
  return {
    Button: ({ title, onPress }: { title: string; onPress: () => void }) => {
      pressed.buttons[title] = onPress;
      return createElement("button", null, title);
    },
  };
});
vi.mock("@/components/PhotoGrid", () => ({ GRID_GAP: 2, PhotoTile: () => null }));
// The sheet's line names its member (0056): the words, as Original draws them.
vi.mock("@/components/MemberText", () => ({ NamedWords: ({ words, name }: { words: (name: string) => string; name: string }) => words(name) }));
vi.mock("expo-clipboard", () => ({ setStringAsync: vi.fn(async () => true) }));
vi.mock("@/utils/alert", () => ({
  showAlert: (title: string, message?: string, buttons?: (typeof calls.alerts)[number]["buttons"]) => calls.alerts.push({ title, message, buttons }),
  showPrompt: (title: string, message: string | undefined, onSubmit: (value: string) => void, fallback?: string) =>
    calls.prompts.push({ title, message, onSubmit, fallback }),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/demo/store", () => ({}));
vi.mock("@/lib/env", () => ({ isDemoMode: () => false }));
vi.mock("@/api/profiles", () => ({
  fetchProfileByUsername: vi.fn(async (u: string) => ({ id: `id-of-${u}`, username: u })),
  // Nobody left the name (0056): the member who has it.
  usernameNow: vi.fn(async () => null),
}));
vi.mock("@/api/posts", () => ({ fetchUserPosts: vi.fn(async () => []) }));
vi.mock("@/api/moderation", async (original) => ({
  ...(await original<typeof import("@/api/moderation")>()),
  removePost: vi.fn(async () => undefined),
}));

const { REPORT_REASONS, INTIMATE_REASON, removePost } = await import("@/api/moderation");
const { fetchProfileByUsername, usernameNow } = await import("@/api/profiles");
const { fetchUserPosts } = await import("@/api/posts");
const Clipboard = await import("expo-clipboard");
const { RemovalCard, removalEyebrow, removalFrom, removalNote } = await import("@/components/admin/RemovalCard");
const { createElement } = await import("react");
// React's own server renderer draws the card here, with nothing on screen: react-dom ships no types of its own.
const server = "react-dom/server";
const { renderToString } = (await import(/* @vite-ignore */ server)) as { renderToString: (element: unknown) => string };

const HOUR = 3_600_000;

describe("a deadline", () => {
  // In the phone's own time, whatever zone the tests run in: Thursday 10 December 2026, 14:05.
  const due = new Date(2026, 11, 10, 14, 5);
  const removeBy = due.toISOString();
  const at = (hoursLeft: number) => due.getTime() - hoursLeft * HOUR;

  it("says when, and how many whole hours are left", () => {
    expect(deadlineWords(removeBy, at(31.6))).toEqual({ words: "Remove by Thu 10 Dec, 14:05 · 31 hours left", urgent: false, past: false });
    expect(deadlineWords(removeBy, at(12)).urgent).toBe(false);
    expect(deadlineWords(removeBy, at(1)).words).toBe("Remove by Thu 10 Dec, 14:05 · 1 hour left");
  });

  it("is urgent under twelve hours", () => {
    expect(deadlineWords(removeBy, at(11))).toEqual({ words: "Remove by Thu 10 Dec, 14:05 · 11 hours left", urgent: true, past: false });
    expect(deadlineWords(removeBy, at(11.99)).urgent).toBe(true);
  });

  it("under an hour, says so rather than nought hours", () => {
    expect(deadlineWords(removeBy, at(0.5))).toEqual({ words: "Remove by Thu 10 Dec, 14:05 · under an hour left", urgent: true, past: false });
  });

  it("once passed, is past due", () => {
    expect(deadlineWords(removeBy, at(0))).toEqual({ words: "Past due", urgent: true, past: true });
    expect(deadlineWords(removeBy, at(-3))).toEqual({ words: "Past due", urgent: true, past: true });
  });

  it("is drawn in the danger colour when urgent or past, kept to the minute", () => {
    const src = code("src/components/admin/RemovalDeadline.tsx");
    expect(src).toMatch(/const now = useMinute\(\);/);
    expect(src).toMatch(/style=\{\[styles\.deadline, \(urgent \|\| past\) && styles\.urgent\]\}/);
    expect(src).toMatch(/urgent: \{ color: colors\.danger \}/);
  });
});

describe("the member a request points at", () => {
  it("is the first @name at the start of a word", () => {
    expect(firstUsername("It was posted by @Elena.Marchetti last week")).toBe("elena.marchetti");
    expect(firstUsername("(@tomas_l) and @someone.else")).toBe("tomas_l");
  });

  it("or the name in a member's page link", () => {
    expect(firstUsername("https://vintagesocial.app/user/anna.k")).toBe("anna.k");
    // The dot that ends the sentence is not the name's.
    expect(firstUsername("It is on vintagesocial.app/user/anna.k.")).toBe("anna.k");
    // Whichever comes first.
    expect(firstUsername("vintagesocial.app/user/first_one, then @second")).toBe("first_one");
  });

  it("is nobody where ordinary words, an address or a name that cannot be a username are all there is", () => {
    for (const where of [
      "A photograph of me at the lake, posted in November",
      "Write to me at jane@example.com",
      "@ab is too short and @a_name_far_too_long_to_be_anyone is too long",
      "",
      null,
      undefined,
    ]) {
      expect(firstUsername(where), String(where)).toBeNull();
    }
    // One that cannot be a username is passed over for the next that can.
    expect(firstUsername("@ab, or vintagesocial.app/user/real.one")).toBe("real.one");
  });
});

/** A removal request as the queue reads it, and its report. */
const request = (over: Partial<RemovalRequestRow> = {}): RemovalRequestRow => ({
  id: "req-1",
  reference: "R-7K2Q9XAB",
  kind: "intimate",
  received_at: "2026-12-08T10:00:00.000Z",
  remove_by: "2026-12-10T10:00:00.000Z",
  email: "someone@example.com",
  name: "Sam Rivera",
  acting_for: "self",
  relationship: null,
  locations: "It is on @Elena.Marchetti's page",
  description: "A photograph of me that I never agreed to share.",
  work: null,
  suspect: false,
  ...over,
});
const report = (postId: string | null, over: Partial<RemovalRequestRow> = {}) => {
  const removal_request = request(over);
  return {
    id: "rep-1",
    reporter_id: null,
    target_type: "removal" as const,
    post_id: postId,
    comment_id: null,
    profile_id: null,
    reason: "Intimate image shared without consent",
    details: null,
    status: "open" as const,
    resolution_note: null,
    resolved_by: null,
    resolved_at: null,
    created_at: "2026-12-08T10:00:00.000Z",
    remove_by: removal_request.remove_by,
    removal_request_id: removal_request.id,
    reporter: null,
    removal_request,
  };
};

describe("a removal request's card", () => {
  const onClose = vi.fn();
  const onView = vi.fn();
  const draw = (postId: string | null, over: Partial<RemovalRequestRow> = {}, open = true) => {
    pressed.buttons = {};
    const r = report(postId, over);
    return renderToString(createElement(RemovalCard, { report: r, request: r.removal_request, open, gone: null, onView, onClose }));
  };
  const buttons = () => Object.keys(pressed.buttons);

  beforeEach(() => {
    calls.alerts.length = 0;
    calls.prompts.length = 0;
    calls.iosPrompts.length = 0;
    platform.OS = "ios";
    vi.clearAllMocks();
  });

  it("says what it is, who asked and for whom, where and what", () => {
    const html = draw("post-1", { suspect: true });
    expect(html).toContain("REMOVAL REQUEST · R-7K2Q9XAB · INTIMATE IMAGE");
    expect(html).toContain("Sent with the form’s hidden field filled in: possibly automated. Read it before acting.");
    expect(html).toContain("From Sam Rivera, the person shown.");
    expect(html).toMatch(/Where: <\/Text>It is on @Elena\.Marchetti&#x27;s page/);
    expect(html).toMatch(/What: <\/Text>A photograph of me that I never agreed to share\./);
    expect(html).not.toContain("The work:");
    // Its deadline, while it is open: a day off, on the pinned clock.
    expect(html).toContain("Remove by ");
    expect(html).toContain(" · 24 hours left");
    expect(draw("post-1", {}, false)).not.toContain("Remove by ");
    expect(draw("post-1")).not.toContain("hidden field");
  });

  it("names each kind, and who acts for whom", () => {
    expect(removalEyebrow(request({ kind: "copyright" }))).toBe("REMOVAL REQUEST · R-7K2Q9XAB · COPYRIGHT");
    expect(removalEyebrow(request({ kind: "other" }))).toBe("REMOVAL REQUEST · R-7K2Q9XAB");
    const from = (kind: RemovalRequestRow["kind"], acting_for: RemovalRequestRow["acting_for"], relationship: string | null = null) =>
      removalFrom(request({ kind, acting_for, relationship }));
    expect(from("intimate", "self")).toBe("From Sam Rivera, the person shown.");
    expect(from("intimate", "authorized", "parent")).toBe("From Sam Rivera, acting for them (parent).");
    expect(from("copyright", "self")).toBe("From Sam Rivera, the owner of the work.");
    expect(from("copyright", "authorized", "agent")).toBe("From Sam Rivera, acting for the owner (agent).");
    expect(from("other", "self")).toBe("From Sam Rivera, asking for themselves.");
    expect(from("other", "authorized", "lawyer")).toBe("From Sam Rivera, acting for someone (lawyer).");
    expect(from("other", "authorized")).toBe("From Sam Rivera, acting for someone.");
    // A copyright notice names the work.
    expect(draw(null, { kind: "copyright", work: "My photograph of the pier, 2019", remove_by: null })).toMatch(
      /The work: <\/Text>My photograph of the pier, 2019/,
    );
  });

  it("offers View and Remove only where a link in it matched a photograph", () => {
    draw("post-1");
    expect(buttons()).toEqual(["View", "Remove the photograph", "Choose a photograph", "Copy address", "Mark handled", "Not a valid request"]);
    draw(null);
    expect(buttons()).toEqual(["Choose a photograph", "Copy address", "Mark handled", "Not a valid request"]);
    // Closed, it is a record: nothing to press.
    draw("post-1", {}, false);
    expect(buttons()).toEqual([]);
  });

  it("removes the matched photograph after asking, telling its member the reason alone, and stays open", async () => {
    draw("post-1");
    pressed.buttons["View"]();
    expect(onView).toHaveBeenCalledTimes(1);
    pressed.buttons["Remove the photograph"]();
    expect(removePost).not.toHaveBeenCalled();
    const confirm = calls.alerts.at(-1)!;
    expect(confirm.title).toBe("Remove this photograph?");
    expect(confirm.buttons?.map((b) => [b.text, b.style])).toEqual([
      ["Cancel", "cancel"],
      ["Remove", "destructive"],
    ]);
    confirm.buttons![1].onPress!();
    await vi.waitFor(() => expect(removePost).toHaveBeenCalledWith("post-1", "Removed after report: Intimate image shared without consent"));
    expect(removalNote({ reason: "Copyright notice" })).toBe("Removed after report: Copyright notice");
    // The request is not closed by it.
    expect(onClose).not.toHaveBeenCalled();
  });

  it("finds a photograph by its member, starting from the name the request points at", async () => {
    draw(null);
    pressed.buttons["Choose a photograph"]();
    // On iOS the field opens with the name in it, to keep or change.
    expect(calls.prompts).toEqual([]);
    const prompt = calls.iosPrompts.at(-1)!;
    expect(prompt.title).toBe("Whose photograph?");
    expect(prompt.message).toContain("elena.marchetti");
    expect(prompt.kind).toBe("plain-text");
    expect(prompt.value).toBe("elena.marchetti");
    expect(prompt.buttons.map((b) => [b.text, b.style])).toEqual([
      ["Cancel", "cancel"],
      ["Find", undefined],
    ]);
    // An emptied field finds nobody.
    prompt.buttons[1].onPress!("  ");
    expect(fetchProfileByUsername).not.toHaveBeenCalled();
    prompt.buttons[1].onPress!("@Elena.Marchetti");
    await vi.waitFor(() => expect(fetchUserPosts).toHaveBeenCalledWith("id-of-elena.marchetti"));
    expect(fetchProfileByUsername).toHaveBeenCalledWith("elena.marchetti");
    // Where what was sent points at no one, the field opens empty.
    draw(null, { locations: "A photograph of me at the lake" });
    pressed.buttons["Choose a photograph"]();
    expect(calls.iosPrompts.at(-1)!.value).toBe("");
    expect(calls.iosPrompts.at(-1)!.message).toBe("The username of the member who posted it.");
    // On the web, the browser's prompt opens with it.
    platform.OS = "web";
    draw(null);
    pressed.buttons["Choose a photograph"]();
    expect(calls.prompts.at(-1)).toMatchObject({ title: "Whose photograph?", fallback: "elena.marchetti" });
    // A tap in the sheet asks first, then removes as the matched one does.
    const card = code("src/components/admin/RemovalCard.tsx");
    expect(card).toMatch(/<PhotoTile post=\{item\} size=\{tile\} onPress=\{\(\) => confirmRemove\(item\.id\)\}/);
    expect(card).toMatch(/await removePost\(postId, removalNote\(report\)\);/);
    expect(card).toMatch(/\{chosen > 0 \? <Text style=\{styles\.done\}>Removed: \{chosen\}<\/Text> : null\}/);
  });

  it("a name another member had before (0056): both are offered by name, and the one chosen is the one shown", async () => {
    // Someone has "elena.marchetti" now; Elena left it, and is elena.m now.
    vi.mocked(usernameNow).mockResolvedValueOnce("elena.m");
    draw(null);
    pressed.buttons["Choose a photograph"]();
    calls.iosPrompts.at(-1)!.buttons[1].onPress!("elena.marchetti");
    await vi.waitFor(() => expect(calls.alerts.at(-1)?.title).toBe("Two members"));
    const two = calls.alerts.at(-1)!;
    expect(two.message).toBe("elena.marchetti has this username now. elena.m had it before. Whose photograph is it?");
    expect(two.buttons?.map((b) => [b.text, b.style])).toEqual([
      ["elena.marchetti", undefined],
      ["elena.m", undefined],
      ["Cancel", "cancel"],
    ]);
    expect(usernameNow).toHaveBeenCalledWith("elena.marchetti");
    expect(fetchUserPosts).not.toHaveBeenCalled();
    two.buttons![1].onPress!();
    await vi.waitFor(() => expect(fetchUserPosts).toHaveBeenCalledWith("id-of-elena.m"));
    // Nobody has it, and nobody had it: said so.
    vi.mocked(fetchProfileByUsername).mockResolvedValueOnce(null);
    draw(null);
    pressed.buttons["Choose a photograph"]();
    calls.iosPrompts.at(-1)!.buttons[1].onPress!("nobody.ever");
    await vi.waitFor(() => expect(calls.alerts.at(-1)).toMatchObject({ title: "Not found", message: "No member has or had that username." }));
  });

  it("copies the address to write from the support address, and never opens a mail of an admin's own", async () => {
    draw(null);
    pressed.buttons["Copy address"]();
    await vi.waitFor(() => expect(Clipboard.setStringAsync).toHaveBeenCalledWith("someone@example.com"));
    const card = code("src/components/admin/RemovalCard.tsx");
    expect(card).toContain("Copied. Write from support@vintagesocial.app, not your own address.");
    expect(card).not.toMatch(/mailto:/i);
    expect(card).not.toMatch(/Linking/);
  });

  it("is closed as handled with its reference, or after a confirm as not a valid request", () => {
    draw("post-1");
    pressed.buttons["Mark handled"]();
    expect(onClose).toHaveBeenLastCalledWith("resolved", "Handled: R-7K2Q9XAB");
    onClose.mockClear();
    pressed.buttons["Not a valid request"]();
    expect(onClose).not.toHaveBeenCalled();
    const confirm = calls.alerts.at(-1)!;
    expect(confirm.buttons?.[0]).toMatchObject({ text: "Cancel", style: "cancel" });
    confirm.buttons![1].onPress!();
    expect(onClose).toHaveBeenLastCalledWith("dismissed", "Not a valid request");
    // The queue closes it through its one action, which takes it off the list at once and says a refusal.
    const queue = code("app/admin/reports.tsx");
    expect(queue).toMatch(/onClose=\{\(close, note\) => act\.mutate\(\{ report: item, action: \{ close, note \}, also: \[\] \}\)\}/);
    expect(queue).toMatch(/if \(typeof action === "object"\) \{\s*await resolveReport\(report\.id, action\.close, action\.note\);\s*return;\s*\}/);
  });

  it("says a failure in the app's words", () => {
    const card = code("src/components/admin/RemovalCard.tsx");
    expect(card).toContain('showAlert("Action failed", errorMessage(err, "Nothing changed. Try again in a moment."))');
    expect(card).not.toMatch(/String\(err\)|\berr\.message\b/);
  });
});

describe("the reason that starts the clock", () => {
  it("is offered to members, exactly as the database matches it", () => {
    expect(REPORT_REASONS).toContain("Intimate image shared without consent");
    expect(INTIMATE_REASON).toBe("Intimate image shared without consent");
    expect(REPORT_REASONS.indexOf(INTIMATE_REASON)).toBe(REPORT_REASONS.indexOf("Explicit or unsafe content") + 1);
  });

  it("says, once chosen, that it is acted on within 48 hours, and details are kept to a thousand characters", () => {
    const screen = code("app/report.tsx");
    expect(screen).toContain('{reason === INTIMATE_REASON ? <Text style={styles.clock}>We act on this within 48 hours.</Text> : null}');
    expect(screen).toMatch(/onChangeText=\{setDetails\}\s*multiline\s*maxLength=\{1000\}/);
  });
});

describe("what is due", () => {
  const row = (id: string, target: { post_id?: string | null; target_type?: string } = {}) => ({
    id,
    post_id: null,
    comment_id: null,
    target_type: "post",
    ...target,
  });

  it("is left out of the list under it, which keeps the rest in its order", () => {
    const list = [row("a"), row("b"), row("c"), row("d")];
    expect(notDue(list, [row("c"), row("a")]).map((r) => r.id)).toEqual(["b", "d"]);
    expect(notDue(list, [])).toBe(list);
  });

  it("is read on its own and drawn above the open list, so one on a page not yet read is still first", () => {
    const queue = code("app/admin/reports.tsx");
    expect(queue).toMatch(/const due = useQuery\(\{\s*queryKey: \["admin-reports", "due"\],\s*queryFn: fetchDueReports,\s*enabled: isAdmin,\s*\}\);/);
    expect(queue).toMatch(/ListHeaderComponent=\{\s*tab === "open" && \(dueShown\.length \|\| due\.isError\) \?/);
    expect(queue).toMatch(/\{dueShown\.map\(\(item\) => \(\s*<React\.Fragment key=\{item\.id\}>\{renderReport\(\{ item \}\)\}<\/React\.Fragment>\s*\)\)\}/);
    expect(queue).toMatch(/renderItem=\{renderReport\}/);
    // The open list with only what is due in it is not "No open reports".
    expect(queue).toMatch(/reports\.isFetched && !dueShown\.length \? \(\s*<EmptyState/);
  });

  it("a member's report with a deadline keeps its card, with the deadline under its headline", () => {
    const queue = code("app/admin/reports.tsx");
    expect(queue).toMatch(
      /\{postAge\(item\.created_at\)\}\s*<\/Text>\s*\{tab === "open" && item\.remove_by \? <RemovalDeadline removeBy=\{item\.remove_by\} \/> : null\}\s*<Text style=\{styles\.reason\}>/,
    );
    // A request from the form has its own card; nothing else does.
    expect(queue).toMatch(/const renderReport = \(\{ item \}: \{ item: ReportWithRefs \}\) =>\s*item\.removal_request \? \(\s*<RemovalCard/);
  });

  it("a request that matched nothing says what to do", () => {
    const queue = code("app/admin/reports.tsx");
    const gone = queue.slice(queue.indexOf("function goneSince"), queue.indexOf("export default function"));
    expect(gone).toContain(
      'if (report.target_type === "removal" && !report.post_id) return "Nothing in the club was matched from what was sent. Read it, find the photograph, and write to the person who asked.";',
    );
    expect(queue).toMatch(/gone=\{goneSince\(item\)\}/);
  });

  it("a request is never closed with members' reports on the same photograph: it stays open for the copies", () => {
    const rows = [row("r1", { post_id: "p1" }), row("r2", { post_id: "p1", target_type: "removal" }), row("r3", { post_id: "p1" })];
    expect(removalTarget(rows[1])).toBe("post:p1");
    expect(sameTarget(rows, rows[0]).map((r) => r.id)).toEqual(["r3"]);
    expect(sameTarget(rows, rows[1])).toEqual([]);
  });
});
