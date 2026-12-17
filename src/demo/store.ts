import type {
  ActivityRow,
  ActivityWithRefs,
  ApplicationRow,
  ApplicationStatus,
  CommentRow,
  CommentWithAuthor,
  ConversationRow,
  ConversationWithPeer,
  FollowRow,
  FollowStatus,
  MessageRow,
  MessageWithPost,
  InviteRow,
  LikeRow,
  ModerationActionRow,
  PostRow,
  PostWithAuthor,
  ProfileRow,
  PostTagRow,
  PostTagWithMember,
  ReportRow,
  ReportStatus,
  TagStatus,
} from "@/types/db";
import {
  DEMO_APPLICATIONS,
  DEMO_COMMENTS,
  DEMO_CONVERSATIONS,
  DEMO_FOLLOWS,
  DEMO_MESSAGES,
  DEMO_IDS,
  DEMO_INVITES,
  DEMO_LIKES,
  DEMO_POSTS,
  DEMO_PROFILES,
  DEMO_REPORTS,
} from "./fixtures";
import { groupEras } from "@/utils/memories";
import { yearsAgoOn, type CalendarDay } from "@/utils/feedMemories";
import { SEARCH_LIMIT, SEARCH_MIN_LENGTH, matchTier, orderMatches, searchNeedle } from "@/utils/memberSearch";
import type { EraEdits } from "@/utils/eraEdits";
import type { RedeemResult } from "@/utils/invitationReasons";
import { USERNAME_WAIT_DAYS, normalizeUsername } from "@/utils/validation";
import {
  USERNAME_REFUSALS,
  usernameRefusal,
  waitRefusal,
  type UsernameChanged,
  type UsernameStatus,
} from "@/utils/usernameChange";

/**
 * The in-memory backend for demo mode (browser review without Supabase).
 * It mirrors the shapes and behavior of the real api layer closely enough
 * that every screen works: browsing, liking, commenting, following,
 * posting, the membership flow, and the admin dashboard. State lives for
 * the lifetime of the page — a refresh resets the demo.
 */

