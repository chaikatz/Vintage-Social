import { useEffect } from "react";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { DEFAULT_PREFS, fetchNotificationPrefs, type NotificationPrefs } from "@/api/notifications";
import { fetchUserPosts } from "@/api/posts";
import { isDemoMode } from "@/lib/env";
import type { PostRow } from "@/types/db";
import { getPendingPosts, subscribePendingPosts } from "@/uploads/store";
import { onReturnFromBackground } from "@/utils/appReturn";
import { cancelPostReminders, DAY_NOTICE_PREFIX, POST_REMINDER_PREFIX, postReminderGeneration } from "@/utils/pushKept";
import { dayNoticesSettled, onDayNoticesSet, serverRemembers } from "./dayNotices";
import { postReminderBody, POST_REMINDER_TITLE } from "./postReminderWords";
import { readPostReminderSwitch } from "./postReminderSwitch";

/**
 * Reminders to post: after two days without a photograph, a word in the
 * early evening to bring one, then one every two or three days while the
 * quiet lasts, never more than three in a week. Tapping one opens the Post
 * tab.
 *
 * They are the phone's own notices, set here for the fortnight ahead and
 * kept in step each time the app comes back to the front and whenever the
 * member posts; there is no background task and nothing on the server. A
 * member who leaves the app alone for a fortnight hears nothing more.
 *
 * The rules, each pinned in tests/post-reminders.test.ts:
 *
 * - Only for a member let in, on an iPhone, outside the demo, with
 *   notifications already allowed and the switch on (Settings, "Reminders
 *   to post", on unless turned off: ./postReminderSwitch.ts). This file
 *   never asks for anything; when a condition is not so, every reminder is
 *   taken back.
 * - At 18:30 on the phone's clock, wherever the phone is that day (a
 *   calendar trigger, not an instant): never between 21:00 and 09:00.
 * - The first on the second day after the day the member last posted (the
 *   day they joined, for one who has not yet posted), then three days on,
 *   two days on, three, two: at most three in any seven days.
 * - None on a day the member posts: posting takes back today's and
 *   tomorrow's at once, and the rest follow from the new day.
 * - At most one of the phone's own notices a day: none on a day On this
 *   day from this iPhone has a notice set for (it wins), nor on a day the
 *   server's own memory would arrive on, while the member hears memories,
 *   as On this day leaves it alone too. A day passed over is not made up.
 * - A reminder for a day to come is only ever set from tomorrow on: one
 *   for today is kept when an earlier run set it, never added, since by
 *   now today's On this day notice may already have come and gone.
 * - At most six set at once (as many as a fortnight holds): with On this
 *   day's fourteen, far inside the 64 an iPhone keeps.
 *
 * Identifiers are `vintage.post.` and the day (src/utils/pushKept.ts);
 * nothing else the phone holds is touched. The same day says the same on
 * every run, so a run with nothing new leaves every reminder as it was,
 * and setting one again under the same identifier replaces it: never two.
 * All of them are taken back on every sign-out (pushAfterSignedOut).
 *
 * Cheap on launch: the first run waits a few seconds after the tabs
 * arrive, and On this day's own run (./dayNotices.ts), which it gives way
 * to. A run reads the phone's notices once, and the member's posts and
 * notification preferences as the app's cache holds them, reading them
 * from VINTAGE only when it holds none (the same reads On this day makes,
 * shared through the cache).
 */

/** The hour and minute, on the phone's clock, a reminder arrives. */
export const POST_REMINDER_HOUR = 18;
export const POST_REMINDER_MINUTE = 30;
/** Never at or after nine in the evening, nor before nine in the morning. */
export const QUIET_FROM_HOUR = 21;
export const QUIET_UNTIL_HOUR = 9;
/** Days looked ahead from today, today included. */
export const POST_REMINDER_DAYS = 14;
/** The first reminder comes on this day after the day the member last posted. */
export const FIRST_REMINDER_AFTER_DAYS = 2;
/** The days between one reminder and the next, in turn: three, then two. */
export const REMINDER_GAPS: readonly number[] = [3, 2];
/** At most this many in any seven days. */
export const MOST_REMINDERS_A_WEEK = 3;
/** At most this many set at once. */
export const MOST_REMINDERS_SET = 6;
/** How long the first run waits after the tabs arrive. */
export const POST_REMINDER_FIRST_RUN_MS = 3000;
/** The Post tab, where a tapped reminder lands (an explicit route, src/utils/pushRoute.ts). */
export const POST_TAB_ROUTE = "/(tabs)/create";

