import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import { isDemoMode } from "@/lib/env";
import { forgetDayCounts } from "@/memories/dayCounts";
import { deleteDiskCache, readDiskCache, writeDiskCache } from "./diskCache";

/**
 * The push token this phone has filed, and the phone's way to stop
 * receiving. Filing and removing the token's row is push.ts's, through
 * the api; this part needs neither, so the auth listener made with the
 * client (src/lib/supabase.ts) can use it without importing its own
 * client back through the api.
 */

/** The one token this launch has filed, once known, so sign-out can drop it. */
let currentToken: string | null = null;

/**
 * The token last filed from this phone, kept on it, so sign-out can take
 * it away even in a launch whose own registration failed.
 *
 * Only the token this launch had filed was known before: a launch that
 * could not reach Expo for a token (no signal at the start), or one that
 * signed out before registering, left the row an earlier launch filed,
 * under the member who had just left, and the phone went on being told
 * about their likes and messages while signed out. Kept in the cache
 * folder, which is not backed up: a phone restored from this one's backup
 * must not take this phone's token for its own. If iOS empties the folder,
 * the token is simply not known, and sign-out does what it does when the
 * token cannot be removed (push.ts).
 */
const TOKEN_FILE = "push-token.json";
const TOKEN_KEY = "vintage.push-token";
const IN_CACHE = { dir: "cache" } as const;

interface KeptToken {
  v: 1;
  token: string;
}

export function parseKeptToken(raw: unknown): KeptToken | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || typeof r.token !== "string" || !r.token) return null;
  return { v: 1, token: r.token };
}

function keptToken(): string | null {
  return readDiskCache(TOKEN_FILE, TOKEN_KEY, parseKeptToken, IN_CACHE)?.token ?? null;
}

/** The token about to be filed: known, and kept, before the filing can fail. */
export function noteToken(token: string): void {
  currentToken = token;
  writeDiskCache(TOKEN_FILE, TOKEN_KEY, { v: 1, token } satisfies KeptToken, IN_CACHE);
}

/** The token sign-out should remove: this launch's, or failing that the one kept. */
export function takeToken(): string | null {
  const token = currentToken ?? keptToken();
  currentToken = null;
  return token;
}

/** Its row has been removed: nothing left to act on. */
export function tokenRemoved(): void {
  deleteDiskCache(TOKEN_FILE, TOKEN_KEY, IN_CACHE);
}

/** Whether this phone can be pushed to at all. */
export function pushSupported(): boolean {
  return Platform.OS !== "web" && !isDemoMode() && Device.isDevice;
}

/**
 * Unregister this phone from push notifications, and forget its token.
 * Only when a token was filed from it, or when it may receive at all.
 */
export async function stopReceiving(filed: boolean): Promise<void> {
  tokenRemoved();
  if (!pushSupported()) return;
  try {
    if (!filed && (await Notifications.getPermissionsAsync()).status !== "granted") return;
    await Notifications.unregisterForNotificationsAsync();
  } catch {
    // Nothing more this phone can do; the push function retires the token
    // once Apple reports it gone.
  }
}

/**
 * The identifiers of On this day's own notices, the ones this phone
 * schedules for itself from the member's library (src/memories/
 * dayNotices.ts): `vintage.day.` and the day. Nothing else is touched by
 * what takes them back.
 */
export const DAY_NOTICE_PREFIX = "vintage.day.";

/** How many times this launch has taken On this day's notices back. */
let dayNoticesTakenBack = 0;

/**
 * How many times this launch has taken On this day's notices back, counted
 * as each taking back begins. A run that was counting the library when the
 * number moved (the member signed out, or turned the switch off) schedules
 * nothing, and a day's run done before it moved is not taken as done
 * (src/memories/dayNotices.ts).
 */
export function dayNoticeGeneration(): number {
  return dayNoticesTakenBack;
}

/**
 * Take back every On this day notice scheduled on this phone, and no
 * other: when the member turns the switch off, when what they need is no
 * longer there, and on every sign-out, so a phone left signed out, or
 * handed to the next member, never says the last member's library is
 * worth a look. Never throws: a notice that cannot be taken back now is
 * taken back on the next run.
 */
export async function cancelDayNotices(): Promise<void> {
  // Before anything is awaited, so a run under way sees it at once.
  dayNoticesTakenBack += 1;
  if (Platform.OS === "web") return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const request of scheduled) {
      if (!request.identifier.startsWith(DAY_NOTICE_PREFIX)) continue;
      try {
        await Notifications.cancelScheduledNotificationAsync(request.identifier);
      } catch {
        // The next one is still worth taking back.
      }
    }
  } catch {
    // Nothing this phone can say about its notices now.
  }
}

/**
 * The identifiers of the reminders to post, which this phone also
 * schedules for itself (src/memories/postReminders.ts): `vintage.post.`
 * and the day. Apart from On this day's: neither prefix begins the other,
 * so what takes back the one never touches the other, nor anything else
 * on the phone.
 */
export const POST_REMINDER_PREFIX = "vintage.post.";

/** How many times this launch has taken the reminders to post back. */
let postRemindersTakenBack = 0;

/**
 * How many times this launch has taken the reminders to post back, counted
 * as each taking back begins. A run that was reading when the number moved
 * (the member signed out, or turned the switch off) schedules nothing.
 */
export function postReminderGeneration(): number {
  return postRemindersTakenBack;
}

/**
 * Take back every reminder to post scheduled on this phone, and no other:
 * when the member turns them off, when what they need is no longer there,
 * and on every sign-out. Never throws.
 */
export async function cancelPostReminders(): Promise<void> {
  // Before anything is awaited, so a run under way sees it at once.
  postRemindersTakenBack += 1;
  if (Platform.OS === "web") return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const request of scheduled) {
      if (!request.identifier.startsWith(POST_REMINDER_PREFIX)) continue;
      try {
        await Notifications.cancelScheduledNotificationAsync(request.identifier);
      } catch {
        // The next one is still worth taking back.
      }
    }
  } catch {
    // Nothing this phone can say about its notices now.
  }
}

/** How many times this launch has seen the session leave the phone. */
let signedOutTimes = 0;

/**
 * How many times this launch has seen the session leave the phone, counted
 * before anything of the sign-out is awaited. A reminder run asked for
 * before the number moved, and still waiting its turn or reading when it
 * does, sets nothing for the member who left (src/memories/postReminders.ts).
 */
export function signOutCount(): number {
  return signedOutTimes;
}

/**
 * The session has left this phone: signed out on it, or without a
 * sign-out made on it (a refresh token the server refused: a sign-out or
 * a password change on another device). The member's On this day notices
 * go first, whichever it was, and with them the counts they were made
 * from, every member's on this phone (src/memories/dayCounts.ts); then
 * their reminders to post. Then,
 * as there is no session to remove the token's row with, if this phone
 * filed a token that sign-out did not take away, the phone stops
 * receiving.
 *
 * Called by the auth listener made with the client (src/lib/supabase.ts),
 * not the session provider's: a refresh refused at launch says SIGNED_OUT
 * once, to whoever is listening by then, which can be before the
 * provider has subscribed.
 */
export async function pushAfterSignedOut(): Promise<void> {
  // Before anything is awaited, so a reminder run waiting its turn sees it at once.
  signedOutTimes += 1;
  await cancelDayNotices();
  forgetDayCounts();
  await cancelPostReminders();
  currentToken = null;
  if (keptToken() == null) return;
  await stopReceiving(true);
}
