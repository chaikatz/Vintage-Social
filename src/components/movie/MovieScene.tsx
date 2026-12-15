import React from "react";
import { Animated, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { colors, spacing, type } from "@/theme";
import { mediaUrl } from "@/api/media";
import { getFilter } from "@/filters";
import { cssFilterFor } from "@/filters/cssFilter";
import { needsDisplayFilter } from "@/utils/displayFilter";
import { useImageRetry } from "@/media/imageRetry";
import { useReducedMotion } from "@/utils/useReducedMotion";
import { SCENE_WORDS, panFor, sceneDateline, sceneFrame, sceneWordsRoom } from "@/utils/movie";
import { DateStamp } from "../DateStamp";
import { FilterOverlay } from "../FilterOverlay";
import { aspectRatio } from "../PostMedia";
import { SceneFilm } from "./SceneFilm";
import type { PostRow } from "@/types/db";

/** The frame's inset from the sides of the screen. */
const INSET = spacing.lg;
const { dateline: DATELINE, caption: CAPTION } = SCENE_WORDS;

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
 * The words are set as the editorial page sets a print: the place and the
 * date in the tracked typewriter capitals, the caption in the serif's
 * italic. The photograph is as it was posted, its own filter where that is
 * not baked in and its own amber stamp where it has one, as everywhere in
 * the app: no grain, haze or shade is laid over it. A film plays silent in
 * the frame, and does not move (SceneFilm). Under Reduce Motion nothing
 * moves at all.
 *
 * The frame is sized from the room the words can take at the reader's
 * text size (sceneFrame, sceneWordsRoom), so at the largest sizes the
 * photograph gets smaller and the words stay on the stage, clear of the
 * bars and the close control.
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
  const { fontScale } = useWindowDimensions();
  const isFilm = post.media_type === "video";
  const dateline = sceneDateline(post);
  const caption = post.caption?.trim();
  const words = sceneWordsRoom(fontScale, { dateline: Boolean(dateline), caption: Boolean(caption) });
  const frame = sceneFrame(aspectRatio(post.width, post.height), stage, INSET, words);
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
      <Text style={styles.dateline} maxFontSizeMultiplier={DATELINE.most} numberOfLines={DATELINE.lines}>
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
        <Text style={styles.caption} numberOfLines={CAPTION.lines} maxFontSizeMultiplier={CAPTION.most}>
          {caption}
        </Text>
      ) : (
        <Text style={styles.caption} maxFontSizeMultiplier={CAPTION.most}>
          {" "}
        </Text>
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
    lineHeight: DATELINE.line,
    letterSpacing: 1.6,
    textTransform: "uppercase",
    color: colors.gold,
    marginBottom: DATELINE.gap,
  },
  // The room's own dark behind the picture while it comes in: a theme token, nothing of its own.
  frame: { overflow: "hidden", backgroundColor: colors.camera },
  caption: {
    fontFamily: type.serif,
    fontStyle: "italic",
    fontSize: 19,
    lineHeight: CAPTION.line,
    color: colors.onCamera,
    marginTop: CAPTION.gap,
  },
});