interface DemoState {
  profiles: ProfileRow[];
  posts: PostRow[];
  follows: FollowRow[];
  likes: LikeRow[];
  comments: CommentRow[];
  activity: ActivityRow[];
  applications: ApplicationRow[];
  invites: InviteRow[];
  reports: ReportRow[];
  moderationActions: ModerationActionRow[];
  conversations: ConversationRow[];
  messages: MessageRow[];
  tags: PostTagRow[];
  /** Each member's own names for their eras and the photographs they moved, by member. */
  eraEdits: Record<string, EraEdits>;
  currentUserId: string | null;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

let seq = 0;
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++seq}`;

function initialState(): DemoState {
  const state: DemoState = {
    profiles: clone(DEMO_PROFILES),
    posts: clone(DEMO_POSTS),
    follows: clone(DEMO_FOLLOWS),
    likes: clone(DEMO_LIKES),
    comments: clone(DEMO_COMMENTS),
    activity: [],
    applications: clone(DEMO_APPLICATIONS),
    invites: clone(DEMO_INVITES),
    reports: clone(DEMO_REPORTS),
    tags: [],
    eraEdits: {},
    moderationActions: [],
    conversations: clone(DEMO_CONVERSATIONS),
    messages: clone(DEMO_MESSAGES),
    currentUserId: null,
  };
  // Derive activity from the seeded likes/comments/follows so every
  // member's Activity tab feels lived-in.
  for (const l of state.likes) {
    const post = state.posts.find((p) => p.id === l.post_id);
    if (post && post.author_id !== l.user_id) {
      state.activity.push({
        id: newId("demo-activity"),
        recipient_id: post.author_id,
        actor_id: l.user_id,
        type: "like",
        post_id: l.post_id,
        comment_id: null,
        message: null,
        created_at: l.created_at,
        read_at: null,
      });
    }
  }
  for (const c of state.comments) {
    const post = state.posts.find((p) => p.id === c.post_id);
    if (post && post.author_id !== c.author_id) {
      state.activity.push({
        id: newId("demo-activity"),
        recipient_id: post.author_id,
        actor_id: c.author_id,
        type: "comment",
        post_id: c.post_id,
        comment_id: c.id,
        message: null,
        created_at: c.created_at,
        read_at: null,
      });
    }
  }
  for (const f of state.follows) {
    state.activity.push({
      id: newId("demo-activity"),
      recipient_id: f.followee_id,
      actor_id: f.follower_id,
      type: "follow",
      post_id: null,
      comment_id: null,
      message: null,
      created_at: f.created_at,
      read_at: null,
    });
  }
  // Niko has given his one era a name of his own, so a member's page shows
  // one. Its key is whatever the reading makes of his photographs today.
  const athens = groupEras(state.posts.filter((p) => p.author_id === DEMO_IDS.niko))[0];
  if (athens) state.eraEdits[DEMO_IDS.niko] = { titles: { [athens.title]: "Islands, off-season" }, moves: {} };
  recomputeCounts(state);
  return state;
}

function recomputeCounts(state: DemoState) {
  for (const profile of state.profiles) {
    profile.post_count = state.posts.filter(
      (p) => p.author_id === profile.id && !p.removed_at,
    ).length;
    profile.follower_count = state.follows.filter(
      (f) => f.followee_id === profile.id && f.status === "accepted",
    ).length;
    profile.following_count = state.follows.filter(
      (f) => f.follower_id === profile.id && f.status === "accepted",
    ).length;
  }
  for (const post of state.posts) {
    post.like_count = state.likes.filter((l) => l.post_id === post.id).length;
    post.comment_count = state.comments.filter(
      (c) => c.post_id === post.id && !c.removed_at,
    ).length;
  }
}

// The demo session survives page reloads (deep links, refresh) via
// sessionStorage in the browser; everything else resets by design.
const SESSION_KEY = "vintage-demo-user";

function readPersistedUser(): string | null {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage.getItem(SESSION_KEY) : null;
  } catch {
    return null;
  }
}

function persistUser(id: string | null) {
  try {
    if (typeof sessionStorage === "undefined") return;
    if (id) sessionStorage.setItem(SESSION_KEY, id);
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // storage unavailable (private mode etc.) — the session just won't survive reloads
  }
}

let state = initialState();
{
  const persisted = readPersistedUser();
  if (persisted && state.profiles.some((p) => p.id === persisted)) {
    state.currentUserId = persisted;
  }
}

// ---------------------------------------------------------------------------
// demo auth: a tiny pub/sub the SessionProvider subscribes to
// ---------------------------------------------------------------------------
type Listener = () => void;
const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((l) => l());
}

export function demoSubscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function demoCurrentProfile(): ProfileRow | null {
  if (!state.currentUserId) return null;
  const p = state.profiles.find((x) => x.id === state.currentUserId);
  return p ? clone(p) : null;
}

/**
 * Demo sign-in accepts any credentials: an email containing "admin" gets
 * the admin account, anything else gets Elena's member account.
 */
export function demoSignIn(email: string): void {
  state.currentUserId = email.toLowerCase().includes("admin") ? DEMO_IDS.admin : DEMO_IDS.elena;
  persistUser(state.currentUserId);
  emit();
}

export function demoSignOut(): void {
  state.currentUserId = null;
  persistUser(null);
  emit();
}

function requireUser(): string {
  if (!state.currentUserId) throw new Error("Demo: not signed in");
  return state.currentUserId;
}

const authorRef = (id: string) => {
  const p = state.profiles.find((x) => x.id === id);
  return {
    id,
    username: p?.username ?? "unknown",
    full_name: p?.full_name ?? null,
    avatar_url: p?.avatar_url ?? null,
  };
};

const withAuthor = (post: PostRow): PostWithAuthor => ({ ...clone(post), author: authorRef(post.author_id) });

/**
 * Whether the member has reported this photograph, and so no longer sees
 * it (0033): never their own, and admins see everything.
 */
function reportedBy(viewerId: string | null, post: PostRow): boolean {
  if (!viewerId || post.author_id === viewerId) return false;
  if (state.profiles.find((p) => p.id === viewerId)?.role === "admin") return false;
  return state.reports.some((r) => r.reporter_id === viewerId && r.post_id === post.id);
}

// ---------------------------------------------------------------------------
// posts / feed
// ---------------------------------------------------------------------------
/** The feed after `before` (the last post of the page before), as feed_page (0025) gives it. */
export function demoFetchFeedPage(
  userId: string,
  before: { at: string; id: string } | null,
  pageSize: number,
): PostWithAuthor[] {
  const followees = new Set(
    state.follows
      .filter((f) => f.follower_id === userId && f.status === "accepted")
      .map((f) => f.followee_id),
  );
  followees.add(userId);
  const feed = state.posts
    .filter((p) => followees.has(p.author_id) && !p.removed_at && !reportedBy(userId, p))
    .filter((p) => !before || p.created_at < before.at || (p.created_at === before.at && p.id < before.id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  return feed.slice(0, pageSize).map(withAuthor);
}

/**
 * Today's memories, as feed_memories (0059) gives them: the posts the feed
 * shows (the member's own and those they follow, live, none they reported)
 * that went up on `today`'s date in an earlier year, newest first, at most
 * `max`. The day is read as the app reads it (src/utils/feedMemories.ts).
 */
export function demoFetchFeedMemories(userId: string, today: CalendarDay, utc: boolean, max: number): PostWithAuthor[] {
  const followees = new Set(
    state.follows
      .filter((f) => f.follower_id === userId && f.status === "accepted")
      .map((f) => f.followee_id),
  );
  followees.add(userId);
  return state.posts
    .filter((p) => followees.has(p.author_id) && !p.removed_at && !reportedBy(userId, p))
    .filter((p) => yearsAgoOn(p.created_at, today, utc) != null)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
    .slice(0, max)
    .map(withAuthor);
}

export function demoFetchUserPosts(authorId: string): PostRow[] {
  return state.posts
    .filter((p) => p.author_id === authorId && !p.removed_at && !reportedBy(state.currentUserId, p))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(clone);
}

export function demoFetchPost(postId: string): PostWithAuthor | null {
  const post = state.posts.find((p) => p.id === postId && !p.removed_at && !reportedBy(state.currentUserId, p));
  return post ? withAuthor(post) : null;
}

export function demoCreatePost(post: Omit<PostRow, "like_count" | "comment_count" | "created_at" | "removed_at" | "removed_by">): void {
  state.posts.push({
    ...post,
    like_count: 0,
    comment_count: 0,
    created_at: new Date().toISOString(),
    removed_at: null,
    removed_by: null,
  });
  recomputeCounts(state);
}

export function demoUpdateCaption(postId: string, caption: string): void {
  const post = state.posts.find((p) => p.id === postId && !p.removed_at);
  if (!post) throw new Error("Only the author can change a caption.");
  if (post.author_id !== state.currentUserId) throw new Error("Only the author can change a caption.");
  post.caption = caption;
  emit();
}

/**
 * As the database does it: only the author's own post goes (anyone else's
 * is refused, where RLS deletes nothing and the app then finds it still
 * there), one already gone is no error, its likes, comments, tags and
 * notices go with it, and a message that carried it stays without it.
 */
export function demoDeletePost(postId: string): void {
  const post = state.posts.find((p) => p.id === postId);
  if (!post) return;
  if (post.author_id !== state.currentUserId) throw new Error("Only the author can delete a post.");
  state.posts = state.posts.filter((p) => p.id !== postId);
  state.likes = state.likes.filter((l) => l.post_id !== postId);
  state.comments = state.comments.filter((c) => c.post_id !== postId);
  state.tags = state.tags.filter((t) => t.post_id !== postId);
  state.activity = state.activity.filter((a) => a.post_id !== postId);
  for (const m of state.messages) if (m.post_id === postId) m.post_id = null;
  recomputeCounts(state);
  emit();
}

export function demoFetchMyLikes(userId: string, postIds: string[]): Set<string> {
  const ids = new Set(postIds);
  return new Set(
    state.likes.filter((l) => l.user_id === userId && ids.has(l.post_id)).map((l) => l.post_id),
  );
}

/**
 * A photograph's likes as the database answers them (0042): every one, to
 * its author; to anyone else, their own like at most. Newest first, with
 * when each was made, for the likers list's pages (src/api/posts.ts).
 */
export function demoFetchLikers(postId: string): { at: string; liker: ProfileRow }[] {
  const me = state.currentUserId;
  const author = state.posts.find((p) => p.id === postId)?.author_id;
  return state.likes
    .filter((l) => l.post_id === postId && me !== null && (l.user_id === me || author === me))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((l) => ({ at: l.created_at, liker: state.profiles.find((p) => p.id === l.user_id) }))
    .filter((r): r is { at: string; liker: ProfileRow } => Boolean(r.liker))
    .map((r) => ({ at: r.at, liker: clone(r.liker) }));
}

export function demoLike(userId: string, postId: string): void {
  if (state.likes.some((l) => l.user_id === userId && l.post_id === postId)) return;
  state.likes.push({ post_id: postId, user_id: userId, created_at: new Date().toISOString() });
  recomputeCounts(state);
}

export function demoUnlike(userId: string, postId: string): void {
  state.likes = state.likes.filter((l) => !(l.user_id === userId && l.post_id === postId));
  recomputeCounts(state);
}

export function demoFetchComments(postId: string): CommentWithAuthor[] {
  return state.comments
    .filter((c) => c.post_id === postId && !c.removed_at)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((c) => ({ ...clone(c), author: authorRef(c.author_id) }));
}

export function demoCommentPreviews(
  postIds: string[],
  perPost: number,
): Record<string, CommentWithAuthor[]> {
  const wanted = new Set(postIds);
  const out: Record<string, CommentWithAuthor[]> = {};
  for (const c of state.comments) {
    if (!wanted.has(c.post_id) || c.removed_at) continue;
    (out[c.post_id] ??= []).push({ ...clone(c), author: authorRef(c.author_id) });
  }
  for (const id of Object.keys(out)) {
    out[id].sort((a, b) => a.created_at.localeCompare(b.created_at));
    out[id] = out[id].slice(-perPost);
  }
  return out;
}

export function demoAddComment(userId: string, postId: string, body: string): void {
  state.comments.push({
    id: newId("demo-comment"),
    post_id: postId,
    author_id: userId,
    body,
    created_at: new Date().toISOString(),
    removed_at: null,
    removed_by: null,
  });
  recomputeCounts(state);
}

export function demoDeleteComment(commentId: string): void {
  state.comments = state.comments.filter((c) => c.id !== commentId);
  recomputeCounts(state);
}

// ---------------------------------------------------------------------------
// profiles / follows / search
// ---------------------------------------------------------------------------
export function demoFetchProfileByUsername(username: string): ProfileRow | null {
  const p = state.profiles.find((x) => x.username === username.toLowerCase());
  return p ? clone(p) : null;
}

export function demoFetchProfileById(id: string): ProfileRow | null {
  const p = state.profiles.find((x) => x.id === id);
  return p ? clone(p) : null;
}

/** As the database is asked (src/api/profiles.ts): from the first letter, in the same order, a page at most. */
export function demoSearchProfiles(q: string): ProfileRow[] {
  const needle = searchNeedle(q);
  if (needle.length < SEARCH_MIN_LENGTH) return [];
  const found = state.profiles.filter((p) => p.status === "approved" && matchTier(needle, p) !== null);
  return orderMatches(needle, found, SEARCH_LIMIT).map(clone);
}

export function demoUpdateProfile(userId: string, edits: Partial<ProfileRow>): void {
  const p = state.profiles.find((x) => x.id === userId);
  const wasPrivate = Boolean(p?.is_private);
  if (p) Object.assign(p, edits);
  // As the database does (0038): an account made public lets its waiting
  // requests in, and their notices leave Activity.
  if (p && wasPrivate && !p.is_private) {
    for (const f of state.follows) {
      if (f.followee_id === userId && f.status === "pending") {
        f.status = "accepted";
        forgetFollowRequest(f.follower_id, userId);
      }
    }
    recomputeCounts(state);
  }
  emit();
}

/**
 * A request answered or withdrawn takes its "asked to follow you." out of
 * the followee's Activity, as the database does (0038).
 */
function forgetFollowRequest(followerId: string, followeeId: string): void {
  state.activity = state.activity.filter(
    (a) =>
      !(a.type === "follow_request" && a.actor_id === followerId && a.recipient_id === followeeId),
  );
}

export function demoFollowState(followerId: string, followeeId: string): FollowStatus | null {
  const f = state.follows.find(
    (x) => x.follower_id === followerId && x.followee_id === followeeId,
  );
  return f?.status ?? null;
}

export function demoIsFollowing(followerId: string, followeeId: string): boolean {
  return demoFollowState(followerId, followeeId) === "accepted";
}

/** Returns the resulting state: 'pending' for a private member, else 'accepted'. */
export function demoFollow(followerId: string, followeeId: string): FollowStatus {
  const existing = demoFollowState(followerId, followeeId);
  if (existing) return existing;
  if (followerId === followeeId) return "accepted";
  const followee = state.profiles.find((p) => p.id === followeeId);
  const status: FollowStatus = followee?.is_private ? "pending" : "accepted";
  state.follows.push({
    follower_id: followerId,
    followee_id: followeeId,
    status,
    created_at: new Date().toISOString(),
  });
  state.activity.push({
    id: newId("demo-activity"),
    recipient_id: followeeId,
    actor_id: followerId,
    type: status === "pending" ? "follow_request" : "follow",
    post_id: null,
    comment_id: null,
    message: null,
    created_at: new Date().toISOString(),
    read_at: null,
  });
  recomputeCounts(state);
  emit();
  return status;
}

/** A private member accepting or declining a waiting request. */
export function demoDecideFollowRequest(
  followerId: string,
  followeeId: string,
  accept: boolean,
): void {
  const f = state.follows.find(
    (x) => x.follower_id === followerId && x.followee_id === followeeId,
  );
  if (!f || f.status !== "pending") return;
  if (accept) {
    f.status = "accepted";
  } else {
    state.follows = state.follows.filter((x) => x !== f);
  }
  forgetFollowRequest(followerId, followeeId);
  recomputeCounts(state);
  emit();
}

export function demoFetchFollowing(userId: string): ProfileRow[] {
  return state.follows
    .filter((f) => f.follower_id === userId && f.status === "accepted")
    .map((f) => state.profiles.find((p) => p.id === f.followee_id))
    .filter((p): p is ProfileRow => Boolean(p))
    .sort((a, b) => a.username.localeCompare(b.username))
    .map(clone);
}

export function demoFetchFollowers(userId: string): ProfileRow[] {
  return state.follows
    .filter((f) => f.followee_id === userId && f.status === "accepted")
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((f) => state.profiles.find((p) => p.id === f.follower_id))
    .filter((p): p is ProfileRow => Boolean(p))
    .map(clone);
}

/**
 * A member's accepted follows on one side, each with the time it was made,
 * for fetchFollowPage: the server pages them newest follow first, ties
 * by the other member's id.
 */
export function demoFollowRows(userId: string, side: "followers" | "following"): { at: string; member: ProfileRow }[] {
  const rows: { at: string; member: ProfileRow }[] = [];
  for (const f of state.follows) {
    if (f.status !== "accepted") continue;
    if ((side === "followers" ? f.followee_id : f.follower_id) !== userId) continue;
    const other = side === "followers" ? f.follower_id : f.followee_id;
    const member = state.profiles.find((p) => p.id === other);
    if (member) rows.push({ at: f.created_at, member: clone(member) });
  }
  return rows;
}

export function demoPendingRequests(followeeId: string): ProfileRow[] {
  return state.follows
    .filter((f) => f.followee_id === followeeId && f.status === "pending")
    .map((f) => state.profiles.find((p) => p.id === f.follower_id))
    .filter((p): p is ProfileRow => Boolean(p))
    .map(clone);
}

/**
 * Whether `viewerId` may see `authorId`'s photographs. Public members are
 * open to every approved member; a private member is visible to themselves
 * and to accepted followers only.
 */
export function demoCanViewPosts(viewerId: string, authorId: string): boolean {
  if (viewerId === authorId) return true;
  const author = state.profiles.find((p) => p.id === authorId);
  if (!author?.is_private) return true;
  return demoIsFollowing(viewerId, authorId);
}

// ---------------------------------------------------------------------------
// eras, as their members arranged them
// ---------------------------------------------------------------------------
/**
 * As the database does it (0022): a member's arrangement is read by
 * whoever may see their photographs, and nobody else; no row is no change.
 */
export function demoFetchEraEdits(authorId: string): EraEdits {
  const viewer = state.currentUserId;
  const edits = state.eraEdits[authorId];
  if (!viewer || !edits || !demoCanViewPosts(viewer, authorId)) return { titles: {}, moves: {} };
  return clone(edits);
}

/**
 * The size of a map of words as the database measures it (0022's
 * era_edits_size): in bytes, written out as jsonb writes itself, with a
 * space after every colon and every comma.
 */
function jsonbBytes(words: Record<string, string>): number {
  const pairs = Object.keys(words).length;
  return new TextEncoder().encode(JSON.stringify(words)).length + pairs + Math.max(0, pairs - 1);
}

/**
 * Only the member writes their own, whole, over what was there: the names,
 * the moves and the time zone they were read in, none when none is given.
 * The row holds to the database's checks (0022): every name 1 to 60
 * characters, every move an era's key, the zone an IANA name, and the
 * whole of a size (32 KB of names, 256 KB of moves). A key may be any
 * word, so an era the member made ("~" and ten letters and digits) is
 * kept as any other. Names and moves that no longer apply are let go by
 * the app before it saves (renameEra, addToEra and the rest), here as
 * there.
 */
export function demoSaveEraEdits(authorId: string, edits: EraEdits): void {
  if (authorId !== state.currentUserId) throw new Error("Only you can arrange your own eras.");
  const names = Object.values(edits.titles).every((t) => typeof t === "string" && /^.{1,60}$/su.test(t));
  const moves = Object.values(edits.moves).every((m) => typeof m === "string");
  const zone = edits.zone === undefined || /^[A-Za-z0-9_+/-]{1,64}$/.test(edits.zone);
  const size = jsonbBytes(edits.titles) <= 32768 && jsonbBytes(edits.moves) <= 262144;
  if (!names || !moves || !zone || !size) {
    // As PostgREST answers a check that fails: the database's words, which the app never shows.
    throw { code: "23514", message: 'new row for relation "era_edits" violates check constraint', details: null, hint: null };
  }
  const kept: EraEdits = { titles: clone(edits.titles), moves: clone(edits.moves) };
  if (edits.zone !== undefined) kept.zone = edits.zone;
  state.eraEdits[authorId] = kept;
}

export function demoUnfollow(followerId: string, followeeId: string): void {
  const wasRequest = demoFollowState(followerId, followeeId) === "pending";
  state.follows = state.follows.filter(
    (f) => !(f.follower_id === followerId && f.followee_id === followeeId),
  );
  // A request withdrawn: its notice goes with it (0038).
  if (wasRequest) forgetFollowRequest(followerId, followeeId);
  recomputeCounts(state);
  emit();
}

// ---------------------------------------------------------------------------
// activity
// ---------------------------------------------------------------------------
export function demoFetchActivity(userId: string): ActivityWithRefs[] {
  // A message's notice is for the phone, not the tab (src/api/activity.ts).
  return state.activity
    .filter((a) => a.recipient_id === userId && a.type !== "message")
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 60)
    .map((a) => {
      const post = a.post_id ? state.posts.find((p) => p.id === a.post_id) : null;
      // A comment's words, as the database gives them: none once removed (src/api/activity.ts).
      const comment = a.comment_id ? state.comments.find((c) => c.id === a.comment_id && !c.removed_at) : null;
      return {
        ...clone(a),
        actor: a.actor_id ? authorRef(a.actor_id) : null,
        comment: comment ? { body: comment.body } : null,
        post: post
          ? {
              id: post.id,
              media_path: post.media_path,
              thumb_path: post.thumb_path,
              media_type: post.media_type,
            }
          : null,
      };
    });
}

export function demoMarkActivityRead(userId: string): void {
  const now = new Date().toISOString();
  for (const a of state.activity) {
    if (a.recipient_id === userId && !a.read_at) a.read_at = now;
  }
}

// ---------------------------------------------------------------------------
// membership: applications & invites
// ---------------------------------------------------------------------------
/**
 * The demo mirror of `assign_member_no`: the next number in sequence, once,
 * permanently. A member who already has one keeps it — that is what makes
 * the number survive suspension and reinstatement.
 */
function assignMemberNo(userId: string): number {
  const profile = state.profiles.find((p) => p.id === userId);
  if (!profile) return 0;
  if (profile.member_no !== null) return profile.member_no;
  const highest = state.profiles.reduce((n, p) => Math.max(n, p.member_no ?? 0), 0);
  profile.member_no = highest + 1;
  return profile.member_no;
}

/** Whose member number `n` is, by id, or null: as admin_issue_key (0058) asks before a key is issued by hand. */
export function demoMemberNumberHolder(n: number): string | null {
  return state.profiles.find((p) => p.member_no === n)?.id ?? null;
}

/** A moderation note in someone's activity, as the definer functions write. */
function note(recipientId: string, message: string, actorId: string | null = null): void {
  state.activity.push({
    id: newId("demo-activity"),
    recipient_id: recipientId,
    actor_id: actorId,
    type: "moderation",
    post_id: null,
    comment_id: null,
    message,
    created_at: new Date().toISOString(),
    read_at: null,
  });
}

/** The welcome note the database writes when someone is let in. */
function welcomeMessage(memberNo: number): string {
  const printed = `no. ${String(memberNo).padStart(5, "0")}`;
  return `Welcome to VINTAGE. You are member ${printed}.`;
}

/**
 * An invitation taken up makes a pair, as redeem_invite_link does (0044):
 * the new member follows the inviter and the inviter follows the new
 * member, each through demoFollow, so a private account gets a request
 * rather than a follower. When both are accepted, the two follow notices
 * give way to the named notes below.
 */
function pairOnInvitation(memberId: string, inviterId: string): "pair" | "asked" | "one-way" {
  const before = new Set(state.activity.map((a) => a.id));
  const inward = demoFollow(memberId, inviterId);
  const outward = demoFollow(inviterId, memberId);
  if (inward === "accepted" && outward === "accepted") {
    const between = (a: ActivityRow) =>
      (a.recipient_id === inviterId && a.actor_id === memberId) || (a.recipient_id === memberId && a.actor_id === inviterId);
    state.activity = state.activity.filter((a) => before.has(a.id) || a.type !== "follow" || !between(a));
    return "pair";
  }
  return inward === "pending" ? "asked" : "one-way";
}

/**
 * The notes an invitation taken up files, as 0044 words them: the new
 * member's welcome, which names the inviter when they follow each other,
 * and the inviter's, which names the new member (its actor).
 */
function invitationNotes(memberId: string, inviterId: string, memberNo: number, made: "pair" | "asked" | "one-way"): void {
  // Written into the notes as the database writes them (its v_new_name and v_inv_name).
  const newName = state.profiles.find((p) => p.id === memberId)?.username ?? "Someone";
  const invName = state.profiles.find((p) => p.id === inviterId)?.username ?? "";
  note(memberId, welcomeMessage(memberNo) + (made === "pair" ? ` You and ${invName} follow each other.` : ""));
  note(
    inviterId,
    made === "pair"
      ? `${newName} joined VINTAGE on your invitation. You follow each other now.`
      : made === "asked"
        ? `${newName} joined VINTAGE on your invitation and asked to follow you.`
        : `${newName} joined VINTAGE on your invitation.`,
    memberId,
  );
}

export function demoUsernameAvailable(username: string): boolean {
  const name = username.toLowerCase();
  // As the database (0056): a name held for a member other than the one asking is taken too.
  return !state.profiles.some((p) => p.username === name) && !nameHeld(name, (c) => c.member_id !== state.currentUserId);
}

// ---------------------------------------------------------------------------
// a new username, the old one kept (0056)
// ---------------------------------------------------------------------------
/**
 * Each change a demo member makes, as private.username_changes keeps
 * them: the name left, the name taken, when, and until when the name left
 * is held for them (none for a going back). The same rules as the server
 * (src/utils/usernameChange.ts): at most one change every 14 days, the
 * name left held 14 days for its member, who may go back to it at any
 * time while it is held; going back ends the hold, holds nothing, and
 * does not start the 14 days again.
 */
interface DemoUsernameChange {
  member_id: string;
  old_username: string;
  new_username: string;
  returned: boolean;
  changed_at: number;
  held_until: number | null;
}
const usernameChanges: DemoUsernameChange[] = [];
const USERNAME_WAIT_MS = USERNAME_WAIT_DAYS * 86_400_000;

/** A live hold on a name, of a change `which` picks out. */
function nameHeld(name: string, which: (c: DemoUsernameChange) => boolean, now = Date.now()): DemoUsernameChange | undefined {
  return usernameChanges.find((c) => c.old_username === name && c.held_until != null && c.held_until > now && which(c));
}

/** When a member may next change their username, while that is still to come. */
function nextUsernameChange(memberId: string, now = Date.now()): number | null {
  const last = Math.max(0, ...usernameChanges.filter((c) => c.member_id === memberId && !c.returned).map((c) => c.changed_at));
  return last > 0 && last + USERNAME_WAIT_MS > now ? last + USERNAME_WAIT_MS : null;
}

/** The latest name held for a member, and until when. */
function heldFor(memberId: string, now = Date.now()): DemoUsernameChange | undefined {
  return usernameChanges
    .filter((c) => c.member_id === memberId && c.held_until != null && c.held_until > now)
    .sort((a, b) => b.changed_at - a.changed_at)[0];
}

const iso = (ms: number | null | undefined) => (ms == null ? null : new Date(ms).toISOString());

/** The demo mirror of my_username. */
export function demoMyUsername(): UsernameStatus | null {
  const me = state.profiles.find((p) => p.id === state.currentUserId);
  if (!me) return null;
  const held = heldFor(me.id);
  return {
    username: me.username,
    can_change: me.status === "approved" && !me.is_house && me.username !== "app_review",
    kept: me.username === "app_review",
    next_change_at: iso(nextUsernameChange(me.id)),
    held: held?.old_username ?? null,
    held_until: iso(held?.held_until),
  };
}

/** The demo mirror of change_username: the same refusals, in the same words. */
export function demoChangeUsername(typed: string): UsernameChanged {
  const me = state.profiles.find((p) => p.id === requireUser());
  if (!me) throw new Error("Not signed in");
  if (me.is_house) throw new Error(USERNAME_REFUSALS.house);
  if (me.status === "suspended") throw new Error(USERNAME_REFUSALS.suspended);
  if (me.status !== "approved") throw new Error(USERNAME_REFUSALS.notApproved);
  if (me.username === "app_review") throw new Error(USERNAME_REFUSALS.kept);
  const name = normalizeUsername(typed);
  const now = Date.now();
  const mine = (c: DemoUsernameChange) => c.member_id === me.id;
  const refusal = usernameRefusal(name, {
    current: me.username,
    takenByAnother: (n) => state.profiles.some((p) => p.username === n && p.id !== me.id),
    heldForAnother: (n) => nameHeld(n, (c) => !mine(c), now) != null,
    heldForMe: (n) => nameHeld(n, mine, now) != null,
    lookalikeNames: state.profiles.filter((p) => (p.is_house || p.role === "admin") && p.id !== me.id).map((p) => p.username),
  });
  if (refusal) throw new Error(refusal);
  const back = nameHeld(name, mine, now);
  if (!back) {
    const next = nextUsernameChange(me.id, now);
    if (next != null) throw new Error(waitRefusal(new Date(next).toISOString()));
  }
  const old = me.username;
  me.username = name;
  if (back) {
    back.held_until = now;
    usernameChanges.push({ member_id: me.id, old_username: old, new_username: name, returned: true, changed_at: now, held_until: null });
  } else {
    usernameChanges.push({ member_id: me.id, old_username: old, new_username: name, returned: false, changed_at: now, held_until: now + USERNAME_WAIT_MS });
  }
  emit();
  const held = heldFor(me.id, now);
  return { username: name, held: held?.old_username ?? null, held_until: iso(held?.held_until), next_change_at: iso(nextUsernameChange(me.id, now)) };
}

/**
 * The demo mirror of username_now: a held name nobody has to its member's
 * name now, for a member; any name ever left, whoever has it now, for an
 * admin.
 */
export function demoUsernameNow(asked: string): string | null {
  const viewer = state.profiles.find((p) => p.id === state.currentUserId);
  if (!viewer || viewer.status !== "approved") return null;
  const name = normalizeUsername(asked);
  const admin = viewer.role === "admin";
  if (!admin && state.profiles.some((p) => p.username === name)) return null;
  const now = Date.now();
  const left = usernameChanges
    .filter((c) => c.old_username === name && (admin || (c.held_until != null && c.held_until > now)))
    .sort((a, b) => b.changed_at - a.changed_at)[0];
  const member = left ? state.profiles.find((p) => p.id === left.member_id) : undefined;
  if (!member || (!admin && member.status !== "approved")) return null;
  return member.username;
}

export function demoSubmitApplication(input: {
  fullName: string;
  desiredUsername: string;
  avatarUri: string | null;
  socialHandle: string;
  city: string;
  inviter: string;
  reason: string;
}): void {
  const id = newId("demo-applicant");
  state.profiles.push({
    id,
    username: input.desiredUsername.toLowerCase(),
    full_name: input.fullName,
    bio: "",
    avatar_url: input.avatarUri,
    city: input.city || null,
    social_handle: input.socialHandle || null,
    role: "member",
    status: "applied",
    invite_quota: 0,
    member_no: null, // no number until an admin lets them in
    show_member_no: false, // hidden unless they choose to show it, as the database starts everyone (0041)
    invited_by: null,
    is_private: false,
    post_count: 0,
    follower_count: 0,
    following_count: 0,
    created_at: new Date().toISOString(),
    approved_at: null,
  });
  state.applications.push({
    id: newId("demo-app"),
    user_id: id,
    full_name: input.fullName,
    desired_username: input.desiredUsername.toLowerCase(),
    avatar_url: input.avatarUri,
    social_handle: input.socialHandle || null,
    city: input.city || null,
    inviter: input.inviter || null,
    reason: input.reason,
    status: "pending",
    decided_by: null,
    decided_at: null,
    created_at: new Date().toISOString(),
  });
  state.currentUserId = id;
  persistUser(id);
  emit();
}

/**
 * Invitations, in demo mode.
 *
 * The old shared links first: one per member who had one before 1.3,
 * held in the same in-memory store as everything else, each seeded
 * member's derived from their username on first use, as the database
 * made them. Then one-person invitations (migration 0053): made by a
 * member, spent by the one person who joins with one, cancelled by its
 * member while unused, lapsing after 30 days. One allowance counts both:
 * the members let in, and the invitations not used yet.
 */
const inviteLinks = new Map<string, string>();
/** Members who closed their old link (close_shared_link): the link keeps its name, and lets no one in (0054). */
const closedLinks = new Set<string>();

function defaultSlug(username: string): string {
  const derived = username.replace(/\./g, "-");
  return derived.length >= 8 ? derived : `${derived}-invitation`;
}

function slugFor(userId: string): string | null {
  if (closedLinks.has(userId)) return null;
  const existing = inviteLinks.get(userId);
  if (existing) return existing;
  const me = state.profiles.find((p) => p.id === userId);
  const slug = defaultSlug(me?.username ?? "member");
  inviteLinks.set(userId, slug);
  return slug;
}

/**
 * Whose link is this? Explicit ones first, then the default a member would
 * be given on first use — so every seeded member's link resolves without
 * the store having to walk the whole cast at startup, which is how the
 * database behaves too. A closed link is still its member's (it keeps its
 * name), and lets no one in.
 */
function ownerOfSlug(slug: string): string | null {
  const wanted = slug.trim().toLowerCase();
  for (const [owner, taken] of inviteLinks) {
    if (taken === wanted) return owner;
  }
  const derived = state.profiles.find(
    (p) => !inviteLinks.has(p.id) && !closedLinks.has(p.id) && defaultSlug(p.username) === wanted,
  );
  return derived?.id ?? null;
}

function usedBy(userId: string): number {
  return state.profiles.filter((p) => p.invited_by === userId).length;
}

interface DemoInvitation {
  id: string;
  code: string;
  created_by: string;
  created_at: string;
  expires_at: string;
  used_by: string | null;
  used_at: string | null;
  cancelled_at: string | null;
}

const oneInvitations: DemoInvitation[] = [];
/** How long an unused invitation lasts, as create_invitation makes it. */
const INVITATION_DAYS = 30;

function liveUnused(i: DemoInvitation): boolean {
  return !i.used_at && !i.cancelled_at && Date.parse(i.expires_at) > Date.now();
}

/** What a member holds against their allowance: the members let in, and their live unused invitations. */
function heldBy(userId: string): number {
  return usedBy(userId) + oneInvitations.filter((i) => i.created_by === userId && liveUnused(i)).length;
}

/** The invitation a code names: as typed, in any case, and without its hyphens when that is no link's name. */
function invitationByCode(input: string): DemoInvitation | undefined {
  const code = input.trim().toLowerCase();
  const hyphenated =
    /^[a-z0-9]{12}$/.test(code) && !ownerOfSlug(code) ? `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}` : code;
  return oneInvitations.find((i) => i.code === code || i.code === hyphenated);
}

function newInvitationCode(): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  let code = "";
  for (let k = 0; k < 12; k++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`;
}

