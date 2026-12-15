import { supabase } from "@/lib/supabase";
import { isDemoMode } from "@/lib/env";
import * as demo from "@/demo/store";
import type { ActivityWithRefs } from "@/types/db";

/**
 * The kind of notice that is filed in Activity only to reach the member's
 * phone (0040): a new message. It is read in the inbox, which counts what
 * is unread from the messages themselves (0037), so the Activity tab leaves
 * it out rather than show each message twice.
 */
export const PUSH_ONLY_ACTIVITY = "message";

/**
 * The member's Activity, newest first, sixty at most: each notice with who
 * it is from, the photograph it is about and, for a comment, the comment's
 * words, which its row quotes as its push does ("chai commented “cool”",
 * src/utils/commentNotice.ts). Nothing else is asked of a comment but its
 * words.
 *
 * A comment an admin has removed is never quoted. Its words are asked for
 * only while it is live (`comment.removed_at` is null), as the
 * photograph's own comments are (fetchComments and fetchCommentPreviews,
 * src/api/posts.ts), and not left to the comments' read policies alone:
 * those let an admin read every comment, removed ones too (0023,
 * "comments: admins read all"), so without it an admin's Activity would
 * quote a comment removed from their own photograph word for word. The
 * filter is on the comment, not the notice: the row stays, with no
 * comment, and says only "commented on your photograph.", as it did before
 * 1.4. A notice from a member blocked since is not in Activity at all
 * ("activity: not from blocked", which has no admin exception).
 */
export async function fetchActivity(userId: string): Promise<ActivityWithRefs[]> {
  if (isDemoMode()) return demo.demoFetchActivity(userId);

  const { data, error } = await supabase
    .from("activity")
    .select(
      "*, actor:profiles!activity_actor_id_fkey(id, username, avatar_url), " +
        "post:posts!activity_post_id_fkey(id, media_path, thumb_path, media_type), " +
        "comment:comments!activity_comment_id_fkey(body)",
    )
    .is("comment.removed_at", null)
    .eq("recipient_id", userId)
    .neq("type", PUSH_ONLY_ACTIVITY)
    .order("created_at", { ascending: false })
    .limit(60);
  if (error) throw error;
  return (data ?? []) as unknown as ActivityWithRefs[];
}

export async function markActivityRead(userId: string): Promise<void> {
  if (isDemoMode()) {
    demo.demoMarkActivityRead(userId);
    return;
  }
  const { error } = await supabase
    .from("activity")
    .update({ read_at: new Date().toISOString() })
    .eq("recipient_id", userId)
    .is("read_at", null);
  if (error) throw error;
}
