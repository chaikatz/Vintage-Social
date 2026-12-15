/**
 * Changing a username (migration 0056), the app's side of it: the words,
 * the days, what the phone forgets after a change, what a member's page
 * asked for by a name draws (the member, the page of the member who left
 * the name or whom a recent search kept, a read that failed, or "Member
 * not found"), and who an admin's removal lookup by a username finds.
 *
 * The server decides everything here (public.change_username): the rule
 * at sign-up (3 to 24 lowercase letters, numbers, dots or underscores)
 * and the app's own (no dot first or last); a name another member has, or
 * that is held for another member, or that is reserved (with every dot
 * and underscore taken out, wherever they stand), or that is a house
 * account's or an admin's with a dot moved, refused; at most one change
 * every 14 days; the name left held for its member for 14 days, nobody
 * else's to take, theirs to go back to at any time while it is held,
 * whatever the rule says of it. The app says the same in the same words,
 * and checks only the rule as the member types, so a refusal comes back
 * in the server's own sentence (src/utils/errorMessage.ts shows it as
 * written), the day of a change too soon in the member's own time.
 *
 * The demo (src/demo/store.ts) keeps the same rules with usernameRefusal
 * below, the reserved words among them. Everything here but what is
 * forgotten after a change is pure, and tested as such
 * (tests/change-username.test.ts): the screens only draw what it decides.
 */
import type { QueryClient } from "@tanstack/react-query";
import { invitationDay } from "@/utils/inviteShare";
import { errorMessage } from "@/utils/errorMessage";
import { USERNAME_DOT_ENDS, USERNAME_RE, USERNAME_WAIT_DAYS, normalizeUsername, validateUsername } from "@/utils/validation";
import { forgetSharedPosts } from "@/api/sharedPosts";

/** What Settings is told (public.my_username), or null where the server has no such function. */
export interface UsernameStatus {
  username: string;
  /** An approved member, not a house account, not the App Review account. */
  can_change: boolean;
  /** The App Review account: its username is what the owner's scripts find it by. */
  kept: boolean;
  /** When the next change may be made, while that is still to come. */
  next_change_at: string | null;
  /** The name the member left, while it is held for them, and until when. */
  held: string | null;
  held_until: string | null;
}

/** What a change answers (public.change_username). */
export interface UsernameChanged {
  username: string;
  held: string | null;
  held_until: string | null;
  next_change_at: string | null;
}

/**
 * The invitation links' reserved words (public.reserved_invite_slugs,
 * migration 0012), the only reserved list the app has: a new username is
 * refused when, with every dot and underscore taken out, it is one of
 * these with its hyphens taken out. tests/usernames-0056.test.ts holds
 * this list to 0012's.
 */
export const RESERVED_INVITE_WORDS: readonly string[] = Object.freeze([
  "vintage", "vintagesocial", "vintage-social", "official", "admin", "root",
  "invite", "invites", "invitation", "invitations", "join", "signup", "sign-up",
  "signin", "sign-in", "login", "logout", "register", "account", "accounts",
  "member", "members", "membership", "founder", "founders", "founding",
  "app", "api", "www", "mail", "email", "support", "help", "contact",
  "about", "terms", "privacy", "legal", "security", "settings", "billing",
  "download", "install", "testflight", "appstore", "app-store", "ios",
  "explore", "search", "feed", "profile", "photos", "moderation", "staff",
]);

/** The App Review account's name: the owner's scripts find the account by it, so it never changes. */
export const REVIEW_NAME = "app_review";

/**
 * A name as two names are compared for looking alike: with every dot,
 * underscore and hyphen taken out, wherever they stand. admin_, _admin,
 * a.dmin and ad__min are all admin; app.review, appreview, app_review_
 * and a.pp_review are all the App Review account's name.
 */
export function bareName(name: string): string {
  return name.replace(/[._-]/g, "");
}

/**
 * Whether a new username is reserved, as the server reads it (already
 * trimmed and lowercased): the App Review account's name or one of the
 * invitation links' words, once both are bare. A name that only contains
 * one (vintage.admins, administrator) is not: the owner's choice
 * (APP_STORE_LAUNCH.md, "After 1.3 · Changing a username (0056)").
 */
export function isReservedUsername(name: string): boolean {
  const bare = bareName(name);
  return bare === bareName(REVIEW_NAME) || RESERVED_INVITE_WORDS.some((word) => bareName(word) === bare);
}

