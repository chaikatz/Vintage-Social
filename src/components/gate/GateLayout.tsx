import React from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import Feather from "@expo/vector-icons/Feather";
import { colors, spacing, type } from "@/theme";
import { Wordmark } from "@/components/Wordmark";
import { backFromDoor } from "./door";

/**
 * The ground every signed-out screen stands on.
 *
 * Inside VINTAGE the chrome recedes and the photographs carry the screen.
 * Out here there are no photographs of yours yet, so the app introduces
 * itself the way the landing page does: the page (cream, or black in
 * Dark), ink, the wordmark tracked wide, letterspaced capitals on the
 * buttons. These screens hide
 * the navigation header and carry their own back mark, because a grey iOS
 * bar across the top would break the object.
 */
export function GateLayout({
  children,
  back = true,
  scroll = true,
  contentStyle,
}: {
  children: React.ReactNode;
  back?: boolean;
  scroll?: boolean;
  contentStyle?: ViewStyle;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const body = (
    <View style={[styles.body, { paddingBottom: insets.bottom + spacing.xl }, contentStyle]}>
      {children}
    </View>
  );

  return (
    <View style={styles.root}>
      <StatusBar style="auto" />
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        // Only the fixed page is lifted by the avoider. The scrolling page
        // meets the keyboard itself (below): shrunk by the avoider, a page
        // built to fill the screen exactly (Sign in's flexible gap) reflowed
        // mid-keyboard, became scrollable for the first time, and was left
        // at its bottom with the fields gone off the top.
        enabled={!scroll}
      >
        {scroll ? (
          <ScrollView
            contentContainerStyle={[styles.scroll, { paddingTop: insets.top + spacing.xxl }]}
            // Still when it all fits, as the landing is: the waiting screen
            // moved to this scrolling page (for the largest text sizes) and
            // rubber-banded on iOS where it used to sit still. It scrolls,
            // and bounces, whenever its words are taller than the screen.
            alwaysBounceVertical={false}
            keyboardShouldPersistTaps="handled"
            // The keyboard adds room under the page instead of shrinking it,
            // so nothing reflows. A field it would cover is lifted just
            // above it; one already in view stays where it is.
            automaticallyAdjustKeyboardInsets
            showsVerticalScrollIndicator={false}
          >
            {body}
          </ScrollView>
        ) : (
          <View style={[styles.fill, { paddingTop: insets.top + spacing.xxl }]}>{body}</View>
        )}
      </KeyboardAvoidingView>

      {back ? (
        <Pressable
          style={[styles.back, { top: insets.top + spacing.sm }]}
          hitSlop={14}
          onPress={() => backFromDoor(router)}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Feather name="chevron-left" size={22} color={colors.ink as unknown as string} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** The title block: an eyebrow in capitals, the wordmark, a struck rule. */
export function GateHeading({
  eyebrow,
  title,
  blurb,
  script = false,
}: {
  eyebrow?: string;
  title: string;
  blurb?: string;
  /** Set the title as the wordmark — the serif, tracked wide, as on the landing page. */
  script?: boolean;
}) {
  return (
    <View style={styles.heading}>
      {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
      {script ? (
        <Wordmark size={34} lineHeight={44} tracking={9} rule={24} gap={spacing.md} style={styles.script} />
      ) : (
        <>
          <Text style={styles.title}>{title}</Text>
          <View style={styles.rule} />
        </>
      )}
      {blurb ? <Text style={styles.blurb}>{blurb}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper },
  fill: { flex: 1 },
  scroll: { flexGrow: 1 },
  body: { flex: 1, paddingHorizontal: spacing.xl + spacing.xs },
  back: { position: "absolute", left: spacing.md },

  heading: { alignItems: "center", marginBottom: spacing.xl },
  eyebrow: {
    fontFamily: type.mono,
    fontSize: 10,
    letterSpacing: 3,
    textTransform: "uppercase",
    color: colors.inkFaint,
  },
  script: { marginTop: spacing.sm },
  title: {
    fontFamily: type.serif,
    fontSize: 26,
    letterSpacing: 0.5,
    color: colors.ink,
    marginTop: spacing.sm,
  },
  rule: {
    height: 1,
    width: 24,
    backgroundColor: colors.ink,
    opacity: 0.85,
    marginTop: spacing.md,
  },
  blurb: {
    fontFamily: type.serif,
    fontSize: 14,
    lineHeight: 22,
    color: colors.inkSoft,
    textAlign: "center",
    marginTop: spacing.lg,
    maxWidth: 300,
  },
});
