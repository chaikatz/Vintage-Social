import { supabase } from "@/lib/supabase";
import { isDemoMode } from "@/lib/env";
import * as demo from "@/demo/store";
import type { PostWithAuthor } from "@/types/db";
import { withAuthors } from "@/components/hiddenAuthors";
import { FEED_MEMORIES_MAX, type MemoryDay } from "@/utils/feedMemories";
import { POST_WITH_AUTHOR } from "./posts";
import { functionMissing, noteRpcMissing, rpcKnownMissing } from "./rpcMissing";

/** The database function, by name. */
export const FEED_MEMORIES = "feed_memories";

/**
 * Today's memories for the top of Home: the posts of the member's own feed
 * that went up on this date in an earlier year, newest year first, at most
 * six (src/utils/feedMemories.ts).
 *
 * Asked of feed_memories (migration 0059), as the member, so the feed's
 * own rules decide what comes back: theirs, and the posts of the members
 * they follow, live, under every policy on posts and follows. Each comes
 * with its author, as a page of the feed does, and one whose author the
 * reader may not see is left out, as the feed leaves it out (withAuthors).
 *
 * A build reaches members before its migration is applied. Until 0059 is
 * there the answer is "no such function": that is no memories, quietly,
 * and the function is not asked for again for a while (./rpcMissing). Any
 * other failure is the read's to report; Home shows nothing for it.
 */
export async function fetchFeedMemories(userId: string, day: MemoryDay): Promise<PostWithAuthor[]> {
  if (!userId) return [];
  if (isDemoMode()) return demo.demoFetchFeedMemories(userId, day.today, day.utc, FEED_MEMORIES_MAX);
  if (rpcKnownMissing(FEED_MEMORIES)) return [];

  // The order is asked of PostgREST too, as for a page of the feed: the
  // function's own is not promised to survive the query PostgREST wraps
  // around it to join the author.
  const { data, error } = await supabase
    .rpc(FEED_MEMORIES, { p_tz: day.tz })
    .select(POST_WITH_AUTHOR)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(FEED_MEMORIES_MAX);
  if (error) {
    if (!functionMissing(error)) throw error;
    noteRpcMissing(FEED_MEMORIES);
    return [];
  }
  return withAuthors((data ?? []) as unknown as PostWithAuthor[]);
}
