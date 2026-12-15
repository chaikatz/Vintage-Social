import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityWithRefs } from "@/types/db";

/**
 * A comment's row in Activity says what the commenter wrote, in the words
 * its push uses, as the owner put it: "chai commented “cool”". Before 1.4
 * it said only "chai commented on your photograph.", which it still says
 * when the comment's words are not there to quote: one an admin removed,
 * whose words Activity's read never asks for, even when an admin, who may
 * read every comment, is the one reading.
 *
 * The row is drawn here from the Activity screen's own code (React's
 * server renderer over React Native stand-ins, tests/helpers/rnStandIns.ts),
 * with the rows given to it as its query would give them; and the query
 * itself is asked of a fake database, to show it asks for a comment's
 * words and nothing else of it, and only while the comment is live.
 */

const h = vi.hoisted(() => ({
  rows: [] as unknown[],
  calls: [] as string[],
}));

vi.mock("react-native", async () => (await import("./helpers/rnStandIns")).rn);
vi.mock("expo-router", () => ({ useRouter: () => ({ push: () => undefined }) }));
vi.mock("@react-navigation/native", () => ({ useIsFocused: () => true }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) =>
    queryKey[0] === "activity"
      ? { data: h.rows, isFetched: true, isError: false, isRefetching: false, refetch: () => undefined }
      : { data: {} },
  useMutation: () => ({ mutate: () => undefined, isPending: false }),
  useQueryClient: () => ({ invalidateQueries: () => undefined }),
}));
vi.mock("expo-image", async () => ({ Image: (await import("./helpers/rnStandIns")).standIn("Image") }));
vi.mock("@/components/Screen", async () => ({ Screen: (await import("./helpers/rnStandIns")).standIn("Screen") }));
vi.mock("@/components/Avatar", () => ({ Avatar: () => null }));
vi.mock("@/components/EmptyState", () => ({ EmptyState: () => null }));
vi.mock("@/components/LoadFailed", () => ({ LoadFailed: () => null }));
vi.mock("@/components/NoticeOffer", () => ({ NoticeOffer: () => null }));
// A name in a notice is a link drawn in the line's own words (src/components/MemberText.tsx).
vi.mock("@/components/MemberText", async () => {
  const { rn } = await import("./helpers/rnStandIns");
  return {
    NameEdge: () => null,
    NameLink: ({ username }: { username: string }) => React.createElement(rn.Text, null, username),
  };
});
vi.mock("@/api/tags", () => ({ decideTag: async () => undefined, fetchMyTagStatus: async () => ({}) }));
vi.mock("@/api/media", () => ({ mediaUrl: () => null }));
vi.mock("@/media/imageRetry", () => ({ useImageRetry: () => ({ attempt: 0, onError: () => undefined }) }));
vi.mock("@/providers/SessionProvider", () => ({ useSession: () => ({ session: { user: { id: "member-1" } } }) }));
vi.mock("@/utils/nameFace", () => ({ useNameFace: () => () => ({}) }));
vi.mock("@/hooks/useOpenProfile", () => ({ useOpenProfile: () => () => undefined }));
vi.mock("@/utils/alert", () => ({ showAlert: () => undefined }));
vi.mock("@/navigation/tabAgain", () => ({ useTopOnAgain: () => undefined }));
vi.mock("@/navigation/Recover", () => ({ RecoverPage: () => null }));
vi.mock("@/lib/env", () => ({
  isDemoMode: () => false,
  isSupabaseConfigured: () => true,
  requireEnv: () => ({ supabaseUrl: "https://proj.supabase.co/", supabaseAnonKey: "anon-key" }),
}));
vi.mock("@/lib/supabase", () => {
  // A query, written down call by call, that answers with the rows given.
  const query = (): unknown =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "then") return (resolve: (v: unknown) => void) => resolve({ data: h.rows, error: null });
          return (...args: unknown[]) => {
            h.calls.push(`${String(prop)}(${args.map((a) => JSON.stringify(a)).join(", ")})`);
            return query();
          };
        },
      },
    );
  return {
    supabase: {
      from: (table: string) => {
        h.calls.push(`from(${JSON.stringify(table)})`);
        return query();
      },
    },
  };
});

