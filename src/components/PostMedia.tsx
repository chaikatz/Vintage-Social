import React from "react";
import { Animated, Easing, PanResponder, Platform, Pressable, StyleSheet, View, type GestureResponderEvent } from "react-native";
import { useEvent } from "expo";
import { File } from "expo-file-system";
import { gestureHold } from "@/utils/tabSwipe";
import { feedGestureHold } from "@/utils/feedHold";
import { Image } from "expo-image";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import Feather from "@expo/vector-icons/Feather";
import { useVideoPlayer, VideoView } from "expo-video";
import { colors, radii, spacing } from "@/theme";
import { mediaUrl, mediaUrlString } from "@/api/media";
import { getFilter } from "@/filters";
import { cssFilterFor } from "@/filters/cssFilter";
import { needsDisplayFilter } from "@/utils/displayFilter";
import { useVideoMuted, toggleVideoMuted } from "@/utils/videoSound";
import { clipTiming, type ClipSurface } from "@/utils/videoTiming";
import { useImageRetry } from "@/media/imageRetry";
import { DateStamp } from "./DateStamp";
import { FilterOverlay } from "./FilterOverlay";
import type { PostRow } from "@/types/db";

interface Props {
  post: Pick<
    PostRow,
    | "media_type"
    | "media_path"
    | "thumb_path"
    | "width"
    | "height"
    | "filter_id"
    | "filter_baked"
    | "show_date_stamp"
    | "taken_at"
    | "created_at"
  >;
  onDoubleTap?: () => void;
  /**
   * Whether this card is the one on screen. Only the active card's video
   * plays; everything else is paused. Defaults to true for the surfaces
   * that show a single photograph.
   */
  active?: boolean;
  /** Draw without the hairline rules above and below — for the full-bleed detail page. */
  bare?: boolean;
  /** Load this one first; it is the photograph the screen is for. */
  priority?: "high" | "normal";
  /**
   * Where expo-image may keep what it draws. A post still on its way up is
   * a local file (from the Darkroom, a developed copy), and must not be
   * written into the image cache on disk: it is held in memory only.
   */
  cachePolicy?: "memory" | "memory-disk";
  /**
   * What identifies the picture across renders. expo-image empties the
   * view when this changes, and a clip keeps the file it started on only
   * while it stays the same. Defaults to the media path; a feed card
   * passes the post's id, because a post of the member's own first
   * arrives with the outbox's file on this phone and the next refetch
   * swaps it for the storage address. Keyed on the path, that swap
   * dropped the photograph to its thumbnail until the full frame had been
   * downloaded again, and started the clip over from the network.
   */
  recyclingKey?: string;
  /**
   * Whether a clip may have its player yet. A list that draws many cards
   * at once makes players only for the card on screen and its neighbours
   * (the gallery, see src/utils/videoWindow.ts); every other clip is its
   * poster in the same frame, so nothing moves when the player arrives.
   * Defaults to true: Home, the single post and the pending card always
   * have one. A photograph ignores it.
   */
  warm?: boolean;
  /**
   * Draw the frame only, at the photograph's own shape, and not the
   * picture in it yet: nothing is downloaded. The frame is exactly the
   * height it is with the picture, so a list measured with it stays
   * right. A clip without its player (not `warm`) draws no poster either;
   * a clip with its player is as it always is. The gallery asks for it
   * on the cards it draws only on its way down to the photograph tapped.
   * Defaults to false.
   */
  frameOnly?: boolean;
  /**
   * With `frameOnly`: the grid's small copy stands in the frame instead of
   * nothing, a clip's poster in a clip's. Small, and usually on the phone
   * already; the photograph comes in over it once the card draws it. The
   * gallery asks for it once it shows, for the cards near the reader
   * (src/media/cardWindow.ts, standInWindow). Defaults to false.
   */
  standIn?: boolean;
  /** Where the card is, for the development build's start-up timings only (src/utils/videoTiming.ts). */
  surface?: ClipSurface;
}

// Clamp between 4:5 portrait and 1.91:1 landscape, like classic photo feeds.
const MIN_RATIO = 4 / 5;
const MAX_RATIO = 1.91;

