import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { colors, radii, spacing, type } from "@/theme";
import { posterMeta, posterSpoken, type Reel } from "@/utils/movie";
import { PhotoTile } from "../PhotoGrid";
import type { PostRow } from "@/types/db";

/** The poster's margin from the sides of the screen, and the least it stands tall. */
const MARGIN = 14;
const MIN_TALL = 290;

/**
 * The film's poster at the top of Movie: the newest photograph (the feed's
 * copy over its grid copy; a film's poster frame), the member's name, "A
 * life in photographs", the years and the counts, and a play mark. The
 * whole poster is the one button that plays the film. A flat shade under
 * the words, not a gradient: the app has none. It grows with its words at
 * the larger text sizes.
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
  const [tall, setTall] = useState(MIN_TALL);
  const label = own ? "Play your movie" : `Play ${member ?? name}’s movie`;
  const said = posterSpoken(reel);
  return (
    <Pressable
      onPress={onPlay}
      onLayout={(e) => setTall(Math.max(MIN_TALL, Math.round(e.nativeEvent.layout.height)))}
      style={({ pressed }) => [styles.poster, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      // Said as words: "2019 to 2026, 5 chapters", not the dots and the dash the line is set in.
      accessibilityHint={[`${name}. A life in photographs.`, said ? `${said}.` : ""].filter(Boolean).join(" ")}
    >
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {reel.newest ? <PhotoTile post={reel.newest} size={width - MARGIN * 2} height={tall} full onPress={() => undefined} /> : null}
      </View>
      <View style={styles.play} pointerEvents="none">
        <Feather name="play" size={22} color={colors.camera} style={styles.playGlyph} />
      </View>
      <View style={styles.words} pointerEvents="none">
        <Text style={styles.name} maxFontSizeMultiplier={1.4} numberOfLines={2}>
          {name}
        </Text>
        <Text style={styles.sub} maxFontSizeMultiplier={1.6}>
          A life in photographs
        </Text>
        <Text style={styles.meta} maxFontSizeMultiplier={1.8}>
          {posterMeta(reel)}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  poster: {
    marginHorizontal: MARGIN,
    marginTop: MARGIN,
    minHeight: MIN_TALL,
    borderRadius: radii.sm,
    overflow: "hidden",
    backgroundColor: colors.camera,
    justifyContent: "flex-end",
  },
  pressed: { opacity: 0.85 },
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
  words: {
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    paddingHorizontal: 18,
    paddingTop: spacing.md,
    paddingBottom: 18,
  },
  name: { fontFamily: type.serif, fontSize: 30, lineHeight: 34, color: colors.onPhoto },
  sub: { fontFamily: type.serif, fontStyle: "italic", fontSize: 15, lineHeight: 21, color: colors.onPhoto, marginTop: 2 },
  meta: {
    fontFamily: type.mono,
    fontSize: 12,
    lineHeight: 17,
    letterSpacing: 1.4,
    textTransform: "uppercase",
    color: colors.gold,
    marginTop: spacing.sm,
  },
});
