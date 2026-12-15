import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Platform, Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@expo/vector-icons/Feather";
import { StatusBar } from "expo-status-bar";
import { colors, spacing } from "@/theme";
import { useReducedMotion } from "@/utils/useReducedMotion";
import type { Bars } from "@/utils/movie";

/** Between two bars (Year in Film's cards; the film has one line). */
const BAR_GAP = 4;
/** The line's weight, and how much of the light shows in its unfilled track. */
const BAR_H = 2;
const TRACK_OPACITY = 0.25;

/**
 * How a story is put on the screen, the film's and Year in Film's alike: a
 * fade, over the page it was opened from. Over it, not instead of it: the
 * page underneath stays in the window, untouched and unmeasured, so it is
 * exactly as it was when the story closes. Presented full screen (as in
 * build 68), iOS takes the whole app's view out of the window while the
 * story is up and lays it out again as it comes back, and the native stack
 * holding the tabs is drawn at whatever frame UIKit hands it then
 * (react-native-screens copies a screen's system frame into React's
 * layout); with the status bar hidden and shown again across that
 * dismissal, build 68 came back from the film with a band of empty page at
 * the profile's foot. The story's own dark covers everything either way.
 */
export const STORY_MODAL = { animationType: "fade", presentationStyle: "overFullScreen" } as const;
/** From the top of the safe area to the bars, and the room the bars and the close control take below it. */
const BAR_TOP = spacing.sm;
export const CHROME_TOP = 56;
/** Past this far down, or this fast, a swipe closes. */
const CLOSE_DY = 120;
const CLOSE_VY = 1;
/** Held this long, a press in a zone only holds the film: let go, it goes on, and nothing else happens. */
const HOLD_MS = 350;

export interface Zone {
  /** Its share of the width (1fr 2fr 1fr in the film, 1fr 1fr in Year in Film). */
  flex: number;
  label: string;
  onPress: () => void;
}

interface Props {
  bars: Bars;
  /** The current item's clock, which runs the current bar from `from` to `to`; without it the bars stand. */
  progress?: Animated.Value;
  closeLabel: string;
  onClose: () => void;
  /** Tap zones, left to right, under the bars. */
  zones: Zone[];
  /** Hidden where the stage has a control of its own across it (the film's end card). */
  showZones?: boolean;
  /**
   * The zones under the stage instead of over it, for a stage with words
   * that scroll (Year in Film): a touch on the words is theirs, and one
   * anywhere else falls through to the zones. The stage's own content
   * lets touches through wherever it has nothing to scroll or press.
   */
  zonesUnder?: boolean;
  /** Whether a swipe down may close the story now; without it, it always may. */
  swipeCloses?: () => boolean;
  /** Pressed, held or dragged: the film waits while it is. */
  onHold?: (held: boolean) => void;
  /** The stage as VoiceOver has it: one adjustable element, swiped up and down. */
  stage: { label: string; value: string; hint: string; onIncrement: () => void; onDecrement: () => void; onActivate?: () => void };
  /** On the web: → next, ← back, Space pause. Escape closes. */
  keys?: { next?: () => void; back?: () => void; pause?: () => void };
  /** What the stage shows. */
  children: React.ReactNode;
  /** Over the stage, under the zones: the paused mark, and nothing else (the stage stays clean). Never touched. */
  overlay?: React.ReactNode;
  /** Over everything on the stage, its own controls (Watch again). */
  foreground?: React.ReactNode;
}