/** One reminder as it should be on the phone. */
export interface PostReminder {
  /** `vintage.post.` and the local day, YYYY-MM-DD. */
  id: string;
  /** 18:30 that day, on the phone's clock. */
  at: Date;
  /** The same, as the phone's wall clock reads it: "YYYY-MM-DD 18:30". */
  when: string;
  body: string;
}

const two = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** Calendar days on, so a day that is 23 or 25 hours long (the clocks changing) is still one day. */
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const DAY_MS = 24 * 60 * 60 * 1000;
/** Whole days from one local midnight to another. */
const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DAY_MS);
const CYCLE_DAYS = REMINDER_GAPS.reduce((a, b) => a + b, 0);

/**
 * The reminders wanted, from the day the member last posted (`since`: the
 * day they joined when they never have, null when neither is known, taken
 * as today). Pure: the same answer for the same day, whenever it is asked.
 * `taken` says which days another notice of the phone's own has (On this
 * day's, the server's memory); `todaySet` whether a reminder for today is
 * already on the phone, the only way one for today is ever kept.
 */
export function plannedPostReminders({
  now,
  since,
  taken = () => false,
  todaySet = false,
}: {
  now: Date;
  since: Date | null;
  taken?: (day: Date) => boolean;
  todaySet?: boolean;
}): PostReminder[] {
  const today = startOfDay(now);
  const t = since?.getTime();
  // A time still to come (a phone whose clock was set back) counts as today.
  const from = t !== undefined && Number.isFinite(t) && t <= now.getTime() ? startOfDay(since!) : today;
  const lastDay = addDays(today, POST_REMINDER_DAYS - 1);
  let day = addDays(from, FIRST_REMINDER_AFTER_DAYS);
  let k = 0;
  // Whole turns of the gaps gone by before today, stepped over at once: a member quiet for years costs no more than one quiet for a week.
  const behind = daysBetween(day, today);
  if (behind > CYCLE_DAYS) {
    const turns = Math.floor((behind - 1) / CYCLE_DAYS);
    day = addDays(day, turns * CYCLE_DAYS);
    k = turns * REMINDER_GAPS.length;
  }
  const out: PostReminder[] = [];
  for (; day.getTime() <= lastDay.getTime() && out.length < MOST_REMINDERS_SET; day = addDays(day, REMINDER_GAPS[k++ % REMINDER_GAPS.length])) {
    if (day.getTime() < today.getTime()) continue;
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), POST_REMINDER_HOUR, POST_REMINDER_MINUTE);
    const isToday = day.getTime() === today.getTime();
    if (isToday && (!todaySet || at.getTime() <= now.getTime())) continue;
    if (taken(day)) continue;
    out.push({
      id: POST_REMINDER_PREFIX + localDay(day),
      at,
      when: `${localDay(day)} ${two(POST_REMINDER_HOUR)}:${two(POST_REMINDER_MINUTE)}`,
      body: postReminderBody(k),
    });
  }
  return out;
}

/** What a reminder carries: where a tap lands, and the wall-clock time it was set for. */
function reminderData(r: PostReminder): Record<string, string> {
  return { kind: "post-reminder", route: POST_TAB_ROUTE, when: r.when };
}

/** Whether what the phone holds under a reminder's identifier says and does what is wanted. */
function sameReminder(request: Notifications.NotificationRequest, r: PostReminder): boolean {
  const data = (request.content.data ?? {}) as Record<string, unknown>;
  return (
    request.content.title === POST_REMINDER_TITLE &&
    request.content.body === r.body &&
    data.when === r.when &&
    data.route === POST_TAB_ROUTE
  );
}