/** Two taps closer together than this are one double-tap. */
const DOUBLE_TAP_MS = 280;

export function aspectRatio(width: number | null, height: number | null): number {
  if (!width || !height) return 1;
  return Math.min(Math.max(width / height, MIN_RATIO), MAX_RATIO);
}

/**
 * The photograph itself — full-bleed within the card, optional amber date
 * stamp, and the heart that blooms when you double-tap it.
 *
 * The stamp is part of the print: on a photograph it is drawn on the
 * picture, inside the view the pinch grows and moves, with the film over
 * it, so a pinch takes all three closer together as if the date had been
 * printed on the photograph. The heart is a reaction to the picture, not
 * part of it, and stays where it is.
 *
 * On video a single tap is the sound: the same gesture as every other feed,
 * and a target the size of the picture rather than a 28-point button. The
 * tap is held for a beat so a double-tap only likes and never flickers
 * the sound on and off on its way to the heart.
 */
export function PostMedia({
  post,
  onDoubleTap,
  active = true,
  bare = false,
  priority = "normal",
  cachePolicy = "memory-disk",
  recyclingKey,
  warm = true,
  frameOnly = false,
  standIn = false,
  surface,
}: Props) {
  const lastTap = React.useRef(0);
  const singleTap = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const heart = React.useRef(new Animated.Value(0)).current;
  const isVideo = post.media_type === "video";

  const bloom = React.useCallback(() => {
    heart.setValue(0);
    Animated.sequence([
      Animated.timing(heart, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.back(2)),
        useNativeDriver: true,
      }),
      Animated.delay(420),
      Animated.timing(heart, {
        toValue: 0,
        duration: 260,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start();
  }, [heart]);

  React.useEffect(
    () => () => {
      if (singleTap.current) clearTimeout(singleTap.current);
    },
    [],
  );

  const handlePress = React.useCallback(() => {
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0; // a third tap shouldn't fire it again
      if (singleTap.current) {
        clearTimeout(singleTap.current);
        singleTap.current = null;
      }
      // The heart says a like was made, so it blooms only where a double
      // tap likes something: never on a post still on its way up.
      if (onDoubleTap) {
        bloom();
        onDoubleTap();
      }
      return;
    }
    lastTap.current = now;
    if (isVideo) {
      if (singleTap.current) clearTimeout(singleTap.current);
      singleTap.current = setTimeout(() => {
        singleTap.current = null;
        toggleVideoMuted();
      }, DOUBLE_TAP_MS);
    }
  }, [bloom, onDoubleTap, isVideo]);

  // Every filter can carry the stamp; the post alone decides. It reads the
  // capture date, falling back to the posting time for files that carried
  // no EXIF. Bottom-right of the picture, wherever the picture is.
  const stamp = post.show_date_stamp ? (
    <DateStamp iso={post.taken_at ?? post.created_at} />
  ) : null;

  const ratio = aspectRatio(post.width, post.height);
  const filter = getFilter(post.filter_id);
  const live = needsDisplayFilter(post) ? cssFilterFor(filter) : null;

  // The heart is deliberately quiet: warm white, soft-edged, gone in a
  // second. It confirms the like without turning into a firework.
  const heartOverlay = (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.heart,
        {
          opacity: heart.interpolate({ inputRange: [0, 1], outputRange: [0, 0.92] }),
          transform: [
            { scale: heart.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
          ],
        },
      ]}
    >
      <MaterialCommunityIcons name="heart" size={92} color={colors.onPhoto} />
    </Animated.View>
  );

  const frame = [styles.media, bare && styles.bare, { aspectRatio: ratio }];
  const pictureKey = recyclingKey ?? post.media_path;
  // A photograph that fails to load is asked for again, the small copy
  // standing in meanwhile (src/media/imageRetry.ts).
  const photoRetry = useImageRetry(isVideo ? null : post.media_path);

  // Pinch a photograph to look closer. It grows about the point between
  // the fingers and springs back when they lift — a look, not a mode. Two
  // fingers are claimed before the list can scroll with them, the tab
  // pager is held still so the pinch never shifts the screen sideways, and
  // the list around the photograph is held still so it never moves the
  // page up or down (src/utils/feedHold.ts; the lists read it through
  // src/components/FeedScroll.tsx).
  const zoom = React.useRef(new Animated.Value(1)).current;
  const focus = React.useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  // Where the fingers have moved since the pinch began: the picture follows them.
  const drift = React.useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  // `count` numbers the pinches: a spring back that ends after the next
  // pinch has begun leaves that pinch's picture unclipped.
  const pinchRef = React.useRef({ distance: 0, x0: 0, y0: 0, count: 0 });
  // The pinch's hold on the tab pager. A card that leaves the screen
  // mid-pinch lets go of it as it goes, so the tabs swipe again.
  const [swipeHold] = React.useState(gestureHold);
  React.useEffect(() => () => swipeHold.release(), [swipeHold]);
  // The pinch's hold on the list it is in: taken with the pager's, as the
  // second finger lands, and let go with it as the last finger lifts. The
  // pinch is the photograph's until then, so the finger left down after
  // the other lifts does not scroll the page. Not held through the spring
  // back: the list cannot take over a touch that began while it was held,
  // and a flick in that last second was read as a tap on whatever it
  // started on (two of them a double tap, and a like). Let go as the card
  // leaves the screen too.
  const [scrollHold] = React.useState(feedGestureHold);
  React.useEffect(() => () => scrollHold.release(), [scrollHold]);
  const box = React.useRef({ w: 1, h: 1 });
  const frameRef = React.useRef<View>(null);
  const [pinching, setPinching] = React.useState(false);
  const pinchResponder = React.useMemo(() => {
    const two = (e: GestureResponderEvent) => e.nativeEvent.touches.length === 2;
    // Page coordinates: the touched child is the picture itself, which moves
    // and grows under the fingers, so its own local coordinates drift.
    const read = (e: GestureResponderEvent) => {
      const [a, b] = e.nativeEvent.touches;
      return { d: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY), x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2 };
    };
    // Back into the frame once the fingers lift, and only then is the
    // picture clipped again — unless another pinch has begun meanwhile,
    // which stops this spring and carries on unclipped. The tabs and the
    // list were let go as the fingers lifted.
    const springBack = () => {
      const pinch = pinchRef.current.count;
      Animated.parallel([
        Animated.spring(zoom, { toValue: 1, useNativeDriver: true, damping: 18, stiffness: 220 }),
        Animated.spring(drift, { toValue: { x: 0, y: 0 }, useNativeDriver: true, damping: 18, stiffness: 220 }),
      ]).start(() => {
        if (pinchRef.current.count !== pinch) return;
        setPinching(false);
      });
    };
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: two,
      onMoveShouldSetPanResponderCapture: two,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        if (!two(e)) return;
        const t = read(e);
        pinchRef.current.count += 1;
        pinchRef.current.distance = t.d;
        pinchRef.current.x0 = t.x;
        pinchRef.current.y0 = t.y;
        // The list first: the sooner it hears, the less it can have moved.
        scrollHold.take();
        swipeHold.take();
        drift.setValue({ x: 0, y: 0 });
        setPinching(true);
        // Scale about the fingers: move the picture's origin to the pinch,
        // in the frame's own coordinates.
        frameRef.current?.measureInWindow((fx, fy) => {
          focus.setValue({ x: t.x - fx - box.current.w / 2, y: t.y - fy - box.current.h / 2 });
        });
      },
      onPanResponderMove: (e) => {
        if (!two(e) || !pinchRef.current.distance) return;
        const t = read(e);
        zoom.setValue(Math.min(3, Math.max(1, t.d / pinchRef.current.distance)));
        drift.setValue({ x: t.x - pinchRef.current.x0, y: t.y - pinchRef.current.y0 });
      },
      onPanResponderRelease: () => {
        swipeHold.release();
        scrollHold.release();
        springBack();
      },
      onPanResponderTerminate: () => {
        swipeHold.release();
        scrollHold.release();
        springBack();
      },
    });
  }, [zoom, focus, drift, swipeHold, scrollHold]);
  const zoomStyle = {
    transform: [
      { translateX: Animated.add(focus.x, drift.x) },
      { translateY: Animated.add(focus.y, drift.y) },
      { scale: zoom },
      { translateX: Animated.multiply(focus.x, -1) },
      { translateY: Animated.multiply(focus.y, -1) },
    ],
  };
  // While held, the picture may grow past its frame and over what is
  // around it, as it does in any photo feed; let go and it is clipped again.
  const held = pinching ? styles.held : null;

  if (isVideo) {
    return (
      <View style={frame}>
        {warm ? (
          <VideoMedia
            path={post.media_path}
            poster={post.thumb_path}
            cssFilter={live?.filter ?? null}
            active={active}
            onPress={handlePress}
            cachePolicy={cachePolicy}
            recyclingKey={pictureKey}
            surface={surface}
          />
        ) : (
          <VideoPoster
            poster={frameOnly && !standIn ? null : post.thumb_path}
            cssFilter={live?.filter ?? null}
            onPress={handlePress}
            cachePolicy={cachePolicy}
          />
        )}
        {live ? <FilterOverlay filter={filter} /> : null}
        {stamp}
        {heartOverlay}
      </View>
    );
  }

  const url = mediaUrl("media", post.media_path);
  const thumb = mediaUrl("thumbnails", post.thumb_path);
  // What the frame draws: the photograph, or (frame only) the small copy
  // standing in for it, or nothing. One image either way, so the step from
  // the small copy to the photograph is a change of source, not a blank.
  const inFrame = frameOnly ? (standIn ? thumb : null) : url;
  // The pinch's handlers sit on a plain View around the Pressable: a
  // Pressable spreads its own responder handlers last and would override
  // them, leaving a pinch to be read as a press.
  //
  // The print is everything the pinch grows and moves: the picture, the
  // film over it and the date stamp in its corner. At rest the view fills
  // the frame exactly, as the Pressable does, so the stamp sits where it
  // always has; under the fingers it is carried with the picture, never
  // left behind in the corner of the frame.
  return (
    <View
      ref={frameRef}
      style={[frame, held]}
      onLayout={(e) => {
        box.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
      }}
      {...pinchResponder.panHandlers}
    >
    <Pressable onPress={handlePress} style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, zoomStyle]}>
        {inFrame ? (
          <Image
            source={inFrame}
            // The grid's small square is almost always already on disk
            // (Home fetches the next posts' ahead, src/media/prefetch.ts),
            // so it stands in while the full frame arrives instead of a
            // blank.
            placeholder={thumb && thumb !== inFrame ? thumb : undefined}
            placeholderContentFit="cover"
            style={[StyleSheet.absoluteFill, live ? ({ filter: live.filter } as object) : null]}
            contentFit="cover"
            // No dissolve. The image view dissolves every picture it is
            // given, one already in memory too (ImageView.swift,
            // renderSourceImage), so a photograph scrolled back to faded in
            // from the paper each time, as if it were still loading. With
            // the small copy standing in, the full frame simply sharpens it.
            transition={0}
            priority={priority}
            cachePolicy={cachePolicy}
            recyclingKey={pictureKey}
            key={photoRetry.attempt}
            onError={photoRetry.onError}
          />
        ) : null}
        {live ? <FilterOverlay filter={filter} /> : null}
        {stamp}
      </Animated.View>
      {heartOverlay}
    </Pressable>
    </View>
  );
}