/** The server's own sentences, word for word (0056), for the demo to say and the tests to hold. */
export const USERNAME_REFUSALS = Object.freeze({
  format: "A username is 3 to 24 lowercase letters, numbers, dots or underscores, and cannot begin or end with a dot.",
  taken: "That username is taken.",
  reserved: "That username is reserved.",
  same: "That’s already your username.",
  house: "A house account keeps its username.",
  kept: "This account’s username is kept.",
  notApproved: "Only approved members can change their username.",
  suspended: "This account is suspended",
});

/** How the server's refusal of a change too soon begins. */
const WAIT_REFUSAL = "You can change your username again on ";

/**
 * The day as the server says it in its refusal: "You can change your
 * username again on 29 December.", in UTC, as the server keeps it; with
 * `local`, in the member's own time, as Settings says it.
 */
export function waitRefusal(nextChangeAt: string, { local = false }: { local?: boolean } = {}): string {
  return `${WAIT_REFUSAL}${invitationDay(nextChangeAt, { utc: !local })}.`;
}

/**
 * A refused change, in words for the member (errorMessage, the server's
 * own sentence). A change too soon is said with the day in the member's
 * own time, as Settings and the page say it: the server words its day in
 * UTC, which can be the day before or after far from it, and sends the
 * moment itself as the refusal's detail, which is what is read here.
 */
export function changeRefusalWords(err: unknown, fallback: string): string {
  const words = errorMessage(err, fallback);
  const details = err && typeof err === "object" ? (err as { details?: unknown }).details : undefined;
  if (words.startsWith(WAIT_REFUSAL) && typeof details === "string" && !Number.isNaN(Date.parse(details))) {
    return waitRefusal(details, { local: true });
  }
  return words;
}

/** Why a new name would be refused before it is asked for, as the server would say it; null when it may be sent. */
export function usernameRefusal(
  name: string,
  rules: {
    /** The member's own username now. */
    current: string;
    /** Whether another member has this name. */
    takenByAnother: (name: string) => boolean;
    /** Whether this name is held for another member. */
    heldForAnother: (name: string) => boolean;
    /** Whether this name is held for the member themselves (theirs to go back to). */
    heldForMe: (name: string) => boolean;
    /**
     * The house accounts' and the admins' usernames, but the member's
     * own: a name that is one of them once bare (bareName) is taken.
     */
    lookalikeNames: readonly string[];
  },
): string | null {
  if (name === rules.current) return USERNAME_REFUSALS.same;
  // Theirs to go back to, whatever else is true of it: sign-up may have given it a dot first or last.
  if (rules.heldForMe(name)) return null;
  if (!USERNAME_RE.test(name) || name.startsWith(".") || name.endsWith(".")) return USERNAME_REFUSALS.format;
  if (rules.takenByAnother(name)) return USERNAME_REFUSALS.taken;
  if (rules.heldForAnother(name)) return USERNAME_REFUSALS.taken;
  if (isReservedUsername(name)) return USERNAME_REFUSALS.reserved;
  if (rules.lookalikeNames.some((other) => bareName(other) === bareName(name))) return USERNAME_REFUSALS.taken;
  return null;
}

/**
 * What the field says of what is typed: the rule's words, or nothing.
 * The name held for the member is theirs to go back to whatever the rule
 * says of it (a sign-up name with a dot last, dotty.), so nothing is said
 * of it.
 */
export function typedUsernameProblem(typed: string, held?: string | null): string | null {
  const name = normalizeUsername(typed);
  if (name.length === 0 || (held != null && name === held)) return null;
  return validateUsername(typed);
}

/**
 * Whether the field's problem is only a dot last: what every name with a
 * dot in it is for a moment as it is typed ("elena." on the way to
 * "elena.m"). A dot first is never on the way to a name, so not this.
 */
function dotLastWhileTyping(name: string, problem: string | null): boolean {
  return problem === USERNAME_DOT_ENDS && name.endsWith(".") && !name.startsWith(".");
}

/**
 * What the field shows as the member types (typedUsernameProblem), with
 * two waits: every name is too short while its first letters are typed,
 * and ends on a dot while one is typed in it, so those are said only once
 * the typing stops (settled, the name as it stood a moment ago, is what
 * was typed) or the member is finished with the field (left it, or
 * pressed Done), as Apply and Join say them only at Submit. Any other word
 * of the rule is said at once.
 */
export function shownUsernameProblem(
  typed: string,
  settled: string,
  held?: string | null,
  { finished = false }: { finished?: boolean } = {},
): string | null {
  const problem = typedUsernameProblem(typed, held);
  if (problem == null || finished) return problem;
  const name = normalizeUsername(typed);
  const typing = normalizeUsername(settled) !== name;
  if (typing && (name.length < 3 || dotLastWhileTyping(name, problem))) return null;
  return problem;
}

