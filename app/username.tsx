import React, { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDebounced } from "@/hooks/useDebounced";
import { Screen } from "@/components/Screen";
import { TextField } from "@/components/TextField";
import { Button } from "@/components/Button";
import { LoadFailed } from "@/components/LoadFailed";
import { Bone } from "@/components/Skeleton";
import { NamedWords } from "@/components/MemberText";
import { colors, radii, spacing, type } from "@/theme";
import { USERNAME_NOT_READY, changeUsername, fetchMyUsername, usernameFree } from "@/api/profiles";
import { useSession } from "@/providers/SessionProvider";
import { showAlert } from "@/utils/alert";
import { normalizeUsername, validateUsername } from "@/utils/validation";
import {
  USERNAME_REFUSALS,
  USERNAME_SCREEN,
  afterUsernameChange,
  canSendUsername,
  changeRefusalWords,
  confirmChangeWords,
  keptUntil,
  shownUsernameProblem,
  spokenUsernameProblem,
  statusAfterChange,
  usernameHint,
  waiting,
  type UsernameChanged,
  type UsernameStatus,
} from "@/utils/usernameChange";

// A row that breaks this screen breaks only this screen, with the way back on its
// page as well as in its header (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/**
 * Changing your username (migration 0056), from Settings' Username row.
 *
 * The name you have, the field for a new one (checked against the rule as
 * you type, lowercased as you type it, "too short" and a dot last only
 * once the typing stops or you leave the field, and each of its words
 * said aloud as it appears, a dot last only once you leave it), and the rule
 * itself: at most one change every 14 days; the name you leave kept for
 * you for 14 days, so nobody else can take it, links to it still open
 * your profile in an up-to-date app, and you can go back to it; after
 * that anyone can take it. While the 14 days run there is no field: the
 * line under your name says the day the next change can be made. While
 * a name is kept for you, the way back to it, with until when, at any
 * time. The server decides each change (public.change_username) and says
 * why in its own words when it refuses one: taken, reserved, or not yet
 * (with the day, said in your own time: changeRefusalWords).
 *
 * After a change, Settings' row says the new name at once (the change's
 * own answer), everything the phone keeps under the old name is read
 * again (src/utils/usernameChange.ts, afterUsernameChange), and the
 * session's own profile with it, read afresh rather than joined to a read
 * that left before the change: the Profile tab's title, Settings, and
 * every row that names you. Then back to Settings, unless you have gone
 * elsewhere meanwhile.
 */
