import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PostWithAuthor } from "@/types/db";

/**
 * A heart changed on one screen shows on every other, run: usePostActions
 * drawn twice with react-dom in node, as Home and a photograph's own page
 * are, over one React Query cache and a server made up here. Each tap
 * holds its heart only while its write is in flight. It used to hold it
 * for good, so a photograph liked on Home and unliked on its own page
 * stayed liked on Home for the rest of the session, a refresh included.
 */

const h = vi.hoisted(() => ({
  liked: new Set<string>(),
  refuse: false,
  hold: false,
  holdReads: false,
  waiting: [] as (() => void)[],
}));

vi.mock("expo-router", () => ({ useRouter: () => ({ push: () => undefined }) }));
vi.mock("@/utils/commentMenu", () => ({ showCommentMenu: () => undefined }));
vi.mock("@/utils/alert", () => ({ showAlert: () => undefined }));
vi.mock("@/components/PostCard", () => ({ INLINE_COMMENTS: 2 }));
vi.mock("@/providers/SessionProvider", () => ({ useSession: () => ({ refreshProfile: async () => undefined, isAdmin: false }) }));
vi.mock("@/hooks/useEraEdits", () => ({ useEraEdits: () => ({ data: undefined }) }));
vi.mock("@/api/blocks", () => ({ blockMember: async () => undefined }));
vi.mock("@/uploads", () => ({ holdPost: () => undefined, notePostDeleted: () => undefined }));
vi.mock("@/api/posts", () => {
  const wait = async (held: boolean) => {
    if (held) await new Promise<void>((resolve) => h.waiting.push(resolve));
  };
  return {
    fetchMyLikes: async (_userId: string, ids: string[]) => {
      const answer = new Set(ids.filter((id) => h.liked.has(id)));
      await wait(h.holdReads);
      return answer;
    },
    fetchCommentPreviews: async () => ({}),
    likePost: async (_userId: string, postId: string) => {
      await wait(h.hold);
      if (h.refuse) throw new Error("Network request failed");
      h.liked.add(postId);
    },
    unlikePost: async (_userId: string, postId: string) => {
      await wait(h.hold);
      if (h.refuse) throw new Error("Network request failed");
      h.liked.delete(postId);
    },
    deleteOwnPost: async () => undefined,
    removeDeletedPostFiles: async () => undefined,
  };
});

// react-dom in node, with nothing to draw into but a container it never writes to.
const g = globalThis as Record<string, unknown>;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.window ??= globalThis;
g.HTMLIFrameElement ??= class {};
const doc = { nodeType: 9, addEventListener() {}, removeEventListener() {} };
const container = () => ({
  nodeType: 1,
  nodeName: "DIV",
  tagName: "DIV",
  namespaceURI: "http://www.w3.org/1999/xhtml",
  ownerDocument: doc,
  addEventListener() {},
  removeEventListener() {},
  textContent: "",
  firstChild: null,
  removeChild() {},
  appendChild() {},
});
const reactDomClient = "react-dom/client";
const { createRoot } = (await import(/* @vite-ignore */ reactDomClient)) as {
  createRoot: (container: unknown) => { render: (node: React.ReactNode) => void; unmount: () => void };
};
const { act } = await import("react");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { usePostActions } = await import("@/hooks/usePostActions");
type Actions = ReturnType<typeof usePostActions>;

const ME = "u1";
const post = (id: string) => ({ id, author_id: "u2", like_count: 0 }) as PostWithAuthor;
const settle = () => act(async () => new Promise<void>((r) => setTimeout(r, 5)));
const letGo = () => act(async () => {
  for (const go of h.waiting.splice(0)) go();
  await new Promise<void>((r) => setTimeout(r, 5));
});

/** Home (two posts) and the first one's own page, drawn over one cache. */
async function drawScreens() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  const screens: { home?: Actions; page?: Actions } = {};
  function Probe({ name, ids }: { name: "home" | "page"; ids: string[] }) {
    screens[name] = usePostActions(ME, ids);
    return null;
  }
  const root = createRoot(container());
  await act(async () =>
    root.render(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(Probe, { name: "home", ids: ["p1", "p2"] }),
        React.createElement(Probe, { name: "page", ids: ["p1"] }),
      ),
    ),
  );
  await settle();
  return {
    client,
    home: () => screens.home!,
    page: () => screens.page!,
    unmount: () => act(async () => root.unmount()),
  };
}

