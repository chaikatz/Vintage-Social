import React, { useEffect, useState } from "react";
import { AppState, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { colors, spacing, type } from "@/theme";
import { describeSlugProblem, slugFromInput } from "@/utils/inviteLink";

/** What the Invitation field says of something pasted that is not one. */
export const NOT_AN_INVITATION = "That isn’t an invitation link or code.";

/**
 * The code in something pasted: the full link, the app's own scheme, or
 * the ending alone, as the field itself reads what is typed into it. Null
 * for anything the database could not take.
 */
export function pastedCode(text: string): string | null {
  const slug = slugFromInput(text);
  return slug && !describeSlugProblem(slug) ? slug : null;
}

type Props = {
  /** Whether the Invitation field is empty: Paste is offered only then. */
  empty: boolean;
  /** A code read from what was pasted, for the field. */
  onCode: (code: string) => void;
  /** What was pasted is not an invitation: the words for the field. */
  onRefused: (why: string) => void;
};

/**
 * Paste, under the Invitation field, on the iPhone only.
 *
 * Someone who opened an invitation in Safari before the app was installed
 * copied it there (the web page's Copy), and lands on an empty card. Paste
 * puts the copied link into the field with one tap.
 *
 * Nothing is read from the pasteboard but on that tap. Before it, the card
 * asks iOS only whether there is text there at all (UIPasteboard.hasStrings),
 * which reads nothing and asks nothing. From iOS 16 the tap is the system's
 * own Paste control, which needs no permission; on iOS 15 a printed Paste
 * reads the pasteboard as it is tapped.
 *
 * Nowhere else. On the web the same calls read the clipboard and ask the
 * browser's permission (navigator.clipboard.read), so on every platform but
 * iOS this is nothing, and calls nothing.
 */
export function PasteInvitation(props: Props) {
  if (Platform.OS !== "ios") return null;
  return <PasteOnIPhone {...props} />;
}

function PasteOnIPhone({ empty, onCode, onRefused }: Props) {
  // Whether there is text to paste: asked as the card opens, and each time
  // the app comes back to the front (from Safari, with the link copied).
  const [hasText, setHasText] = useState(false);
  useEffect(() => {
    let live = true;
    const look = () => {
      Clipboard.hasStringAsync()
        .then((yes) => {
          if (live) setHasText(yes);
        })
        .catch(() => undefined);
    };
    look();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") look();
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, []);

  if (!empty || !hasText) return null;

  const take = (text: string) => {
    const code = pastedCode(text);
    if (code) onCode(code);
    else onRefused(NOT_AN_INVITATION);
  };

  return (
    <View style={styles.row}>
      {Clipboard.isPasteButtonAvailable ? (
        <Clipboard.ClipboardPasteButton
          acceptedContentTypes={["plain-text"]}
          displayMode="labelOnly"
          cornerStyle="capsule"
          foregroundColor={colors.ink as unknown as string}
          backgroundColor={colors.paper as unknown as string}
          // 44 points tall to the finger, as the word below it is: UIPasteControl fills its bounds and no more.
          style={{ width: 120, height: 44 }}
          onPress={(d) => d.type === "text" && take(d.text)}
        />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Paste"
          style={styles.word}
          onPress={() => void Clipboard.getStringAsync().then(take, () => undefined)}
        >
          <Text style={styles.label}>Paste</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Just under the field's rule, before the next field's label.
  row: { alignItems: "flex-start", marginTop: -spacing.sm, marginBottom: spacing.lg },
  word: { minHeight: 44, justifyContent: "center", paddingRight: spacing.lg },
  label: {
    fontFamily: type.mono,
    fontSize: 11,
    letterSpacing: 2.4,
    textTransform: "uppercase",
    color: colors.ink,
  },
});