const { default: Activity } = await import("../app/(tabs)/activity");
const { fetchActivity } = await import("@/api/activity");
const { commentNoticeBody } = await import("../supabase/functions/push/logic");
const server = "react-dom/server";
const { renderToStaticMarkup } = (await import(/* @vite-ignore */ server)) as { renderToStaticMarkup: (element: unknown) => string };

const chai = { id: "member-chai", username: "chai", avatar_url: null };

function notice(type: ActivityWithRefs["type"], comment: string | null): ActivityWithRefs {
  return {
    id: `activity-${type}`,
    recipient_id: "member-1",
    actor_id: chai.id,
    type,
    post_id: "post-1",
    comment_id: type === "comment" ? "comment-1" : null,
    message: null,
    created_at: new Date().toISOString(),
    read_at: null,
    actor: chai,
    post: { id: "post-1", media_path: "member-1/a.jpg", thumb_path: null, media_type: "photo" },
    comment: comment === null ? null : { body: comment },
  };
}

/** The words of the one row drawn, as the member reads them (the stand-ins draw words alone). */
function rowOf(row: ActivityWithRefs): string {
  h.rows = [row];
  return renderToStaticMarkup(React.createElement(Activity));
}

beforeEach(() => {
  h.rows = [];
  h.calls.length = 0;
});

describe("a comment's row in Activity", () => {
  it("reads as the owner put it: chai commented “cool”", () => {
    expect(rowOf(notice("comment", "cool"))).toContain("chai commented “cool”");
  });

  it("says the same words as the comment's push", () => {
    for (const written of ["cool", "  so\n\ngood  ", "a".repeat(98) + "📷📷📷", "x".repeat(300)]) {
      expect(rowOf(notice("comment", written))).toContain(commentNoticeBody("chai", written));
    }
  });

  it("quotes a long comment on one line, cut at a hundred characters", () => {
    const words = rowOf(notice("comment", "first line\nsecond line " + "z".repeat(200)));
    expect(words).toContain(`chai commented “first line second line ${"z".repeat(76)}…”`);
    expect(words).not.toContain("\n");
  });

  it("says only that there was a comment when its words are not there", () => {
    expect(rowOf(notice("comment", null))).toContain("chai commented on your photograph.");
    expect(rowOf(notice("comment", "  "))).toContain("chai commented on your photograph.");
  });

  it("leaves a like's row as it was", () => {
    const words = rowOf(notice("like", null));
    expect(words).toContain("chai liked your photograph.");
    expect(words).not.toContain("commented");
  });
});

describe("Activity's read", () => {
  it("asks for a comment's words, and nothing else of it, beside who and which photograph", async () => {
    h.rows = [notice("comment", "cool")];
    const rows = await fetchActivity("member-1");
    const select = h.calls.find((c) => c.startsWith("select("));
    expect(select).toBe(
      'select("*, actor:profiles!activity_actor_id_fkey(id, username, avatar_url), ' +
        "post:posts!activity_post_id_fkey(id, media_path, thumb_path, media_type), " +
        'comment:comments!activity_comment_id_fkey(body)")',
    );
    expect(h.calls).toContain('eq("recipient_id", "member-1")');
    expect(h.calls).toContain('neq("type", "message")');
    expect(rows[0].comment).toEqual({ body: "cool" });
  });

  it("asks for a comment's words only while it is live, so an admin's Activity never quotes one removed", async () => {
    // Admins may read every comment, removed ones too (0023, "comments:
    // admins read all"); the read itself leaves a removed one out, as the
    // photograph's own comments do (src/api/posts.ts). The filter is on the
    // comment the notice embeds, not on the notice: the row is kept.
    await fetchActivity("member-1");
    expect(h.calls).toContain('is("comment.removed_at", null)');
    expect(h.calls.filter((c) => c.startsWith("is("))).toEqual(['is("comment.removed_at", null)']);
    expect(h.calls.some((c) => c.includes("!inner"))).toBe(false);
  });
});
