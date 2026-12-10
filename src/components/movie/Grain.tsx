import React, { useEffect, useState } from "react";
import { Animated, Easing, Image, StyleSheet } from "react-native";
import { useReducedMotion } from "@/utils/useReducedMotion";

const GRAIN = require("../../../assets/movie/grain.png");

/** How far the grain jumps, and how often: the prototype's flicker. */
const JUMP_X = 37;
const JUMP_Y = 61;
const FLICKER_MS = 220;
/** The tile is drawn this far past the top and left, so the jump never shows an edge. */
const BLEED = 64;

/**
 * Film grain over the stage: a small tile of specks (assets/movie/grain.png,
 * scripts/build-grain.mjs) repeated across it, faint, jumping between two
 * places as a projector's grain does. On the native driver. Under Reduce
 * Motion it stands still. Never touched, never read.
 */
export function Grain() {
  const still = useReducedMotion();
  const [jump] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still) {
      jump.setValue(0);
      return;
    }
    const flicker = Animated.loop(
      Animated.sequence([
        Animated.timing(jump, { toValue: 1, duration: FLICKER_MS, easing: Easing.step0, useNativeDriver: true }),
        Animated.timing(jump, { toValue: 0, duration: FLICKER_MS, easing: Easing.step0, useNativeDriver: true }),
      ]),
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
