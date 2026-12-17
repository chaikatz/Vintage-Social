import { readDiskCache, writeDiskCache } from "@/utils/diskCache";

/**
 * Settings' "On this day from this iPhone": whether this phone reminds the
 * member, on the day, of photographs in its library from that day in
 * other years (src/memories/dayNotices.ts). From build 79 it is on for a
 * member who never said, those who were members before it existed
 * included; a member who turned it off keeps it off. Only the answer a
 * member gave is written: one who never chose is never written down as
 * having chosen.
 *
 * Kept on the phone, one answer for each member who has signed in on it:
 * the library is the phone's, and so is the choice to be reminded of it.
 * It was off until turned on before build 79, so an answer kept from then
 * is one the member gave: "on" turned on, "off" turned back off.
 */

const FILE = "day-notices-on.json";
const KEY = "vintage.day-notices-on";

interface DaySwitch {
  v: 1;
  on: boolean;
}

/** The file holds each member's answer, by id. */
function byMember(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

export function parseDaySwitch(raw: unknown): DaySwitch | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || typeof r.on !== "boolean") return null;
  return { v: 1, on: r.on };
}

/** Whether it is on for the member, on this phone: their own answer, and on when they never gave one. */
export function readDaySwitch(userId: string): boolean {
  if (!userId) return false;
  return parseDaySwitch(readDiskCache(FILE, KEY, byMember)?.[userId])?.on ?? true;
}

export function writeDaySwitch(userId: string, on: boolean): void {
  if (!userId) return;
  writeDiskCache(FILE, KEY, { ...(readDiskCache(FILE, KEY, byMember) ?? {}), [userId]: { v: 1, on } satisfies DaySwitch });
}
