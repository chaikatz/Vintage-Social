import React, { useEffect, useRef } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { isKeyNote } from "@/utils/keys";
import { useIsFocused } from "@react-navigation/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Screen } from "@/components/Screen";
import { Avatar } from "@/components/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { LoadFailed } from "@/components/LoadFailed";
import { NoticeOffer } from "@/components/NoticeOffer";
import { colors, spacing } from "@/theme";
import { fetchActivity, markActivityRead } from "@/api/activity";
import { decideTag, fetchMyTagStatus } from "@/api/tags";
import { mediaUrl } from "@/api/media";
import { postAge } from "@/utils/time";
import { useImageRetry } from "@/media/imageRetry";
import { useSession } from "@/providers/SessionProvider";
import { useNameFace } from "@/utils/nameFace";
import { useOpenProfile } from "@/hooks/useOpenProfile";
import { showAlert } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { NameEdge, NameLink } from "@/components/MemberText";
import { nameActions, nameFromAction } from "@/utils/nameActions";
import { isNamedInvitation } from "@/utils/invitationRow";
import { commentLine } from "@/utils/commentNotice";
import { useTopOnAgain } from "@/navigation/tabAgain";
import type { ActivityWithRefs } from "@/types/db";

// A row that breaks this screen breaks only this screen (src/navigation/Recover.tsx).
export { RecoverPage as ErrorBoundary } from "@/navigation/Recover";

function line(item: ActivityWithRefs): string {
  switch (item.type) {
    case "like":
      return "liked your photograph.";
    case "comment":
      // What they wrote, as its push says it: "chai commented “cool”".
      return commentLine(item.comment?.body);
    case "follow":
      return "started following you.";
    case "follow_request":
      return "asked to follow you.";
    case "message":
      return "sent you a message.";
    case "tag":
      return "tagged you in a photograph.";
    case "moderation":
      return item.message ?? "A note from the admins.";
  }
}