/**
 * The phone's reminders made to match those wanted: the ones no longer
 * wanted, or no longer the same, taken back; the missing ones added.
 * Nothing outside `vintage.post.` is touched. One the phone will not take
 * does not keep the others from it.
 */
export async function reconcilePostReminders(wanted: readonly PostReminder[]): Promise<void> {
  const want = new Map(wanted.slice(0, MOST_REMINDERS_SET).map((r) => [r.id, r]));
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const have = new Set<string>();
  for (const request of scheduled) {
    if (!request.identifier.startsWith(POST_REMINDER_PREFIX)) continue;
    const still = want.get(request.identifier);
    if (still && !have.has(request.identifier) && sameReminder(request, still)) {
      have.add(request.identifier);
      continue;
    }
    try {
      await Notifications.cancelScheduledNotificationAsync(request.identifier);
    } catch {
      // Tried again on the next run.
    }
  }
  for (const r of want.values()) {
    if (have.has(r.id)) continue;
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: r.id,
        content: { title: POST_REMINDER_TITLE, body: r.body, data: reminderData(r), sound: false },
        // The phone's wall clock, not an instant: 18:30 wherever the phone is that day.
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.CALENDAR,
          year: r.at.getFullYear(),
          month: r.at.getMonth() + 1,
          day: r.at.getDate(),
          hour: POST_REMINDER_HOUR,
          minute: POST_REMINDER_MINUTE,
          repeats: false,
        },
      });
    } catch {
      // The next day is still worth its reminder; this one is tried again on the next run.
    }
  }
}

/** When each member last posted from this phone in this launch, by the outbox's own clock (ms). */
const postedHere = new Map<string, number>();
/** When each member was let in, as the profile says, for one who has not posted yet (ms). */
const joinedAt = new Map<string, number>();

/** Whether every condition holds, read as it stands and never asked for. */
async function conditionsHold(userId: string, approved: boolean | null): Promise<boolean> {
  if (Platform.OS !== "ios" || isDemoMode()) return false;
  if (approved !== true) return false;
  if (!readPostReminderSwitch(userId)) return false;
  try {
    return (await Notifications.getPermissionsAsync()).status === "granted";
  } catch {
    return false;
  }
}

function newestPost(posts: readonly Pick<PostRow, "created_at">[]): number | null {
  let newest: number | null = null;
  for (const p of posts) {
    const t = Date.parse(p.created_at);
    if (Number.isFinite(t) && (newest === null || t > newest)) newest = t;
  }
  return newest;
}

/** What a run needs of the member's posts: when the newest was posted, and the capture dates the server's memory goes by. */
interface PostFacts {
  newest: number | null;
  dated: readonly Pick<PostRow, "taken_at">[];
  readAt: number;
}

function factsOf(posts: readonly PostRow[], readAt: number): PostFacts {
  return { newest: newestPost(posts), dated: posts.filter((p) => p.taken_at).map((p) => ({ taken_at: p.taken_at })), readAt };
}

/**
 * How long what a run read of the member's posts and preferences stands
 * once the app's cache has let them go (it lets go of what no screen is
 * showing), so a return to the app reads nothing from VINTAGE: a post
 * made on this phone is heard of from the outbox (`postedHere`) all the
 * same.
 */
export const READ_KEPT_MS = 6 * 60 * 60 * 1000;
const postFacts = new Map<string, PostFacts>();
const memoriesHeard = new Map<string, { memories: boolean; readAt: number }>();

/** Whether the member hears the server's memories: as the cache holds their preferences, as last read, or read now. */
async function hearsMemories(userId: string, queryClient: QueryClient, at: number): Promise<boolean> {
  const cached = queryClient.getQueryData<NotificationPrefs>(["notification-prefs", userId]);
  if (cached) {
    memoriesHeard.set(userId, { memories: cached.memories, readAt: at });
    return cached.memories;
  }
  const kept = memoriesHeard.get(userId);
  if (kept && at - kept.readAt < READ_KEPT_MS) return kept.memories;
  try {
    const prefs = await fetchNotificationPrefs(userId);
    memoriesHeard.set(userId, { memories: prefs.memories, readAt: at });
    return prefs.memories;
  } catch {
    // Not known, and not kept: as the defaults say, so a day the server's memory may come on is left to it.
    return DEFAULT_PREFS.memories;
  }
}