beforeEach(() => {
  h.liked.clear();
  h.refuse = false;
  h.hold = false;
  h.holdReads = false;
  h.waiting.length = 0;
});

describe("a heart changed on one screen", () => {
  it("shows on the other: liked on Home, unliked on its page, Home's heart is empty again", async () => {
    const view = await drawScreens();
    await act(async () => view.home().toggleLike(post("p1"), true));
    await settle();
    expect(view.home().isLiked(post("p1"))).toBe(true);
    expect(view.page().isLiked(post("p1"))).toBe(true);

    await act(async () => view.page().toggleLike(post("p1"), false));
    await settle();
    expect(view.page().isLiked(post("p1"))).toBe(false);
    expect(view.home().isLiked(post("p1"))).toBe(false);
    expect(h.liked.has("p1")).toBe(false);
    await view.unmount();
  });

  it("holds the tap's heart while its write is in flight", async () => {
    const view = await drawScreens();
    h.hold = true;
    let write: Promise<void> = Promise.resolve();
    await act(async () => {
      write = view.home().toggleLike(post("p1"), true);
    });
    expect(view.home().isLiked(post("p1"))).toBe(true);
    expect(view.page().isLiked(post("p1"))).toBe(false);
    await letGo();
    await act(async () => write);
    await settle();
    expect(view.home().isLiked(post("p1"))).toBe(true);
    expect(view.page().isLiked(post("p1"))).toBe(true);
    await view.unmount();
  });

  it("goes back to what it was when the write fails, and still follows the other screen after", async () => {
    const view = await drawScreens();
    h.refuse = true;
    await act(async () => view.home().toggleLike(post("p1"), true));
    await settle();
    expect(view.home().isLiked(post("p1"))).toBe(false);

    h.refuse = false;
    await act(async () => view.page().toggleLike(post("p1"), true));
    await settle();
    expect(view.home().isLiked(post("p1"))).toBe(true);
    await view.unmount();
  });

  it("follows the newest tap when two are in flight at once", async () => {
    const view = await drawScreens();
    h.hold = true;
    let first: Promise<void> = Promise.resolve();
    let second: Promise<void> = Promise.resolve();
    await act(async () => {
      first = view.home().toggleLike(post("p1"), true);
    });
    await act(async () => {
      second = view.home().toggleLike(post("p1"), false);
    });
    // The like lands first; the unlike is still out, and the heart stays empty.
    await act(async () => h.waiting.shift()?.());
    await act(async () => first);
    await settle();
    expect(view.home().isLiked(post("p1"))).toBe(false);
    await letGo();
    await act(async () => second);
    await settle();
    expect(view.home().isLiked(post("p1"))).toBe(false);
    expect(view.page().isLiked(post("p1"))).toBe(false);
    await view.unmount();
  });

  it("keeps the tap's heart while the screen has no answer for its group yet", async () => {
    // The hearts are first read slowly, and the like lands before they do.
    h.holdReads = true;
    const view = await drawScreens();
    await act(async () => view.home().toggleLike(post("p1"), true));
    await settle();
    expect(view.home().isLiked(post("p1"))).toBe(true);
    // The first read, sent before the like, says it is not liked.
    await letGo();
    await settle();
    expect(view.home().isLiked(post("p1"))).toBe(true);
    await view.unmount();
  });

  it("is not put back as it was by a read of the hearts sent before the write landed", async () => {
    const view = await drawScreens();
    // A refresh reads the hearts again, and that read is slow to come back.
    h.holdReads = true;
    await act(async () => {
      void view.client.invalidateQueries({ queryKey: ["my-likes", ME] });
    });
    await act(async () => view.home().toggleLike(post("p1"), true));
    await settle();
    // The read, sent before the like, says p1 is not liked. It is called off.
    await letGo();
    await settle();
    expect(view.home().isLiked(post("p1"))).toBe(true);
    expect(view.page().isLiked(post("p1"))).toBe(true);
    await view.unmount();
  });
});