/**
 * What of the field's problem is said aloud (VoiceOver reads the words
 * under a field only when it comes to them): all of it, but a dot last,
 * which is shown once the typing stops, is said only once the member is
 * finished with the field, never while they may still be typing.
 */
export function spokenUsernameProblem(problem: string | null, typed: string, finished: boolean): string | null {
  if (!finished && dotLastWhileTyping(normalizeUsername(typed), problem)) return null;
  return problem;
}

/** Whether what is typed may be sent: a new name, by the rule, while no wait is on; or the name held, at any time. */
export function canSendUsername(typed: string, status: UsernameStatus | null | undefined, now = Date.now()): boolean {
  if (!status?.can_change) return false;
  const name = normalizeUsername(typed);
  if (!name || name === status.username) return false;
  // Going back to the name held is never kept waiting, nor held to the rule for a new name.
  if (name === status.held) return true;
  if (validateUsername(name) != null) return false;
  return !waiting(status, now);
}

/** Whether the next ordinary change is still to come. */
export function waiting(status: UsernameStatus, now = Date.now()): boolean {
  return status.next_change_at != null && Date.parse(status.next_change_at) > now;
}

/** Settings' line under the Username row. */
export function usernameHint(status: UsernameStatus, now = Date.now()): string {
  if (status.kept) return USERNAME_REFUSALS.kept;
  if (!status.can_change) return "Only approved members can change their username.";
  if (waiting(status, now)) return `You can change it again on ${invitationDay(status.next_change_at!)}.`;
  return `Change it once every ${USERNAME_WAIT_DAYS} days.`;
}

/**
 * The screen's words, in the order they are drawn. A link to the old name
 * is followed only by a build that asks username_now (this one and later;
 * on 1.1 to 1.3 it says "Member not found"), hence "in an up-to-date
 * app". Invitations since 1.3 are codes, never named after anyone; a link
 * from before keeps its address and is only closed (app/invites.tsx).
 */
export const USERNAME_SCREEN = Object.freeze({
  rule: "3 to 24 lowercase letters, numbers, dots and underscores, as when you joined.",
  hold: `You can change your username once every ${USERNAME_WAIT_DAYS} days. For ${USERNAME_WAIT_DAYS} days after a change your old one is kept for you: nobody else can take it, links to it still open your profile in an up-to-date app, and you can go back to it.`,
  after: "After that anyone can take it, and @mentions of it in captions and comments lead to them.",
  link: "The invitations you send are codes, never your name. An old link from before invitations were made one at a time keeps its address, whatever your username becomes; you can close it in Invitations.",
});

/** Under the way back to a name held: until when it is. */
export function keptUntil(heldUntil: string): string {
  return `Kept for you until ${invitationDay(heldUntil)}.`;
}

/** The confirming question's words, before a change that holds the old name (a system dialog draws them). */
export function confirmChangeWords(username: string, next: string): string {
  return `Your username becomes ${next}. ${username} is kept for you for ${USERNAME_WAIT_DAYS} days: nobody else can take it, and links to it still open your profile in an up-to-date app. After that anyone can take it, and links to it stop reaching you. Your next change can be made in ${USERNAME_WAIT_DAYS} days.`;
}

/**
 * What Settings' row and the page show the moment a change is made, from
 * what the change answered, while my_username is read again: never the
 * old name, even for a moment.
 */
export function statusAfterChange(prev: UsernameStatus | null | undefined, changed: UsernameChanged): UsernameStatus | null | undefined {
  if (!prev) return prev;
  return {
    ...prev,
    username: changed.username,
    held: changed.held,
    held_until: changed.held_until,
    next_change_at: changed.next_change_at,
  };
}

/**
 * After a change: the pages the phone keeps under the old name are
 * forgotten (a member's page is kept by its name, ["profile", name], and
 * one asked for by a name left, ["username-now", name]: a page still open
 * under the old name reads it again when it is next drawn, finds nobody
 * there, and follows the name to its member), then everything else is
 * read again, so no row, list or page shows the old name: every post,
 * comment, like, tag, thread and list reads its author's name with it,
 * and Settings its Username row. A thread keeps the photographs shared in
 * it, with their authors, for a few minutes outside the pages
 * (src/api/sharedPosts.ts): those are forgotten too, so the thread's next
 * read has the new name at once. The member's own profile, held by the
 * session, is read again by the screen (refreshProfile): the Profile
 * tab's title, and what draws the pages above again.
 */
export async function afterUsernameChange(queryClient: QueryClient, old: string): Promise<void> {
  queryClient.removeQueries({ queryKey: ["profile", old] });
  queryClient.removeQueries({ queryKey: ["username-now"] });
  forgetSharedPosts();
  await queryClient.invalidateQueries();
}