async function runPostReminders(userId: string, approved: boolean | null, queryClient: QueryClient, opts: { now?: Date }): Promise<void> {
  const generation = postReminderGeneration();
  if (!(await conditionsHold(userId, approved))) {
    await cancelPostReminders();
    return;
  }
  // On this day's run under way first: what it sets wins the day, and the posts it reads are then in the cache.
  await dayNoticesSettled(userId);

  const now = opts.now ?? new Date();
  const at = now.getTime();
  const here = postedHere.get(userId) ?? null;
  const cached = queryClient.getQueryData<PostRow[]>(["user-posts", userId]);
  let facts: PostFacts | null = null;
  if (cached) postFacts.set(userId, (facts = factsOf(cached, at)));
  else {
    const kept = postFacts.get(userId);
    if (kept && at - kept.readAt < READ_KEPT_MS) facts = kept;
  }
  const memories = await hearsMemories(userId, queryClient, at);
  // Their posts, when nothing at hand says what is needed of them: when the
  // member last posted, unless they have posted here this launch, and the
  // days the server's memory comes on. Read as On this day reads them,
  // into the same cache. A read that fails fails the run: the reminders
  // set stay as they are, and it is tried again on the next return.
  if (!facts && (here === null || memories)) {
    const read = await queryClient.fetchQuery({ queryKey: ["user-posts", userId], queryFn: () => fetchUserPosts(userId), retry: false });
    postFacts.set(userId, (facts = factsOf(read, at)));
  }
  const newest = Math.max(here ?? -Infinity, facts?.newest ?? -Infinity);
  const joined = joinedAt.get(userId);
  const since = Number.isFinite(newest) ? new Date(newest) : joined !== undefined ? new Date(joined) : null;

  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const dayNotices = new Set<string>();
  for (const request of scheduled) {
    if (request.identifier.startsWith(DAY_NOTICE_PREFIX)) dayNotices.add(request.identifier.slice(DAY_NOTICE_PREFIX.length));
  }
  const todayId = POST_REMINDER_PREFIX + localDay(now);
  const dated = memories ? facts?.dated ?? null : null;
  const wanted = plannedPostReminders({
    now,
    since,
    todaySet: scheduled.some((request) => request.identifier === todayId),
    taken: (day) => dayNotices.has(localDay(day)) || (dated !== null && serverRemembers(day, dated)),
  });

  // Taken back while this run read (a sign-out, or the switch turned off,
  // each of which takes them back itself): nothing of this run is set.
  const overtaken = () => postReminderGeneration() !== generation || !readPostReminderSwitch(userId);
  if (overtaken()) return;
  await reconcilePostReminders(wanted);
  if (overtaken()) await cancelPostReminders();
}

/** Each member's run under way: whether another is wanted after it, and with what. */
const runs = new Map<string, { done: Promise<void>; again: { approved: boolean; queryClient: QueryClient; opts: { now?: Date } } | null }>();

/**
 * Bring the phone's reminders in step. One run at a time for each member:
 * asked for while one is under way, one more follows it, with what was
 * asked last (every run reads everything afresh). `approved` null is not
 * known yet: nothing is done until it is.
 */
