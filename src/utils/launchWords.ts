import type { Launch, LaunchCircle, LaunchNewcomer, LaunchOut, Marked } from "@/api/launch";
import { memberNumberText } from "./membership";

/**
 * The admins' Launch screen in words (app/admin/launch.tsx), and the
 * waiting time on the Applications card: plain sentences, no chart.
 *
 * The numbers here are the owner's: an application is answered within a
 * week, and marked from its fifth day; a new member has settled in when,
 * in their first seven days, five members they follow follow them back,
 * the members they follow had posted five photographs, and they posted
 * three. How many invitations a member is given is not here: it is the
 * admins' setting, on the server.
 */

/** An application is answered within this many days (SAFETY_OPERATIONS.md section 1). */
export const ANSWER_WITHIN_DAYS = 7;
/** From this day an application is marked as nearly due. */
export const FLAG_FROM_DAY = 5;
/** A new member's first week, settled in: members who follow them back, photographs from the members they follow, their own. */
export const SETTLED = { mutual: 5, friends: 5, posts: 3 } as const;
/** A new member's first days. */
export const FIRST_WEEK_DAYS = 7;

const DAY_MS = 86_400_000;

/** Whole days from `iso` to `now`, never below 0. */
function daysSince(iso: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / DAY_MS));
}

const days = (n: number) => (n === 1 ? "1 day" : `${n} days`);

/**
 * How long an application has waited, for its card: "Came today",
 * "Waiting 3 days", from the fifth day how long is left to answer it
 * ("due"), and from the seventh that it is over a week ("late").
 */
export function waitingLine(createdAt: string, now: Date = new Date()): { text: string; flag: null | "due" | "late" } {
  const d = daysSince(createdAt, now);
  if (d === 0) return { text: "Came today", flag: null };
  if (d < FLAG_FROM_DAY) return { text: `Waiting ${days(d)}`, flag: null };
  if (d < ANSWER_WITHIN_DAYS) {
    const left = ANSWER_WITHIN_DAYS - d;
    return { text: `Waiting ${days(d)} · answer within ${left === 1 ? "a day" : days(left)}`, flag: "due" };
  }
  return { text: `Waiting ${days(d)} · over a week`, flag: "late" };
}

/** The applications waiting, in a sentence: how many, how long the oldest has waited, and those near or over a week. */
export function applicationsLine(a: Launch["applications"]): string {
  if (a.pending === 0) return "Nothing waiting.";
  const oldest = a.oldest_days ?? 0;
  const how = oldest === 0 ? "since today" : `for ${days(oldest)}`;
  let line = a.pending === 1 ? `1 waiting, ${how}.` : `${a.pending} waiting, the oldest ${how}.`;
  if (a.late > 0) line += ` ${a.late} over a week.`;
  if (a.due > 0) line += ` ${a.due} nearly a week.`;
  return line;
}

/** Whether founding is open, and the last number given. */
export function foundingLine(limit: number, last: number | null): string {
  if (last === null) return "No member numbers given yet.";
  if (limit > last) {
    return `Founding is open: members let in now are told they are founding members. Last number given: ${memberNumberText(last)}.`;
  }
  return `Founding closed at ${memberNumberText(limit)}.`;
}

/** How far a circle is: "34 of 120". */
export function circleProgress(c: Pick<LaunchCircle, "marked" | "target">): string {
  return `${c.marked} of ${c.target}`;
}

/** A member out of invitations: "5 of 5 taken up", and nothing else about them, not their followers, follows or posts. */
export function outLine(m: Pick<LaunchOut, "used" | "invite_quota">): string {
  return `${m.used} of ${m.invite_quota} taken up`;
}

/** Under the list of those out of invitations, when it holds fewer than have run out: "The latest 200 of 214." */
export function outCutLine(shown: number, total: number): string | null {
  return total > shown ? `The latest ${shown} of ${total}.` : null;
}

/** Whether a new member has settled in: all three of their first week's numbers met. */
export function settledIn(n: Pick<LaunchNewcomer, "mutual" | "friends_posts" | "posts">): boolean {
  return n.mutual >= SETTLED.mutual && n.friends_posts >= SETTLED.friends && n.posts >= SETTLED.posts;
}

/**
 * A new member's first week: "Day 3 of 7" (or "First week done"), then
 * each number against its mark ("2 of 5 follow back · 5 of 5 from
 * friends · 1 of 3 posted"), and "settled in" when all three are met.
 */
export function newcomerLine(n: Pick<LaunchNewcomer, "joined_at" | "mutual" | "friends_posts" | "posts">, now: Date = new Date()): string {
  const day = daysSince(n.joined_at, now) + 1;
  const of = (value: number, mark: number) => `${Math.min(value, mark)} of ${mark}`;
  const parts = [
    day <= FIRST_WEEK_DAYS ? `Day ${day} of ${FIRST_WEEK_DAYS}` : "First week done",
    `${of(n.mutual, SETTLED.mutual)} follow back`,
    `${of(n.friends_posts, SETTLED.friends)} from friends`,
    `${of(n.posts, SETTLED.posts)} posted`,
  ];
  if (settledIn(n)) parts.push("settled in");
  return parts.join(" · ");
}

/** What a marking did: "12 marked.", and the names that are not members', which were not marked and are kept nowhere. */
export function markedLine(r: Marked): string {
  const marked = r.marked.length === 0 ? "Nobody marked." : `${r.marked.length} marked.`;
  return r.not_found.length ? `${marked} Not members, so not marked: ${r.not_found.join(", ")}.` : marked;
}

/** Launch's line on the admins' dashboard: the first circle and how far it is, or what the screen holds. */
export function launchDashboardLine(launch: Pick<Launch, "circles">): string {
  const first = launch.circles[0];
  return first ? `${first.name}: ${circleProgress(first)}` : "Circles, invitations, new members";
}
