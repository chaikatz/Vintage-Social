import { deleteDiskCache, readDiskCache, writeDiskCache } from "@/utils/diskCache";

/**
 * On this day's counts, kept on the phone: for each member who turned it
 * on here, how many photographs each of the coming days holds in the years
 * before, and from which years, by the local day (YYYY-MM-DD), so each
 * day's run counts only the new day (src/memories/dayNotices.ts). In the
 * cache folder: losing them costs a count, nothing more.
 *
 * Deleted with the reminders made from them: a member's own when they turn
 * the switch off (app/settings.tsx), and every member's on any sign-out
 * (src/utils/pushKept.ts), so a phone left signed out keeps nothing of
 * the member who left. Here alone, with nothing but the file, so the
 * sign-out can delete them without importing the library, the api or the
 * query cache.
 */

const FILE = "day-notices.json";
const KEY = "vintage.day-notices";
const IN_CACHE = { dir: "cache" } as const;

export interface DayTally {
  total: number;
  years: number[];
}

/** The file holds each member's counts, by id. */
function byMember(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

export function parseTallies(raw: unknown): Record<string, DayTally> {
  const out: Record<string, DayTally> = {};
  const all = byMember(raw);
  if (!all) return out;
  for (const [key, value] of Object.entries(all)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !value || typeof value !== "object") continue;
    const { total, years } = value as Record<string, unknown>;
    if (typeof total !== "number" || !Number.isFinite(total) || !Array.isArray(years)) continue;
    if (!years.every((y) => Number.isInteger(y))) continue;
    out[key] = { total, years: years as number[] };
  }
  return out;
}

export function readTallies(userId: string): Record<string, DayTally> {
  return parseTallies(readDiskCache(FILE, KEY, byMember, IN_CACHE)?.[userId]);
}

export function writeTallies(userId: string, tallies: Record<string, DayTally>): void {
  writeDiskCache(FILE, KEY, { ...(readDiskCache(FILE, KEY, byMember, IN_CACHE) ?? {}), [userId]: tallies }, IN_CACHE);
}

/**
 * The counts deleted: with a member's id, theirs alone (the switch turned
 * off), the file going with the last of them; without one, every
 * member's (a sign-out). A file that cannot be read holds nothing worth
 * keeping, and goes too. Never throws.
 */
export function forgetDayCounts(userId?: string): void {
  if (userId !== undefined) {
    const all = readDiskCache(FILE, KEY, byMember, IN_CACHE);
    if (all) {
      if (!(userId in all)) return;
      const rest = { ...all };
      delete rest[userId];
      if (Object.keys(rest).length > 0) {
        writeDiskCache(FILE, KEY, rest, IN_CACHE);
        return;
      }
    }
  }
  deleteDiskCache(FILE, KEY, IN_CACHE);
}