/**
 * The frame round a story, shared by the film and Year in Film: the bars
 * across the top (the film's is one thin line), a close control, the tap
 * zones, a swipe down to close, and the stage between them as VoiceOver
 * reads it. The dark room in either print, plain: no texture, haze or
 * shade over what plays. What it lays over the stage is its own bars and
 * close control, and the overlay and foreground the story hands it (the
 * film's Paused and Watch again).
 *
 * The status bar stays where it is, its words light on the dark. It is
 * never hidden: the app sets the status bar app-wide (Expo leaves
 * UIViewControllerBasedStatusBarAppearance off), so hiding it here hid it
 * for the whole app, the profile under the story included, and brought it
 * back only as the story was being dismissed, mid-transition (STORY_MODAL
 * says what came of that). The bars sit under it, inside the safe area, as
 * they always did.
 *
 * To VoiceOver the story is the whole screen: its root is marked modal
 * (accessibilityViewIsModal). Over the page, the profile, the tabs'
 * header and the tab bar stay in the window under the story, and React
 * Native's Modal does not mark what it presents as modal (its own host
 * view sets no such thing), so without this a swipe past the × could go
 * on to the page under it. The page hides its own list from VoiceOver
 * while a story is up as well (MovieView's `covered`).
 */
export function StoryChrome({
  bars,
  progress,
  closeLabel,
  onClose,
  zones,
  showZones = true,
  zonesUnder = false,
  swipeCloses,
  onHold,
  stage,
  keys,
  children,
  overlay,
  foreground,
}: Props) {
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const [drag] = useState(() => new Animated.Value(0));
  const hold = useRef(onHold);
  hold.current = onHold;
  // A finger on a zone and a finger dragging the stage are told apart, so
  // the one taking over from the other never lets the film go on between.
  const touch = useRef({ pressing: false, dragging: false });
  const report = () => hold.current?.(touch.current.pressing || touch.current.dragging);
  const press = (on: boolean) => {
    touch.current.pressing = on;
    report();
  };
  const dragging = (on: boolean) => {
    touch.current.dragging = on;
    report();
  };
  const dragRef = useRef(dragging);
  dragRef.current = dragging;
  const close = useRef(onClose);
  close.current = onClose;
  const stillRef = useRef(still);
  stillRef.current = still;
  const mayClose = useRef(swipeCloses);
  mayClose.current = swipeCloses;

  // A quick tap's press-out comes a moment after its press (Pressability
  // holds it to a least press time), and a zone taken away in between
  // (Next on the last scene brings the end card, which has no zones) never
  // sends it. So the zones going lets go of the press they held: Watch
  // again never starts on a film still held.
  useEffect(() => {
    if (showZones || !touch.current.pressing) return;
    touch.current.pressing = false;
    hold.current?.(touch.current.dragging);
  }, [showZones]);

  // Swipe down to close: the stage follows the finger (not under Reduce Motion), and goes back if let go short.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_e, g) =>
          g.dy > 10 && Math.abs(g.dy) > 1.5 * Math.abs(g.dx) && (mayClose.current?.() ?? true),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => dragRef.current(true),
        onPanResponderMove: (_e, g) => {
          if (!stillRef.current) drag.setValue(Math.max(0, g.dy));
        },
        onPanResponderRelease: (_e, g) => {
          if (g.dy > CLOSE_DY || g.vy > CLOSE_VY) {
            dragRef.current(false);
            close.current();
            return;
          }
          Animated.spring(drag, { toValue: 0, useNativeDriver: true, damping: 20, stiffness: 240 }).start();
          dragRef.current(false);
        },
        onPanResponderTerminate: () => {
          Animated.spring(drag, { toValue: 0, useNativeDriver: true, damping: 20, stiffness: 240 }).start();
          dragRef.current(false);
        },
      }),
    [drag],
  );

  // The keyboard, in the browser.
  const keysRef = useRef(keys);
  keysRef.current = keys;
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    // Caught on the way down, before a focused zone can take the same key as a
    // tap of its own (Space on "Previous" would go back instead of pausing).
    // Without a pause (the end card), Space and Enter are the focused control's.
    const onKey = (e: KeyboardEvent) => {
      const k = keysRef.current;
      let act: (() => void) | undefined;
      if (e.key === "ArrowRight") act = k?.next;
      else if (e.key === "ArrowLeft") act = k?.back;
      else if (e.key === " ") act = k?.pause;
      else if (e.key === "Escape") act = close.current;
      if (!act) return;
      e.preventDefault();
      e.stopPropagation();
      act();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const top = insets.top + BAR_TOP;
  const dim = drag.interpolate({ inputRange: [0, 320], outputRange: [1, 0.55], extrapolate: "clamp" });
  const zoneRow = showZones ? (
    <View style={[styles.zones, { top: top + CHROME_TOP - BAR_TOP }]}>
      {zones.map((z, i) => (
        <Pressable
          key={i}
          style={{ flex: z.flex }}
          onPress={z.onPress}
          onPressIn={() => press(true)}
          onPressOut={() => press(false)}
          // Held past this, it was a hold, not a tap: nothing moves on when it is let go.
          onLongPress={() => undefined}
          delayLongPress={HOLD_MS}
          accessibilityRole="button"
          accessibilityLabel={z.label}
        />
      ))}
    </View>
  ) : null;

  return (
    <View style={styles.root} accessibilityViewIsModal>
      <StatusBar style="light" />
      <Animated.View style={[styles.root, { opacity: dim, transform: [{ translateY: drag }] }]} {...pan.panHandlers}>
        <View style={{ height: top + CHROME_TOP - BAR_TOP }} />
        {zonesUnder ? zoneRow : null}
        <View
          style={styles.stage}
          pointerEvents={zonesUnder ? "box-none" : "auto"}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={stage.label}
          accessibilityValue={{ text: stage.value }}
          // The browser's readers take the same words from here.
          aria-valuetext={stage.value}
          accessibilityHint={stage.hint}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }, { name: "activate" }]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === "increment") stage.onIncrement();
            else if (e.nativeEvent.actionName === "decrement") stage.onDecrement();
            else if (e.nativeEvent.actionName === "activate") stage.onActivate?.();
          }}
        >
          {children}
        </View>
        {overlay}
        {zonesUnder ? null : zoneRow}
        {foreground}
        <StoryBars bars={bars} progress={progress} top={top} />
        <Pressable
          onPress={onClose}
          hitSlop={8}
          style={[styles.close, { top: top + 6 }]}
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
        >
          <Feather name="x" size={22} color={colors.onCamera} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

