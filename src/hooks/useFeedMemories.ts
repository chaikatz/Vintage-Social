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
 * signal returns, after a read that failed for want of it. Where the
 * database has no feed_memories yet, the answer is none
 * (src/api/memories.ts), and that is the day's answer.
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

const NONE: PostWithAuthor[] = [];

/**
 * Today's memories for Home (src/utils/feedMemories.ts), read once a day.
 *
 * The day follows the app's one clock (src/utils/useMinute.ts), and Home is
 * drawn again for it only when the day itself changes. A new day is a new
 * read under its own key, and yesterday's memories are not shown while it
 * is out.
 */
export function useFeedMemories(userId: string): { posts: PostWithAuthor[]; day: MemoryDay } {
  const stamp = useSyncExternalStore(minuteClock.subscribe, readStamp, readStamp);
  const day = useMemo(() => memoryDay(stamp), [stamp]);
  const memories = useQuery(feedMemoriesQuery(userId, day));
  return { posts: memories.data ?? NONE, day };
}