function requireInviter(): ProfileRow {
  const userId = requireUser();
  const me = state.profiles.find((p) => p.id === userId);
  if (!me || me.status !== "approved") throw new Error("Only approved members have invitations");
  return me;
}

/** The demo mirror of my_invitations. */
export function demoMyInvitations(): {
  unused: { id: string; code: string; created_at: string; expires_at: string }[];
  left: number;
  shared: { slug: string; until: string | null } | null;
} {
  const me = requireInviter();
  const unused = oneInvitations
    .filter((i) => i.created_by === me.id && liveUnused(i))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 200)
    .map(({ id, code, created_at, expires_at }) => ({ id, code, created_at, expires_at }));
  const slug = slugFor(me.id);
  return { unused, left: Math.max(0, me.invite_quota - heldBy(me.id)), shared: slug ? { slug, until: null } : null };
}

/** The demo mirror of create_invitation. */
export function demoMakeInvitation(): { id: string; code: string; expires_at: string } {
  const me = requireInviter();
  if (heldBy(me.id) >= me.invite_quota) throw new Error("You have no invitations left.");
  let code = newInvitationCode();
  while (oneInvitations.some((i) => i.code === code) || ownerOfSlug(code) || ownerOfSlug(code.replace(/-/g, ""))) {
    code = newInvitationCode();
  }
  const now = Date.now();
  const made: DemoInvitation = {
    id: newId("demo-invitation"),
    code,
    created_by: me.id,
    created_at: new Date(now).toISOString(),
    expires_at: new Date(now + INVITATION_DAYS * 86_400_000).toISOString(),
    used_by: null,
    used_at: null,
    cancelled_at: null,
  };
  oneInvitations.push(made);
  emit();
  return { id: made.id, code: made.code, expires_at: made.expires_at };
}

