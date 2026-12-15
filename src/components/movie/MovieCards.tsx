import React from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { colors, spacing, type } from "@/theme";
import { useReducedMotion } from "@/utils/useReducedMotion";

/** The leader's ring. */
const RING = 190;
/** Three, two, one: a third of the leader each. */
const COUNT = [3, 2, 1];

/**
 * The film leader: 3, 2, 1 in a ring, a hand sweeping round once a number,
 * as a projectionist's leader counts down. Drawn from the item's clock, so
 * it holds with the film. Under Reduce Motion the numbers change and the
 * hand is not drawn.
 */
export function Leader({ progress }: { progress: Animated.Value }) {
  const still = useReducedMotion();
  const third = 1 / COUNT.length;
  return (
    <View style={styles.centre}>
      <View style={styles.ring}>
        {still ? null : (
          <Animated.View
            style={[
              styles.handTurn,
              { transform: [{ rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${360 * COUNT.length}deg`] }) }] },
            ]}
          >
            <View style={styles.hand} />
          </Animated.View>
        )}
        {COUNT.map((digit, i) => {
          // Shown through its own third of the leader, and not a moment either side.
          const from = i * third;
          const to = (i + 1) * third;
          const input = i === 0 ? [0, to - 0.0001, to] : i === COUNT.length - 1 ? [0, from - 0.0001, from, 1] : [0, from - 0.0001, from, to - 0.0001, to];
          const output = i === 0 ? [1, 1, 0] : i === COUNT.length - 1 ? [0, 0, 1, 1] : [0, 0, 1, 1, 0];
          return (
            <Animated.Text
              key={digit}
              style={[styles.digit, { opacity: progress.interpolate({ inputRange: input, outputRange: output, extrapolate: "clamp" }) }]}
              maxFontSizeMultiplier={1}
            >
              {digit}
            </Animated.Text>
          );
        })}
      </View>
    </View>
  );
}

/**
 * A card between scenes: the title, a chapter, the end. A small kicker in
 * tracked mono, a heading in Georgia that shrinks to fit rather than run
 * off, and a quiet line under it.
 */
export function TitleCard({ kicker, heading, sub }: { kicker: string | null; heading: string; sub: string | null }) {
  return (
    <View style={styles.centre}>
      {kicker ? (
        <Text style={styles.kicker} maxFontSizeMultiplier={2}>
          {kicker}
        </Text>
      ) : null}
      <Text style={styles.heading} maxFontSizeMultiplier={1.3} adjustsFontSizeToFit numberOfLines={3} minimumFontScale={0.6}>
        {heading}
      </Text>
      {sub ? (
        <Text style={styles.sub} maxFontSizeMultiplier={2}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

export const ChapterCard = TitleCard;
export const EndCard = TitleCard;

const styles = StyleSheet.create({
  centre: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.xxl },
  ring: {
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    borderWidth: 2,
    borderColor: colors.onCamera,
    opacity: 0.8,
    alignItems: "center",
    justifyContent: "center",
  },
  handTurn: { ...StyleSheet.absoluteFillObject, alignItems: "center" },
  hand: { width: 2, height: RING / 2 - 12, marginTop: 10, backgroundColor: colors.onCamera, opacity: 0.6 },
  digit: {
    position: "absolute",
    fontFamily: type.mono,
    fontSize: 84,
    color: colors.onCamera,
  },
  kicker: {
    fontFamily: type.mono,
    fontSize: 12,
    letterSpacing: 3.6,
    marginRight: -3.6,
    textTransform: "uppercase",
    color: colors.gold,
    textAlign: "center",
    marginBottom: 18,
  },
  heading: {
    fontFamily: type.serif,
    fontSize: 36,
    lineHeight: 42,
    color: colors.onCamera,
    textAlign: "center",
  },
  sub: {
    fontFamily: type.serif,
    fontStyle: "italic",
    fontSize: 16,
    lineHeight: 22,
    color: colors.onCamera,
    opacity: 0.8,
    textAlign: "center",
    marginTop: spacing.md,
  },
});
