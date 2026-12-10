import React, { memo, useEffect, useState } from "react";
import { FlatList, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { colors, spacing, type } from "@/theme";
import { gestureHold } from "@/utils/tabSwipe";
import { chapterHeading, chapterMeta, chapterSpoken, isNewScene, stripLabel, type ReelChapter } from "@/utils/movie";
import { PhotoTile } from "../PhotoGrid";
import type { PostRow } from "@/types/db";

/** A frame on the strip, and the gap between two. */
export const FRAME = 64;
const FRAME_GAP = 3;
/** The sprocket holes along the strip's edges: a mark this wide and tall, every this far. */
const HOLE_W = 6;
const HOLE_H = 4;
const HOLE_EVERY = 12;

/**
 * A chapter of the film as a strip of film: its name and span, and its
 * photographs in a row of small frames between two rows of sprocket holes,
 * oldest first. The 480 px grid copies, never the photographs themselves.
 * A frame posted this week is edged in amber. A tap plays the film from
 * that frame. Dragged sideways, it holds the tab pager still, as a pinch
 * on a photograph does.
 */
export const ChapterStrip = memo(function ChapterStrip({
  chapter,
  now,
  onPlay,
}: {
  chapter: ReelChapter<PostRow>;
  now: Date;
  onPlay: (postId: string) => void;
}) {
  const [hold] = useState(gestureHold);
  useEffect(() => () => hold.release(), [hold]);
  return (
    <View style={styles.chapter}>
      <Text style={styles.heading} accessibilityRole="header" accessibilityLabel={chapterSpoken(chapter)} maxFontSizeMultiplier={1.5}>
        {chapterHeading(chapter)}
      </Text>
      <Text style={styles.meta} maxFontSizeMultiplier={2} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {chapterMeta(chapter)}
      </Text>
      <View style={styles.film}>
        <Sprockets />
        <FlatList
          data={chapter.posts}
          horizontal
          keyExtractor={(p) => p.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.frames}
          // Each frame is the same width with its gap, so the list never measures one to know where the next lies.
          getItemLayout={(_, i) => ({ length: FRAME + FRAME_GAP, offset: spacing.lg + (FRAME + FRAME_GAP) * i, index: i })}
          initialNumToRender={6}
          windowSize={3}
          onScrollBeginDrag={hold.take}
          onScrollEndDrag={hold.release}
          onMomentumScrollEnd={hold.release}
          renderItem={({ item }) => <Frame post={item} fresh={isNewScene(item, now)} label={stripLabel(item, now)} onPlay={onPlay} />}
        />
        <Sprockets />
      </View>
    </View>
  );
});

const Frame = memo(function Frame({ post, fresh, label, onPlay }: { post: PostRow; fresh: boolean; label: string; onPlay: (id: string) => void }) {
  return (
    <View style={styles.cell}>
      <View style={styles.frame}>
      <PhotoTile
        post={post}
        size={FRAME}
        onPress={() => onPlay(post.id)}
        accessibilityLabel={label}
        accessibilityHint="Plays the movie from here."
      />
      {fresh ? <View pointerEvents="none" style={styles.fresh} /> : null}
      </View>
    </View>
  );
});

/** A row of sprocket holes across the screen, standing still while the frames move past. */
const Sprockets = memo(function Sprockets() {
  const { width } = useWindowDimensions();
  const holes = Math.ceil(width / HOLE_EVERY);
  return (
    <View style={styles.sprockets} pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: holes }, (_, i) => (
        <View key={i} style={styles.hole} />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  chapter: { paddingTop: spacing.lg, paddingBottom: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, marginTop: spacing.md },
  heading: { fontFamily: type.serif, fontSize: 19, lineHeight: 25, color: colors.ink, paddingHorizontal: spacing.lg },
  meta: {
    marginTop: 4,
    paddingHorizontal: spacing.lg,
    fontFamily: type.mono,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.3,
    textTransform: "uppercase",
    color: colors.inkSoft,
  },
  film: { marginTop: spacing.md },
  frames: { paddingLeft: spacing.lg, paddingRight: spacing.lg - FRAME_GAP, paddingVertical: 6 },
  cell: { width: FRAME + FRAME_GAP, height: FRAME },
  frame: { width: FRAME, height: FRAME },
  fresh: { ...StyleSheet.absoluteFillObject, borderWidth: 2, borderColor: colors.stamp },
  sprockets: { flexDirection: "row", gap: HOLE_EVERY - HOLE_W, paddingLeft: 3, height: HOLE_H, overflow: "hidden" },
  hole: { width: HOLE_W, height: HOLE_H, backgroundColor: colors.ink },
});
