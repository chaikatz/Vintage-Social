import React, { useCallback, useContext, useRef } from "react";
import { FlatList, Pressable, StyleSheet, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@expo/vector-icons/Feather";
import { colors, spacing, type } from "@/theme";
import type { Reel, ReelChapter } from "@/utils/movie";
import { yearBannerWords, type YearInFilm } from "@/utils/yearInFilm";
import { EmptyState } from "../EmptyState";
import { GridSkeleton } from "../Skeleton";
import { ChapterStrip } from "./ChapterStrip";
import { Poster } from "./Poster";
import { AgainTabContext, useTopOnAgain } from "@/navigation/tabAgain";
import { pageFoot } from "@/navigation/pageFoot";
import type { PostRow } from "@/types/db";

/** The year's line, and the slop above and below it that makes its tap target 44 points. */
const YEAR_LINE = 36;
const YEAR_SLOP = { top: 4, bottom: 4 } as const;

interface Props {
  /** The film the profile cut from the rows it shows. */
  reel: Reel<PostRow>;
  /** The film's name: VoiceOver hears it on the poster, which shows one word, "Documentary". */
  name: string;
  /** Your own page: the poster's button, the empty page and Year in Film say so. */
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
  /**
   * A story (the film, or Year in Film) is up over the page. The list, the
   * profile's header in it and all, is hidden from VoiceOver and TalkBack
   * while it is, so a swipe past the story's × never lands on the page
   * under it. Only the list: the story is not in it to be hidden with it
   * (a Modal's content is presented in a native view of its own, never as
   * a native child of this list).
   */
  covered?: boolean;
}

/**
 * Movie, as a profile reads it: the documentary's poster, on your own page
 * in December and January one plain line into your year, and then the
 * chapters, oldest first, as they play: each its name and a quiet count
 * over a row of its photographs. Cut from the rows the profile already
 * holds, as the page draws: nothing is kept, and nothing is asked of the
 * server.
 *
 * The chapters are a list that draws only those near the screen, and
 * each row only the frames near it, so a film of hundreds of photographs
 * opens as quickly as one of ten.
 */
export function MovieView({ reel, name, own = false, member, header, loading, year, onOpenYear, onPlay, refreshing, onRefresh, covered = false }: Props) {
  const insets = useSafeAreaInsets();
  // On the Profile tab the tab bar under the page already clears the home indicator; on a member's page the list does.
  const onTab = useContext(AgainTabContext) != null;
  // The same for every row, so a row is not drawn again when the profile is.
  const play = useRef(onPlay);
  play.current = onPlay;
  const playFrom = useCallback((id: string) => play.current(id), []);

  const shown = !loading && reel.items.length > 0;
  const banner = own && shown && year && year.cards.length > 0 ? yearBannerWords(year.year, year.cards.length) : null;

  // Profile tapped again while Movie is showing: back to the top of the page, the profile over the poster
  // (src/navigation/tabAgain.ts). The rows of photographs keep where each was slid to: they run sideways, not down.
  const list = useRef<FlatList<ReelChapter<PostRow>>>(null);
  useTopOnAgain(list);

  return (
    <FlatList
      ref={list}
      data={shown ? reel.chapters : []}
      keyExtractor={(c: ReelChapter<PostRow>) => c.key}
      renderItem={({ item }) => <ChapterStrip chapter={item} onPlay={playFrom} />}
      initialNumToRender={4}
      windowSize={5}
      onRefresh={onRefresh}
      refreshing={refreshing}
      style={styles.list}
      contentContainerStyle={{ paddingBottom: pageFoot(insets.bottom, onTab, spacing.xl, spacing.xxl) }}
      accessibilityElementsHidden={covered}
      importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
      ListHeaderComponent={
        <>
          {header}
          {shown ? (
            <>
              <Poster reel={reel} name={name} own={own} member={member} onPlay={() => onPlay(null)} />
              {banner ? (
                <Pressable
                  onPress={onOpenYear}
                  // A finger's height to press, the line itself no taller than its words need.
                  hitSlop={YEAR_SLOP}
                  style={({ pressed }) => [styles.year, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={banner.title}
                  accessibilityHint={banner.hint}
                >
                  <Text style={styles.yearText} maxFontSizeMultiplier={1.8}>
                    {banner.title}
                  </Text>
                  <Feather name="chevron-right" size={16} color={colors.inkSoft} />
                </Pressable>
              ) : null}
            </>
          ) : null}
        </>
      }
      ListEmptyComponent={
        loading ? (
          <GridSkeleton />
        ) : own ? (
          <EmptyState title="No documentary yet" body="Your documentary is cut from the photographs you post. The ones you’re tagged in stay in the grid." />
        ) : (
          <EmptyState title="No documentary yet" body={(who) => `${who} hasn’t posted a photograph yet.`} name={member} />
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  list: { backgroundColor: colors.paper },
  // One plain line, in the poster's words' type: no card round it, no border, no capitals. It stands 36 points tall,
  // and its hit slop makes the tap target a finger's 44, so the first chapter follows close under it.
  year: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    marginHorizontal: 14,
    paddingHorizontal: 2,
    minHeight: YEAR_LINE,
  },
  pressed: { opacity: 0.6 },
  yearText: { ...type.body, color: colors.ink },
});
