import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Feather from "@expo/vector-icons/Feather";
import { Screen } from "@/components/Screen";
import { ProfileHeader } from "@/components/ProfileHeader";
import { PhotoGrid, type GridPost } from "@/components/PhotoGrid";
import { Timeline } from "@/components/Timeline";
import { PostMap } from "@/components/PostMap";
import { PlaceGroups } from "@/components/PlaceGroups";
import { EraList } from "@/components/EraList";
import { OnThisDayLine } from "@/components/OnThisDayLine";
import { KeyLine } from "@/components/keys/KeyLine";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { FirstThree, useFirstThree } from "@/components/FirstThree";
import { LoadFailed } from "@/components/LoadFailed";
import { readState } from "@/components/readState";
import { profileRows } from "@/components/profileRows";
import { GridSkeleton, ProfileSkeleton } from "@/components/Skeleton";
import { GridSortToggle, type ProfileView } from "@/components/GridSortToggle";
import { MovieView } from "@/components/movie/MovieView";
import { MoviePlayer } from "@/components/movie/MoviePlayer";
import { YearInFilm } from "@/components/movie/YearInFilm";
import { colors, spacing } from "@/theme";
import { fetchUserPosts } from "@/api/posts";
import { fetchTaggedPosts } from "@/api/tags";
import { fetchMyKey } from "@/api/keys";
import { seedAuthor, seedPost } from "@/utils/profileSeed";
import { opensGallery } from "@/utils/profileViews";
import { onThisDay } from "@/utils/memories";
import { clipTiming } from "@/utils/videoTiming";
import { NO_REEL, composeReel, posterName } from "@/utils/movie";
import { yearInFilm, yearInFilmYear } from "@/utils/yearInFilm";
import { YEAR_SHARE_ACTION } from "@/utils/yearShare";
import { canShareYear } from "@/utils/exportPost";
import { useSession } from "@/providers/SessionProvider";
import { usePlaceWarmup } from "@/hooks/usePlaceWarmup";
import { useEraEditor, useEraEdits } from "@/hooks/useEraEdits";
import { AgainTabContext } from "@/navigation/tabAgain";
import type { PostRow } from "@/types/db";

// A row that breaks this screen breaks only this screen (src/navigation/Recover.tsx).
export { RecoverPage as ErrorBoundary } from "@/navigation/Recover";

/** If Year in Film never says its fade has finished, Share your year opens after this long all the same. */
const YEAR_SHARE_FALLBACK_MS = 700;

/**
 * Your own page: the grid, the same photographs by the day they were
 * taken, hung on a timeline, gathered into eras, pinned on the world, or
 * filed by the places they were taken — and among them the
 * photographs other members tagged you in and you chose to show (all but
 * the eras, which are yours alone).
 */
