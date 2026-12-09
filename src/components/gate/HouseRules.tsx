import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors, spacing, type } from "@/theme";
import { HOUSE_RULES } from "@/legal/documents";

/** The rules' numerals, as the Terms of Use write them. */
const NUMERALS = ["I", "II", "III"] as const;

/**
 * The three house rules, at the door: beneath the line that says what
 * accepting an invitation or applying agrees to, so they are read before
 * the account is made. Small and centred, in the footnote's own type, with
 * an eyebrow set as the card's "By invitation" is. The words are
 * HOUSE_RULES (src/legal/documents.ts), the same the Terms of Use and
 * Settings → House rules hold. Nothing here is a link: the two documents
 * are linked once, in the line above. No height is fixed, so the block
 * grows with the phone's text size.
 */
export function HouseRules() {
  return (
    <View style={styles.block}>
      <Text style={styles.eyebrow}>House rules</Text>
      {HOUSE_RULES.map((rule, i) => (
        <Text key={rule} style={styles.rule}>
          {NUMERALS[i]}. {rule}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { marginTop: spacing.lg },
  eyebrow: {
    fontFamily: type.mono,
    fontSize: 9,
    letterSpacing: 2.5,
    textTransform: "uppercase",
    color: colors.inkFaint,
    textAlign: "center",
    marginBottom: spacing.xs,
  },
  rule: {
    fontFamily: type.serif,
    fontSize: 12,
    lineHeight: 19,
    color: colors.inkSoft,
    textAlign: "center",
  },
});