/** The demo mirror of cancel_invitation. */
export function demoCancelInvitation(id: string): boolean {
  const userId = requireUser();
  const found = oneInvitations.find((i) => i.id === id && i.created_by === userId && !i.used_at && !i.cancelled_at);
  if (!found) return false;
  found.cancelled_at = new Date().toISOString();
  emit();
  return true;
}

/** The demo mirror of close_shared_link (0054): the link is marked closed, never deleted, so its name is never made again. */
export function demoCloseSharedLink(): void {
  const me = requireInviter();
  if (!inviteLinks.has(me.id)) inviteLinks.set(me.id, defaultSlug(me.username));
  closedLinks.add(me.id);
  emit();
}

export function demoInviteOwner(code: string): { inviter: string | null; open: boolean } {
  const invitation = invitationByCode(code);
  if (invitation) {
    const host = liveUnused(invitation) ? state.profiles.find((p) => p.id === invitation.created_by) : undefined;
    if (!host || host.status !== "approved") return { inviter: null, open: false };
    return { inviter: host.full_name || host.username, open: usedBy(host.id) < host.invite_quota };
  }
  const owner = ownerOfSlug(code);
  const me = owner ? state.profiles.find((p) => p.id === owner) : undefined;
  if (!owner || !me || me.status !== "approved" || closedLinks.has(owner)) return { inviter: null, open: false };
  return {
    inviter: me.full_name || me.username,
    open: heldBy(owner) < me.invite_quota,
  };
}

