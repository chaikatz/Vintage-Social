import React, { memo, useEffect, useState } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";
import { colors, spacing, type } from "@/theme";
import { gestureHold } from "@/utils/tabSwipe";
import { chapterHeading, chapterMeta, chapterSpoken, stripLabel, type ReelChapter } from "@/utils/movie";
import { PhotoTile } from "../PhotoGrid";
import type { PostRow } from "@/types/db";

/** A frame in the row, and the gap between two. */
export const FRAME = 64;
const FRAME_GAP = 4;

/**
 * A chapter of the documentary: its name (or, for the photographs no era
 * holds, their year) and a quiet count beside it, in the app's plain
 * type, over its photographs in one clean row of small frames, oldest
 * first. No rules, no sprocket holes, no labels in capitals, nothing round
 * a frame. The 480 px grid copies, never the photographs themselves. A tap
 * plays the film from that frame. Dragged sideways, the row holds the tab
 * pager still, as a pinch on a photograph does.
 */
export const ChapterStrip = memo(function ChapterStrip({
  chapter,
  onPlay,
}: {
  chapter: ReelChapter<PostRow>;
  onPlay: (postId: string) => void;
}) {
  const [hold] = useState(gestureHold);
  useEffect(() => () => hold.release(), [hold]);
  return (
    <View style={styles.chapter}>
      <View style={styles.head}>
        <Text style={styles.heading} accessibilityRole="header" accessibilityLabel={chapterSpoken(chapter)} maxFontSizeMultiplier={1.5}>
          {chapterHeading(chapter)}
        </Text>
        <Text style={styles.count} maxFontSizeMultiplier={1.8} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {chapterMeta(chapter)}
        </Text>
      </View>
      <FlatList
        data={chapter.posts}
        horizontal
        keyExtractor={(p) => p.id}
        showsHorizontalScrollIndicator={false}
        style={styles.frames}
        contentContainerStyle={styles.framesInner}
        // Each frame is the same width with its gap, so the list never measures one to know where the next lies.
        getItemLayout={(_, i) => ({ length: FRAME + FRAME_GAP, offset: spacing.lg + (FRAME + FRAME_GAP) * i, index: i })}
        initialNumToRender={6}
        windowSize={3}
        onScrollBeginDrag={hold.take}
        onScrollEndDrag={hold.release}
        onMomentumScrollEnd={hold.release}
        renderItem={({ item }) => <Frame post={item} label={stripLabel(item)} onPlay={onPlay} />}
      />
    </View>
  );
});

const Frame = memo(function Frame({ post, label, onPlay }: { post: PostRow; label: string; onPlay: (id: string) => void }) {
  return (
    <View style={styles.cell}>
      <PhotoTile post={post} size={FRAME} onPress={() => onPlay(post.id)} accessibilityLabel={label} accessibilityHint="Plays the documentary from here." />
    </View>
  );
});

const styles = StyleSheet.create({
  chapter: { paddingTop: spacing.md },
  // The name and the count on one line, the count after the name; a long name wraps, and the count keeps its place.
  head: { flexDirection: "row", alignItems: "baseline", gap: spacing.sm, paddingHorizontal: spacing.lg },
  heading: { ...type.body, flexShrink: 1, fontSize: 16, lineHeight: 22, fontWeight: "500", color: colors.ink },
  count: { ...type.caption, flexShrink: 0, color: colors.inkSoft },
  frames: { marginTop: spacing.sm },
  framesInner: { paddingLeft: spacing.lg, paddingRight: spacing.lg - FRAME_GAP },
  cell: { width: FRAME + FRAME_GAP, height: FRAME },
});
