import { supabase } from "@/lib/supabase";
import { isDemoMode } from "@/lib/env";
import * as demo from "@/demo/store";
import { DEMO_IDS, DEMO_PROFILES } from "@/demo/fixtures";
import { setInviteQuota } from "./moderation";
import { functionMissing, noteRpcMissing, rpcKnownMissing } from "./rpcMissing";

/**
 * The admins' Launch screen (app/admin/launch.tsx), read and written by
 * the database for admins only (admin_launch and the three circle
 * functions, migration 0050), which refuse anyone else.
 *
 * VINTAGE opens one circle of friends at a time. A circle is an admin's
 * name for a group and how many people it is meant to hold; members are
 * marked as belonging to one. Nothing is kept about anyone who is not a
 * member: a name that is not a member's username is handed back and kept
 * nowhere.
 *
 * Counted as Growth counts them (admin_growth, 0049): approved members
 * who are not house accounts, are not left out (the App Review account),
 * and were not invited by one who is. A new member's three numbers are
 * worked out from follows and posts over their first seven days; nothing
 * a member opens or looks at is counted.
 */

/** A member marked as belonging to a circle. */
export interface LaunchMember {
  id: string;
  username: string;
}

/** A circle, and how far it is: its approved marked members of its target. */
export interface LaunchCircle {
  id: number;
  name: string;
  target: number;
  marked: number;
  members: LaunchMember[];
}

/**
 * A member who has taken up every invitation they were given: what they
 * were given and took up, and nothing else about them (not their
 * followers, follows or posts). The list comes the latest to run out
 * first, and leaves out a member whose invitations an admin took down.
 */
export interface LaunchOut {
  id: string;
  username: string;
  full_name: string | null;
  avatar_url: string | null;
  invite_quota: number;
  used: number;
}

/** A member who joined in the last 30 days, and three numbers from their first seven. */
export interface LaunchNewcomer {
  id: string;
  username: string;
  full_name: string | null;
  avatar_url: string | null;
  joined_at: string;
  /** Members they follow who follow them back, both follows made in those days. */
  mutual: number;
  /** Photographs the members they follow had posted by the end of those days: what their Home held. */
  friends_posts: number;
  /** Photographs they posted in those days. */
  posts: number;
}

export interface Launch {
  as_of: string;
  /** The founding cut-off (a setting from 0050), and the last member number given (null before any). */
  founding: { limit: number; last_number: number | null };
  circles: LaunchCircle[];
  /** How many a top-up gives (the invitations every new member is given), how many have run out, and the latest 200 of them. */
  invitations: { step: number; out_total: number; out: LaunchOut[] };
  /** Pending applications: how many, how many from their fifth day, how many a week or more, the oldest's days. */
  applications: { pending: number; due: number; late: number; oldest_days: number | null };
  newcomers: LaunchNewcomer[];
}

/** What a marking did: the usernames marked, and the names that are not members' (kept nowhere). */
export interface Marked {
  marked: string[];
  not_found: string[];
}

/** A demo member's picture, as the demo's profiles have it. */
const pictureOf = (id: string): string | null => DEMO_PROFILES.find((p) => p.id === id)?.avatar_url ?? null;

/** What the demo shows: fixed, as a small club's would be, and changed by the demo's own taps. */
export const DEMO_LAUNCH: Launch = {
  as_of: "2026-12-08T09:00:00.000Z",
  founding: { limit: 10000, last_number: 11 },
  circles: [
    {
      id: 1,
      name: "Circle one",
      target: 40,
      marked: 4,
      members: [
        { id: DEMO_IDS.elena, username: "elena.marchetti" },
        { id: DEMO_IDS.june, username: "june.nakamura" },
        { id: DEMO_IDS.margot, username: "margot.dubois" },
        { id: DEMO_IDS.tomas, username: "tomas.lindqvist" },
      ],
    },
  ],
  invitations: {
    step: 5,
    out_total: 2,
    out: [
      {
        id: DEMO_IDS.june,
        username: "june.nakamura",
        full_name: "June Nakamura",
        avatar_url: pictureOf(DEMO_IDS.june),
        invite_quota: 2,
        used: 2,
      },
      {
        id: DEMO_IDS.margot,
        username: "margot.dubois",
        full_name: "Margot Dubois",
        avatar_url: pictureOf(DEMO_IDS.margot),
        invite_quota: 1,
        used: 1,
      },
    ],
  },
  applications: { pending: 2, due: 0, late: 0, oldest_days: 3 },
  newcomers: [
    {
      id: DEMO_IDS.niko,
      username: "niko.papadakis",
      full_name: "Niko Papadakis",
      avatar_url: pictureOf(DEMO_IDS.niko),
      joined_at: "2026-12-05T10:00:00.000Z",
      mutual: 2,
      friends_posts: 7,
      posts: 1,
    },
    {
      id: DEMO_IDS.ines,
      username: "ines.almeida",
      full_name: "Inês Almeida",
      avatar_url: pictureOf(DEMO_IDS.ines),
      joined_at: "2026-11-20T10:00:00.000Z",
      mutual: 6,
      friends_posts: 18,
      posts: 4,
    },
  ],
};

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The demo's Launch, as its taps have left it. */
let demoLaunch: Launch = copy(DEMO_LAUNCH);

