import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, AppState, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { colors, radii, spacing, type } from "@/theme";
import { prefetchAhead } from "@/media/prefetch";
import { useReducedMotion } from "@/utils/useReducedMotion";
import { useScreenReader } from "@/utils/useRoomAccessibility";
import { cardWords, keepPlace, reelBars, sceneIndex, stepIndex, type Reel } from "@/utils/movie";
import { CHROME_TOP, StoryChrome } from "./StoryChrome";
import { Leader, TitleCard } from "./MovieCards";
import { MovieScene } from "./MovieScene";
import { useReelClock } from "./useReelClock";
import type { PostRow } from "@/types/db";

/** The film's own tag for keeping the screen on, so it never lets go of one another part of the app holds. */
const KEEP_AWAKE_TAG = "vintage-movie";
/** How far apart the letters of "Paused" are set. */
const PAUSED_TRACKING = 3.6;

interface Props {
  /** The film the profile cut from the rows it shows: the player never reads anything of its own. */
  reel: Reel<PostRow>;
  visible: boolean;
  /** The photograph to start from, or null for the start. */
  from: string | null;
  /** The name on the title card. */
  name: string;
  /** Your own film: the end card says so. */
  own: boolean;
  onClose: () => void;
}

/**
 * The documentary, playing: over the whole screen, in the dark room
 * whichever the print. The leader counts down, the title card ("VINTAGE
 * presents", the name, "Documentary" and the years), then each chapter's
 * card and its photographs, one scene at a time, and "To be continued."
 * Story bars across the top, one a chapter. Tap the right for the next,
 * the left for the one before, the middle to pause; hold to wait; swipe
 * down or the close control to leave. Silent throughout, on purpose.
 *
 * It comes up over the page (presentationStyle="overFullScreen", as
 * StoryChrome explains) and leaves the status bar showing, its words light
 * on the dark: hiding it here hid it app-wide and left a gap at the
 * profile's foot when the film closed.
 *
 * A clean screen: the photographs crisp on the plain dark of the room,
 * with no texture, haze or shade laid over the stage. What is drawn over
 * it is only what the film needs: the story bars and the close control
 * (StoryChrome's), the word "Paused" on its own small solid tag while it
 * waits, Watch again at the end, and in each scene the post's own amber
 * stamp and, where its filter is not baked into the picture, that filter,
 * as the feed shows it.
 *
 * It plays the film the profile cut and handed it, so it can never show a
 * photograph the page itself is not showing. Cut again while it plays (a
 * new post, a report, a delete), it stays on the same item, or moves on
 * to the next that is still there, and closes if nothing is left.
 *
 * It waits while held or dragged, while the app is away, and while
 * VoiceOver runs (until asked to play); the screen is kept on only while
 * it runs. The next scenes' pictures are fetched ahead onto the disk.
 */
export function MoviePlayer({ reel, visible, from, name, own, onClose }: Props) {
  // Closed from outside (the film emptied, the page locked): the profile is told, so it does not open again by itself.
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !visible) onClose();
    was.current = visible;
  }, [visible, onClose]);
  if (!visible) return null;
  return (
    <Modal visible animationType="fade" presentationStyle="overFullScreen" onRequestClose={onClose}>
      <Playing reel={reel} from={from} name={name} own={own} onClose={onClose} />
    </Modal>
  );
}

