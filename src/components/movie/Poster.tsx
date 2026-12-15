import React from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { colors, radii, spacing, type } from "@/theme";
import { posterMeta, posterSpoken, type Reel } from "@/utils/movie";
import { PhotoTile } from "../PhotoGrid";
import type { PostRow } from "@/types/db";

/** The poster's margin from the sides of the screen, and how tall its photograph stands. */
const MARGIN = 14;
const TALL = 290;
/** The words beneath it start where the chapters' names below them do, spacing.lg from the screen's edge. */
const WORDS_INSET = spacing.lg - MARGIN;

/**
 * The film's poster at the top of Movie: the newest photograph (the feed's
 * copy over its grid copy; a film's poster frame), clean, with the play
 * mark in its corner; and beneath it, on the page's own paper, one word,
 * "Rewind", with one quiet line under it in small type, the years and the
 * counts, and nothing more under it. The whole poster is the one button
 * that plays the film.
 *
 * Nothing is laid over the photograph but the play mark: no shade, no
 * band of words across its foot, and not the grid's small marks either
 * (a film's would be a second play mark beside this one). The words sit
 * under it, as a print's caption does, small and quiet in the app's own
 * type (the serif's italic for the word, the tracked typewriter capitals
 * the chapters below use for the line under it), so they need nothing
 * behind them to be read, on paper or on black. The member's name is not set again here: it is the
 * page's own header just above, the film's title card, and what VoiceOver
 * hears after the button's name. At the larger text sizes the words grow
 * beneath the photograph, which keeps its height.
 *
 * The button's name starts with the one word it shows ("Rewind. Play your
 * movie"): the words a button shows are in its name, as WCAG 2.5.3 (Label
 * in Name) asks. The hint says the rest without the word again: the name,
 * the years and the counts.
 */
export function Poster({
  reel,
  name,
  own,
  member,
  onPlay,
}: {
  reel: Reel<PostRow>;
  name: string;
  own: boolean;
  member?: string;
  onPlay: () => void;
}) {
  const { width } = useWindowDimensions();
  const label = own ? "Rewind. Play your movie" : `Rewind. Play ${member ?? name}’s movie`;
  const meta = posterMeta(reel);
  const said = posterSpoken(reel);
  return (
    <Pressable
      onPress={onPlay}
      style={({ pressed }) => [styles.poster, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      // Said as words: "2019 to 2026, 5 chapters", not the dots and the dash the line is set in.
      accessibilityHint={[`${name}.`, said ? `${said}.` : ""].filter(Boolean).join(" ")}
    >
      <View style={styles.photo} pointerEvents="none">
        {reel.newest ? <PhotoTile post={reel.newest} size={width - MARGIN * 2} height={TALL} full marks={false} onPress={() => undefined} /> : null}
        <View style={styles.play}>
          <Feather name="play" size={22} color={colors.camera} style={styles.playGlyph} />
        </View>
      </View>
      <View style={styles.words} pointerEvents="none">
        <Text style={styles.title} maxFontSizeMultiplier={1.6}>
          Rewind
        </Text>
        {meta ? (
          <Text style={styles.meta} maxFontSizeMultiplier={1.8}>
            {meta}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  poster: { marginHorizontal: MARGIN, marginTop: MARGIN },
  pressed: { opacity: 0.85 },
  // The photograph alone, edge to edge in its frame; the paper's own well shows while it comes in.
  photo: { height: TALL, borderRadius: radii.sm, overflow: "hidden", backgroundColor: colors.paperSunken },
  play: {
    position: "absolute",
    top: 18,
    right: 18,
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.onPhoto,
    opacity: 0.92,
    alignItems: "center",
    justifyContent: "center",
  },
  // The triangle's weight sits left of its box: nudged so it looks centred in the disc.
  playGlyph: { marginLeft: 3 },
  words: { paddingHorizontal: WORDS_INSET, paddingTop: spacing.md },
  title: { fontFamily: type.serif, fontStyle: "italic", fontSize: 19, lineHeight: 25, color: colors.ink },
  meta: {
    marginTop: 2,
    fontFamily: type.mono,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.3,
    textTransform: "uppercase",
    color: colors.inkSoft,
  },
});
