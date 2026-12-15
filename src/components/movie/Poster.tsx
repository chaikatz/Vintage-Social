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

/**
 * The documentary's poster at the top of Movie: the newest photograph
 * (the feed's copy over its grid copy; a film's poster frame), clean, with
 * a small play mark in its corner; and beneath it one word, "Documentary",
 * in the app's plain type, the face of the profile's name and buttons. The
 * whole poster is the one button that plays the film.
 *
 * Nothing is laid over the photograph but the play mark: no shade, no
 * badge, no words, and not the grid's small marks either (PhotoTile's
 * marks={false}: a film's would be a second play mark beside this one).
 * Nothing is set under the word either: the years, the counts and how
 * fresh the film is are left to VoiceOver and to the film itself. The
 * member's name is the page's own header just above, the film's title
 * card, and what VoiceOver hears after the button's name. At the larger
 * text sizes the word grows beneath the photograph, which keeps its
 * height.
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
      // Said as words: "2019 to 2026, 5 chapters, 15 photographs", not shown.
      accessibilityHint={[`${name}.`, said ? `${said}.` : ""].filter(Boolean).join(" ")}
    >
      <View style={styles.photo} pointerEvents="none">
        {reel.newest ? <PhotoTile post={reel.newest} size={width - MARGIN * 2} height={TALL} full marks={false} onPress={() => undefined} /> : null}
        <View style={styles.play}>
          <Feather name="play" size={14} color={colors.camera} style={styles.playGlyph} />
        </View>
      </View>
      <Text style={styles.title} maxFontSizeMultiplier={1.6}>
        Documentary
      </Text>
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
  // The app's plain type (the platform's own face, as the profile's name and bio are set): no italic, no tracking.
  title: { ...type.body, fontSize: 18, lineHeight: 24, fontWeight: "500", color: colors.ink, paddingTop: spacing.sm, paddingHorizontal: 2 },
});
