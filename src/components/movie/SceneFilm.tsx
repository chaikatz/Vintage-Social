import React, { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { useEvent } from "expo";
import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import { mediaUrl, mediaUrlString } from "@/api/media";
import { useImageRetry } from "@/media/imageRetry";
import type { PostRow } from "@/types/db";

/**
 * A film's scene in Movie: the clip, silent, looping, under the film's
 * own clock. Its poster frame is drawn first, underneath, so a clip that
 * has not loaded yet shows its first frame instead of black; and the scene
 * ends when the clock says so, never waiting on the clip, so a slow or
 * failed one cannot stall the film.
 *
 * Silent always: Movie has no sound, a film's own included. Only the
 * current scene is mounted, so one decoder is in use at a time, as the
 * timeline's inspector does. Played while the film runs, paused while it
 * is paused or held; asked again the moment it is ready (a play asked for
 * before the file has loaded can be lost), and a failed load is given one
 * more try, as the feed's clips are.
 */
export function SceneFilm({
  post,
  running,
  cssFilter,
}: {
  post: Pick<PostRow, "media_path" | "thumb_path">;
  running: boolean;
  cssFilter: string | null;
}) {
  const url = mediaUrlString("media", post.media_path);
  const player = useVideoPlayer(url, (p) => {
    p.loop = true;
    p.muted = true;
    p.audioMixingMode = "mixWithOthers";
    p.staysActiveInBackground = false;
  });

  const runningRef = useRef(running);
  runningRef.current = running;
  useEffect(() => {
    if (running) player.play();
    else player.pause();
  }, [player, running]);

  const { status } = useEvent(player, "statusChange", { status: player.status, error: undefined });
  const retried = useRef(false);
  useEffect(() => {
    if (status === "readyToPlay" && runningRef.current && !player.playing) player.play();
    if (status === "error" && !retried.current && url) {
      retried.current = true;
      player
        .replaceAsync(url)
        .then(() => {
          if (runningRef.current) player.play();
        })
        .catch(() => undefined);
    }
  }, [status, player, url]);

  const poster = mediaUrl("thumbnails", post.thumb_path);
  const posterRetry = useImageRetry(poster);
  const filter = cssFilter ? ({ filter: cssFilter } as object) : null;

  return (
    <View style={StyleSheet.absoluteFill}>
      {poster ? (
        <Image
          source={poster}
          style={[StyleSheet.absoluteFill, filter]}
          contentFit="cover"
          transition={0}
          cachePolicy="disk"
          key={posterRetry.attempt}
          onError={posterRetry.onError}
        />
      ) : null}
      <VideoView player={player} style={[StyleSheet.absoluteFill, filter]} contentFit="cover" nativeControls={false} />
    </View>
  );
}