/**
 * Who an invitation lets in, as take_up_invitation decides (0053): the
 * inviter's id and the one-person invitation it spends, or the reason it
 * lets no one in.
 */
function invitationFor(code: string, joinerId: string | null): { owner: string; invitation?: DemoInvitation } | RedeemResult {
  const invitation = invitationByCode(code);
  if (invitation) {
    if (invitation.created_by === joinerId) return "own";
    const host = state.profiles.find((p) => p.id === invitation.created_by);
    if (!host || host.status !== "approved") return "unknown";
    if (invitation.used_at) return "used";
    if (invitation.cancelled_at) return "cancelled";
    if (Date.parse(invitation.expires_at) <= Date.now()) return "expired";
    if (usedBy(host.id) >= host.invite_quota) return "closed";
    return { owner: host.id, invitation };
  }
  const owner = ownerOfSlug(code);
  if (!owner) return "unknown";
  if (owner === joinerId) return "own";
  const host = state.profiles.find((p) => p.id === owner);
  if (!host || host.status !== "approved") return "unknown";
  if (closedLinks.has(owner)) return "ended";
  if (heldBy(owner) >= host.invite_quota) return "closed";
  return { owner };
}

/** The demo mirror of redeem_invitation: a reason, not a boolean. */
export function demoRedeemInviteLink(code: string): RedeemResult {
  const me = state.currentUserId ? state.profiles.find((p) => p.id === state.currentUserId) : undefined;
  if (!me) throw new Error("Not signed in");
  if (me.status === "approved") return "already_member";
  if (me.status === "suspended") throw new Error("This account is suspended");
  if (me.status === "rejected") throw new Error("This account can’t take up an invitation.");
  const found = invitationFor(code, me.id);
  if (typeof found === "string") return found;
  const { owner, invitation } = found;
  if (invitation) {
    invitation.used_by = me.id;
    invitation.used_at = new Date().toISOString();
  }
  me.status = "approved";
  me.approved_at = new Date().toISOString();
  me.invited_by = owner;
  me.invite_quota = Math.max(me.invite_quota, 5);
  const memberNo = assignMemberNo(me.id);
  invitationNotes(me.id, owner, memberNo, pairOnInvitation(me.id, owner));
  recomputeCounts(state);
  emit();
  return "joined";
}

