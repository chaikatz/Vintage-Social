import { useEffect } from "react";
import { notePresence } from "@/api/presence";
import { isDemoMode } from "@/lib/env";
import { onReturnFromBackground } from "./appReturn";
import { readDiskCache, writeDiskCache } from "./diskCache";

/**
 * That an approved member opened the app today: once a UTC day, the day
 * the database counts in (note_presence, migration 0049), never the time.
 * For the admins' totals of who uses the club; nothing the member sees
 * waits on it.
 *
 * The day already noted is kept in memory and on the phone, so a day is
 * asked about once, however often the app comes back to the front. A day
 * is marked only once the database has taken it; one that failed is tried
 * again on the next return to the app. A database without the function
 * is not asked again until the app starts afresh. The demo notes nothing.
 */

const FILE = "presence-day.json";
const KEY = "vintage.presence-day";
/** In the cache folder: losing it costs one more call, never a day counted twice (the database keeps one row). */
const IN_CACHE = { dir: "cache" } as const;

/** Today as the database counts days: the UTC date. */
export function presenceDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** The file holds each member's last day noted, by id. */
function byMember(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

function dayKept(userId: string): string | null {
  const day = readDiskCache(FILE, KEY, byMember, IN_CACHE)?.[userId];
  return typeof day === "string" ? day : null;
}

function keepDay(userId: string, day: string): void {
  writeDiskCache(FILE, KEY, { ...(readDiskCache(FILE, KEY, byMember, IN_CACHE) ?? {}), [userId]: day }, IN_CACHE);
}

export interface PresenceDeps {
  note: () => Promise<"noted" | "missing" | "failed">;
  today: () => string;
  readDay: (userId: string) => string | null;
  writeDay: (userId: string, day: string) => void;
}

/**
 * The once-a-day rule, apart from the phone: a function that notes the
 * member's day if it has not been noted, and never two at once.
 */
export function presenceNoter(deps: PresenceDeps): (userId: string) => Promise<void> {
  const noted = new Map<string, string | null>();
  let missing = false;
  let asking = false;
  return async (userId) => {
    if (!userId || missing || asking) return;
    const today = deps.today();
    if (!noted.has(userId)) noted.set(userId, deps.readDay(userId));
    if (noted.get(userId) === today) return;
    asking = true;
    try {
      const answer = await deps.note();
      if (answer === "noted") {
        noted.set(userId, today);
        deps.writeDay(userId, today);
      } else if (answer === "missing") {
        missing = true;
      }
      // "failed": nothing marked, so the next return asks again.
    } finally {
      asking = false;
    }
  };
}

const notePresenceToday = presenceNoter({ note: notePresence, today: () => presenceDay(), readDay: dayKept, writeDay: keepDay });

/** On arrival and on each return to the app, for an approved member, outside the demo. Mounted with the tabs. */
export function usePresence(userId: string | null | undefined, approved: boolean): void {
  useEffect(() => {
    if (!userId || !approved || isDemoMode()) return;
    const ping = () => void notePresenceToday(userId);
    ping();
    return onReturnFromBackground(ping);
  }, [userId, approved]);
}