/**
 * Video in the feed.
 *
 * Only the card the reader is actually looking at plays. Letting every
 * mounted card autoplay looks harmless in a simulator and falls apart on a
 * phone: iOS gives an app a small number of hardware video decoders, and
 * once they are spent the remaining players sit on a black frame forever —
 * which is exactly the "videos don't always play" everyone hits. Pausing
 * the ones off screen keeps a decoder free for the one that matters.
 *
 * The poster frame sits underneath, so a card that has not started yet
 * shows the photograph rather than a black rectangle.
 *
 * Sound: the player is created muted and follows the feed-wide switch. It
 * asks to duck other audio rather than stop it, and while muted it mixes,
 * so scrolling past a silent clip never interrupts someone's music.
 *
 * A clip baked on the phone plays as it is. Only footage posted before
 * baking existed (or from a build that cannot bake) still carries the
 * overlay, and `needsDisplayFilter` is the one place that decides.
 */
function VideoMedia({
  path,
  poster,
  cssFilter,
  active,
  onPress,
  cachePolicy,
  recyclingKey,
  surface,
}: {
  path: string;
  poster: string | null;
  cssFilter: string | null;
  active: boolean;
  onPress: () => void;
  cachePolicy: "memory" | "memory-disk";
  recyclingKey: string;
  surface?: ClipSurface;
}) {
  const fresh = mediaUrlString("media", path) ?? "";
  const url = useSteadySource(fresh, recyclingKey);
  const muted = useVideoMuted();
  const player = useVideoPlayer(url, (p) => {
    p.loop = true;
    p.muted = true;
    p.audioMixingMode = "duckOthers";
    p.staysActiveInBackground = false;
  });

  // Unmuting is the one moment the audio session is actually claimed —
  // expo-video does that itself when a *playing* player becomes unmuted —
  // so a card that is on screen is nudged to play in the same breath, and
  // the volume is stated rather than assumed.
  React.useEffect(() => {
    player.muted = muted;
    if (!muted) {
      player.volume = 1;
      if (active) player.play();
    }
  }, [player, muted, active]);

  React.useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [player, active]);

  // A play() asked for before the file has loaded is sometimes lost on the
  // way, and the card sat on its poster. So the player is asked again the
  // moment it says it is ready, a failed load is given one more try, and
  // a clip that still has not started a beat after it should have shows a
  // play mark — one tap starts it.
  const { status, error } = useEvent(player, "statusChange", { status: player.status, error: undefined });
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
  const retried = React.useRef(false);
  const activeRef = React.useRef(active);
  activeRef.current = active;
  React.useEffect(() => {
    if (status === "readyToPlay" && active && !player.playing) player.play();
    if (status === "error" && !retried.current && fresh) {
      retried.current = true;
      // Read `active` when the retry lands, not when it was asked for: a
      // card scrolled away in the meantime must stay quiet. The retry goes
      // to the post's own address, in case a kept file is what failed.
      player.replaceAsync(fresh).then(() => activeRef.current && player.play()).catch(() => undefined);
    }
  }, [status, error, active, player, fresh]);
  const [stalled, setStalled] = React.useState(false);
  React.useEffect(() => {
    if (!active || isPlaying) {
      setStalled(false);
      return;
    }
    const t = setTimeout(() => setStalled(true), 2500);
    return () => clearTimeout(t);
  }, [active, isPlaying, status]);
  useClipTiming(path, active, isPlaying, surface, recyclingKey);

  const posterUrl = mediaUrl("thumbnails", poster);
  const posterRetry = useImageRetry(posterUrl);

  return (
    <View style={StyleSheet.absoluteFill}>
      {posterUrl ? (
        <Image
          source={posterUrl}
          style={[StyleSheet.absoluteFill, cssFilter ? ({ filter: cssFilter } as object) : null]}
          contentFit="cover"
          cachePolicy={cachePolicy}
          key={posterRetry.attempt}
          onError={posterRetry.onError}
        />
      ) : null}
      <Pressable
        onPress={() => {
          if (stalled) {
            player.play();
            setStalled(false);
            return;
          }
          onPress();
        }}
        style={StyleSheet.absoluteFill}
      >
        <VideoView
          player={player}
          style={[StyleSheet.absoluteFill, cssFilter ? ({ filter: cssFilter } as object) : null]}
          contentFit="cover"
          nativeControls={false}
        />
      </Pressable>
      {stalled ? (
        <View pointerEvents="none" style={styles.playMark}>
          <Feather name="play" size={22} color={colors.onPhoto} />
        </View>
      ) : null}
      {/* Sound is off until asked for, and the control says so rather than
          leaving people to guess that a tap somewhere might do it. */}
      <Pressable
        onPress={toggleVideoMuted}
        hitSlop={12}
        style={styles.sound}
        accessibilityLabel={muted ? "Turn sound on" : "Turn sound off"}
      >
        {/* Light on either print: the disc beneath is always dark, whichever print the page is. */}
        <Feather name={muted ? "volume-x" : "volume-2"} size={15} color={colors.onPhoto} />
      </Pressable>
    </View>
  );
}

