/**
 * Changing a username (migration 0056), the app's side of it: the words,
 * the days, what the phone forgets after a change, and where a page asked
 * for by a name its member has left goes instead.
 *
 * The server decides everything here (public.change_username): the rule
 * at sign-up (3 to 24 lowercase letters, numbers, dots or underscores)
 * and the app's own (no dot first or last); a name another member has, or
 * that is held for another member, or that is reserved, refused; at most
 * one change every 14 days; the name left held for its member for 14
 * days, nobody else's to take, theirs to go back to at any time while it
 * is held. The app says the same in the same words, and checks only the
 * rule as the member types, so a refusal comes back in the server's own
 * sentence (src/utils/errorMessage.ts shows it as written).
 *
 * The demo (src/demo/store.ts) keeps the same rules with usernameRefusal
 * below, the reserved words among them.
 */
import type { QueryClient } from "@tanstack/react-query";
import { invitationDay } from "@/utils/inviteShare";
import { USERNAME_RE, USERNAME_WAIT_DAYS, normalizeUsername, validateUsername } from "@/utils/validation";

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
 * refused when, with its dots and underscores read as hyphens, it is one
 * of these. tests/usernames-0056.test.ts holds this list to 0012's.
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

/** The App Review account's name, and the two that would pass for it. */
export const REVIEW_NAMES: readonly string[] = Object.freeze(["app_review", "app.review", "appreview"]);

/** Whether a new username is reserved, as the server reads it (already trimmed and lowercased). */
export function isReservedUsername(name: string): boolean {
  return REVIEW_NAMES.includes(name) || RESERVED_INVITE_WORDS.includes(name.replace(/[._]/g, "-"));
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

/** The day as the server says it in its refusal: "You can change your username again on 29 December." */
export function waitRefusal(nextChangeAt: string): string {
  return `You can change your username again on ${invitationDay(nextChangeAt, { utc: true })}.`;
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
    /** The house accounts' usernames. */
    houseNames: readonly string[];
  },
): string | null {
  if (name === rules.current) return USERNAME_REFUSALS.same;
  if (!USERNAME_RE.test(name) || name.startsWith(".") || name.endsWith(".")) return USERNAME_REFUSALS.format;
  if (rules.takenByAnother(name)) return USERNAME_REFUSALS.taken;
  if (rules.heldForMe(name)) return null;
  if (rules.heldForAnother(name)) return USERNAME_REFUSALS.taken;
  if (isReservedUsername(name)) return USERNAME_REFUSALS.reserved;
  const bare = (n: string) => n.replace(/[._]/g, "");
  if (rules.houseNames.some((house) => bare(house) === bare(name))) return USERNAME_REFUSALS.taken;
  return null;
}

/** What the field says of what is typed, as the member types: the rule's words, or nothing. */
export function typedUsernameProblem(typed: string): string | null {
  if (normalizeUsername(typed).length === 0) return null;
  return validateUsername(typed);
}

/** Whether what is typed may be sent: a new name, by the rule, while no wait is on. */
export function canSendUsername(typed: string, status: UsernameStatus | null | undefined, now = Date.now()): boolean {
  if (!status?.can_change) return false;
  const name = normalizeUsername(typed);
  if (!name || name === status.username || validateUsername(name) != null) return false;
  // Going back to the name held is never kept waiting.
  if (name === status.held) return true;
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

/** The screen's words, in the order they are drawn. */
export const USERNAME_SCREEN = Object.freeze({
  rule: "3 to 24 lowercase letters, numbers, dots and underscores, as when you joined.",
  hold: `You can change your username once every ${USERNAME_WAIT_DAYS} days. For ${USERNAME_WAIT_DAYS} days after a change your old one is kept for you: nobody else can take it, links to it still open your profile, and you can go back to it.`,
  after: "After that anyone can take it, and @mentions of it in captions and comments lead to them.",
  link: "Your invitation link stays as it is. You can change it in Invitations.",
});

/** Under the way back to a name held: until when it is. */
export function keptUntil(heldUntil: string): string {
  return `Kept for you until ${invitationDay(heldUntil)}.`;
}

/** The confirming question's words, before a change that holds the old name (a system dialog draws them). */
export function confirmChangeWords(username: string): string {
  return `${username} is kept for you for ${USERNAME_WAIT_DAYS} days: nobody else can take it, and links to it still open your profile. After that anyone can take it, and links to it stop reaching you. Your next change can be made in ${USERNAME_WAIT_DAYS} days.`;
}

/**
 * After a change: the pages the phone keeps under the old name are
 * forgotten (a member's page is kept by its name, ["profile", name], and
 * one asked for by a name left, ["username-now", name]: a page still open
 * under the old name reads it again when it is next drawn, finds nobody
 * there, and follows the name to its member), then everything else is
 * read again, so no row, list or page shows the old name: every post,
 * comment, like, tag, thread and list reads its author's name with it,
 * and Settings its Username row. The member's own profile, held by the
 * session, is read again by the screen (refreshProfile): the Profile
 * tab's title, and what draws the pages above again.
 */
export async function afterUsernameChange(queryClient: QueryClient, old: string): Promise<void> {
  queryClient.removeQueries({ queryKey: ["profile", old] });
  queryClient.removeQueries({ queryKey: ["username-now"] });
  await queryClient.invalidateQueries();
}

/**
 * A member's page asked for by a name: where it goes instead, or null to
 * stay. Nobody has the name and it is held for the member who left it
 * (public.username_now): their page under the name they have now. A
 * recent search keeps the member's id with their name: if the name is
 * someone else's now, the page of the member it was kept for, under their
 * name now, when they can be read.
 */
export function movedTo(
  asked: string,
  found: { id: string; username: string } | null | undefined,
  now: string | null | undefined,
  keptId?: string | null,
  kept?: { id: string; username: string } | null,
): string | null {
  const name = normalizeUsername(asked);
  if (found === null && now && now !== name) return now;
  if (found && keptId && found.id !== keptId && kept && kept.id === keptId && kept.username !== name) return kept.username;
  return null;
}