export function refreshPostReminders(
  userId: string,
  approved: boolean | null,
  queryClient: QueryClient,
  opts: { now?: Date } = {},
): Promise<void> {
  if (!userId || approved === null) return Promise.resolve();
  const busy = runs.get(userId);
  if (busy) {
    busy.again = { approved, queryClient, opts };
    return busy.done;
  }
  const state: { done: Promise<void>; again: { approved: boolean; queryClient: QueryClient; opts: { now?: Date } } | null } = {
    done: Promise.resolve(),
    again: null,
  };
  runs.set(userId, state);
  state.done = (async () => {
    let args = { approved, queryClient, opts };
    for (;;) {
      await runPostReminders(userId, args.approved, args.queryClient, args.opts).catch(() => undefined);
      // Checked and let go of together, so a request made from here on starts a run of its own.
      if (!state.again) {
        runs.delete(userId);
        return;
      }
      args = state.again;
      state.again = null;
    }
  })();
  return state.done;
}

/**
 * The member has posted, from this phone, at `at` (the outbox's own clock,
 * ms). Today's and tomorrow's reminders go at once, before anything is
 * read; then the rest are set from the new day. A post older than the last
 * one heard of changes nothing.
 */
export async function notePosted(
  userId: string,
  approved: boolean | null,
  queryClient: QueryClient,
  at: number,
  opts: { now?: Date } = {},
): Promise<void> {
  if (!userId || !Number.isFinite(at)) return;
  const before = postedHere.get(userId);
  if (before !== undefined && before >= at) return;
  postedHere.set(userId, at);
  await holdOffAfter(new Date(at));
  await refreshPostReminders(userId, approved, queryClient, opts);
}

/** Take back, at once, every reminder before the first one a post at `posted` allows. */
async function holdOffAfter(posted: Date): Promise<void> {
  if (Platform.OS !== "ios" || isDemoMode()) return;
  const first = localDay(addDays(startOfDay(posted), FIRST_REMINDER_AFTER_DAYS));
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const request of scheduled) {
      if (!request.identifier.startsWith(POST_REMINDER_PREFIX)) continue;
      // YYYY-MM-DD: earlier days sort first.
      if (request.identifier.slice(POST_REMINDER_PREFIX.length) >= first) continue;
      try {
        await Notifications.cancelScheduledNotificationAsync(request.identifier);
      } catch {
        // The run that follows takes it back.
      }
    }
  } catch {
    // The run that follows takes them back.
  }
}

/** The newest of the member's posts the outbox holds (one going up now, or one an earlier launch left on its way). */
function newestPending(userId: string): number | null {
  let newest: number | null = null;
  for (const p of getPendingPosts()) {
    if (p.draft.userId !== userId || !Number.isFinite(p.createdAt)) continue;
    if (newest === null || p.createdAt > newest) newest = p.createdAt;
  }
  return newest;
}

/**
 * Heard each time the outbox takes one of the member's posts: the moment
 * Share hands it over (src/uploads/outbox.ts, enqueuePost), and at
 * launch for one an earlier launch left on its way. Compose is untouched:
 * this only listens to the outbox's store. Returns the way to stop.
 */
export function watchOwnPosts(userId: string, heard: (at: number) => void): () => void {
  const look = () => {
    const at = newestPending(userId);
    const known = postedHere.get(userId);
    if (at !== null && (known === undefined || at > known)) heard(at);
  };
  look();
  return subscribePendingPosts(look);
}

/**
 * Kept with the tabs, after On this day's: a few seconds after arrival, on
 * each return to the app, each time On this day has set its notices, and
 * whenever the member posts, the phone's reminders brought in step.
 * `approved` null while the profile is not yet read; `joined` when the
 * member was let in (for one who has not posted yet).
 */
export function usePostReminders(userId: string | null | undefined, approved: boolean | null, joined?: string | null): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!userId || approved === null) return;
    const t = joined ? Date.parse(joined) : NaN;
    if (Number.isFinite(t)) joinedAt.set(userId, t);
    const run = () => void refreshPostReminders(userId, approved, queryClient);
    const first = setTimeout(run, POST_REMINDER_FIRST_RUN_MS);
    const stops = [
      onReturnFromBackground(run),
      onDayNoticesSet(run),
      watchOwnPosts(userId, (at) => void notePosted(userId, approved, queryClient, at)),
    ];
    return () => {
      clearTimeout(first);
      for (const stop of stops) stop();
    };
  }, [userId, approved, joined, queryClient]);
}
