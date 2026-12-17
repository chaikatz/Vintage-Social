import React from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { colors, spacing, type } from "@/theme";
import { keyLineLabel, keyLineText } from "@/utils/keys";

/**
 * On your own profile, once a key has been issued to you: one quiet
 * line, `YOUR KEY · Nº 014 ›`, set as the MEMBER line is, which opens
 * your key (`app/key.tsx`). A member without a live key has no line at
 * all, and nobody else ever sees yours: it is drawn by your own Profile
 * tab, never by ProfileHeader, which draws other members' pages too.
 *
 * The key is read by the profile (my_key, 0057); this asks nothing.
 */

/** The line's type stops growing here, as the profile's other small type does. */
const TYPE_CAP = 2;

export function KeyLine({ keyNo, onPress }: { keyNo: number; onPress: () => void }) {
  return (
    <Pressable
      testID="profile-key"
      onPress={onPress}
      style={({ pressed }) => [styles.line, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={keyLineLabel(keyNo)}
      accessibilityHint="Opens your key."
    >
      <Text style={styles.text} maxFontSizeMultiplier={TYPE_CAP}>
        {keyLineText(keyNo)}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  line: {
    justifyContent: "center",
    // As On this day's line: under the profile's own rule, one hairline under it.
    marginHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    minHeight: 44,
  },
  pressed: { opacity: 0.6 },
  // The MEMBER line's own setting (ProfileHeader).
  text: { fontFamily: type.mono, fontSize: 9, letterSpacing: 1.6, color: colors.accent },
});
