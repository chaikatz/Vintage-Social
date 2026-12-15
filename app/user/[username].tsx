import React, { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { showAlert } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Screen } from "@/components/Screen";
import { ProfileHeader } from "@/components/ProfileHeader";
import { PhotoGrid, type GridPost } from "@/components/PhotoGrid";
import { PostMap } from "@/components/PostMap";
import { PlaceGroups } from "@/components/PlaceGroups";
import { NamedWords } from "@/components/MemberText";
import { nameHeaderTitle } from "@/components/NameTitle";
import { EraList } from "@/components/EraList";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadFailed } from "@/components/LoadFailed";
import { readState } from "@/components/readState";
import { profileRows } from "@/components/profileRows";
import { GridSkeleton, ProfileSkeleton } from "@/components/Skeleton";
import { GridSortToggle, type ProfileView } from "@/components/GridSortToggle";
import { MovieView } from "@/components/movie/MovieView";
import { MoviePlayer } from "@/components/movie/MoviePlayer";
import { Timeline } from "@/components/Timeline";
import { colors, spacing, type } from "@/theme";
import { fetchProfileById, fetchProfileByUsername, follow, followState, unfollow, usernameNow } from "@/api/profiles";
import { fetchUserPosts } from "@/api/posts";
import { fetchTaggedPosts } from "@/api/tags";
import { openConversation } from "@/api/messages";
import { blockMember, fetchBlockedIds, unblockMember } from "@/api/blocks";
import { seedAuthor, seedPost } from "@/utils/profileSeed";
import { opensGallery } from "@/utils/profileViews";
import { profileTie } from "@/utils/profileTie";
import { clipTiming } from "@/utils/videoTiming";
import { NO_REEL, composeReel, posterName } from "@/utils/movie";
import { useSession } from "@/providers/SessionProvider";
import { usePlaceWarmup } from "@/hooks/usePlaceWarmup";
import { useEraEdits } from "@/hooks/useEraEdits";
import { useTabSwipeEnabled } from "@/utils/tabSwipe";
import { useNameTitleStyle } from "@/utils/nameFace";
import { askedPage, askedPageReads } from "@/utils/usernameChange";
import { renameRecent } from "@/utils/searchHistory";
import type { PostRow } from "@/types/db";

// A row that breaks this screen breaks only this screen, with the way back on its
// page as well as in its header: a screen opened from a link has no back button
// (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