/** Put the demo's Launch back as it was (tests). */
export function resetDemoLaunch(): void {
  demoLaunch = copy(DEMO_LAUNCH);
}

/** The Launch screen's numbers; null where the database has no such function yet. Any other error throws. */
export async function fetchLaunch(): Promise<Launch | null> {
  if (isDemoMode()) return copy(demoLaunch);
  if (rpcKnownMissing("admin_launch")) return null;
  const { data, error } = await supabase.rpc("admin_launch");
  if (error) {
    if (!functionMissing(error)) throw error;
    noteRpcMissing("admin_launch");
    return null;
  }
  return (data as Launch | null) ?? null;
}

/** A circle added (circle null), or renamed and resized. Its id. The database's own words when it refuses. */
export async function saveCircle(circle: number | null, name: string, target: number): Promise<number> {
  if (isDemoMode()) return demoSaveCircle(circle, name, target);
  const { data, error } = await supabase.rpc("admin_set_circle", { p_circle: circle, p_name: name, p_target: target });
  if (error) throw error;
  return Number(data);
}

/** Members marked as belonging to a circle, by username. Only members are marked. */
export async function markCircle(circle: number, usernames: string[]): Promise<Marked> {
  if (isDemoMode()) return demoMarkCircle(circle, usernames);
  const { data, error } = await supabase.rpc("admin_mark_circle", { p_circle: circle, p_usernames: usernames });
  if (error) throw error;
  const result = (data ?? {}) as Partial<Marked>;
  return { marked: result.marked ?? [], not_found: result.not_found ?? [] };
}

/** A member's mark taken off. */
export async function unmarkCircle(profileId: string): Promise<void> {
  if (isDemoMode()) {
    for (const c of demoLaunch.circles) unmarkIn(c, profileId);
    return;
  }
  const { error } = await supabase.rpc("admin_unmark_circle", { p_profile_id: profileId });
  if (error) throw error;
}

/**
 * One tap from Launch: the member's allowance raised by `step` (the
 * invitations every new member is given), through the admins' existing
 * function (admin_set_invite_quota, 0016), which tells the member. From
 * the last read: two admins tapping at once give one step, not two.
 */
export async function topUpInvitations(member: { id: string; invite_quota: number }, step: number): Promise<number> {
  const quota = await setInviteQuota(member.id, member.invite_quota + step);
  if (isDemoMode()) {
    const out = demoLaunch.invitations.out
      .map((m) => (m.id === member.id ? { ...m, invite_quota: quota } : m))
      .filter((m) => m.used >= m.invite_quota);
    demoLaunch.invitations.out_total -= demoLaunch.invitations.out.length - out.length;
    demoLaunch.invitations.out = out;
  }
  return quota;
}

// ---------------------------------------------------------------------------
// The demo's circles, answering taps as the database would.
// ---------------------------------------------------------------------------

function demoSaveCircle(circle: number | null, name: string, target: number): number {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > 40) throw new Error("A circle’s name is 1 to 40 characters.");
  if (!Number.isInteger(target) || target < 1 || target > 1000) throw new Error("A circle holds between 1 and 1000 people.");
  const same = demoLaunch.circles.find((c) => c.name.toLowerCase() === trimmed.toLowerCase());
  if (same && same.id !== circle) throw new Error("There is a circle by that name.");
  if (circle === null) {
    const id = Math.max(0, ...demoLaunch.circles.map((c) => c.id)) + 1;
    demoLaunch.circles.push({ id, name: trimmed, target, marked: 0, members: [] });
    return id;
  }
  const found = demoLaunch.circles.find((c) => c.id === circle);
  if (!found) throw new Error("No such circle.");
  found.name = trimmed;
  found.target = target;
  return circle;
}

function demoMarkCircle(circle: number, usernames: string[]): Marked {
  const to = demoLaunch.circles.find((c) => c.id === circle);
  if (!to) throw new Error("No such circle.");
  if (usernames.length > 200) throw new Error("At most 200 names at a time.");
  const names = [...new Set(usernames.map((u) => u.trim().replace(/^@/, "").toLowerCase()).filter(Boolean))].sort();
  const marked: string[] = [];
  const notFound: string[] = [];
  for (const n of names) {
    const member = demo.demoFetchMembers(n).find((p) => p.username === n && p.status === "approved");
    if (!member) {
      notFound.push(n);
      continue;
    }
    marked.push(n);
    for (const c of demoLaunch.circles) unmarkIn(c, member.id);
    to.members = [...to.members, { id: member.id, username: member.username }].sort((a, b) => a.username.localeCompare(b.username));
    to.marked = to.members.length;
  }
  return { marked, not_found: notFound };
}

function unmarkIn(c: LaunchCircle, profileId: string): void {
  c.members = c.members.filter((m) => m.id !== profileId);
  c.marked = c.members.length;
}
