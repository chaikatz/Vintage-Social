import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, type FlatList, type GestureResponderEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ViewToken } from "react-native";
import { useRouter } from "expo-router";
import { useIsFocused } from "@react-navigation/native";
import { focusManager, onlineManager, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Screen } from "@/components/Screen";
import { PostCard } from "@/components/PostCard";
import { FeedFlatList } from "@/components/FeedScroll";
import { EditorialPostCard } from "@/components/feed/EditorialPostCard";
import { EditorialPendingCard } from "@/components/feed/EditorialPendingCard";
import { PendingPostCard } from "@/components/PendingPostCard";
import { NewPostsTag } from "@/components/NewPostsTag";
import { EmptyState } from "@/components/EmptyState";
import { FirstThree, useFirstThree } from "@/components/FirstThree";
import { NoticeOffer, useNoticeOffer } from "@/components/NoticeOffer";
import { PolicyNews, usePolicyNews } from "@/components/PolicyNews";
import { LoadFailed } from "@/components/LoadFailed";
import { PostSkeleton } from "@/components/Skeleton";
import { fetchFeedPage, nextFeedCursor, type FeedCursor } from "@/api/posts";
import { usePostActions } from "@/hooks/usePostActions";
import { useNewPosts } from "@/hooks/useNewPosts";
import { useFeedMemories } from "@/hooks/useFeedMemories";
import { useSession } from "@/providers/SessionProvider";
import { onHomeAgain } from "@/utils/homeRefresh";
import { useFeedLayout } from "@/utils/feedLayout";
import { useFeedBackground } from "@/utils/feedPaper";
import { memoryRows, placeMemories, type PlacedMemories } from "@/utils/feedMemories";
import { notePostsInFeed, setOutboxProfileRefresher, usePendingPosts, type PendingState } from "@/uploads";
import { pendingNeedsTop } from "@/uploads/store";
import { idsAround } from "@/media/cardWindow";
import { commentsOrNone, likeCounted } from "@/media/stableCards";
import { nextPageOut, refreshFromFirstPage, refreshOnReturn } from "@/media/feedPages";
import { listAtTop } from "@/media/newPosts";
import { prefetchAhead } from "@/media/prefetch";
import type { PostWithAuthor } from "@/types/db";

// A row that breaks this screen breaks only this screen (src/navigation/Recover.tsx).
export { RecoverPage as ErrorBoundary } from "@/navigation/Recover";

/**
 * The feed's pages as one list, each post once.
 *
 * Each page starts after the last post of the one before, so pages read
 * from the server do not overlap. A post just published is put on top of
 * the first page by hand (see src/uploads/feedCache.ts); dropping repeats
 * by id keeps it from showing twice should a page read later bring it too.
 */
function flattenPages(pages: PostWithAuthor[][] | undefined): PostWithAuthor[] {
  const seen = new Set<string>();
  const out: PostWithAuthor[] = [];
  for (const page of pages ?? []) {
    for (const post of page) {
      if (seen.has(post.id)) continue;
      seen.add(post.id);
      out.push(post);
    }
  }
  return out;
}

/**
 * The home feed: the members you follow, newest first. Above the newest,
 * on the day itself, the posts of this feed that went up on this date in
 * an earlier year ("One year ago today"), each on a slightly warmer sheet,
 * and each once: a memory the feed also holds is drawn as the memory
 * (src/utils/feedMemories.ts). They are rows of the list like any post, so
 * they are liked, commented on, opened and played as any post is.
 *
 * Above it, the member's own posts that are still on their way up. They
 * are a header, never rows of the feed: a row the server does not know
 * could become where the next page starts, and would be offered to likes
 * and comments that cannot exist yet. When one is posted, the feed
 * gets the real row and the card steps aside for it.
 *
 * Under them, at most one note to the member, the most pressing first:
 * what is new in the Privacy Policy, then, once they have posted, the
 * offer to hear when someone likes it, then Your first three.
 */