/**
 * A clip that has no player yet: its poster, exactly where VideoMedia
 * draws it, with the same tap. The frame around it is the card's own, so
 * the card is the height it will be when the player arrives.
 */
function VideoPoster({
  poster,
  cssFilter,
  onPress,
  cachePolicy,
}: {
  poster: string | null;
  cssFilter: string | null;
  onPress: () => void;
  cachePolicy: "memory" | "memory-disk";
}) {
  const posterUrl = mediaUrl("thumbnails", poster);
  const posterRetry = useImageRetry(posterUrl);
  return (
    <Pressable onPress={onPress} style={StyleSheet.absoluteFill}>
      {posterUrl ? (
        <Image
          source={posterUrl}
          style={[StyleSheet.absoluteFill, cssFilter ? ({ filter: cssFilter } as object) : null]}
          contentFit="cover"
          cachePolicy={cachePolicy}
          key={posterRetry.attempt}
          onError={posterRetry.onError}
        />
      ) : null}
    </Pressable>
  );
}

/**
 * The development build's start-up timing for a clip (src/utils/videoTiming.ts):
 * told when the card comes on screen, when it leaves, and when its clip is
 * first seen playing. Chosen once, when the module loads, so a release
 * build calls an empty function and does none of it.
 */
const useClipTiming: (
  path: string,
  active: boolean,
  playing: boolean,
  surface: ClipSurface | undefined,
  key: string,
) => void = clipTiming
  ? (path, active, playing, surface, key) => {
      const shown = React.useRef(false);
      React.useEffect(() => {
        if (active && !shown.current) clipTiming?.shown(path, surface ?? null, key === path ? null : key);
        else if (!active && shown.current) clipTiming?.hidden(path);
        shown.current = active;
      }, [active, path, surface, key]);
      React.useEffect(() => {
        if (active && playing) clipTiming?.moving(path);
      }, [active, playing, path]);
      React.useEffect(
        () => () => {
          if (shown.current) clipTiming?.hidden(path);
        },
        [path],
      );
    }
  : () => undefined;

