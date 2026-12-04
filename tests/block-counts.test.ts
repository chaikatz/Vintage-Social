import { describe, expect, it } from "vitest";
import { code } from "./helpers/screenSource";

/**
 * Your own Followers and Following counts after a block, read from the
 * source. block_member takes the follows in both directions away and
 * recounts them (0040), and the counts on your Profile tab come from the
 * profile the session holds (ProfileHeader), which no query invalidation
 * reaches. Follow and unfollow already read it again; every block and
 * unblock does now as well.
 */

const between = (source: string, from: string, to: string) => {
  const start = source.indexOf(from);
  expect(start, from).toBeGreaterThanOrEqual(0);
  return source.slice(start, source.indexOf(to, start));
};
const READ_AGAIN = /refreshProfile\(\)\.catch\(\(\) => undefined\);/;

describe("a block or unblock reads your own profile again", () => {
  it("removes the follows and recounts them in the database", () => {
    const sql = code("supabase/migrations/0040_blocks_messages_and_files.sql");
    const fn = between(sql, "create or replace function public.block_member(", "$$;");
    expect(fn).toMatch(/delete from public\.follows\s+where \(follower_id = v_me and followee_id = p_user\)\s+or \(follower_id = p_user and followee_id = v_me\);/);
  });

  it("from a member's profile, blocking or unblocking", () => {
    const profile = code("app/user/[username].tsx");
    const after = between(profile, "const afterBlockChange = () => {", "const toggleBlock = useMutation(");
    expect(after).toMatch(READ_AGAIN);
    expect(between(profile, "const toggleBlock = useMutation(", "});")).toMatch(/onSuccess: afterBlockChange,/);
  });

  it("from a conversation's menu", () => {
    const thread = code("app/messages/[id].tsx");
    expect(thread).toMatch(/const \{ session, refreshProfile \} = useSession\(\);/);
    const block = between(thread, "const block = useMutation(", "const threadMenu = useCallback(");
    expect(between(block, "onSuccess:", "onError:")).toMatch(READ_AGAIN);
  });

  it("from a post's menu", () => {
    const actions = code("src/hooks/usePostActions.ts");
    expect(actions).toMatch(/await blockMember\(post\.author_id\);\s*queryClient\.invalidateQueries\(\);\s*refreshProfile\(\)\.catch\(\(\) => undefined\);\s*\} catch \(err\) \{/);
    expect(actions).toMatch(/\[userId, router, queryClient, seed, deletePost, erasReady, refreshProfile\],/);
  });

  it("from the list of members you blocked, unblocking", () => {
    const blocked = code("app/blocked.tsx");
    expect(blocked).toMatch(/const \{ session, refreshProfile \} = useSession\(\);/);
    const unblock = between(blocked, "const unblock = useMutation(", "onError:");
    expect(unblock).toMatch(/onSuccess: \(\) => \{[\s\S]*refreshProfile\(\)\.catch\(\(\) => undefined\);\s*\},/);
  });
});
