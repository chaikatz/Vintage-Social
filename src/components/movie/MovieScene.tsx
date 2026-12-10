import React from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { colors, spacing, type } from "@/theme";
import { mediaUrl } from "@/api/media";
import { getFilter } from "@/filters";
import { cssFilterFor } from "@/filters/cssFilter";
import { needsDisplayFilter } from "@/utils/displayFilter";
import { useImageRetry } from "@/media/imageRetry";
import { useReducedMotion } from "@/utils/useReducedMotion";
import { panFor, sceneDateline } from "@/utils/movie";
import { DateStamp } from "../DateStamp";
import { FilterOverlay } from "../FilterOverlay";
import { aspectRatio } from "../PostMedia";
import { SceneFilm } from "./SceneFilm";
import type { PostRow } from "@/types/db";

/** The frame's inset from the sides of the screen. */
const INSET = spacing.lg;
/** The frame is never taller than this share of the stage, so the words above and below it always have room. */
const MAX_FRAME = 0.62;

/** The frame a photograph is shown in on a stage of `stage`: its own clamped proportions, inset, never too tall. */
export function sceneFrame(ratio: number, stage: { width: number; height: number }): { width: number; height: number } {
  let width = Math.max(0, stage.width - INSET * 2);
  let height = width / ratio;
  const most = stage.height * MAX_FRAME;
  if (height > most) {
    height = most;
    width = height * ratio;
  }
  return { width: Math.round(width), height: Math.round(height) };
}

/**
 * One photograph, as a scene: where and when it was taken above it, its
 * caption below, and the picture moving slowly in its frame (a Ken Burns
 * move, drawn from the film's clock on the native driver, so it stops when
 * the film does). The feed's copy of the photograph (never the original,
 * which is never uploaded), with the grid's small copy standing in until
 * it is in. Kept on disk only: the film shows one scene at a time, and a
 * long one would otherwise pile hundreds of decoded photographs into the
 * image library's memory, which has no limit of its own.
 *
 * The amber stamp is the post's own choice, as everywhere in the app. A
 * film plays silent in the frame, and does not move (SceneFilm). Under
 * Reduce Motion nothing moves at all.
 */
export function MovieScene({
  post,
  progress,
  running,
  stage,
}: {
  post: PostRow;
  progress: Animated.Value;
  running: boolean;
  stage: { width: number; height: number };
}) {
  const still = useReducedMotion();
  const isFilm = post.media_type === "video";
  const frame = sceneFrame(aspectRatio(post.width, post.height), stage);
  const dateline = sceneDateline(post);
  const caption = post.caption?.trim();
  const filter = getFilter(post.filter_id);
  const live = needsDisplayFilter(post) ? cssFilterFor(filter) : null;

  const url = isFilm ? null : mediaUrl("media", post.media_path);
  const thumb = mediaUrl("thumbnails", post.thumb_path);
  const retry = useImageRetry(url);

  const pan = panFor(post.id);
  const move =
    still || isFilm
      ? null
      : {
          transform: [
            { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [pan.fromX * frame.width, pan.toX * frame.width] }) },
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [pan.fromY * frame.height, pan.toY * frame.height] }) },
            { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [pan.fromScale, pan.toScale] }) },
          ],
        };

  return (
    <View style={styles.scene}>
      <View style={{ width: frame.width }}>
      <Text style={styles.dateline} maxFontSizeMultiplier={2} numberOfLines={2}>
        {dateline ?? " "}
      </Text>
      <View style={[styles.frame, { width: frame.width, height: frame.height }]}>
        {isFilm ? (
          <SceneFilm post={post} running={running} cssFilter={live?.filter ?? null} />
        ) : (
          <Animated.View style={[StyleSheet.absoluteFill, move]}>
            {url ? (
              <Image
                source={url}
                placeholder={thumb && thumb !== url ? thumb : undefined}
                placeholderContentFit="cover"
                style={[StyleSheet.absoluteFill, live ? ({ filter: live.filter } as object) : null]}
                contentFit="cover"
                transition={0}
                priority="high"
                cachePolicy="disk"
                key={retry.attempt}
                onError={retry.onError}
              />
            ) : null}
          </Animated.View>
        )}
        {live ? <FilterOverlay filter={filter} /> : null}
        {post.show_date_stamp ? <DateStamp iso={post.taken_at ?? post.created_at} /> : null}
      </View>
      {caption ? (
        <Text style={styles.caption} numberOfLines={4} maxFontSizeMultiplier={1.6}>
          {caption}
        </Text>
      ) : (
        <Text style={styles.caption}> </Text>
      )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: INSET },
  dateline: {
    fontFamily: type.mono,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.6,
    textTransform: "uppercase",
    color: colors.gold,
    marginBottom: spacing.md,
  },
  frame: { overflow: "hidden", backgroundColor: "#000000" },
  caption: {
    fontFamily: type.serif,
    fontStyle: "italic",
    fontSize: 19,
    lineHeight: 26,
    color: colors.onCamera,
    marginTop: spacing.lg,
  },
});
