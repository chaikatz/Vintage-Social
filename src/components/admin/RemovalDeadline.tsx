import React from "react";
import { StyleSheet, Text } from "react-native";
import { colors, spacing } from "@/theme";
import { deadlineWords } from "@/utils/removalDeadline";
import { useMinute } from "@/utils/useMinute";

/**
 * A report's deadline on its card in the admins' queue: "Remove by Thu 10
 * Dec, 14:05 · 31 hours left", kept to the minute while it is on screen
 * (src/utils/removalDeadline.ts). Under twelve hours, or past, it is drawn
 * in the danger colour.
 */
export function RemovalDeadline({ removeBy }: { removeBy: string }) {
  const now = useMinute();
  const { words, urgent, past } = deadlineWords(removeBy, now);
  return <Text style={[styles.deadline, (urgent || past) && styles.urgent]}>{words}</Text>;
}

const styles = StyleSheet.create({
  deadline: { fontSize: 13, fontWeight: "600", color: colors.ink, marginTop: spacing.xs },
  urgent: { color: colors.danger },
});
