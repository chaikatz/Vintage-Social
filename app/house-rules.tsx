import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import { Screen } from "@/components/Screen";
import { colors, spacing, type } from "@/theme";
import { HOUSE_RULES } from "@/legal/documents";

// A page that breaks breaks only itself, with the way back on it as well as in
// its header: opened from a link it is the first in its stack and has no back
// button. With nothing before it, Go back goes Home (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/** The rules' numerals, as the Terms of Use write them. */
const NUMERALS = ["I", "II", "III"] as const;

/**
 * What each rule means, in the order of HOUSE_RULES. The Terms of Use say
 * the same in their own words, which are the ones that bind.
 */
const MEANINGS = [
  "What other members post or send you here is for the members it was shared with. Don’t copy it, screenshot it or pass it on outside VINTAGE, except to report it to us or to the police, or to get help.",
  "Each invitation is for someone you know, sent to them. A link posted where anyone can find it may have its invitations withdrawn.",
  "A photograph leaves VINTAGE only as a print, shared by the member who posted it. Share outside VINTAGE appears on your own photographs alone, and Share your year holds only your own.",
] as const;

/**
 * The house rules, from Settings: the three at the door (HouseRules), each
 * with a line on what it means, and the way to the Terms of Use they are
 * part of. Set in the app's own type, as the documents are, and always the
 * app's own page, never the web's. It sets its own title; the stack in
 * app/_layout.tsx does not name it.
 */
export default function HouseRulesPage() {
  const router = useRouter();
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "House rules" }} />
      <Text style={styles.lead}>VINTAGE has three house rules. They are part of the Terms of Use.</Text>
      {HOUSE_RULES.map((rule, i) => (
        <View key={rule} style={styles.rule}>
          <Text style={styles.numeral}>{NUMERALS[i]}</Text>
          <Text style={styles.words}>{rule}</Text>
          <Text style={styles.meaning}>{MEANINGS[i]}</Text>
        </View>
      ))}
      <Text style={styles.link} onPress={() => router.push("/legal/terms")} accessibilityRole="link">
        Read the Terms of Use
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  lead: {
    fontFamily: type.serif,
    fontSize: 15,
    lineHeight: 24,
    color: colors.inkSoft,
    marginTop: spacing.lg,
    marginBottom: spacing.md,
  },
  rule: { marginTop: spacing.lg },
  numeral: {
    fontFamily: type.mono,
    fontSize: 10,
    letterSpacing: 2,
    textTransform: "uppercase",
    color: colors.inkFaint,
    marginBottom: spacing.xs,
  },
  words: { fontFamily: type.serif, fontSize: 19, lineHeight: 26, color: colors.ink, marginBottom: spacing.sm },
  meaning: { fontFamily: type.serif, fontSize: 15, lineHeight: 24, color: colors.inkSoft },
  link: {
    fontFamily: type.serif,
    fontSize: 15,
    lineHeight: 24,
    color: colors.ink,
    textDecorationLine: "underline",
    marginTop: spacing.xl,
    alignSelf: "flex-start",
  },
});
