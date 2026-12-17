import { useMemo, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchFeedMemories } from "@/api/memories";
import { minuteClock } from "@/utils/useMinute";
import { dayStamp, memoryDay, type MemoryDay } from "@/utils/feedMemories";
import type { PostWithAuthor } from "@/types/db";

/** The day as the clock has it, on both calendars (dayStamp). */
const readStamp = () => dayStamp(minuteClock.get());

/**
 * Where today's memories are kept: under the feed's own key, so whatever
 * reads the feed again (a block, an unfollow, a username changed) reads
 * them again too, and a post taken out of the feed (deleted, reported) is
 * taken out of them with it (src/utils/postCache.ts); then by the day and
 * the zone they were read for.
 */
export function feedMemoriesKey(userId: string, day: Pick<MemoryDay, "key" | "tz">) {
  return ["feed", userId, "memories", day.key, day.tz] as const;
}

/**
 * The day's read. Once a day: what it found is kept all day, and a read
 * that cannot be answered shows nothing and is not tried again by itself,
 * not on coming back to the app, not every minute; only once the phone's
 * signal returns, after a read that failed for want of it. Home reads it
 * again with the feed when it refreshes from the top (a pull, Home tapped
 * again, back in the app with a feed gone stale), so a memory taken down
 * or hidden since goes with it. Where the database has no feed_memories
 * yet, the answer is none (src/api/memories.ts), and that is the day's
 * answer.
 */
export function feedMemoriesQuery(userId: string, day: MemoryDay) {
  return {
    queryKey: feedMemoriesKey(userId, day),
    queryFn: () => fetchFeedMemories(userId, day),
    enabled: Boolean(userId),
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
  } as const;
}

/**
 * The read of the day Home still draws (`heldDay`), once the clock has moved
 * on from it: `ended`, and its query as the cache holds it, followed and
 * never asked for (enabled: false). No refresh, no block and no signal's
 * return reads it again: the server answers only for the day it is, and
 * would give today's under yesterday's key. A post of it deleted or
 * changed by hand (src/utils/postCache.ts) still goes or changes in it. On
 * the day itself, today's own key, which today's read keeps.
 */
export function heldDayQuery(userId: string, day: MemoryDay, heldDay: MemoryDay | undefined) {
  const ended = heldDay != null && (heldDay.key !== day.key || heldDay.tz !== day.tz);
  return { ended, options: { ...feedMemoriesQuery(userId, ended ? heldDay : day), enabled: false } } as const;
}

const NONE: PostWithAuthor[] = [];

/** Today's memories, the day they are for, and the day's still drawn once it has ended (useFeedMemories). */
export interface FeedMemories {
  posts: PostWithAuthor[];
  day: MemoryDay;
  heldDayPosts: PostWithAuthor[] | undefined;
}

/**
 * Today's memories for Home (src/utils/feedMemories.ts), read once a day.
 *
 * The day follows the app's one clock (src/utils/useMinute.ts), and Home is
 * drawn again for it only when the day itself changes. A new day is a new
 * read under its own key.
 *
 * `heldDay`: the day of the memories Home draws. Once the clock has moved
 * on from it (Home keeps a day that has ended until the reader is back at
 * the top), its own read is followed too, as the cache holds it, never
 * asked again (heldDayQuery), so a post of it deleted or changed meanwhile
 * goes or changes at once (`heldDayPosts`).
 */
export function useFeedMemories(userId: string, heldDay?: MemoryDay): FeedMemories {
  const stamp = useSyncExternalStore(minuteClock.subscribe, readStamp, readStamp);
  const day = useMemo(() => memoryDay(stamp), [stamp]);
  const memories = useQuery(feedMemoriesQuery(userId, day));
  const ended = heldDayQuery(userId, day, heldDay);
  const held = useQuery(ended.options);
  return { posts: memories.data ?? NONE, day, heldDayPosts: ended.ended ? held.data : undefined };
}
