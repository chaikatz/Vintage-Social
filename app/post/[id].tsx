import React, { useMemo } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useIsFocused } from "@react-navigation/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import Feather from "@expo/vector-icons/Feather";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { Screen } from "@/components/Screen";
import { Avatar } from "@/components/Avatar";
import { PostMedia } from "@/components/PostMedia";
import { FeedScrollView } from "@/components/FeedScroll";
import { EmptyState } from "@/components/EmptyState";
import { LoadFailed } from "@/components/LoadFailed";
import { PostSkeleton } from "@/components/Skeleton";
import { Byline, INLINE_COMMENTS, PostedTime } from "@/components/PostCard";
import { authorShown, withAuthors, withMembers } from "@/components/hiddenAuthors";
import { colors, spacing, type } from "@/theme";
import { fetchPost } from "@/api/posts";
import { fetchPostTags, removeTag } from "@/api/tags";
import { libraryGranted, photosFromSameNight } from "@/utils/library";
import { usePostActions } from "@/hooks/usePostActions";
import { useOpenProfile } from "@/hooks/useOpenProfile";
import { MentionText, NameEdge, NameLink } from "@/components/MemberText";
import { mentionedUsernames } from "@/utils/mentions";
import { nameActions, nameFromAction } from "@/utils/nameActions";
import { LIKES_HINT, LIKES_SLOP, likesLine } from "@/utils/ownLikes";
import { useSession } from "@/providers/SessionProvider";
import { showAlert } from "@/utils/alert";
import { useNameFace } from "@/utils/nameFace";
import { errorMessage } from "@/utils/errorMessage";

// A row that breaks this screen breaks only this screen, with the way back on its
// page as well as in its header: a screen opened from a link has no back button
// (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/**
 * One photograph on its own.
 *
 * Where a link lands — a notification, a message, a memory — and the one
 * screen on VINTAGE that belongs entirely to a single picture. It is laid
 * out exactly like a card in the feed, because that is what it is: the
 * picture first and full-bleed, the name and place on the left with the
 * capture date across from them, and the quiet row of actions under it.
 * Nothing boxed, nothing ruled off, no chrome a feed card doesn't have.
 */