export default function ChangeUsername() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session, refreshProfile } = useSession();
  const userId = session?.user?.id ?? "";
  const statusQ = useQuery({
    queryKey: ["my-username", userId],
    queryFn: fetchMyUsername,
    enabled: Boolean(userId),
  });
  const status = statusQ.data ?? null;
  const [typed, setTyped] = useState("");
  // Whether the member has left the field (or pressed Done, which leaves it): a dot last is said then, never while
  // "elena." may still be on its way to "elena.m".
  const [finished, setFinished] = useState(false);
  const [busy, setBusy] = useState(false);
  // Checked and set in the tap itself: a second tap while a change is on its way asks nothing more.
  const working = useRef(false);
  // Whether this page is the one in front: a change that finishes after the member has gone back leaves where they
  // went as it is, rather than going back a second time.
  const front = useRef(false);
  useFocusEffect(
    useCallback(() => {
      front.current = true;
      return () => {
        front.current = false;
      };
    }, []),
  );

  const change = async (next: string) => {
    if (!status || working.current) return;
    working.current = true;
    setBusy(true);
    const old = status.username;
    let changed: UsernameChanged;
    try {
      changed = await changeUsername(next);
    } catch (err) {
      showAlert("Couldn’t change it", changeRefusalWords(err, "Your username is as it was. Try again in a moment."));
      // A change made meanwhile from another phone, or the wait begun: the page says how things stand now.
      void statusQ.refetch();
      working.current = false;
      setBusy(false);
      return;
    }
    // Changed: Settings' row says the new name at once, and nothing the phone keeps under the old name is shown again.
    queryClient.setQueryData<UsernameStatus | null>(["my-username", userId], (prev) => statusAfterChange(prev, changed));
    void afterUsernameChange(queryClient, old);
    // Read after the change, not joined to a read already on its way from before it.
    await refreshProfile({ fresh: true }).catch(() => false);
    working.current = false;
    setBusy(false);
    if (!front.current) return;
    if (router.canGoBack()) router.back();
    else router.replace("/settings");
  };

  const name = normalizeUsername(typed);
  // Whether the name is free, asked once the typing stops: nobody has it, and it is not held for another member.
  // Only a sign of what Save would be told: the reserved words and a house account's or an admin's name are the
  // server's to say.
  const settled = useDebounced(name, 400);
  const askFree =
    status != null && status.can_change && settled === name && validateUsername(name) == null && name !== status.username && name !== status.held;
  const freeQ = useQuery({
    queryKey: ["username-free", settled],
    queryFn: () => usernameFree(settled),
    enabled: askFree,
    staleTime: 15_000,
  });
  const taken = askFree && freeQ.data === false;
  const sendable = status != null && canSendUsername(typed, status) && !taken && !busy;
  const problem = status
    ? (shownUsernameProblem(typed, settled, status.held, { finished }) ?? (taken ? USERNAME_REFUSALS.taken : null))
    : null;
  // Said aloud as it appears: VoiceOver reads the words under a field only when it comes to them. A dot last only
  // once the member has left the field.
  const spoken = spokenUsernameProblem(problem, typed, finished);
  useEffect(() => {
    if (spoken) AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken]);

  const ask = () => {
    if (!status || !sendable) return;
    if (name === status.held) {
      askBack();
      return;
    }
    showAlert("Change your username?", confirmChangeWords(status.username, name), [
      { text: "Change", onPress: () => void change(name) },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  const askBack = () => {
    if (!status?.held) return;
    const held = status.held;
    showAlert(
      "Go back to your old username?",
      "The name you have now is not kept for you: anyone can take it at once. Your next change waits for the same day as before.",
      [
        { text: "Go back", onPress: () => void change(held) },
        { text: "Cancel", style: "cancel" },
      ],
    );
  };

  if (statusQ.isError && !status) {
    return (
      <Screen padded={false}>
        <LoadFailed what="your username" onRetry={() => statusQ.refetch()} />
      </Screen>
    );
  }

  if (!status) {
    return (
      <Screen scroll>
        {statusQ.isFetched ? (
          <Text style={styles.body}>{USERNAME_NOT_READY}</Text>
        ) : (
          // Still asking: the page's shape, the line and the field, rather than a blank page.
          <View style={styles.waiting}>
            <Bone style={styles.boneNow} />
            <Bone style={styles.boneHint} />
            <Bone style={styles.boneField} />
          </View>
        )}
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <Text style={styles.now}>
        <NamedWords words={(name) => `Your username is ${name}.`} name={status.username} size={15} />
      </Text>
      <Text style={styles.hint}>{usernameHint(status)}</Text>

      {status.can_change ? (
        <>
          {/* While the 14 days run there is nothing to fill in: the line above says the day the next change can be
              made, and the way back to a name kept stays below. */}
          {waiting(status) ? null : (
            <>
              <TextField
                label="New username"
                value={typed}
                onChangeText={(text) => setTyped(text.toLowerCase())}
                onFocus={() => setFinished(false)}
                onBlur={() => setFinished(true)}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                spellCheck={false}
                maxLength={24}
                returnKeyType="done"
                onSubmitEditing={ask}
                editable={!busy}
                error={problem}
                hint={USERNAME_SCREEN.rule}
                accessibilityLabel="New username"
                accessibilityHint={USERNAME_SCREEN.rule}
              />
              <Button title="Save" onPress={ask} disabled={!sendable} loading={busy} />
            </>
          )}

          {status.held && status.held_until ? (
            <View style={styles.back}>
              <Pressable
                onPress={askBack}
                disabled={busy}
                style={styles.backHit}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy }}
              >
                <Text style={styles.backText}>
                  <NamedWords words={(name) => `Go back to ${name}`} name={status.held} size={15} />
                </Text>
              </Pressable>
              <Text style={styles.hint}>{keptUntil(status.held_until)}</Text>
            </View>
          ) : null}
        </>
      ) : null}

      <View style={styles.rules}>
        <Text style={styles.body}>{USERNAME_SCREEN.hold}</Text>
        <Text style={styles.body}>{USERNAME_SCREEN.after}</Text>
        <Text style={styles.body}>{USERNAME_SCREEN.link}</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  now: { fontSize: 15, color: colors.ink, marginTop: spacing.xl },
  hint: { ...type.caption, marginTop: spacing.xs, marginBottom: spacing.lg, lineHeight: 18 },
  back: { marginTop: spacing.lg },
  // 44 points tall to the finger, as Settings' links under a setting are.
  backHit: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  backText: { fontSize: 15, color: colors.accent },
  rules: { marginTop: spacing.xl, gap: spacing.md },
  body: { ...type.caption, lineHeight: 19 },
  // The skeleton while the username is read: the line, the hint under it, and the field.
  waiting: { marginTop: spacing.xl, gap: spacing.sm },
  boneNow: { width: 200, height: 15 },
  boneHint: { width: 150, height: 12, marginBottom: spacing.lg },
  boneField: { height: 42, borderRadius: radii.sm },
});
