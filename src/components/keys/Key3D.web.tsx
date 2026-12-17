import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";

/** The gold key's still. */
const STILL = require("../../../assets/brand/key.png");

/** The same box as on the iPhone (Key3D.tsx), so a screen lays out alike on both. */
export const KEY3D_ASPECT = 1.7;

/**
 * The member's key on the web build of the app: the still of the gold key.
 * As with the mark (MarkStage.web.tsx), the web build is the review
 * surface and keeps to the still rather than carrying a second copy of
 * three.js in its one bundle; the turning key is the iPhone's.
 */
export function Key3D({ keyNo, style }: { keyNo: number; style?: StyleProp<ViewStyle> }) {
  const n = Number.isSafeInteger(keyNo) && keyNo >= 1 ? keyNo : null;
  return (
    <View
      style={[styles.box, style]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={n === null ? "Your key" : `Your key, number ${n}`}
    >
      <Image source={STILL} style={StyleSheet.absoluteFill} contentFit="contain" transition={0} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: "100%", aspectRatio: KEY3D_ASPECT, overflow: "hidden" },
});
