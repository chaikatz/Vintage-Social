import React, { useEffect, useState } from "react";
import { Animated, Image, StyleSheet } from "react-native";
import { useReducedMotion } from "@/utils/useReducedMotion";

const GRAIN = require("../../../assets/movie/grain.png");

/** How far the grain jumps, and how often: the prototype's flicker. */
const JUMP_X = 37;
const JUMP_Y = 61;
const FLICKER_MS = 220;
/** The tile is drawn this far past the top and left, so the jump never shows an edge. */
const BLEED = 64;

/** The first half of each loop in one place, the second in the other; each loop starts again from the first. */
function thereAndBack(t: number): number {
  return t < 0.5 ? 0 : 1;
}

/**
 * Film grain over the stage: a small tile of specks (assets/movie/grain.png,
 * scripts/build-grain.mjs) repeated across it, faint, jumping between two
 * places as a projector's grain does. Under Reduce Motion it stands
 * still. Never touched, never read.
 *
 * One timing, there and back, looped by the native driver itself: the
 * jump and the jump back are the two halves of its easing. (A loop of a
 * sequence would be restarted from JavaScript at every step, and stop
 * whenever JavaScript was busy.)
 */
export function Grain() {
  const still = useReducedMotion();
  const [jump] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still) {
      jump.setValue(0);
      return;
    }
    // Each loop starts again from where this one starts: always the first place.
    jump.setValue(0);
    const flicker = Animated.loop(
      Animated.timing(jump, { toValue: 1, duration: 2 * FLICKER_MS, easing: thereAndBack, useNativeDriver: true }),
    );
    flicker.start();
    return () => flicker.stop();
  }, [still, jump]);

  const transform = [
    { translateX: jump.interpolate({ inputRange: [0, 1], outputRange: [0, JUMP_X] }) },
    { translateY: jump.interpolate({ inputRange: [0, 1], outputRange: [0, JUMP_Y] }) },
  ];
  return (
    <Animated.View pointerEvents="none" style={[styles.wrap, { transform }]} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={GRAIN} resizeMode="repeat" style={styles.tile} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", top: -BLEED, left: -BLEED, right: 0, bottom: 0, opacity: 0.09, overflow: "hidden" },
  tile: { width: "100%", height: "100%" },
});