/**
 * The address a card's clip plays from, held steady for the card's life.
 *
 * The player is made for its source, so a new address is a new player:
 * the clip starts again and buffers. A post of the member's own first
 * arrives with the outbox's file on this phone, and the next feed refetch
 * swaps that for the storage address of the same clip. So while the card
 * is still the same post (its recycling key) and the file it started on
 * is still here, it goes on playing that file. Anything else plays the
 * address it is given.
 */
function useSteadySource(fresh: string, key: string): string {
  const [first] = React.useState(() => ({ key, uri: fresh }));
  return React.useMemo(() => {
    if (first.key !== key || first.uri === fresh || !first.uri.startsWith("file:")) return fresh;
    return fileStillHere(first.uri) ? first.uri : fresh;
  }, [first, key, fresh]);
}

/** Whether a file on this phone is still there. Never in the browser, which has no such files. */
function fileStillHere(uri: string): boolean {
  if (Platform.OS === "web") return false;
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

const styles = StyleSheet.create({
  media: {
    width: "100%",
    backgroundColor: colors.paperSunken,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
  },
  bare: { borderTopWidth: 0, borderBottomWidth: 0 },
  held: { overflow: "visible", zIndex: 20, elevation: 20 },
  heart: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    // A soft drop shadow keeps the heart legible over a pale photograph.
    shadowColor: "#000",
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 2 },
  },
  playMark: {
    position: "absolute",
    left: "50%",
    top: "50%",
    marginLeft: -26,
    marginTop: -26,
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(28, 25, 21, 0.55)",
  },
  sound: {
    position: "absolute",
    right: spacing.sm + 2,
    bottom: spacing.sm + 2,
    width: 32,
    height: 32,
    borderRadius: radii.round,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(28, 25, 21, 0.6)",
  },
});
