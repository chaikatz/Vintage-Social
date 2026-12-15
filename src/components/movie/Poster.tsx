import React from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { colors, radii, spacing, type } from "@/theme";
import { posterSpoken, type Reel } from "@/utils/movie";
import { PhotoTile } from "../PhotoGrid";
import type { PostRow } from "@/types/db";

/** The poster's margin from the sides of the screen, and how tall its photograph stands. */
const MARGIN = 14;
const TALL = 290;
/** The play mark: a small disc, set in from the photograph's corner. */
const PLAY = 34;
const PLAY_INSET = spacing.md;
/** The word on the photograph: its line, and how far in from the photograph's left edge it starts. */
const WORD_LINE = 26;
const WORD_INSET = spacing.lg;

/**
 * The documentary's poster at the top of Movie: the newest photograph
 * (the feed's copy over its grid copy; a film's poster frame), with one
 * word, "Documentary", written on it in white at its foot on the left, and
 * a small play mark in the corner across from it. The whole poster is the
 * one button that plays the film.
 *
 * The word is the app's plain type (the platform's own face, as the
 * profile's name and buttons are set), white, inside the photograph with
 * room round it, its middle level with the play mark's. A soft shadow
 * under its letters keeps it legible on a light picture; nothing else is
 * laid over the photograph: no shade, no grey bar, no gradient, and not
 * the grid's small marks either (PhotoTile's marks={false}: a film's
 * would be a second play mark beside this one). Nothing is set under the
 * photograph: the years, the counts and how fresh the film is are left to
 * VoiceOver and to the film itself. The member's name is the page's own
 * header just above, the film's title card, and what VoiceOver hears
 * after the button's name.
 *
 * The button's name starts with the one word it shows ("Documentary. Play
 * your documentary"): the words a button shows are in its name, as WCAG
 * 2.5.3 (Label in Name) asks. The hint says the rest without the word
 * again: the name, the years and the counts.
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
  const label = own ? "Documentary. Play your documentary" : `Documentary. Play ${member ?? name}’s documentary`;
  const said = posterSpoken(reel);
  return (
    <Pressable
      onPress={onPlay}
      style={({ pressed }) => [styles.poster, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      // Said as words: "2019 to 2026, 5 chapters, 15 scenes", not shown.
      accessibilityHint={[`${name}.`, said ? `${said}.` : ""].filter(Boolean).join(" ")}
    >
      <View style={styles.photo} pointerEvents="none">
        {reel.newest ? <PhotoTile post={reel.newest} size={width - MARGIN * 2} height={TALL} full marks={false} onPress={() => undefined} /> : null}
        <Text style={styles.word} maxFontSizeMultiplier={1.3} numberOfLines={1}>
          Documentary
        </Text>
        <View style={styles.play}>
          <Feather name="play" size={14} color={colors.camera} style={styles.playGlyph} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  poster: { marginHorizontal: MARGIN, marginTop: MARGIN },
  pressed: { opacity: 0.85 },
  // The photograph, edge to edge in its frame; the paper's own well shows while it comes in.
  photo: { height: TALL, borderRadius: radii.sm, overflow: "hidden", backgroundColor: colors.paperSunken },
  // The app's plain type in white, on the photograph at its foot on the left, level with the play mark across from it,
  // and clear of it. A soft shadow under the letters, and nothing behind them.
  word: {
    ...type.body,
    position: "absolute",
    left: WORD_INSET,
    right: PLAY_INSET + PLAY + spacing.md,
    bottom: PLAY_INSET + (PLAY - WORD_LINE) / 2,
    fontSize: 20,
    lineHeight: WORD_LINE,
    fontWeight: "600",
    color: colors.onPhotoWord,
    textShadowColor: colors.onPhotoWordShadow,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 10,
  },
  play: {
    position: "absolute",
    right: PLAY_INSET,
    bottom: PLAY_INSET,
    width: PLAY,
    height: PLAY,
    borderRadius: PLAY / 2,
    backgroundColor: colors.onPhoto,
    opacity: 0.85,
    alignItems: "center",
    justifyContent: "center",
  },
  // The triangle's weight sits left of its box: nudged so it looks centred in the disc.
  playGlyph: { marginLeft: 2 },
});