export default function UserProfile() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session, profile: me, refreshProfile } = useSession();
  // id: the member a recent search kept with this name (app/(tabs)/search.tsx), if one did.
  const { username, id: keptId } = useLocalSearchParams<{ username: string; id?: string }>();
  const myId = session?.user?.id ?? "";
  const [view, setView] = useState<ProfileView>("posted");
  const sort = view === "taken" ? "taken" : "posted";
  // Editorial (Preview): the title, the member's username, in the names' face, drawn by the app so its letters have
  // room (nameHeaderTitle).
  const titleStyle = useNameTitleStyle();

  const profileQ = useQuery({
    queryKey: ["profile", username],
    queryFn: () => fetchProfileByUsername(username ?? ""),
    enabled: Boolean(username),
  });

  // A name its member has left (0056). A recent search kept the member's
  // id with their name: whenever the name is not theirs now (someone
  // else's, or nobody's), the member it was kept for, under their name
  // now. And a name nobody has, while it is held for the member who left
  // it, still opens their page, under the name they have now
  // (username_now; for an admin, any name ever left). What the page draws
  // is decided in one place (askedPage, src/utils/usernameChange.ts),
  // tested there: the member, another name to ask for, a read that
  // failed, the skeleton, or "Member not found" once every read has
  // answered.
  const next = askedPageReads(profileQ, keptId);
  const movedQ = useQuery({
    queryKey: ["username-now", username],
    queryFn: () => usernameNow(username ?? ""),
    enabled: Boolean(username) && next.now,
  });
  const keptQ = useQuery({
    queryKey: ["profile-by-id", keptId],
    queryFn: () => fetchProfileById(keptId ?? ""),
    enabled: next.kept,
  });
  const page = askedPage(username ?? "", { found: profileQ, now: movedQ, kept: keptQ }, keptId);
  const moved = page.draw === "go" ? page.to : null;
  useEffect(() => {
    if (moved) router.setParams({ username: moved });
  }, [moved, router]);
  const profile = page.draw === "member" ? profileQ.data : undefined;
  // The member a recent search kept, found under a name they have changed to: Recent says it from now on.
  useEffect(() => {
    if (keptId && profile && profile.id === keptId) renameRecent(keptId, profile.username);
  }, [keptId, profile]);

  const followQ = useQuery({
    queryKey: ["follow-state", myId, profile?.id],
    queryFn: () => followState(myId, profile!.id),
    enabled: Boolean(profile?.id) && profile?.id !== myId,
  });

  const status = followQ.data ?? null;
  // Whether you follow them is known only once it has been read
  // (src/components/readState.ts): until then the button offers no follow,
  // which a member who already follows them would send a second time.
  const followRead = readState(followQ);
  const isMe = profile?.id === myId;

  // Have I blocked this member? Their photographs are hidden by the
  // database either way; this decides what the page says about it.
  const blockedQ = useQuery({
    queryKey: ["blocked-ids", myId],
    queryFn: () => fetchBlockedIds(myId),
    enabled: Boolean(myId),
  });
  const blocked = Boolean(profile && blockedQ.data?.has(profile.id));

  // A private member's photographs are theirs until they let you in.
  const locked = (Boolean(profile?.is_private) && !isMe && status !== "accepted") || blocked;
  // Whether they have let you in could not be read: said, with a way to try
  // again, rather than "Ask to follow" to a member who already follows them.
  const standingUnread = Boolean(profile?.is_private) && !isMe && !blocked && followRead === "failed";

  const postsQ = useQuery({
    queryKey: ["user-posts", profile?.id],
    queryFn: () => fetchUserPosts(profile!.id),
    enabled: Boolean(profile?.id) && !locked,
  });
  const taggedQ = useQuery({
    queryKey: ["tagged-posts", profile?.id],
    queryFn: () => fetchTaggedPosts(profile!.id),
    enabled: Boolean(profile?.id) && !locked,
  });
  const rows: GridPost[] = useMemo(() => profileRows(postsQ.data, taggedQ.data, sort), [postsQ.data, taggedQ.data, sort]);
  // The towns are looked up as the photographs arrive, so "Places" opens placed.
  usePlaceWarmup(postsQ.data ?? []);
  // Their eras as they arranged them: read here, changed only on their own page.
  const eraEdits = useEraEdits(profile?.id, !locked);
  // Their movie: their own photographs as their Eras arrange them, cut only while Movie is the view, and
  // nothing while the page is locked.
  const reel = useMemo(
    () => (view === "movie" && !locked ? composeReel(postsQ.data ?? [], eraEdits.data?.edits) : NO_REEL),
    [view, locked, postsQ.data, eraEdits.data],
  );
  const [playing, setPlaying] = useState<{ from: string | null } | null>(null);
  // A magnified timeline is dragged with one finger; while it is, the
  // stack's back swipe waits, as the tab pager does on your own profile.
  const swipeFree = useTabSwipeEnabled();

  const toggleFollow = useMutation({
    mutationFn: async (next: boolean) => {
      if (next) await follow(myId, profile!.id);
      else await unfollow(myId, profile!.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["follow-state", myId, profile?.id] });
      queryClient.invalidateQueries({ queryKey: ["profile", username] });
      queryClient.invalidateQueries({ queryKey: ["following", myId] });
      queryClient.invalidateQueries({ queryKey: ["follows"] });
      queryClient.invalidateQueries({ queryKey: ["feed"] });
      queryClient.invalidateQueries({ queryKey: ["explore"] });
      // Your own following count lives on your profile row.
      refreshProfile().catch(() => undefined);
    },
    onError: (err) => showAlert("That didn’t work", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });

  const message = async () => {
    if (!profile) return;
    try {
      const conversationId = await openConversation(myId, profile.id);
      router.push(`/messages/${conversationId}`);
    } catch (err) {
      showAlert("Couldn’t open the conversation", errorMessage(err, "Try again in a moment."));
    }
  };

  const afterBlockChange = () => {
    queryClient.invalidateQueries({ queryKey: ["blocked-ids", myId] });
    queryClient.invalidateQueries({ queryKey: ["blocked", myId] });
    queryClient.invalidateQueries({ queryKey: ["follow-state", myId, profile?.id] });
    queryClient.invalidateQueries({ queryKey: ["profile", username] });
    queryClient.invalidateQueries({ queryKey: ["user-posts", profile?.id] });
    queryClient.invalidateQueries({ queryKey: ["feed"] });
    queryClient.invalidateQueries({ queryKey: ["explore"] });
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
    queryClient.invalidateQueries({ queryKey: ["activity"] });
    // A block takes the follows in both directions away and recounts them
    // (0040). Your own Followers and Following counts live on the profile
    // the session holds, which none of the invalidations above reaches. An
    // unblock brings no follow back, and the profile is read all the same.
    refreshProfile().catch(() => undefined);
  };
  const toggleBlock = useMutation({
    mutationFn: async () => {
      if (!profile) return;
      if (blocked) await unblockMember(profile.id);
      else await blockMember(profile.id);
    },
    onSuccess: afterBlockChange,
    onError: (err) => showAlert("That didn’t work", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });

  if (!profile) {
    const retry = page.draw === "failed" ? { found: profileQ, now: movedQ, kept: keptQ }[page.read] : null;
    return (
      <Screen padded={false}>
        <Stack.Screen options={{ title: username ?? "", headerTitle: nameHeaderTitle(titleStyle), headerTitleStyle: titleStyle }} />
        {retry ? (
          <LoadFailed what="this member" onRetry={() => retry.refetch()} />
        ) : page.draw === "not found" ? (
          <EmptyState title="Member not found" />
        ) : (
          <>
            <ProfileSkeleton />
            <GridSkeleton />
          </>
        )}
      </Screen>
    );
  }

  // Report and block live behind the "…" beside the buttons — and on a
  // long press of the follow button, as before.
  const memberMenu = () => {
    showAlert(profile.username, undefined, [
      {
        text: "Report member",
        style: "destructive",
        onPress: () =>
          router.push({ pathname: "/report", params: { targetType: "profile", profileId: profile.id } }),
      },
      blocked
        ? { text: "Unblock", onPress: () => toggleBlock.mutate() }
        : {
            text: "Block member",
            style: "destructive",
            onPress: () =>
              showAlert(
                `Block ${profile.username}?`,
                "They won't see your photographs or profile, and you won't see theirs. Neither of you is told. You can unblock from Settings.",
                [
                  { text: "Block", style: "destructive", onPress: () => toggleBlock.mutate() },
                  { text: "Cancel", style: "cancel" },
                ],
              ),
          },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  const followLabel =
    status === "accepted" ? "Following" : status === "pending" ? "Requested" : "Follow";

  const header = (
    <>
      <ProfileHeader
        profile={profile}
        // Who invited whom, between you and them alone: both are already in hand, so nothing more is read.
        tie={profileTie(me, profile)}
        // A private member's lists are theirs too, until they let you in.
        onPressStat={
          locked
            ? undefined
            : (kind) =>
                router.push({
                  pathname: "/follows",
                  params: { userId: profile.id, kind, username: profile.username },
                })
        }
        action={
          isMe ? undefined : blocked ? (
            <View style={styles.actions}>
              <View style={styles.followButton}>
                <Button title="Unblock" variant="secondary" small loading={toggleBlock.isPending} onPress={() => toggleBlock.mutate()} />
              </View>
              <Pressable style={styles.messageButton} onPress={memberMenu} accessibilityLabel="More">
                <Feather name="more-horizontal" size={16} color={colors.ink} />
              </Pressable>
            </View>
          ) : (
            <View style={styles.actions}>
              <View style={styles.followButton}>
                <Button
                  // A follow that could not be read is read again, never taken for "Follow".
                  title={followRead === "failed" ? "Try again" : followLabel}
                  variant={status || followRead === "failed" ? "secondary" : "primary"}
                  small
                  loading={toggleFollow.isPending || (followRead !== "empty" && followQ.isFetching)}
                  onPress={() => (followRead === "empty" ? toggleFollow.mutate(status === null) : void followQ.refetch())}
                  onLongPress={memberMenu}
                />
              </View>
              <Pressable style={styles.messageButton} onPress={message} accessibilityLabel="Message">
                <Feather name="send" size={16} color={colors.ink} />
              </Pressable>
              <Pressable style={styles.messageButton} onPress={memberMenu} accessibilityLabel="More">
                <Feather name="more-horizontal" size={16} color={colors.ink} />
              </Pressable>
            </View>
          )
        }
      />
      {blocked ? (
        <View style={styles.locked}>
          <Feather name="slash" size={18} color={colors.inkFaint} />
          <Text style={styles.lockedTitle}>
            {/* Editorial (Preview): the username in the names' face, at the line's size; under Original the line as it was. */}
            <NamedWords words={(name) => `You blocked ${name}`} name={profile.username} size={16} />
          </Text>
          <Text style={styles.lockedBody}>Neither of you sees the other’s photographs. Unblock to change that.</Text>
        </View>
      ) : standingUnread ? (
        <LoadFailed what="their photographs" onRetry={() => followQ.refetch()} />
      ) : locked ? (
        <View style={styles.locked}>
          <Feather name="lock" size={18} color={colors.inkFaint} />
          <Text style={styles.lockedTitle}>This account is private</Text>
          <Text style={styles.lockedBody}>
            <NamedWords
              words={
                status === "pending"
                  ? (name) => `${name} has your request. You'll see their photographs once they accept.`
                  : (name) => `Ask to follow ${name} to see their photographs.`
              }
              name={profile.username}
              size={13}
            />
          </Text>
        </View>
      ) : (postsQ.data ?? []).length > 1 || view !== "posted" ? (
        // Kept while another view is chosen, so it can always be left:
        // down to one photograph, Eras has no era to show and hides it.
        <GridSortToggle value={view} onChange={setView} />
      ) : null}
    </>
  );

  // A tagged photograph belongs to its author's gallery, not this one.
  // Either way the next screen is handed what this one already holds, so
  // it draws, and its clip starts loading, without a round trip first.
  const openPost = (p: GridPost) => {
    if (!opensGallery(view, p)) {
      seedPost(queryClient, p, profile, postsQ.dataUpdatedAt);
      clipTiming?.asked(p, "post");
      router.push(`/post/${p.id}`);
      return;
    }
    seedAuthor(queryClient, profile, profileQ.dataUpdatedAt);
    clipTiming?.asked(p, "gallery");
    router.push({ pathname: "/gallery", params: { authorId: p.author_id, postId: p.id, sort } });
  };
  // A print in an era opens their gallery held to that era, in taken order.
  const openEra = (p: PostRow, era: string) => {
    seedAuthor(queryClient, profile, profileQ.dataUpdatedAt);
    clipTiming?.asked(p, "gallery");
    router.push({ pathname: "/gallery", params: { authorId: p.author_id, postId: p.id, sort: "taken", era } });
  };
  const shown = locked ? [] : rows;
  // Their photographs and the ones they were tagged in: empty only once both have answered.
  const gridRead = readState(postsQ, taggedQ);
  // Their eras are their photographs as they arranged them: drawn once both have been read.
  const eraRead = readState(postsQ, eraEdits);

  return (
    <Screen padded={false}>
      <Stack.Screen options={{ title: profile.username, gestureEnabled: swipeFree, headerTitle: nameHeaderTitle(titleStyle), headerTitleStyle: titleStyle }} />
      {view === "map" && !locked ? (
        <PostMap posts={shown} onOpenPost={openPost} header={header} />
      ) : view === "places" && !locked ? (
        <PlaceGroups posts={shown} onOpenPost={openPost} header={header} refreshing={postsQ.isRefetching} onRefresh={() => postsQ.refetch()} />
      ) : view === "timeline" && !locked ? (
        <Timeline posts={shown} onOpenPost={openPost} header={header} refreshing={postsQ.isRefetching} onRefresh={() => postsQ.refetch()} />
      ) : view === "eras" && !locked && eraRead === "failed" ? (
        // Their photographs or their arrangement could not be read: said, with
        // the header kept to leave the view by, not eras drawn without their
        // arrangement nor a skeleton for good.
        <PhotoGrid
          posts={[]}
          onOpenPost={openPost}
          header={header}
          empty={
            <LoadFailed
              what="their eras"
              onRetry={() => {
                postsQ.refetch();
                eraEdits.refetch();
              }}
            />
          }
        />
      ) : view === "eras" && !locked ? (
        // Their own photographs only, never the ones they were tagged in,
        // named and arranged as they left them, and never editable here.
        // After a block the old rows stay in the cache, so `!locked` is
        // what keeps them off the page, as it is for every view here.
        <EraList
          posts={postsQ.data ?? []}
          edits={eraEdits.data?.edits}
          onOpenPost={openEra}
          header={header}
          member={profile.username}
          loading={eraRead === "waiting"}
          refreshing={postsQ.isRefetching}
          onRefresh={() => {
            postsQ.refetch();
            eraEdits.refetch();
          }}
        />
      ) : view === "movie" && !locked && eraRead === "failed" ? (
        <PhotoGrid
          posts={[]}
          onOpenPost={openPost}
          header={header}
          empty={
            <LoadFailed
              what="their movie"
              onRetry={() => {
                postsQ.refetch();
                eraEdits.refetch();
              }}
            />
          }
        />
      ) : view === "movie" && !locked ? (
        // Their own photographs only, never the ones they were tagged in, as
        // their Eras arrange them; nothing at all once the page is locked.
        <MovieView
          reel={reel}
          name={posterName(profile)}
          member={profile.username}
          header={header}
          loading={eraRead === "waiting"}
          onPlay={(from) => setPlaying({ from })}
          refreshing={postsQ.isRefetching}
          onRefresh={() => {
            postsQ.refetch();
            eraEdits.refetch();
          }}
        />
      ) : (
        <PhotoGrid
          posts={shown}
          onOpenPost={openPost}
          refreshing={postsQ.isRefetching}
          onRefresh={() => postsQ.refetch()}
          header={header}
          // A read that failed says so: it is not "No photographs yet" (src/components/readState.ts).
          empty={
            locked ? null : gridRead === "failed" ? (
              <LoadFailed
                what="their photographs"
                onRetry={() => {
                  postsQ.refetch();
                  taggedQ.refetch();
                }}
              />
            ) : gridRead === "empty" ? (
              <EmptyState title="No photographs yet" />
            ) : (
              <GridSkeleton />
            )
          }
        />
      )}
      <MoviePlayer
        reel={reel}
        visible={playing != null && view === "movie" && !locked && reel.items.length > 0}
        from={playing?.from ?? null}
        name={posterName(profile)}
        own={isMe}
        onClose={() => setPlaying(null)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  followButton: { flex: 1 },
  messageButton: {
    width: 40,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 3,
  },
  locked: {
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
  },
  lockedTitle: { fontFamily: type.serif, fontSize: 16, color: colors.ink },
  lockedBody: { ...type.caption, textAlign: "center", lineHeight: 19 },
});