export default function Activity() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useSession();
  const userId = session?.user?.id ?? "";
  // Editorial (Preview): who did it, in the names' face, at the size of the line it begins (13 pt).
  const face = useNameFace();

  const activity = useQuery({
    queryKey: ["activity", userId],
    queryFn: () => fetchActivity(userId),
    enabled: Boolean(userId),
  });

  // The pager keeps screens mounted, so clear the badge on each visit
  // rather than once at mount — and never while the tab is only preloaded.
  const isFocused = useIsFocused();
  useEffect(() => {
    if (isFocused && userId && activity.isFetched) {
      markActivityRead(userId)
        .then(() => queryClient.invalidateQueries({ queryKey: ["activity-unread"] }))
        // Not marked this time; the next visit marks it.
        .catch(() => undefined);
    }
  }, [isFocused, userId, activity.isFetched, queryClient]);

  // A tag waits on you. Where one is still pending, the row carries the
  // two answers; once decided it reads like any other notice.
  const taggedPostIds =
    activity.data?.filter((a) => a.type === "tag" && a.post).map((a) => a.post!.id) ?? [];
  const tagStatus = useQuery({
    queryKey: ["my-tag-status", userId, taggedPostIds.join(",")],
    queryFn: () => fetchMyTagStatus(userId, taggedPostIds),
    enabled: Boolean(userId) && taggedPostIds.length > 0,
  });
  const decide = useMutation({
    mutationFn: ({ postId, status }: { postId: string; status: "accepted" | "declined" }) =>
      decideTag(userId, postId, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-tag-status"] });
      queryClient.invalidateQueries({ queryKey: ["tagged-posts", userId] });
    },
    // The buttons simply came back before, so a tag that was not shown or
    // hidden looked as if the tap had not landed. Said as every other
    // decision screen says it (requests.tsx).
    onError: (err) => showAlert("That didn’t work", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });

  // The face and the name in a notice open the member's page; the rest of it, what it is about.
  const openMember = useOpenProfile();
  const open = (item: ActivityWithRefs) => {
    // A request is answered on Requests, where its push opens too: the
    // asker's profile has no Accept or Decline.
    if (item.type === "moderation" && isKeyNote(item.message)) router.push("/key");
    else if (item.type === "follow_request") router.push("/requests");
    else if (item.post) router.push(`/post/${item.post.id}`);
    else if (item.actor) router.push(`/user/${item.actor.username}`);
  };

  // The offer to hear about these as they happen, over a list that holds a like, a comment or a follow
  // (it draws nothing unless one is due: src/components/NoticeOffer.tsx). Only while the tab is in view:
  // an offer counts from the moment it is drawn, and a preloaded tab is drawn unseen.
  const hearable = (activity.data ?? []).some((a) => a.type === "like" || a.type === "comment" || a.type === "follow");

  // Activity tapped while on Activity: the list back to the top, as Home's feed goes (src/navigation/tabAgain.ts).
  const list = useRef<FlatList<ActivityWithRefs>>(null);
  useTopOnAgain(list, { tab: "activity" });

  return (
    <Screen padded={false}>
      <FlatList
        ref={list}
        data={activity.data ?? []}
        keyExtractor={(a) => a.id}
        refreshing={activity.isRefetching}
        onRefresh={() => activity.refetch()}
        ListHeaderComponent={hearable && userId && isFocused ? <NoticeOffer userId={userId} moment="activity" /> : null}
        ListEmptyComponent={
          // A read that failed is no answer: "Nothing yet" would not be true.
          activity.isError ? (
            <LoadFailed what="your activity" onRetry={() => activity.refetch()} />
          ) : activity.isFetched ? (
            <EmptyState title="Nothing yet" body="Likes, comments and new followers appear here." />
          ) : null
        }
        renderItem={({ item }) => {
          const thumb = item.post
            ? mediaUrl("thumbnails", item.post.thumb_path) ?? mediaUrl("media", item.post.media_path)
            : null;
          const isModeration = item.type === "moderation";
          // A note that someone joined with your invitation, naming them, carries their face: it opens their page.
          const namedInvitation = isNamedInvitation(item);
          return (
            <Pressable
              style={[styles.row, !item.read_at && styles.unread]}
              onPress={() => open(item)}
              // To VoiceOver the notice is one element: a double tap opens what it is about, never
              // the name under the middle of it; the member's page is its action.
              onAccessibilityTap={() => open(item)}
              accessibilityActions={nameActions([isModeration ? null : item.actor?.username])}
              onAccessibilityAction={(e) => {
                const username = nameFromAction(e.nativeEvent.actionName);
                if (username) openMember(username);
              }}
            >
              {isModeration && !namedInvitation ? (
                <View style={styles.moderationDot} />
              ) : item.actor ? (
                <Pressable
                  onPress={() => openMember(item.actor!.username)}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.actor.username}’s profile`}
                >
                  <Avatar path={item.actor.avatar_url} username={item.actor.username} size={40} />
                </Pressable>
              ) : (
                <Avatar path={null} username="?" size={40} />
              )}
              <View style={styles.text}>
                <Text style={styles.line}>
                  {!isModeration && item.actor ? (
                    <>
                      <NameEdge name={item.actor.username} size={13} />
                      <NameLink username={item.actor.username} onOpenProfile={openMember} style={[styles.actor, face(13)]} />{" "}
                    </>
                  ) : (
                    <Text style={styles.actor}>VINTAGE </Text>
                  )}
                  {line(item)}
                </Text>
                <Text style={styles.age}>{postAge(item.created_at)}</Text>
                {item.type === "tag" && item.post && tagStatus.data?.[item.post.id] === "pending" ? (
                  <View style={styles.decide}>
                    <Pressable
                      style={styles.accept}
                      disabled={decide.isPending}
                      onPress={() => decide.mutate({ postId: item.post!.id, status: "accepted" })}
                    >
                      <Text style={styles.acceptText}>Show on my profile</Text>
                    </Pressable>
                    <Pressable
                      hitSlop={6}
                      disabled={decide.isPending}
                      onPress={() => decide.mutate({ postId: item.post!.id, status: "declined" })}
                    >
                      <Text style={styles.declineText}>Not this one</Text>
                    </Pressable>
                  </View>
                ) : item.type === "tag" && item.post && tagStatus.data?.[item.post.id] === "accepted" ? (
                  <Text style={styles.decided}>On your profile</Text>
                ) : null}
              </View>
              {thumb ? <ActivityThumb source={thumb} /> : null}
            </Pressable>
          );
        }}
      />
    </Screen>
  );
}

/**
 * The photograph a notice is about. Held in memory as well as on disk, as
 * the grid's squares are: a row scrolled back to was read from disk and
 * decoded again each time (expo-image keeps a picture on disk alone unless
 * told otherwise). One that fails to load is asked for again rather than
 * left empty (src/media/imageRetry.ts).
 */
function ActivityThumb({ source }: { source: string | number }) {
  const retry = useImageRetry(source);
  return (
    <Image
      source={source}
      style={styles.thumb}
      cachePolicy="memory-disk"
      key={retry.attempt}
      onError={retry.onError}
    />
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
  },
  unread: { backgroundColor: colors.wash },
  moderationDot: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.paperSunken,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  text: { flex: 1, marginHorizontal: spacing.md },
  line: { fontSize: 13, color: colors.ink, lineHeight: 18 },
  actor: { fontWeight: "600" },
  age: { fontSize: 11, color: colors.inkFaint, marginTop: 2 },
  decide: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.sm },
  accept: {
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: 3,
    backgroundColor: colors.shutter,
  },
  acceptText: { fontSize: 12, fontWeight: "600", color: colors.onShutter },
  declineText: { fontSize: 12, color: colors.inkSoft },
  decided: { fontSize: 11, color: colors.accent, marginTop: 4 },
  thumb: { width: 40, height: 40, backgroundColor: colors.paperSunken },
});