export function demoJoinWithInvite(input: {
  fullName: string;
  desiredUsername: string;
  code: string;
}): void {
  // `code` is a one-person invitation's code, or an old link's ending.
  // Find whose it is, and check it still lets someone in — an invitation
  // is spent on joining, not on sending.
  const found = invitationFor(input.code, null);
  if (typeof found === "string") {
    throw new Error(
      "That invitation is no longer open. The member who sent it may have cancelled it, " +
        "or it has been used.",
    );
  }
  const inviter = found.owner;
  const id = newId("demo-member");
  if (found.invitation) {
    found.invitation.used_by = id;
    found.invitation.used_at = new Date().toISOString();
  }
  state.profiles.push({
    id,
    username: input.desiredUsername.toLowerCase(),
    full_name: input.fullName,
    bio: "",
    avatar_url: null,
    city: null,
    social_handle: null,
    role: "member",
    status: "approved",
    invite_quota: 5,
    member_no: null, // issued just below, the way redeem_invite does
    show_member_no: false, // hidden unless they choose to show it, as the database starts everyone (0041)
    invited_by: inviter,
    is_private: false,
    post_count: 0,
    follower_count: 0,
    following_count: 0,
    created_at: new Date().toISOString(),
    approved_at: new Date().toISOString(),
  });
  const memberNo = assignMemberNo(id);
  // The member whose link it was and the new member follow each other, and
  // each is told so by name (pairOnInvitation, invitationNotes).
  invitationNotes(id, inviter, memberNo, pairOnInvitation(id, inviter));

  // New members start by following a few of the regulars so Home is alive.
  // Routed through demoFollow rather than written straight into the table,
  // so a private member's account still waits on their approval instead of
  // being handed an accepted follower.
  state.currentUserId = id;
  for (const followee of [DEMO_IDS.june, DEMO_IDS.sam, DEMO_IDS.tomas, DEMO_IDS.arthur]) {
    demoFollow(id, followee);
  }
  recomputeCounts(state);
  persistUser(id);
  emit();
}

