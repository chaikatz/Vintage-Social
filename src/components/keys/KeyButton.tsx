import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { colors, spacing, type } from "@/theme";
import { keyLabel } from "@/utils/keys";

/**
 * Your key, on Invitations (app/invites.tsx): a small key and the words
 * `YOUR KEY`, right above the top-right corner of the invitation card,
 * which open your key (app/key.tsx). Drawn only for a member who holds a
 * live key (every member receives theirs when they're accepted, 0058);
 * nobody else ever sees yours. To VoiceOver, a button: "Your key, number
 * 14".
 *
 * The key is read by Invitations (my_key, 0057); this asks nothing.
 */

/** The words stop growing here, as the page's other small type does. */
const TYPE_CAP = 2;

export function KeyButton({ keyNo, onPress }: { keyNo: number; onPress: () => void }) {
  return (
    <Pressable
      testID="invites-key"
      onPress={onPress}
      style={({ pressed }) => [styles.target, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={keyLabel(keyNo)}
      accessibilityHint="Opens your key."
    >
      <View style={styles.mark}>
        <Feather name="key" size={15} color={colors.accent} />
        <Text style={styles.words} maxFontSizeMultiplier={TYPE_CAP}>
          Your key
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // A 44-point target, the key and its words at its foot, its right edge on the card's.
  target: { minHeight: 44, minWidth: 44, justifyContent: "flex-end", paddingLeft: spacing.md, paddingBottom: spacing.xs },
  pressed: { opacity: 0.6 },
  mark: { flexDirection: "row", alignItems: "center", gap: 6 },
  // Set as the page's other small words are (Copy, Not used yet), in the accent: a word that does something.
  words: {
    fontFamily: type.mono,
    fontSize: 10,
    letterSpacing: 2.4,
    marginRight: -2.4,
    textTransform: "uppercase",
    color: colors.accent,
  },
});
