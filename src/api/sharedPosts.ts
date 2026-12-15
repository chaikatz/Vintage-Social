import type { PostWithAuthor } from "@/types/db";

/**
 * The photographs shared in threads, kept a few minutes with their
 * authors, so a thread polled every few seconds does not read each again
 * (src/api/messages.ts reads and keeps them). On its own, with nothing
 * but the kept reads, so what must forget them (a sign-out, a change of
 * username: src/utils/usernameChange.ts) can without loading the client.
 */
export const SHARED_POST_TTL_MS = 5 * 60_000;

export interface SharedRead {
  at: number;
  post: Promise<PostWithAuthor | null | undefined>;
  /** The server's last answer: undefined until it has given one. */
  known: PostWithAuthor | null | undefined;
}

export const sharedPosts = new Map<string, SharedRead>();

/** Forget every kept photograph (tests, a sign-out, and a change of username). */
export function forgetSharedPosts(): void {
  sharedPosts.clear();
}