export function demoFetchMyApplication(userId: string): ApplicationRow | null {
  const app = state.applications
    .filter((a) => a.user_id === userId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  return app ? clone(app) : null;
}


// ---------------------------------------------------------------------------
// moderation
// ---------------------------------------------------------------------------
export function demoSubmitReport(report: Omit<ReportRow, "id" | "status" | "resolution_note" | "resolved_by" | "resolved_at" | "created_at">): void {
  state.reports.push({
    ...report,
    id: newId("demo-report"),
    status: "open",
    resolution_note: null,
    resolved_by: null,
    resolved_at: null,
    created_at: new Date().toISOString(),
  });
}

export function demoFetchApplications(status: ApplicationStatus): ApplicationRow[] {
  return state.applications
    .filter((a) => a.status === status)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map(clone);
}

export function demoDecideApplication(applicationId: string, decision: Exclude<ApplicationStatus, "pending">): void {
  const app = state.applications.find((a) => a.id === applicationId);
  if (!app) return;
  app.status = decision;
  app.decided_by = state.currentUserId;
  app.decided_at = new Date().toISOString();
  const profile = state.profiles.find((p) => p.id === app.user_id);
  if (profile) {
    profile.status = decision === "approved" ? "approved" : decision;
    if (decision === "approved") {
      profile.approved_at = new Date().toISOString();
      profile.invite_quota = Math.max(profile.invite_quota, 3);
      // Approval is the moment the number is issued, and it is permanent.
      note(profile.id, welcomeMessage(assignMemberNo(profile.id)));
    }
  }
  recomputeCounts(state);
  emit();
}

export function demoFetchReports(status: ReportStatus) {
  const nameOf = (id: string | null) => {
    const p = id ? state.profiles.find((x) => x.id === id) : undefined;
    return p ? { id: p.id, username: p.username } : null;
  };
  return state.reports
    .filter((r) => r.status === status)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((r) => {
      const c = r.comment_id ? state.comments.find((x) => x.id === r.comment_id) : undefined;
      return {
        ...clone(r),
        reporter: r.reporter_id ? authorRef(r.reporter_id) : null,
        comment: c ? { id: c.id, body: c.body, post_id: c.post_id, removed_at: c.removed_at, author: nameOf(c.author_id) } : null,
        member: nameOf(r.profile_id),
      };
    });
}

export function demoResolveReport(reportId: string, status: Exclude<ReportStatus, "open">, resolution: string): void {
  const r = state.reports.find((x) => x.id === reportId);
  if (!r) return;
  r.status = status;
  r.resolution_note = resolution;
  r.resolved_by = state.currentUserId;
  r.resolved_at = new Date().toISOString();
  emit();
}

function recordModeration(action: ModerationActionRow["action"], targetProfileId: string, note: string, refs: { post_id?: string; comment_id?: string } = {}) {
  state.moderationActions.push({
    id: newId("demo-modaction"),
    admin_id: state.currentUserId ?? DEMO_IDS.admin,
    target_profile_id: targetProfileId,
    action,
    post_id: refs.post_id ?? null,
    comment_id: refs.comment_id ?? null,
    note,
    created_at: new Date().toISOString(),
  });
}

export function demoWarnMember(profileId: string, note: string): void {
  recordModeration("warning", profileId, note);
  state.activity.push({
    id: newId("demo-activity"),
    recipient_id: profileId,
    actor_id: null,
    type: "moderation",
    post_id: null,
    comment_id: null,
    message: `A note from the admins: ${note}`,
    created_at: new Date().toISOString(),
    read_at: null,
  });
}

export function demoSetSuspension(profileId: string, suspended: boolean, note: string): void {
  const p = state.profiles.find((x) => x.id === profileId);
  if (p) p.status = suspended ? "suspended" : "approved";
  recordModeration(suspended ? "suspension" : "reinstatement", profileId, note);
  emit();
}

/**
 * An admin deletes an account (0051): in the demo it goes at once, with
 * everything of its own, as finish_account_deletion leaves it. Never an
 * admin's or a house account's, as the database refuses them.
 */
export function demoAdminDeleteAccount(profileId: string): void {
  const p = state.profiles.find((x) => x.id === profileId);
  if (!p) throw new Error("No such account.");
  if (p.role === "admin") throw new Error("An admin’s account isn’t deleted from here.");
  if (p.is_house) throw new Error("A house account isn’t deleted from here.");
  const posts = new Set(state.posts.filter((x) => x.author_id === profileId).map((x) => x.id));
  state.profiles = state.profiles.filter((x) => x.id !== profileId);
  state.posts = state.posts.filter((x) => !posts.has(x.id));
  state.comments = state.comments.filter((c) => c.author_id !== profileId && !posts.has(c.post_id));
  state.likes = state.likes.filter((l) => l.user_id !== profileId && !posts.has(l.post_id));
  state.follows = state.follows.filter((f) => f.follower_id !== profileId && f.followee_id !== profileId);
  state.tags = state.tags.filter((t) => t.user_id !== profileId && !posts.has(t.post_id));
  state.activity = state.activity.filter((a) => a.recipient_id !== profileId && a.actor_id !== profileId);
  state.applications = state.applications.filter((a) => a.user_id !== profileId);
  state.moderationActions = state.moderationActions.filter((m) => m.target_profile_id !== profileId);
  const threads = new Set(
    state.conversations.filter((c) => c.user_a === profileId || c.user_b === profileId).map((c) => c.id),
  );
  state.conversations = state.conversations.filter((c) => !threads.has(c.id));
  state.messages = state.messages.filter((m) => !threads.has(m.conversation_id));
  delete state.eraEdits[profileId];
  recomputeCounts(state);
  emit();
}

export function demoRemovePost(postId: string, note: string): void {
  const post = state.posts.find((p) => p.id === postId);
  if (!post || post.removed_at) return;
  post.removed_at = new Date().toISOString();
  post.removed_by = state.currentUserId;
  recordModeration("post_removal", post.author_id, note, { post_id: postId });
  recomputeCounts(state);
}

export function demoRemoveComment(commentId: string, note: string): void {
  const c = state.comments.find((x) => x.id === commentId);
  if (!c || c.removed_at) return;
  c.removed_at = new Date().toISOString();
  c.removed_by = state.currentUserId;
  recordModeration("comment_removal", c.author_id, note, { comment_id: commentId });
  recomputeCounts(state);
}

export function demoFetchModerationLog(): ModerationActionRow[] {
  return state.moderationActions
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 100)
    .map(clone);
}

export function demoFetchMembers(q: string): ProfileRow[] {
  const needle = q.trim().toLowerCase();
  return state.profiles
    .filter(
      (p) =>
        !needle || p.username.includes(needle) || (p.full_name ?? "").toLowerCase().includes(needle),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 50)
    .map(clone);
}