function Playing({ reel, from, name, own, onClose }: Omit<Props, "visible">) {
  const still = useReducedMotion();
  const screenReader = useScreenReader();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();

  const [index, setIndex] = useState(() => (from ? sceneIndex(reel, from) : 0));
  // Cut again while it plays: on the same item, or the next still there.
  const [seen, setSeen] = useState(reel);
  let at = index;
  if (reel !== seen) {
    const kept = keepPlace(seen, reel, index);
    setSeen(reel);
    if (kept >= 0) {
      setIndex(kept);
      at = kept;
    }
  }
  useEffect(() => {
    if (reel.items.length === 0) onClose();
  }, [reel.items.length, onClose]);

  // Paused with the middle; under VoiceOver it waits until asked to play.
  const [paused, setPaused] = useState(false);
  const [listening, setListening] = useState(false);
  const playing = screenReader ? listening : !paused;
  const [held, setHeld] = useState(false);
  const [away, setAway] = useState(AppState.currentState !== "active" && AppState.currentState != null);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setAway(s !== "active"));
    return () => sub.remove();
  }, []);

  const last = reel.items.length - 1;
  const item = reel.items[Math.max(0, Math.min(at, last))];
  const ending = item?.kind === "end";
  const running = Boolean(item) && playing && !held && !away && !ending;

  const next = () => {
    setIndex((i) => stepIndex(reel, i, 1));
    setPaused(false);
  };
  const back = () => {
    setIndex((i) => stepIndex(reel, i, -1));
    setPaused(false);
  };
  const toggle = () => (screenReader ? setListening((l) => !l) : setPaused((p) => !p));
  const again = () => {
    setIndex(0);
    setPaused(false);
  };

  const progress = useReelClock(item?.key ?? "none", item?.ms ?? 0, running, () => setIndex((i) => stepIndex(reel, i, 1)));

  // The screen stays on while the film runs, and only then.
  useEffect(() => {
    if (!running) {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
      return;
    }
    try {
      activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    } catch {
      // No way to keep it on here: it sleeps as it always does.
    }
  }, [running]);
  useEffect(() => () => void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined), []);

  // The next scenes' pictures, fetched ahead onto the disk: from the leader on, the first ones load during the countdown.
  useEffect(() => {
    if (!item || item.kind === "end") return;
    if (item.kind === "scene") {
      prefetchAhead(reel.scenes, item.scene);
      return;
    }
    for (let j = at + 1; j < reel.items.length; j++) {
      const ahead = reel.items[j];
      if (ahead.kind === "scene") {
        prefetchAhead(reel.scenes, ahead.scene - 1);
        return;
      }
    }
  }, [item, at, reel]);

  const bars = useMemo(() => reelBars(reel, at), [reel, at]);
  const words = item ? cardWords(item, reel, { name, own }) : null;
  const [box, setBox] = useState(() => ({
    width: window.width,
    height: Math.max(0, window.height - insets.top - CHROME_TOP - insets.bottom),
  }));

  if (!item || !words) return <View style={styles.dark} />;

  return (
    <View style={styles.dark}>
      <StoryChrome
        bars={bars}
        progress={progress}
        closeLabel="Close the movie"
        onClose={onClose}
        zones={[
          { flex: 1, label: "Previous", onPress: back },
          { flex: 2, label: playing ? "Pause" : "Play", onPress: toggle },
          { flex: 1, label: "Next", onPress: next },
        ]}
        showZones={!ending}
        onHold={setHeld}
        stage={{
          label: "Movie",
          value: words.spoken,
          hint: "Swipe up or down to move through the movie.",
          onIncrement: next,
          onDecrement: back,
          onActivate: ending ? again : toggle,
        }}
        keys={{ next, back, pause: ending ? undefined : toggle }}
        overlay={
          !playing && !ending ? (
            <View pointerEvents="none" style={styles.pausedRow}>
              <Text style={styles.paused} maxFontSizeMultiplier={1.6}>
                Paused
              </Text>
            </View>
          ) : null
        }
        foreground={
          ending ? (
            <View style={[styles.againRow, { bottom: insets.bottom + spacing.xxl * 2 }]} pointerEvents="box-none">
              <Pressable onPress={again} style={styles.again} accessibilityRole="button" accessibilityLabel="Watch again from the start">
                <Text style={styles.againText} maxFontSizeMultiplier={1.6}>
                  Watch again
                </Text>
              </Pressable>
            </View>
          ) : null
        }
      >
        <View
          style={styles.stage}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            if (width !== box.width || height !== box.height) setBox({ width, height });
          }}
        >
          <FadeIn key={item.key} ms={still ? 300 : 600}>
            {item.kind === "leader" ? (
              <Leader progress={progress} />
            ) : item.kind === "scene" ? (
              <MovieScene post={item.post} progress={progress} running={running} stage={box} />
            ) : (
              <TitleCard kicker={words.kicker} heading={words.heading} sub={words.sub} />
            )}
          </FadeIn>
        </View>
      </StoryChrome>
    </View>
  );
}

/** Each item comes up out of the dark: a slow fade, or a short one under Reduce Motion. */
function FadeIn({ ms, children }: { ms: number; children: React.ReactNode }) {
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const fade = Animated.timing(opacity, { toValue: 1, duration: ms, useNativeDriver: true });
    fade.start();
    return () => fade.stop();
  }, [opacity, ms]);
  return <Animated.View style={[styles.stage, { opacity }]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  dark: { flex: 1, backgroundColor: colors.camera },
  stage: { flex: 1 },
  pausedRow: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
  // A small solid tag in the room's own dark, the Watch again button turned
  // the other way round: crisp, not a see-through shade over the photograph,
  // and the gold reads on it over the brightest picture in either print.
  // The word sits in the middle of its tag: the tracking is set after every
  // letter, the last one too, which leaves that much more room inside the
  // tag on its right, so the tag gives as much again on its left.
  paused: {
    fontFamily: type.mono,
    fontSize: 12,
    letterSpacing: PAUSED_TRACKING,
    textTransform: "uppercase",
    color: colors.gold,
    backgroundColor: colors.camera,
    borderRadius: radii.sm,
    paddingLeft: spacing.md + PAUSED_TRACKING,
    paddingRight: spacing.md,
    paddingVertical: spacing.sm,
    overflow: "hidden",
  },
  againRow: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  again: { backgroundColor: colors.gold, borderRadius: radii.sm, paddingHorizontal: spacing.lg, paddingVertical: 13, minHeight: 44, justifyContent: "center" },
  againText: {
    fontFamily: type.mono,
    fontSize: 13,
    letterSpacing: 1.6,
    textTransform: "uppercase",
    color: colors.camera,
  },
});
