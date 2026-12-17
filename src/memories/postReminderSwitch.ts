import { readDiskCache, writeDiskCache } from "@/utils/diskCache";

/**
 * Settings' "Reminders to post": whether this phone reminds the member, in
 * the evening after a few days without a photograph, to bring one
 * (./postReminders.ts). On for a member who never said; a member who
 * turned it off keeps it off. Only the answer a member gave is written.
 *
 * Kept on the phone, one answer for each member who has signed in on it,
 * as On this day's switch is (./daySwitch.ts): the reminders are the
 * phone's own, and so is the choice to have them. Kept through a sign-out:
 * it is a choice, not something of the member's to take away.
 */

const FILE = "post-reminders-on.json";
const KEY = "vintage.post-reminders-on";

interface PostReminderSwitch {
  v: 1;
  on: boolean;
}

/** The file holds each member's answer, by id. */
function byMember(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

export function parsePostReminderSwitch(raw: unknown): PostReminderSwitch | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || typeof r.on !== "boolean") return null;
  return { v: 1, on: r.on };
}

/** Whether they are on for the member, on this phone: their own answer, and on when they never gave one. */
export function readPostReminderSwitch(userId: string): boolean {
  if (!userId) return false;
  return parsePostReminderSwitch(readDiskCache(FILE, KEY, byMember)?.[userId])?.on ?? true;
}

export function writePostReminderSwitch(userId: string, on: boolean): void {
  if (!userId) return;
  writeDiskCache(FILE, KEY, { ...(readDiskCache(FILE, KEY, byMember) ?? {}), [userId]: { v: 1, on } satisfies PostReminderSwitch });
}