/** Test hook: reset the demo world to its initial fixtures. */
export function demoReset(): void {
  state = initialState();
  inviteLinks.clear();
  closedLinks.clear();
  oneInvitations.length = 0;
  usernameChanges.length = 0;
  emit();
}

// ---------------------------------------------------------------------------
// explore
// ---------------------------------------------------------------------------
/**
 * Photographs from across VINTAGE, newest first — the one place you see work
 * by members you don't follow. Private members are excluded unless the viewer
 * already follows them, and your own posts are left out: explore is for
 * finding other people.
 */
export function demoFetchExplore(viewerId: string, limit: number): PostRow[] {
  return state.posts
    .filter(
      (p) =>
        !p.removed_at &&
        p.author_id !== viewerId &&
        !reportedBy(viewerId, p) &&
        demoCanViewPosts(viewerId, p.author_id),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, limit)
    .map(clone);
}

// ---------------------------------------------------------------------------
// direct messages
// ---------------------------------------------------------------------------
/** The pair, in the fixed order the conversations table stores them. */
function pairKey(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

export function demoFetchConversations(userId: string): ConversationWithPeer[] {
  return state.conversations
    .filter((c) => c.user_a === userId || c.user_b === userId)
    .map((c) => {
      const peerId = c.user_a === userId ? c.user_b : c.user_a;
      const peer = state.profiles.find((p) => p.id === peerId);
      const messages = state.messages
        .filter((m) => m.conversation_id === c.id)
        .sort((a, b) => a.created_at.localeCompare(b.created_at));
      return {
        ...clone(c),
        peer: peer
          ? {
              id: peer.id,
              username: peer.username,
              full_name: peer.full_name,
              avatar_url: peer.avatar_url,
            }
          : { id: peerId, username: "someone", full_name: null, avatar_url: null },
        last_message: messages.length ? clone(messages[messages.length - 1]) : null,
        unread_count: messages.filter((m) => m.sender_id !== userId && !m.read_at).length,
      };
    })
    .sort((a, b) => b.last_message_at.localeCompare(a.last_message_at));
}

export function demoUnreadMessageCount(userId: string): number {
  return demoFetchConversations(userId).reduce((n, c) => n + c.unread_count, 0);
}

/** Find the thread with this member, opening one if they've never spoken. */
export function demoOpenConversation(userId: string, peerId: string): string {
  const [a, b] = pairKey(userId, peerId);
  const existing = state.conversations.find((c) => c.user_a === a && c.user_b === b);
  if (existing) return existing.id;
  const now = new Date().toISOString();
  const conversation: ConversationRow = {
    id: newId("demo-convo"),
    user_a: a,
    user_b: b,
    created_at: now,
    last_message_at: now,
  };
  state.conversations.push(conversation);
  emit();
  return conversation.id;
}

export function demoFetchMessages(conversationId: string): MessageWithPost[] {
  return state.messages
    .filter((m) => m.conversation_id === conversationId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((m) => ({
      ...clone(m),
      post: m.post_id ? demoFetchPost(m.post_id) : null,
    }));
}

export function demoSendMessage(
  conversationId: string,
  senderId: string,
  body: string,
  postId: string | null,
): void {
  if (!body.trim() && !postId) return;
  const now = new Date().toISOString();
  state.messages.push({
    id: newId("demo-message"),
    conversation_id: conversationId,
    sender_id: senderId,
    body: body.trim(),
    post_id: postId,
    created_at: now,
    read_at: null,
  });
  const conversation = state.conversations.find((c) => c.id === conversationId);
  if (conversation) conversation.last_message_at = now;
  emit();
}

export function demoMarkConversationRead(conversationId: string, userId: string): void {
  const now = new Date().toISOString();
  let changed = false;
  for (const m of state.messages) {
    if (m.conversation_id === conversationId && m.sender_id !== userId && !m.read_at) {
      m.read_at = now;
      changed = true;
    }
  }
  if (changed) emit();
}

export function demoConversationPeer(conversationId: string, userId: string): ProfileRow | null {
  const c = state.conversations.find((x) => x.id === conversationId);
  if (!c) return null;
  const peerId = c.user_a === userId ? c.user_b : c.user_a;
  return clone(state.profiles.find((p) => p.id === peerId) ?? null);
}

// ---------------------------------------------------------------------------
// tags: "you were there", pending until the member says so
// ---------------------------------------------------------------------------
export function demoTagMembers(postId: string, taggedBy: string, userIds: string[]): void {
  const now = new Date().toISOString();
  for (const userId of userIds) {
    if (state.tags.some((t) => t.post_id === postId && t.user_id === userId)) continue;
    state.tags.push({ post_id: postId, user_id: userId, tagged_by: taggedBy, status: "pending", created_at: now, decided_at: null });
    state.activity.push({
      id: newId("activity"),
      recipient_id: userId,
      actor_id: taggedBy,
      type: "tag",
      post_id: postId,
      comment_id: null,
      message: null,
      created_at: now,
      read_at: null,
    });
  }
  emit();
}

export function demoFetchPostTags(postId: string): PostTagWithMember[] {
  const me = state.currentUserId;
  return state.tags
    .filter((t) => t.post_id === postId && (t.status === "accepted" || t.user_id === me || t.tagged_by === me))
    .map((t) => {
      const p = state.profiles.find((x) => x.id === t.user_id);
      return {
        ...clone(t),
        member: { id: t.user_id, username: p?.username ?? "member", full_name: p?.full_name ?? null, avatar_url: p?.avatar_url ?? null },
      };
    });
}

export function demoFetchTaggedPosts(userId: string): PostRow[] {
  const ids = new Set(state.tags.filter((t) => t.user_id === userId && t.status === "accepted").map((t) => t.post_id));
  return state.posts
    .filter((p) => ids.has(p.id) && !p.removed_at && !reportedBy(state.currentUserId, p))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(clone);
}

export function demoMyTagStatus(userId: string, postIds: string[]): Record<string, TagStatus> {
  const out: Record<string, TagStatus> = {};
  for (const t of state.tags) if (t.user_id === userId && postIds.includes(t.post_id)) out[t.post_id] = t.status;
  return out;
}

export function demoDecideTag(userId: string, postId: string, status: Exclude<TagStatus, "pending">): void {
  const tag = state.tags.find((t) => t.post_id === postId && t.user_id === userId);
  if (!tag) return;
  tag.status = status;
  tag.decided_at = new Date().toISOString();
  emit();
}

export function demoRemoveTag(postId: string, userId: string): void {
  state.tags = state.tags.filter((t) => !(t.post_id === postId && t.user_id === userId));
  emit();
}

/**
 * The demo mirror of admin_set_invite_quota (0053): an allowance taken down
 * below what the member holds cancels their newest unused invitations, so
 * what they hold fits; one that still fits cancels nothing.
 */
export function demoSetInviteQuota(profileId: string, quota: number): void {
  const p = state.profiles.find((x) => x.id === profileId);
  if (!p) throw new Error("No such member");
  p.invite_quota = quota;
  const over = Math.max(0, heldBy(profileId) - quota);
  if (over > 0) {
    const now = new Date().toISOString();
    // Newest first: made in this order, so the latest pushed is the newest.
    oneInvitations
      .filter((i) => i.created_by === profileId && liveUnused(i))
      .reverse()
      .slice(0, over)
      .forEach((i) => {
        i.cancelled_at = now;
      });
  }
  emit();
}