/** A member as the page reads one: who, and the name they have. */
export interface NamedMember {
  id: string;
  username: string;
}

/** The little of a read the page's decision looks at (a react-query result: src/components/readState.ts). */
export interface PageRead<T> {
  isError: boolean;
  isFetched: boolean;
  data: T | undefined;
}

/**
 * A member's page asked for by a name (app/user/[username].tsx): which of
 * the two further reads to make. `now` (public.username_now) once nobody
 * has the name. `kept` (the member a recent search kept with the name,
 * by their id) once the name is read and is not theirs: someone else has
 * it now, or nobody does.
 */
export function askedPageReads(found: PageRead<NamedMember | null>, keptId?: string | null): { now: boolean; kept: boolean } {
  const nobody = found.data === null;
  return {
    now: nobody,
    kept: Boolean(keptId) && found.data !== undefined && (nobody || found.data!.id !== keptId),
  };
}

/** What a member's page asked for by a name draws. */
export type AskedPage =
  /** The member who has the name. */
  | { draw: "member" }
  /** Another name: the page asks for it instead (the member it was kept for, or who left it). */
  | { draw: "go"; to: string }
  /** A read failed before it answered: said, with a way to try that read again. */
  | { draw: "failed"; read: "found" | "now" | "kept" }
  /** Still asking: the skeleton. */
  | { draw: "waiting" }
  | { draw: "not found" };

/**
 * A member's page asked for by a name: what it draws, from the three
 * reads askedPageReads asks for. In order:
 *   - The member who has the name, unless a recent search kept another
 *     member with it (keptId).
 *   - A recent search's member, whenever they can be read and the name is
 *     not theirs now, whether someone else has it or nobody does: their
 *     page under the name they have now. Searching found them, so they
 *     come first, before whoever left the name since. If they cannot be
 *     read (a block, an account gone), the member who has the name, or,
 *     with nobody, as below.
 *   - Nobody has the name and it is held for the member who left it
 *     (username_now): their page under the name they have now.
 *   - Otherwise "Member not found", only once every read it waits on has
 *     answered. A read that failed says so (LoadFailed), never "not
 *     found": the app's rule (src/components/readState.ts).
 */
export function askedPage(
  asked: string,
  reads: { found: PageRead<NamedMember | null>; now: PageRead<string | null>; kept: PageRead<NamedMember | null> },
  keptId?: string | null,
): AskedPage {
  const name = normalizeUsername(asked);
  const { found, now, kept } = reads;
  const failed = (read: PageRead<unknown>) => read.isError && read.data === undefined;
  if (failed(found)) return { draw: "failed", read: "found" };
  if (found.data === undefined) return { draw: "waiting" };
  if (found.data && (!keptId || found.data.id === keptId)) return { draw: "member" };
  if (keptId) {
    if (failed(kept)) return { draw: "failed", read: "kept" };
    if (kept.data === undefined) return { draw: "waiting" };
    if (kept.data && kept.data.id === keptId && kept.data.username !== name) return { draw: "go", to: kept.data.username };
    if (found.data) return { draw: "member" };
  }
  if (failed(now)) return { draw: "failed", read: "now" };
  if (now.data === undefined) return { draw: "waiting" };
  if (now.data && now.data !== name) return { draw: "go", to: now.data };
  return { draw: "not found" };
}

/** Who a username typed in an admin's removal lookup finds (Choose a photograph, src/components/admin/RemovalCard.tsx). */
export type RemovalLookup =
  | { found: "nobody" }
  /** One member: the one who has the name, or, with nobody, the one who had it (formerly: the name typed). */
  | { found: "one"; member: NamedMember; formerly: string | null }
  /** Someone has the name now, and another member had it before: the admin chooses. */
  | { found: "two"; now: NamedMember; before: NamedMember };

/**
 * Who a username typed in Choose a photograph finds (0056: a member may
 * change their username, and the name they leave is anyone's after 14
 * days). From the member who has it now (holder) and the member who left
 * it last (left: username_now, which for an admin answers any name ever
 * left, whoever has it now, under that member's name now). A request
 * names someone as they were when it was written, so when the two are
 * different members, both are offered, by name, and the admin chooses;
 * the same member twice (they left it and went back) is one. Earlier
 * holders than the last: SAFETY_OPERATIONS.md, "A member by a username
 * they had".
 */
export function removalLookup(asked: string, holder: NamedMember | null, left: NamedMember | null): RemovalLookup {
  if (holder && left && holder.id !== left.id) return { found: "two", now: holder, before: left };
  if (holder) return { found: "one", member: holder, formerly: null };
  if (left) return { found: "one", member: left, formerly: asked };
  return { found: "nobody" };
}
