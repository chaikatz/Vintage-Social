import React, { useCallback, useMemo, useRef } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radii, spacing, type } from "@/theme";
import { updatedLine, type Reel, type ReelChapter } from "@/utils/movie";
import { yearBannerWords, type YearInFilm } from "@/utils/yearInFilm";
import { EmptyState } from "../EmptyState";
import { GridSkeleton } from "../Skeleton";
import { ChapterStrip } from "./ChapterStrip";
import { Poster } from "./Poster";
import { useTopOnAgain } from "@/navigation/tabAgain";
import type { PostRow } from "@/types/db";

interface Props {
  /** The film the profile cut from the rows it shows. */
  reel: Reel<PostRow>;
  /** The film's name: VoiceOver hears it on the poster, which shows one word, "Rewind". */
  name: string;
  /** Your own page: the end card, the empty page and Year in Film say so. */
  own?: boolean;
  /** Whose page it is, on a member's: their username, for the empty page's sentence and the play button. */
  member?: string;
  /** The profile's header, above the poster. */
  header: React.ReactElement;
  /** The photographs or the arrangement are still being read. */
  loading: boolean;
  /** Your Year in Film, in December and January, or null. */
  year?: YearInFilm<PostRow> | null;
  onOpenYear?: () => void;
  /** Play the film, from a photograph or (null) from the start. */
  onPlay: (from: string | null) => void;
  refreshing: boolean;
  onRefresh: () => void;
}

/**
 * Movie, as a profile reads it: the poster, how fresh the film is, on your
 * own page in December and January a way into your year, and then the
 * chapters as strips of film, oldest first, as they play. Cut from the
 * rows the profile already holds, as the page draws: nothing is kept, and
 * nothing is asked of the server.
 *
 * The chapters are a list that draws only those near the screen, and
 * each strip only the frames near it, so a film of hundreds of
 * photographs opens as quickly as one of ten.
 */
export function MovieView({ reel, name, own = false, member, header, loading, year, onOpenYear, onPlay, refreshing, onRefresh }: Props) {
  const insets = useSafeAreaInsets();
  // What "new" means is read once a cut, so the amber edges hold still while the page is open.
  const now = useMemo(() => new Date(), [reel]);
  // The same for every strip, so a strip is not drawn again when the profile is.
  const play = useRef(onPlay);
  play.current = onPlay;
  const playFrom = useCallback((id: string) => play.current(id), []);

  const shown = !loading && reel.items.length > 0;
  const fresh = shown && reel.newest ? updatedLine(reel.newest.created_at, now) : null;
  const banner = own && shown && year && year.cards.length > 0 ? yearBannerWords(year.year, year.cards.length) : null;

  // Profile tapped again while Movie is showing: back to the top of the page, the profile over the poster
  // (src/navigation/tabAgain.ts). The strips of film keep where each was slid to: they run sideways, not down.
  const list = useRef<FlatList<ReelChapter<PostRow>>>(null);
  useTopOnAgain(list);

  return (
    <FlatList
      ref={list}
      data={shown ? reel.chapters : []}
      keyExtractor={(c: ReelChapter<PostRow>) => c.key}
      renderItem={({ item }) => <ChapterStrip chapter={item} now={now} onPlay={playFrom} />}
      initialNumToRender={4}
      windowSize={5}
      onRefresh={onRefresh}
      refreshing={refreshing}
      style={styles.list}
      contentContainerStyle={{ paddingBottom: Math.max(spacing.xxl, insets.bottom + spacing.xl) }}
      ListHeaderComponent={
        <View>
          {header}
          {shown ? (
            <>
              <Poster reel={reel} name={name} own={own} member={member} onPlay={() => onPlay(null)} />
              {fresh ? (
                <Text style={styles.updated} accessibilityLabel={fresh.spoken} maxFontSizeMultiplier={2}>
                  {fresh.text}
                </Text>
              ) : null}
              {banner ? (
                <Pressable
                  onPress={onOpenYear}
                  style={({ pressed }) => [styles.banner, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={banner.title}
                  accessibilityHint={banner.hint}
                >
                  <Text style={styles.bannerTitle} maxFontSizeMultiplier={1.6}>
                    {banner.title}
                  </Text>
                  <Text style={styles.bannerAction} maxFontSizeMultiplier={1.8}>
                    {banner.action}
                  </Text>
                </Pressable>
              ) : null}
            </>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        loading ? (
          <GridSkeleton />
        ) : own ? (
          <EmptyState title="No movie yet" body="Your movie is cut from the photographs you post. The ones you’re tagged in stay in the grid." />
        ) : (
          <EmptyState title="No movie yet" body={(who) => `${who} hasn’t posted a photograph yet.`} name={member} />
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  list: { backgroundColor: colors.paper },
  updated: {
    paddingHorizontal: 18,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
    fontFamily: type.mono,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.3,
    textTransform: "uppercase",
    color: colors.inkSoft,
  },
  banner: {
    marginHorizontal: 14,
    marginTop: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.paperRaised,
    borderRadius: radii.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  pressed: { opacity: 0.6 },
  bannerTitle: { flex: 1, fontFamily: type.serif, fontSize: 17, lineHeight: 23, color: colors.ink },
  bannerAction: {
    fontFamily: type.mono,
    fontSize: 11,
    letterSpacing: 1.3,
    textTransform: "uppercase",
    color: colors.accent,
  },
});
