import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { colors, spacing, type } from "@/theme";

/**
 * A box to tick, ruled onto the page as the fields are: a small square in
 * the rule's grey, inked in when ticked, with the line it answers beside
 * it. The whole row is the target, never less than 44 points tall, and
 * VoiceOver reads it as a checkbox, ticked or not. What is missing is said
 * beneath it, in the words and the type a field uses.
 */
export function GateCheck({
  checked,
  onChange,
  label,
  error,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  error?: string | null;
}) {
  return (
    <View style={styles.field}>
      <Pressable
        onPress={() => onChange(!checked)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        // The web export reads the state from here (react-native-web drops accessibilityState).
        aria-checked={checked}
        accessibilityLabel={label}
        style={styles.row}
      >
        <View style={[styles.box, checked ? styles.ticked : error ? styles.boxError : null]}>
          {checked ? <Feather name="check" size={14} color={colors.paper as unknown as string} /> : null}
        </View>
        <Text style={styles.label}>{label}</Text>
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginBottom: spacing.lg },
  row: { flexDirection: "row", alignItems: "center", minHeight: 44, gap: spacing.md },
  box: {
    width: 20,
    height: 20,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  ticked: { backgroundColor: colors.ink, borderColor: colors.ink },
  boxError: { borderColor: colors.danger },
  label: { flex: 1, fontFamily: type.serif, fontSize: 15, lineHeight: 21, color: colors.ink },
  // A field's own error line (GateField).
  error: { fontSize: 11, color: colors.danger, marginTop: spacing.xs },
});
