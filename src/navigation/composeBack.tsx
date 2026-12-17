import React, { useLayoutEffect } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { HeaderBackButton } from "@react-navigation/elements";
import { useNavigation, usePreventRemove } from "@react-navigation/native";
import { colors } from "@/theme";
import { showAlert } from "@/utils/alert";
import { backOffered, leaving, type ComposePhase, type ShareGuard } from "@/utils/composeDraft";

/**
 * New post's way back (app/compose.tsx), drawn by the app rather than left
 * to the system's back button.
 *
 * The system's button broke here on iOS 26 (builds 76 and 77, "the back
 * button doesn't work, it gets stuck unless you post"). Once a caption or
 * a place is written, leaving asks "Discard this post?" first, which held
 * the system's pop: react-native-screens 4.16 then starts the pop natively
 * and cancels it, and on iOS 26 it turns the back button's touches off as
 * the pop starts and back on only when a pop completes. A cancelled pop
 * never completes, so after "Keep editing" the button was dead (or the bar
 * left bare over the headerless tabs and Darkroom), and the swipe back is
 * off on this screen, so Share was the only way out.
 *
 * So the header never shows the system's button on this screen
 * (headerBackVisible: false, which also keeps it from coming back beside
 * this one), and draws this one in its place: React Navigation's own
 * drawing of the platform's chevron, bare, in the header's ink, as Search's
 * arrow is (src/navigation/SearchArrow.tsx). A tap is a navigation action
 * from JS, never a native pop, so nothing native is ever held and
 * cancelled: it goes back as Discard and Share always have, which never
 * stuck. The question is still asked by the guard below (usePreventRemove),
 * which also answers every other way the screen can be removed (Android's
 * back, a link): leave at once with nothing written, ask with words
 * written, hold only while the film is developed, which always ends.
 */

/** The props the stack's header hands its left side. */
interface HeaderSideProps {
  tintColor?: string;
}

/** Whatever can go back: the screen's own navigation. */
interface CanGoBack {
  isFocused(): boolean;
  canGoBack(): boolean;
  goBack(): void;
}

/**
 * Back from New post: to the screen it was opened over (the Post tab, the
 * Darkroom, On this day or That night's picker), or Home when it is the
 * first screen. Either way the guard hears it first, and asks if there is
 * something to lose.
 *
 * Only while New post is in front. A second quick tap lands on a header
 * that is still drawn as the screen goes, and React Navigation takes a
 * "back" from a screen already gone as a back from whatever is in front
 * now: the Darkroom, or the picker, would go too. The system's button was
 * kept to one pop the same way.
 */
export function leaveCompose(navigation: CanGoBack): void {
  if (!navigation.isFocused()) return;
  if (navigation.canGoBack()) navigation.goBack();
  else router.replace("/(tabs)");
}

/**
 * The chevron, pressed as the header's own is (it dims under a finger), with
 * room around it for a thumb. The chevron is the picture only; the press is
 * this button's, named "Back" to VoiceOver as the system's is.
 */
export function ComposeBackButton({ tintColor, onPress }: HeaderSideProps & { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel="Back"
      testID="compose-back"
    >
      <View pointerEvents="none" style={styles.chevron} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <HeaderBackButton displayMode="minimal" tintColor={tintColor ?? (colors.ink as unknown as string)} />
      </View>
    </Pressable>
  );
}

/** The header's left side with the way back on it, going back from this screen (the stack calls it with the header's tint). */
export function composeHeaderLeft(navigation: CanGoBack) {
  return ({ tintColor }: HeaderSideProps) => <ComposeBackButton tintColor={tintColor} onPress={() => leaveCompose(navigation)} />;
}

/** The header's left side with nothing on it: no system button either, as headerBackVisible is off. */
export function noHeaderLeft() {
  return null;
}

/** Discard this post? Asked only when there are words to lose. */
function askToDiscard(discard: () => void): void {
  showAlert("Discard this post?", "Your caption and location will be lost.", [
    { text: "Keep editing", style: "cancel" },
    { text: "Discard", style: "destructive", onPress: discard },
  ]);
}

/**
 * New post's way back, for the screen as it stands: the header's button
 * while the post can be edited (hidden while it develops, and once it is
 * posted and on its way Home), and the guard on every way out.
 */
export function useComposeBack({ phase, written, guard }: { phase: ComposePhase; written: boolean; guard: ShareGuard }): void {
  const navigation = useNavigation();
  usePreventRemove(leaving({ phase, share: guard.state, written }) !== "leave", ({ data }) => {
    // Read again at the moment of leaving: the guard changes in Share's tap, before React renders.
    const now = leaving({ phase, share: guard.state, written });
    if (now === "leave") navigation.dispatch(data.action);
    else if (now === "ask") askToDiscard(() => navigation.dispatch(data.action));
    // "hold": the film is being developed. The screen goes by itself once
    // the outbox has the post, or the header's button comes back with Share.
  });
  // Before the screen is drawn, so the header never shows a frame without its way back, or with the system's.
  useLayoutEffect(() => {
    navigation.setOptions({
      headerBackVisible: false,
      headerLeft: backOffered(phase) ? composeHeaderLeft(navigation) : noHeaderLeft,
    });
  }, [navigation, phase]);
}

const styles = StyleSheet.create({
  button: { justifyContent: "center" },
  // The stack header's chevron dims to this under a finger (React Navigation's header buttons).
  pressed: { opacity: 0.3 },
  // React Navigation draws the iOS chevron with 8 points before, above and below it, and 22 after it:
  // room for a label that is never drawn here (displayMode "minimal"). On iOS 26 the bar sets this
  // button on glass, so 14 of the 22 are given back and the chevron sits in the middle of its glass,
  // as the system's does. Android's arrow has the same room on every side already.
  chevron: Platform.OS === "ios" ? { marginEnd: -14 } : {},
});