export default function Home() {
  const router = useRouter();
  const { session, profile, refreshProfile } = useSession();
  const userId = session?.user?.id ?? "";

  // Leaving the feed — another tab, a profile, a single post — pauses it.
  // The tab stays mounted underneath, and a clip you can no longer see
  // should not go on talking.
  const focused = useIsFocused();

  // The one note under the posts on their way up (above). The offer is
  // looked for only when the policy's news is not in its place, so an
  // offer is never started, and counted, behind it; nor while Home is out
  // of view (under a post opened from a notice, or another tab), where
  // one already up today stays drawn but none starts unseen.
  const policyDue = usePolicyNews(profile?.approved_at);
  const offerUp = useNoticeOffer(userId, !policyDue && (profile?.post_count ?? 0) >= 1, focused);
  const firstThree = useFirstThree(userId, profile);
  const firstThreeShown = !policyDue && !offerUp && firstThree != null;

  // The outbox lives outside React, so the profile re-read that moves the
  // post count is lent to it from here.
  useEffect(() => setOutboxProfileRefresher(refreshProfile), [refreshProfile]);

  const feed = useInfiniteQuery({
    queryKey: ["feed", userId],
    queryFn: ({ pageParam }) => fetchFeedPage(userId, pageParam),
    // Each page after the last post of the one before (a cursor), not
    // after however many came before it: a post deleted or added between
    // two pages then neither skips one nor repeats one.
    initialPageParam: null as FeedCursor | null,
    getNextPageParam: (lastPage) => nextFeedCursor(lastPage),
    enabled: Boolean(userId),
    // Coming back to the app, or back online, is decided below: left to
    // the query, it read every page loaded again, one after another.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const queryClient = useQueryClient();
  const feedRefetch = feed.refetch;

  const posts = useMemo(() => flattenPages(feed.data?.pages), [feed.data]);
  const postIds = useMemo(() => posts.map((p) => p.id), [posts]);

  // The rows drawn: the feed, with today's memories put in as one run
  // above the post that was its newest when they were (so a post that
  // comes to the top later, the member's own or new ones, goes in above
  // them), and without the memories it also holds. Read once a day
  // (src/hooks/useFeedMemories.ts), and drawn only once the feed itself
  // has been, so a feed still loading, or one that could not load, shows
  // what it always has. Where there are none, or none can be read, the
  // rows are the feed itself. What the reader has reached, and what is
  // read and fetched around them, is counted in these rows; what the
  // outbox and the new posts' look are told of is the feed's alone. The
  // memories drawn are the ones put in (placedMemories, below), with the
  // day they are for, which their words are read against.
  const hasFeed = feed.data != null;
  const [placedMemories, setPlacedMemories] = useState<PlacedMemories<PostWithAuthor> | undefined>(undefined);
  const memories = useFeedMemories(userId, placedMemories?.day);
  const { rows, years } = useMemo(
    () => memoryRows(hasFeed ? placedMemories : undefined, posts),
    [hasFeed, placedMemories, posts],
  );
  const rowIds = useMemo(() => rows.map((p) => p.id), [rows]);

  // A post hands over to the feed's row the moment that row is there, so
  // the two are never on screen together. Whatever the card's state: a
  // row in the feed is the server saying the post exists, even when the
  // job never heard back from its insert, and the outbox is told so it can
  // carry on from there rather than sit at "Couldn’t post".
  const outbox = usePendingPosts();
  const pending = useMemo(() => {
    const inFeed = new Set(postIds);
    return outbox.filter((p) => p.draft.userId === userId && !inFeed.has(p.id));
  }, [outbox, postIds, userId]);
  useEffect(() => notePostsInFeed(postIds), [postIds]);

  // Likes and comment previews are read for the cards around the reader,
  // not every post loaded (see src/media/cardWindow.ts): the last card
  // reported on screen, kept while nothing is. And for the list's first
  // draw, which it keeps however far down the reader goes: without them
  // those cards lost their previews and grew shorter above the reader.
  const [seenId, setSeenId] = useState<string | null>(null);
  const seenIndex = useMemo(() => (seenId ? rowIds.indexOf(seenId) : -1), [rowIds, seenId]);
  const actionIds = useMemo(
    () => idsAround(rowIds, Math.max(0, seenIndex), { keepFirst: HOME_FIRST_DRAW }),
    [rowIds, seenIndex],
  );
  const { isLiked, likeCountFor, toggleLike, onMore, onShare, onOpenComments, onCommentLongPress, onOpenLikes, commentsFor, rereadActions } =
    usePostActions(userId, actionIds);

  // A refresh starts the feed again from its newest page: one request,
  // not one for every page the reader has loaded, and those pages back as
  // they were if it cannot be read (src/media/feedPages.ts). And it reads
  // the hearts and comment previews of the cards on screen again with it:
  // their groups keep their keys, so nothing else would, and a friend's
  // new comment stayed out of the preview while the count beside it went
  // up (src/utils/postCache.ts).
  // And today's memories with them, so a memory deleted by its author on
  // their own phone, taken down, or hidden since (a block, a private
  // account) goes from the top too, as it goes from the feed under it:
  // one read (none while the database has no 0059, src/api/memories.ts),
  // what it no longer has taken out at once, and anything new put in once
  // the reader is at the top (src/utils/feedMemories.ts). A day that has
  // ended and is still drawn is never asked again
  // (src/hooks/useFeedMemories.ts).
  // With no signal nothing is let go and nothing asked for: the reader
  // keeps every page, and the signal's return refreshes a reader at the
  // top (below).
  const refreshFromTop = useCallback(() => {
    if (!onlineManager.isOnline()) return Promise.resolve(null);
    void rereadActions();
    void queryClient.invalidateQueries({ queryKey: ["feed", userId, "memories"] });
    return refreshFromFirstPage(queryClient, ["feed", userId], feedRefetch);
  }, [queryClient, userId, feedRefetch, rereadActions]);

  // The spinner is shown only for a pull. Turned on from code, iOS moves
  // the list down by the spinner's height at once, wherever the reader
  // is, so every refresh Home starts itself (back in the app, Home tapped
  // again, a change made on another screen) moved the photographs on its
  // own. It is set inside the pull itself, so the list never sees it go
  // off and come on again while the query catches up. A second pull while
  // one is out asks for nothing more.
  const [pulled, setPulled] = useState(false);
  const pullingRef = useRef(false);
  const onPull = useCallback(() => {
    if (pullingRef.current) return;
    pullingRef.current = true;
    setPulled(true);
    void refreshFromTop().finally(() => {
      pullingRef.current = false;
      setPulled(false);
    });
  }, [refreshFromTop]);
  // A pulled read that waits for the signal lets the spinner go, as it did
  // when the spinner followed the query. Such a read (its first try
  // failed, and the phone had no signal when the next came due) lands only
  // once the signal is back, so the spinner stayed up until then. The pull
  // is over only when its read is, so a second pull meanwhile still asks
  // for nothing more, and the signal's return does not bring the spinner
  // back.
  useEffect(() => {
    if (feed.isPaused) setPulled(false);
  }, [feed.isPaused]);

  // Home tapped while on Home: to the top, and one refetch — never a second
  // while the first is still out, however many times the icon is tapped.
  const listRef = useRef<FlatList<(typeof posts)[number]>>(null);
  const refetchRef = useRef(refreshFromTop);
  refetchRef.current = refreshFromTop;
  const fetchingRef = useRef(false);
  fetchingRef.current = feed.isFetching;
  // Where the reader is, for the refreshes that are not asked for.
  const seenIndexRef = useRef(seenIndex);
  seenIndexRef.current = seenIndex;
  useEffect(() => {
    let settle: ReturnType<typeof setTimeout> | undefined;
    const off = onHomeAgain(() => {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
      if (fetchingRef.current) return;
      // From further down, the pages below the first are let go once the
      // list is back at the top, not under it while it is on its way.
      clearTimeout(settle);
      if (seenIndexRef.current <= 0) void refetchRef.current();
      else
        settle = setTimeout(() => {
          if (!fetchingRef.current) void refetchRef.current();
        }, HOME_AGAIN_SETTLE_MS);
    });
    return () => {
      off();
      clearTimeout(settle);
    };
  }, []);

  // Back in the app, or back online: the newest page for a reader at the
  // top whose feed has gone stale; a reader further down keeps their place.
  useEffect(() => {
    const back = (now: boolean) => {
      if (!now || !userId || fetchingRef.current) return;
      const state = queryClient.getQueryState(["feed", userId]);
      const stale = refreshOnReturn({
        seenIndex: seenIndexRef.current,
        updatedAt: state?.dataUpdatedAt ?? 0,
        now: Date.now(),
        staleMs: FEED_STALE_MS,
      });
      if (stale) void refetchRef.current();
    };
    const offFocus = focusManager.subscribe((isFocused) => back(isFocused));
    const offOnline = onlineManager.subscribe((isOnline) => back(isOnline));
    return () => {
      offFocus();
      offOnline();
    };
  }, [queryClient, userId]);

  // A new post's card is the list's header, at the very top. Coming back
  // from compose keeps Home as it was (the tabs are not remounted), so a
  // member who had scrolled down would land mid-feed with no sign of it.
  // Taken to the top when a card appears, and when one fails while Home
  // is out of sight, so the failure is the first thing seen on return
  // (see pendingNeedsTop). Not by onHomeAgain: that also refetches.
  const seenPending = useRef(new Map<string, PendingState>());
  useEffect(() => {
    if (pendingNeedsTop(seenPending.current, pending, focused)) {
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
    }
  }, [pending, focused]);

  // Where the list is, whether it is moving, and whether a finger is on
  // it, for new posts put in without a word (below). Written down as the
  // list reports it, never drawn: the list reports every scroll and touch
  // whatever is listening (src/media/newPosts.ts, listAtTop).
  const [where] = useState(listAtTop);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => where.scrolled(e.nativeEvent.contentOffset.y), [where]);
  const onScrollBeginDrag = useCallback(() => where.dragBegan(), [where]);
  const onScrollEndDrag = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => where.dragEnded(e.nativeEvent.contentOffset.y, e.nativeEvent.velocity?.y),
    [where],
  );
  const onMomentumScrollBegin = useCallback(() => where.glideBegan(), [where]);
  const onMomentumScrollEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => where.glideEnded(e.nativeEvent.contentOffset.y),
    [where],
  );
  // A finger on the list that scrolls nothing counts too: a tap, a long
  // press, a pinch on a photograph, a finger resting on a card.
  const onTouchStart = useCallback(() => where.touchBegan(Date.now()), [where]);
  const onTouchEnd = useCallback((e: GestureResponderEvent) => where.touchEnded(e.nativeEvent.touches?.length ?? 0), [where]);
  const onTouchCancel = useCallback(() => where.touchEnded(0), [where]);
  const atTop = useCallback(() => where.atTop(Date.now()), [where]);
  const toTop = useCallback(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), []);

  // Today's memories, put in above the newest posts only where nothing the
  // reader is looking at moves: before the feed is drawn, or with the reader
  // at the very top, still and untouched. Fewer, or the same ones changed,
  // at once, even when the same read brings another (src/utils/feedMemories.ts,
  // placeMemories). Ones that would move the list under the reader wait for
  // their next time at the top, and so does a new day: at midnight the
  // day's memories stay, with their own words, until then. Looked again for
  // as the read lands, as the day changes, as the feed is read again (a
  // pull, Home tapped again, new posts put in, the member's own post), as
  // the reader comes back to Home and as the cards they reach change. Where
  // they stand is set when the day's are put in afresh, above the feed's
  // newest post then, and kept.
  const memoriesRef = useRef(memories);
  memoriesRef.current = memories;
  const topRef = useRef<PostWithAuthor | undefined>(posts[0]);
  topRef.current = posts[0];
  const feedDrawn = posts.length > 0;
  useEffect(() => {
    const free = !feedDrawn || atTop();
    const { day, posts: read, heldDayPosts } = memoriesRef.current;
    const top = topRef.current;
    setPlacedMemories((held) => placeMemories(held, { day, posts: read }, heldDayPosts, top, free));
  }, [memories.posts, memories.day, memories.heldDayPosts, feedDrawn, focused, feed.dataUpdatedAt, seenIndex, atTop]);

  // New posts from the members followed, as they are posted: put in at
  // once for a reader at the very top with no finger on the list, and
  // otherwise waiting behind the "New posts" tag, which takes the reader
  // to the top and puts them in there (src/hooks/useNewPosts.ts). Only
  // while Home is in front, the app is in front and there is a signal.
  const newPosts = useNewPosts({ userId, posts, focused, hasFeed: feed.data != null, atTop, toTop });

  // The next posts' small copies, and the next photograph or two, fetched
  // onto the disk ahead of the reader, from the card on screen (or the
  // first screen, before any card is reported), so a card is never paper
  // while its picture comes (src/media/prefetch.ts). Each address once.
  useEffect(() => {
    if (focused) prefetchAhead(rows, Math.max(seenIndex, FIRST_SCREEN - 1));
  }, [rows, seenIndex, focused]);

  // Only the card actually on screen plays its video — see PostMedia for why
  // letting them all autoplay leaves some of them stuck on a black frame.
  const [visibleId, setVisibleId] = useState<string | null>(null);
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    // The most-covered item wins; FlatList reports them top to bottom.
    const first = viewableItems.find((v) => v.isViewable);
    const id = (first?.item as { id: string } | undefined)?.id ?? null;
    setVisibleId(id);
    if (id) setSeenId(id);
  }).current;
  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 60,
    minimumViewTime: 120,
  }).current;

  // Editorial (Preview), chosen in Settings: the same props, set out by
  // another card, on the paper chosen with it. Everything else about the
  // list stays as it is.
  const FeedCard = useFeedLayout() === "editorial" ? EditorialPostCard : PostCard;
  // A post on its way up is drawn as the card it will become, so nothing moves when it is up.
  const PendingCard = FeedCard === EditorialPostCard ? EditorialPendingCard : PendingPostCard;
  const paper = useFeedBackground();

  // Each card is handed the same objects while nothing about it has
  // changed, so only the cards whose state did change are drawn again when
  // the list is: the one that stopped playing and the one that started,
  // not every card held (see src/media/stableCards.ts).
  const [counted] = useState(likeCounted);
  const openProfile = useCallback((username: string) => router.push(`/user/${username}`), [router]);
  const more = useCallback((p: PostWithAuthor) => onMore(p), [onMore]);
  const renderItem = useCallback(
    ({ item, index }: { item: (typeof posts)[number]; index: number }) => (
      <FeedCard
        post={counted(item, likeCountFor(item))}
        viewerId={userId}
        likedByMe={isLiked(item)}
        onToggleLike={toggleLike}
        onOpenComments={onOpenComments}
        onOpenProfile={openProfile}
        onShare={onShare}
        onOpenLikes={onOpenLikes}
        comments={commentsOrNone(commentsFor(item))}
        onCommentLongPress={onCommentLongPress}
        onMore={more}
        active={focused && item.id === visibleId}
        // The photographs on the first screen are fetched ahead of the
        // ones drawn below it, waiting for the reader.
        priority={index < FIRST_SCREEN ? "high" : "normal"}
        // A memory: how many years ago today it went up, for its words and its sheet.
        yearsAgo={years.get(item.id)}
      />
    ),
    [FeedCard, counted, userId, likeCountFor, isLiked, toggleLike, onOpenComments, onShare, onOpenLikes, commentsFor, onCommentLongPress, more, openProfile, visibleId, focused, years],
  );

  // At most one note to the member, under the posts on their way up.
  const note = policyDue ? (
    <PolicyNews approvedAt={profile?.approved_at} />
  ) : offerUp ? (
    <NoticeOffer userId={userId} moment="first-post" />
  ) : firstThreeShown ? (
    <FirstThree userId={userId} done={firstThree.done} />
  ) : null;

  // Only one clip plays at a time. A pending one may when it is the
  // topmost and no card of the feed has taken the screen.
  const header =
    pending.length > 0 || note ? (
      <View>
        {pending.map((p, i) => (
          <PendingCard
            key={p.id}
            pending={p}
            active={focused && visibleId === null && i === 0}
            // Home stays mounted under the other tabs; a card only speaks up while it is in front.
            focused={focused}
            onOpenProfile={(username) => router.push(`/user/${username}`)}
          />
        ))}
        {note}
      </View>
    ) : null;

  return (
    <Screen padded={false} style={paper}>
      {/* Stands still while a photograph in it is pinched (src/components/FeedScroll.tsx). */}
      <FeedFlatList
        ref={listRef}
        data={rows}
        keyExtractor={(p) => p.id}
        contentContainerStyle={styles.list}
        refreshing={pulled}
        onRefresh={onPull}
        // A second call before Home has drawn again joins the next page
        // already out. By default it called that read off and sent the same
        // one again, and the first answer was thrown away. Any other read
        // out is still called off, so the next page is always asked for
        // (src/media/feedPages.ts, nextPageOut).
        onEndReached={() => {
          if (feed.hasNextPage && !feed.isFetchingNextPage)
            feed.fetchNextPage({ cancelRefetch: !nextPageOut(queryClient.getQueryState(["feed", userId])) });
        }}
        // The next page is asked for two screens before the end, so it is
        // usually there before the reader is.
        onEndReachedThreshold={2}
        // Cards are drawn four screens either side of the reader and let go
        // past that, their photographs and players with them; the list's
        // default is ten screens either side, every card of a first page
        // and more, each holding a full-width photograph and any clip's
        // player. Four screens ahead is still several cards: they are
        // drawn, and their photographs fetched, before they are reached.
        windowSize={HOME_WINDOW}
        // The list keeps its first draw for good; four cards are more than
        // the first screen, and the rest are drawn a few at a time.
        initialNumToRender={HOME_FIRST_DRAW}
        maxToRenderPerBatch={HOME_BATCH}
        ListHeaderComponent={header}
        ListEmptyComponent={
          feed.isLoading ? (
            <>
              <PostSkeleton />
              <PostSkeleton ratio={1} />
            </>
          ) : feed.isError ? (
            <LoadFailed what="your feed" onRetry={() => feed.refetch()} />
          ) : pending.length > 0 || firstThreeShown ? null : (
            // A new member's first three, above, stands in its place while it is shown.
            <EmptyState
              title="A quiet start"
              body="Follow a few members from Search and their photographs will appear here, newest first."
            />
          )
        }
        ListFooterComponent={feed.isFetchingNextPage ? <PostSkeleton ratio={1} /> : null}
        renderItem={renderItem}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        onScroll={onScroll}
        onScrollBeginDrag={onScrollBeginDrag}
        onScrollEndDrag={onScrollEndDrag}
        onMomentumScrollBegin={onMomentumScrollBegin}
        onMomentumScrollEnd={onMomentumScrollEnd}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchCancel}
      />
      {newPosts.waiting ? <NewPostsTag onPress={newPosts.showNew} /> : null}
    </Screen>
  );
}

/** The query's own staleness (src/lib/queryClient.ts): a feed older than this is refreshed on return. */
const FEED_STALE_MS = 30_000;
/** How long a scroll back to the top is given before the pages below the first are let go. */
const HOME_AGAIN_SETTLE_MS = 400;

/** Screens of cards drawn around the reader: four either side, and the one in view. */
const HOME_WINDOW = 9;
/** Cards in the list's first draw, which it keeps for good. */
const HOME_FIRST_DRAW = 4;
/** Cards drawn at a time as the reader goes on. */
const HOME_BATCH = 4;
/** Cards whose photographs are fetched first: what the first screen shows. */
const FIRST_SCREEN = 2;

const styles = StyleSheet.create({
  list: { paddingVertical: 8 },
});
