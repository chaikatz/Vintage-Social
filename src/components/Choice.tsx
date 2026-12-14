import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, spacing, type } from "@/theme";

/**
 * A row of two or three choices under a label, one of them on: the shape
 * and paper of a print (app/export.tsx) and of Share your year's pictures
 * (app/year-share.tsx). VoiceOver hears a group of radio buttons, the one
 * that is on as selected.
 */
export function Choice<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: [T, string][];
}) {
  return (
    <View style={styles.choiceRow}>
      <Text style={styles.choiceLabel} maxFontSizeMultiplier={2}>
        {label}
      </Text>
      <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map(([v, text]) => {
          const on = v === value;
          return (
            <Pressable
              key={v}
              style={[styles.choice, on && styles.choiceOn]}
              onPress={() => onChange(v)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
            >
              <Text style={[styles.choiceText, on && styles.choiceTextOn]} maxFontSizeMultiplier={2}>
                {text}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  choiceRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  choiceLabel: { ...type.label, width: 56 },
  choices: { flex: 1, flexDirection: "row", gap: spacing.sm },
  choice: {
    flex: 1,
    paddingVertical: 9,
    alignItems: "center",
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.paperRaised,
  },
  choiceOn: { backgroundColor: colors.shutter, borderColor: colors.shutter },
  choiceText: { fontSize: 13, fontWeight: "600", color: colors.ink },
  choiceTextOn: { color: colors.onShutter },
});
