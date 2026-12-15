import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HeaderBackButton } from "@react-navigation/elements";
import { colors, spacing } from "@/theme";
import { backOutOfSearch, useSearchUnderWay } from "./searchBack";

/**
 * Search's way out of a search, drawn in the tabs' header while a search
 * is under way and at no other time (src/navigation/searchBack.ts): on
 * Explore, Search's start, nothing is drawn here.
 *
 * Every back arrow a member sees once signed in is the stack header's
 * (app/_layout.tsx: the bare chevron, in ink), the member's page and the
 * gallery Search opens among them; so this one is React Navigation's own
 * drawing of that chevron (HeaderBackButton, bare, in ink), the same mark
 * at the same weight and size, set where the header sets it, 8 points in
 * from the edge (past the safe area on its side), and centred on the
 * title's line, under the status bar, above the search field. The chevron
 * is the picture only; the press is this button's, and it dims under a
 * finger as the header's chevron does.
 *
 * A tap is the page's to answer: the field emptied, the keyboard put away,
 * and Search as it opened, where the arrow goes again. Should no page
 * answer (Search broken into its error page, which has its own way out),
 * the arrow takes itself away. VoiceOver's escape does the same, while
 * the arrow is up (the tabs' layout).
 *
 * To check on TestFlight: iOS 26 draws the header's buttons on glass, and
 * this chevron is drawn bare.
 */
export function SearchArrow({ top }: { top: number }) {
  const insets = useSafeAreaInsets();
  const searching = useSearchUnderWay();
  if (!searching) return null;
  return (
    <Pressable
      style={({ pressed }) => [styles.back, { top, left: insets.left }, pressed && styles.pressed]}
      hitSlop={14}
      onPress={backOutOfSearch}
      accessibilityRole="button"
      accessibilityLabel="Back"
      accessibilityHint="Clears the search."
    >
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <HeaderBackButton displayMode="minimal" tintColor={colors.ink as unknown as string} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // From the title's top to its foot, the chevron centred on its line at any size of text; the chevron's
  // own box is the stack's, a little taller than the line, and reaches past it evenly above and below.
  back: { position: "absolute", bottom: spacing.sm, justifyContent: "center" },
  // As the stack header's chevron dims under a finger (React Navigation's header buttons: 0.3).
  pressed: { opacity: 0.3 },
});
