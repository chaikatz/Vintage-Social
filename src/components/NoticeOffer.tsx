import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, spacing, type } from "@/theme";
import { showAlert } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { onReturnFromBackground } from "@/utils/appReturn";
import { askForNotices, noticePermission } from "@/utils/push";
import { localDay, offerState, onNoticesAsked, readNoticeAsk, recordOffer, writeNoticeAsk } from "@/utils/noticeAsk";

/**
 * The offer to hear about things as they happen: a printed card with one
 * button, Continue, which puts the phone's own question. No way to put it
 * away, as App Review asks of what comes before the system's question;
 * how often it is offered, and for how long, is src/utils/noticeAsk.ts.
 *
 * Three moments: after a first post (Home), in Activity, and on
 * Invitations after an invitation is sent. Each says what would be heard
 * there. Nothing is drawn unless an offer is up.
 */

export type NoticeMoment = "first-post" | "invitation" | "activity";

const SAID: Record<NoticeMoment, { title: string; body: string }> = {
  "first-post": {
    title: "Hear when someone likes it.",
    body: "A name and what happened, nothing more. Likes arrive at most once every half hour.",
  },
  activity: {
    title: "Hear about this as it happens.",
    body: "A name and what happened, nothing more. Likes arrive at most once every half hour.",
  },
  invitation: {
    title: "Hear when they join.",
    body: "One notice when someone joins with your invitation. A name and what happened, nothing more.",
  },
};

/** What each member's offer was when last looked at, so a card drawn after a look starts as it found it. */
const lastUp = new Map<string, boolean>();

/**
 * Whether an offer is up for this member now. Read on arrival, on each
 * return to the app, and once the phone has been asked, from anywhere. An
 * offer that starts is written down as it starts, so it stays up for the
 * rest of the day and counts once, wherever else it is shown. `wanted`
 * false reads nothing and starts nothing: a screen with something more
 * pressing to show keeps the offer for another day. `mayStart` false, for
 * a screen kept mounted out of view, still shows an offer already up
 * today but starts none: one started unseen would spend one of the three.
 * Looked at again when it turns true.
 */
export function useNoticeOffer(userId: string, wanted = true, mayStart = true): boolean {
  const [up, setUp] = useState(() => wanted && lastUp.get(userId) === true);
  useEffect(() => {
    if (!userId || !wanted) {
      setUp(false);
      return;
    }
    let live = true;
    const look = () => {
      void noticePermission().then(({ status, canAskAgain }) => {
        if (!live) return;
        const today = localDay(new Date());
        const rec = readNoticeAsk(userId);
        const state = offerState(rec, status, canAskAgain, today);
        if (state === "start" && !mayStart) {
          // Out of view: nothing started, nothing written, nothing drawn.
          lastUp.set(userId, false);
          setUp(false);
          return;
        }
        if (state === "start") writeNoticeAsk(userId, recordOffer(rec, today));
        lastUp.set(userId, state !== "none");
        setUp(state !== "none");
      });
    };
    look();
    const stopAsked = onNoticesAsked(look);
    const stopReturn = onReturnFromBackground(look);
    return () => {
      live = false;
      stopAsked();
      stopReturn();
    };
  }, [userId, wanted, mayStart]);
  return up;
}

export function NoticeOffer({ userId, moment }: { userId: string; moment: "first-post" | "invitation" | "activity" }) {
  const up = useNoticeOffer(userId);
  const [asking, setAsking] = useState(false);
  const askingRef = useRef(false);
  if (!up) return null;

  const ask = async () => {
    if (askingRef.current) return;
    askingRef.current = true;
    setAsking(true);
    try {
      // The phone answers; either answer ends the offer, here and everywhere else it is up.
      await askForNotices(userId);
    } catch (err) {
      showAlert("Couldn’t turn on notifications", errorMessage(err, "Nothing changed. Try again in a moment."));
    } finally {
      askingRef.current = false;
      setAsking(false);
    }
  };

  const said = SAID[moment];
  return (
    <NoticeCard eyebrow="NOTICES" title={said.title} body={said.body} testID={`notice-offer-${moment}`}>
      <CardButton title="Continue" hint="Asks to send you notifications." busy={asking} onPress={() => void ask()} />
    </NoticeCard>
  );
}

/**
 * A note to the member printed among the posts: an eyebrow in the
 * typewriter face, a line in the serif, a few plain words, and what can be
 * done about it. The notice offer's, and Home's other notes' (Your first
 * three, the policy's news), so they read as one kind of thing.
 */
export function NoticeCard({
  eyebrow,
  title,
  body,
  testID,
  extra,
  children,
}: {
  eyebrow: string;
  title: string;
  body: string;
  testID?: string;
  /** Drawn under the words, above the buttons. */
  extra?: React.ReactNode;
  /** The buttons. */
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.card} testID={testID}>
      <Text style={styles.eyebrow}>{eyebrow}</Text>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.body}>{body}</Text>
      {extra}
      {children ? <View style={styles.actions}>{children}</View> : null}
    </View>
  );
}

/**
 * A note's button: the app's one dark button, or a quiet one in words
 * alone, each a full 44 points to press, with a hint for VoiceOver of
 * what it does.
 */
export function CardButton({
  title,
  hint,
  onPress,
  quiet = false,
  busy = false,
}: {
  title: string;
  hint?: string;
  onPress: () => void;
  quiet?: boolean;
  busy?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={hint}
      accessibilityState={{ disabled: busy, busy }}
      style={({ pressed }) => [styles.button, quiet ? styles.buttonQuiet : styles.buttonMain, pressed && styles.pressed]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={quiet ? colors.ink : colors.onShutter} />
      ) : (
        <Text style={[styles.buttonText, quiet ? styles.buttonTextQuiet : styles.buttonTextMain]}>{title}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
    padding: spacing.lg,
    backgroundColor: colors.paperRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
  },
  eyebrow: { fontFamily: type.mono, fontSize: 10, letterSpacing: 2, color: colors.accent },
  title: { fontFamily: type.serif, fontSize: 19, lineHeight: 25, color: colors.ink, marginTop: spacing.sm },
  body: { ...type.caption, marginTop: spacing.xs },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm, marginTop: spacing.md },
  button: {
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonMain: { backgroundColor: colors.shutter, borderColor: colors.shutter },
  buttonQuiet: { backgroundColor: "transparent", borderColor: "transparent", paddingHorizontal: spacing.sm },
  pressed: { opacity: 0.75 },
  buttonText: { fontSize: 14, fontWeight: "600", letterSpacing: 0.3 },
  buttonTextMain: { color: colors.onShutter },
  buttonTextQuiet: { color: colors.ink },
});