/**
 * The bars: the film's one line across the top, or Year in Film's one a
 * card, filled as it plays. The fill is a bar the width of its track moved
 * in from the left, on the native driver; nothing is scaled about an
 * origin, so the browser draws it the same way. The track is the same
 * light at a quarter strength, laid under the fill.
 */
function StoryBars({ bars, progress, top }: { bars: Bars; progress?: Animated.Value; top: number }) {
  const [row, setRow] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setRow(e.nativeEvent.layout.width);
  const w = bars.count > 0 ? (row - BAR_GAP * (bars.count - 1)) / bars.count : 0;
  return (
    <View
      style={[styles.bars, { top }]}
      onLayout={onLayout}
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {Array.from({ length: bars.count }, (_, i) => {
        const current = bars.current?.segment === i ? bars.current : null;
        const x =
          current && progress
            ? progress.interpolate({ inputRange: [0, 1], outputRange: [-(1 - current.from) * w, -(1 - current.to) * w], extrapolate: "clamp" })
            : -(1 - (bars.fills[i] ?? 0)) * w;
        return (
          <View key={i} style={styles.track}>
            <View style={styles.rail} />
            {w > 0 ? <Animated.View style={[styles.fill, { width: w, transform: [{ translateX: x }] }]} /> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.camera },
  stage: { flex: 1 },
  zones: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row" },
  bars: { position: "absolute", left: spacing.lg, right: spacing.lg, height: BAR_H, flexDirection: "row", gap: BAR_GAP },
  track: { flex: 1, height: BAR_H, borderRadius: BAR_H / 2, overflow: "hidden" },
  rail: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.onCamera, opacity: TRACK_OPACITY },
  fill: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: colors.onCamera },
  close: { position: "absolute", right: spacing.sm, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