export default function PostDetail() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = session?.user?.id ?? "";
  // Comments or a profile pushed on top of this screen pause its video.
  const focused = useIsFocused();
  // Editorial (Preview): every username on the page, and every @name, in the names' face, each at the size of its words.
  const face = useNameFace();

  // Who was there, as far as the viewer is allowed to know: accepted tags,
  // plus your own pending one if it is you in the picture.
  const tagsQ = useQuery({
    queryKey: ["post-tags", id],
    queryFn: () => fetchPostTags(id ?? ""),
    enabled: Boolean(id),
  });
  const untag = useMutation({
    mutationFn: () => removeTag(id ?? "", userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["post-tags", id] });
      queryClient.invalidateQueries({ queryKey: ["tagged-posts", userId] });
    },
    onError: (err) => showAlert("That didn’t work", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });

  const postQ = useQuery({
    queryKey: ["post", id],
    queryFn: () => fetchPost(id ?? ""),
    enabled: Boolean(id),
  });

  const postIds = useMemo(() => (id ? [id] : []), [id]);
  const { isLiked, likeCountFor, toggleLike, onMore, onShare, onOpenComments, onCommentLongPress, onOpenLikes, commentsFor } =
    usePostActions(userId, postIds);
  // Every name on the page opens its member's page; the one this photograph
  // was opened from is gone back to, not opened again (src/hooks/useOpenProfile.ts).
  const openMember = useOpenProfile();

  const post = postQ.data;
  const own = Boolean(post) && post!.author_id === userId;

  // The rest of that night's roll, if this is yours and the phone has it.
  // Only asked when the library has already been allowed — a detail page
  // is not the place for a permission dialog.
  const night = useQuery({
    queryKey: ["same-night", post?.id, post?.taken_at],
    queryFn: async () => {
      if (!(await libraryGranted(false))) return [];
      return photosFromSameNight(post!.taken_at!);
    },
    enabled: own && Boolean(post?.taken_at) && Platform.OS !== "web",
    staleTime: 10 * 60_000,
  });

  // A photograph whose author the reader may not see comes back naming
  // nobody (src/components/hiddenAuthors.ts): to the reader it is gone, as
  // it is in the feed, and nothing reads a name that is not there.
  if (!post || !authorShown(post)) {
    return (
      <Screen padded={false}>
        <Stack.Screen options={{ title: "" }} />
        {postQ.isError ? (
          <LoadFailed what="this photograph" onRetry={() => postQ.refetch()} />
        ) : postQ.isFetched ? (
          <EmptyState title="This photograph is gone" />
        ) : (
          <PostSkeleton />
        )}
      </Screen>
    );
  }

  const liked = isLiked(post);
  // Your own photograph's count, or "No likes yet" in its place; nothing on anyone else's.
  const likesShown = likesLine(post, userId, likeCountFor(post));
  const like = (next: boolean) => {
    if (next && !liked) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (next !== liked) toggleLike(post, next);
  };
  // Comments and tags naming a member the reader may not see are left out.
  const preview = withAuthors(commentsFor(post)).slice(-INLINE_COMMENTS);
  const hidden = post.comment_count - preview.length;
  const sameNight = night.data?.length ?? 0;
  const openProfile = () => openMember(post.author.username);
  // Accepted tags, and your own while it still waits on you. The database
  // lets you read your own tag whatever its state, so one you declined was
  // shown here as "with <you>", as if you had accepted it.
  const shownTags = withMembers(tagsQ.data ?? []).filter(
    (t) => t.status === "accepted" || (t.user_id === userId && t.status === "pending"),
  );
  const myTag = shownTags.find((t) => t.user_id === userId);

  return (
    // Stands still while the photograph is pinched (src/components/FeedScroll.tsx).
    <FeedScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: "" }} />

      {/* Laid out as a feed card, because that is what it is: who, then the
          picture, then the quiet row of actions and the words. */}
      <View style={styles.header}>
        <Pressable onPress={openProfile} accessibilityRole="button" accessibilityLabel={`${post.author.username}’s profile`}>
          <Avatar path={post.author.avatar_url} username={post.author.username} size={34} />
        </Pressable>
        <Pressable style={styles.headerText} onPress={openProfile} accessibilityRole="button">
          <Text style={[styles.username, face(14, "alone")]} numberOfLines={1}>
            {post.author.username}
          </Text>
          <Byline post={post} />
        </Pressable>
      </View>

      <PostMedia post={post} onDoubleTap={() => like(true)} active={focused} priority="high" />

      {shownTags.length > 0 ? (
        <View style={styles.with}>
          <Feather name="user" size={12} color={colors.inkFaint} />
          <Text style={styles.withText} numberOfLines={2}>
            <Text style={styles.withLabel}>with </Text>
            {shownTags.map((t, i) => (
              <Text
                key={t.user_id}
                style={[styles.withName, t.status === "pending" && styles.withPending, face(12)]}
                onPress={() => openMember(t.member.username)}
                accessibilityRole="link"
              >
                {t.member.username}
                {t.status === "pending" ? " (pending)" : ""}
                {i < shownTags.length - 1 ? ", " : ""}
              </Text>
            ))}
          </Text>
          {myTag ? (
            <Pressable hitSlop={8} onPress={() => untag.mutate()} disabled={untag.isPending} accessibilityLabel="Remove me from this photograph">
              <Text style={styles.untag}>Remove me</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <View style={styles.actions}>
        <Pressable hitSlop={8} onPress={() => like(!liked)} accessibilityLabel={liked ? "Unlike" : "Like"}>
          {liked ? (
            <MaterialCommunityIcons name="heart" size={23} color={colors.like} />
          ) : (
            <Feather name="heart" size={23} color={colors.ink} />
          )}
        </Pressable>
        <Pressable hitSlop={8} onPress={() => onOpenComments(post)} accessibilityLabel="Comments">
          <Feather name="message-circle" size={23} color={colors.ink} />
        </Pressable>
        <Pressable hitSlop={8} onPress={() => onShare(post)} accessibilityLabel="Send to">
          <Feather name="send" size={21} color={colors.ink} />
        </Pressable>
        <View style={styles.spacer} />
        <Pressable
          hitSlop={10}
          onPress={() => onMore(post, () => router.back())}
          accessibilityLabel="Post options"
        >
          <Feather name="more-horizontal" size={20} color={colors.inkSoft} />
        </Pressable>
      </View>

      {/* The count is the author's alone, as on the card (src/utils/ownLikes.ts); on anyone else's photograph there is no line. */}
      {likesShown ? (
        likesShown.opens ? (
          <Pressable
            onPress={() => onOpenLikes(post)}
            hitSlop={LIKES_SLOP}
            accessibilityRole="button"
            accessibilityLabel={likesShown.label}
            accessibilityHint={LIKES_HINT}
          >
            <Text style={styles.likes}>{likesShown.text}</Text>
          </Pressable>
        ) : (
          <Text style={[styles.likes, styles.noLikes]} accessibilityLabel={likesShown.label}>
            {likesShown.text}
          </Text>
        )
      ) : null}

      {post.caption ? (
        // Editorial (Preview): the caption's author, and every @name in it, in the names' face at the size of the caption's
        // serif (15 pt).
        <Text style={styles.caption}>
          {/* The name and every @name in the words open their member's page. */}
          <NameEdge name={post.author.username} size={15} />
          <NameLink username={post.author.username} onOpenProfile={openMember} style={[styles.captionAuthor, face(15)]} />{" "}
          <MentionText text={post.caption} onOpenProfile={openMember} size={15} />
        </Text>
      ) : null}

      {(hidden > 0 || preview.length > 0) ? <View style={styles.commentsRule} /> : null}

      {hidden > 0 ? (
        <Pressable onPress={() => onOpenComments(post)}>
          <Text style={styles.commentsLink}>
            View {hidden === 1 && preview.length === 0 ? "1 comment" : `all ${post.comment_count} comments`}
          </Text>
        </Pressable>
      ) : null}
      {preview.map((c) => (
        // Held, the comment's own menu, as on the Comments screen and in the feed.
        <Pressable
          key={c.id}
          onPress={() => onOpenComments(post)}
          onLongPress={() => onCommentLongPress(c)}
          // To VoiceOver the line is one element: a double tap opens Comments, never a name
          // under the middle of it; its names are its actions (src/utils/nameActions.ts).
          onAccessibilityTap={() => onOpenComments(post)}
          accessibilityActions={nameActions([c.author.username, ...mentionedUsernames(c.body)])}
          onAccessibilityAction={(e) => {
            const username = nameFromAction(e.nativeEvent.actionName);
            if (username) openMember(username);
          }}
        >
          <Text style={styles.comment} numberOfLines={2}>
            {/* A name, or an @name, opens its member's page; held, the comment's menu, as the rest of the line. */}
            <NameEdge name={c.author.username} size={14} />
            <NameLink
              username={c.author.username}
              onOpenProfile={openMember}
              onLongPress={() => onCommentLongPress(c)}
              style={[styles.captionAuthor, face(14)]}
            />{" "}
            <MentionText text={c.body} onOpenProfile={openMember} onLongPress={() => onCommentLongPress(c)} size={14} />
          </Text>
        </Pressable>
      ))}

      {/* When it went up, last of what is said about it, as on its card in the feed. */}
      <PostedTime at={post.created_at} />

      {/* Your own photograph, and the phone has the rest of the roll. */}
      {sameNight > 0 ? (
        <Pressable
          style={({ pressed }) => [styles.night, pressed && styles.nightPressed]}
          onPress={() =>
            router.push({
              pathname: "/library-picker",
              params: { mode: "night", iso: post.taken_at ?? "", title: "That night" },
            })
          }
        >
          <Feather name="film" size={15} color={colors.accent} />
          <Text style={styles.nightText}>
            You have {sameNight} {sameNight === 1 ? "photograph" : "photographs"} from this night.
          </Text>
          <Feather name="chevron-right" size={15} color={colors.inkFaint} />
        </Pressable>
      ) : null}
    </FeedScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper },
  content: { paddingBottom: spacing.xxl },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm + 2,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
  },
  with: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm + 2,
  },
  withText: { flex: 1, fontSize: 12, color: colors.inkSoft },
  withLabel: { color: colors.inkFaint },
  withName: { fontWeight: "600", color: colors.ink },
  withPending: { fontWeight: "400", color: colors.inkFaint },
  untag: { fontSize: 12, color: colors.inkSoft },
  commentsRule: { height: 1, backgroundColor: colors.border, marginHorizontal: spacing.lg, marginTop: spacing.md },
  headerText: { flex: 1 },
  username: { fontSize: 14, fontWeight: "600", color: colors.ink },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.lg,
  },
  spacer: { flex: 1 },
  // One height for the count and for "No likes yet", as on the card.
  likes: { fontSize: 13, lineHeight: 18, fontWeight: "600", color: colors.ink, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  noLikes: { fontWeight: "400", color: colors.inkSoft },
  caption: { ...type.body, fontFamily: type.serif, fontSize: 15, lineHeight: 22, marginHorizontal: spacing.lg, marginTop: spacing.sm },
  captionAuthor: { fontWeight: "600" },
  comment: { ...type.body, fontSize: 14, color: colors.ink, marginHorizontal: spacing.lg, marginTop: spacing.xs + 2 },
  commentsLink: { ...type.caption, paddingHorizontal: spacing.lg, paddingTop: spacing.xs + 2 },
  night: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm + 2,
    marginHorizontal: spacing.lg,
    marginTop: spacing.xl,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  nightPressed: { opacity: 0.6 },
  nightText: { flex: 1, fontFamily: type.serif, fontSize: 14, color: colors.ink },
});