export default function OwnProfile() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session, profile, isAdmin, refreshProfile } = useSession();
  const userId = session?.user?.id ?? "";
  const [view, setView] = useState<ProfileView>("posted");
  // The two grids share a sort; the timeline and map read by date and place.
  const sort = view === "taken" ? "taken" : "posted";

  const posts = useQuery({
    queryKey: ["user-posts", userId],
    queryFn: () => fetchUserPosts(userId),
    enabled: Boolean(userId),
  });
  const tagged = useQuery({
    queryKey: ["tagged-posts", userId],
    queryFn: () => fetchTaggedPosts(userId),
    enabled: Boolean(userId),
  });
  const rows: GridPost[] = useMemo(() => profileRows(posts.data, tagged.data, sort), [posts.data, tagged.data, sort]);
  // The towns are looked up as the photographs arrive, so "Places" opens placed.
  usePlaceWarmup(posts.data ?? []);
  // Your eras as you arranged them, and, once that has been read, the means to arrange them.
  const eraEdits = useEraEdits(userId);
  const eraEditor = useEraEditor(userId, posts.data);
  // The grid is your photographs and the ones you were tagged in: empty only once both have answered.
  const gridRead = readState(posts, tagged);
  // Your eras are your photographs as you arranged them: drawn once both have been read.
  const eraRead = readState(posts, eraEdits);
  // Your own posts from this date in earlier years, from the posts already here: On this day's way in.
  const today = new Date().toDateString();
  const memories = useMemo(() => onThisDay(posts.data ?? [], new Date(today)), [posts.data, today]);
  // Your movie: your own photographs, as your Eras arrange them, cut afresh whenever they change while
  // Movie is the view (and not at all otherwise). Nothing is kept.
  const reel = useMemo(
    () => (view === "movie" ? composeReel(posts.data ?? [], eraEdits.data?.edits) : NO_REEL),
    [view, posts.data, eraEdits.data],
  );
  // Year in Film, in December and January, from the same photographs.
  const year = useMemo(() => {
    const y = yearInFilmYear(new Date(today));
    return y == null || view !== "movie" ? null : yearInFilm(posts.data ?? [], eraEdits.data?.edits, y);
  }, [view, posts.data, eraEdits.data, today]);
  const [playing, setPlaying] = useState<{ from: string | null } | null>(null);
  const [yearOpen, setYearOpen] = useState(false);
  // Share your year, from the last card: the cards close first, and the share opens once their fade has
  // finished (onDismiss), or after a moment if that is never said. Only here, on your own profile.
  const shareYearNext = useRef<ReturnType<typeof setTimeout> | null>(null);
  const goShareYear = () => {
    if (shareYearNext.current == null) return;
    clearTimeout(shareYearNext.current);
    shareYearNext.current = null;
    router.push("/year-share");
  };
  const openYearShare = () => {
    if (shareYearNext.current != null) return;
    shareYearNext.current = setTimeout(goShareYear, YEAR_SHARE_FALLBACK_MS);
    setYearOpen(false);
  };
  useEffect(
    () => () => {
      if (shareYearNext.current != null) clearTimeout(shareYearNext.current);
    },
    [],
  );
  // A new member's first three, in place of "No photographs yet" while it is due.
  const firstThree = useFirstThree(userId, profile);
  // Your key, once one has been handed to you (0057): one quiet line under your header. Null before 0057,
  // and for a member who holds none: no line at all.
  const myKey = useQuery({ queryKey: ["my-key", userId], queryFn: fetchMyKey, enabled: Boolean(userId), staleTime: 5 * 60_000 });

  if (!profile) {
    return (
      <Screen padded={false}>
        <ProfileSkeleton />
        <GridSkeleton />
      </Screen>
    );
  }

  const header = (
    <View>
      <View style={{ flexDirection: "row", justifyContent: "flex-end", paddingHorizontal: spacing.lg, paddingTop: spacing.sm }}>
        {isAdmin ? (
          <Pressable
            hitSlop={8}
            onPress={() => router.push("/admin")}
            accessibilityLabel="Admin"
            style={{ marginRight: spacing.lg }}
          >
            <Feather name="shield" size={20} color={colors.inkSoft} />
          </Pressable>
        ) : null}
        <Pressable hitSlop={8} onPress={() => router.push("/settings")} accessibilityLabel="Settings">
          <Feather name="settings" size={20} color={colors.inkSoft} />
        </Pressable>
      </View>
      <ProfileHeader
        profile={profile}
        onPressStat={(kind) =>
          router.push({ pathname: "/follows", params: { userId, kind, username: profile.username } })
        }
        action={
          <View style={{ flexDirection: "row", gap: spacing.sm }}>
            <Button
              title="Edit profile"
              variant="secondary"
              small
              onPress={() => router.push("/settings")}
              style={{ flex: 1 }}
            />
            <Button
              title="Invitations"
              variant="secondary"
              small
              onPress={() => router.push("/invites")}
              style={{ flex: 1 }}
            />
          </View>
        }
      />
      {myKey.data ? <KeyLine keyNo={myKey.data.key_no} onPress={() => router.push("/key")} /> : null}
      {memories.length > 0 ? <OnThisDayLine memory={memories[0]} count={memories.length} onPress={() => router.push("/memories")} /> : null}
      {rows.length > 0 ? <GridSortToggle value={view} onChange={setView} /> : null}
    </View>
  );

  // A tagged photograph belongs to its author's gallery; yours open in yours.
  // Either way the next screen is handed what this one already holds, so
  // it draws, and its clip starts loading, without a round trip first.
  const openPost = (p: GridPost) => {
    if (!opensGallery(view, p)) {
      seedPost(queryClient, p, profile, posts.dataUpdatedAt);
      clipTiming?.asked(p, "post");
      router.push(`/post/${p.id}`);
      return;
    }
    seedAuthor(queryClient, profile, 0);
    clipTiming?.asked(p, "gallery");
    router.push({ pathname: "/gallery", params: { authorId: p.author_id, postId: p.id, sort } });
  };
  // A print in an era opens your gallery held to that era, in taken order.
  const openEra = (p: PostRow, era: string) => {
    seedAuthor(queryClient, profile, 0);
    clipTiming?.asked(p, "gallery");
    router.push({ pathname: "/gallery", params: { authorId: p.author_id, postId: p.id, sort: "taken", era } });
  };

  return (
    // Says this is the Profile tab, so whichever view is showing (the grid, the timeline, the eras, the
    // places, the map's sheet, the movie) goes back to its top when Profile is tapped again, as Home's
    // feed does (src/navigation/tabAgain.ts). A member's page draws the same views, and says no such thing.
    <AgainTabContext.Provider value="profile">
      <Screen padded={false}>
        {view === "map" ? (
          <PostMap posts={rows} onOpenPost={openPost} header={header} />
        ) : view === "places" ? (
          <PlaceGroups posts={rows} onOpenPost={openPost} header={header} refreshing={posts.isRefetching} onRefresh={() => posts.refetch()} />
        ) : view === "timeline" ? (
          <Timeline posts={rows} onOpenPost={openPost} header={header} refreshing={posts.isRefetching} onRefresh={() => posts.refetch()} />
        ) : view === "eras" && eraRead === "failed" ? (
          // Your photographs or your arrangement could not be read: said, with the
          // header kept to leave the view by, not eras drawn without your
          // arrangement nor a skeleton for good.
          <PhotoGrid
            posts={[]}
            onOpenPost={openPost}
            header={header}
            empty={
              <LoadFailed
                what="your eras"
                onRetry={() => {
                  posts.refetch();
                  eraEdits.refetch();
                }}
              />
            }
          />
        ) : view === "eras" ? (
          // Your own photographs only, as On this day gathers them: not the ones you were tagged in.
          // Arranged as you left them, and yours to arrange: this page alone passes an editor.
          <EraList
            posts={posts.data ?? []}
            edits={eraEdits.data?.edits}
            editor={eraEditor}
            onOpenPost={openEra}
            header={header}
            loading={eraRead === "waiting"}
            refreshing={posts.isRefetching}
            onRefresh={() => {
              posts.refetch();
              eraEdits.refetch();
            }}
          />
        ) : view === "movie" && eraRead === "failed" ? (
          <PhotoGrid
            posts={[]}
            onOpenPost={openPost}
            header={header}
            empty={
              <LoadFailed
                what="your movie"
                onRetry={() => {
                  posts.refetch();
                  eraEdits.refetch();
                }}
              />
            }
          />
        ) : view === "movie" ? (
          // Your own photographs only, as Eras gathers them: never the ones you were tagged in.
          <MovieView
            reel={reel}
            name={posterName(profile)}
            own
            header={header}
            loading={eraRead === "waiting"}
            year={year}
            onOpenYear={() => setYearOpen(true)}
            onPlay={(from) => setPlaying({ from })}
            refreshing={posts.isRefetching}
            onRefresh={() => {
              posts.refetch();
              eraEdits.refetch();
            }}
          />
        ) : gridRead === "empty" && firstThree ? (
          // Nothing posted yet, and the card is due: it stands where "No photographs yet" would.
          <PhotoGrid
            posts={rows}
            onOpenPost={openPost}
            refreshing={posts.isRefetching}
            onRefresh={() => {
              posts.refetch();
              tagged.refetch();
              refreshProfile().catch(() => undefined);
            }}
            empty={<FirstThree userId={userId} done={firstThree.done} />}
            header={header}
          />
        ) : (
          <PhotoGrid
            posts={rows}
            onOpenPost={openPost}
            refreshing={posts.isRefetching}
            onRefresh={() => {
              posts.refetch();
              tagged.refetch();
              refreshProfile().catch(() => undefined);
            }}
            // A read that failed says so: it is not "No photographs yet" (src/components/readState.ts).
            empty={
              gridRead === "failed" ? (
                <LoadFailed
                  what="your photographs"
                  onRetry={() => {
                    posts.refetch();
                    tagged.refetch();
                  }}
                />
              ) : gridRead === "empty" ? (
                <EmptyState title="No photographs yet" body="Your grid starts with your first post." />
              ) : (
                <GridSkeleton />
              )
            }
            header={header}
          />
        )}
        <MoviePlayer
          reel={reel}
          visible={playing != null && view === "movie" && reel.items.length > 0}
          from={playing?.from ?? null}
          name={posterName(profile)}
          own
          onClose={() => setPlaying(null)}
        />
        <YearInFilm
          data={year}
          visible={yearOpen && year != null}
          onClose={() => setYearOpen(false)}
          // Drawn on the iPhone app alone, never in the demo, and only while there is a year.
          action={year != null && canShareYear() ? { ...YEAR_SHARE_ACTION, onPress: openYearShare } : undefined}
          onDismiss={goShareYear}
        />
      </Screen>
    </AgainTabContext.Provider>
  );
}
