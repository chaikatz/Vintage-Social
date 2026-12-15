import React, { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDebounced } from "@/hooks/useDebounced";
import { Screen } from "@/components/Screen";
import { TextField } from "@/components/TextField";
import { Button } from "@/components/Button";
import { LoadFailed } from "@/components/LoadFailed";
import { NamedWords } from "@/components/MemberText";
import { colors, spacing, type } from "@/theme";
import { USERNAME_NOT_READY, changeUsername, fetchMyUsername, usernameFree } from "@/api/profiles";
import { useSession } from "@/providers/SessionProvider";
import { showAlert } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { normalizeUsername, validateUsername } from "@/utils/validation";
import {
  USERNAME_REFUSALS,
  USERNAME_SCREEN,
  afterUsernameChange,
  canSendUsername,
  confirmChangeWords,
  keptUntil,
  typedUsernameProblem,
  usernameHint,
} from "@/utils/usernameChange";

// A row that breaks this screen breaks only this screen, with the way back on its
// page as well as in its header (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/**
 * Changing your username (migration 0056), from Settings' Username row.
 *
 * The name you have, the field for a new one (checked against the rule as
 * you type, lowercased as you type it), and the rule itself: at most one
 * change every 14 days; the name you leave kept for you for 14 days, so
 * nobody else can take it, links to it still open your profile, and you
 * can go back to it; after that anyone can take it. While a name is kept
 * for you, the way back to it, with until when. The server decides each
 * change (public.change_username) and says why in its own words when it
 * refuses one: taken, reserved, or not yet (with the day).
 *
 * After a change, everything the phone keeps under the old name is read
 * again (src/utils/usernameChange.ts, afterUsernameChange), and the
 * session's own profile with it: the Profile tab's title, Settings, and
 * every row that names you.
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
  const [busy, setBusy] = useState(false);
  // Checked and set in the tap itself: a second tap while a change is on its way asks nothing more.
  const working = useRef(false);

  const change = async (next: string) => {
    if (!status || working.current) return;
    working.current = true;
    setBusy(true);
    const old = status.username;
    try {
      await changeUsername(next);
    } catch (err) {
      showAlert("Couldn’t change it", errorMessage(err, "Your username is as it was. Try again in a moment."));
      // A change made meanwhile from another phone, or the wait begun: the page says how things stand now.
      void statusQ.refetch();
      working.current = false;
      setBusy(false);
      return;
    }
    // Changed: nothing the phone keeps under the old name is shown again.
    void afterUsernameChange(queryClient, old);
    await refreshProfile().catch(() => false);
    working.current = false;
    setBusy(false);
    router.back();
  };

  const name = normalizeUsername(typed);
  // Whether the name is free, asked once the typing stops: nobody has it, and it is not held for another member.
  // Only a sign of what Save would be told: the reserved words and a house account's name are the server's to say.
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

  const ask = () => {
    if (!status || !sendable) return;
    if (name === status.held) {
      askBack();
      return;
    }
    showAlert("Change your username?", confirmChangeWords(status.username), [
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
        {statusQ.isFetched ? <Text style={styles.body}>{USERNAME_NOT_READY}</Text> : null}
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
          <TextField
            label="New username"
            value={typed}
            onChangeText={(text) => setTyped(text.toLowerCase())}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            maxLength={24}
            returnKeyType="done"
            onSubmitEditing={ask}
            editable={!busy}
            error={typedUsernameProblem(typed) ?? (taken ? USERNAME_REFUSALS.taken : null)}
            hint={USERNAME_SCREEN.rule}
            accessibilityLabel="New username"
            accessibilityHint={USERNAME_SCREEN.rule}
          />
          <Button title="Save" onPress={ask} disabled={!sendable} loading={busy} />

          {status.held && status.held_until ? (
            <View style={styles.back}>
              <Pressable onPress={askBack} disabled={busy} style={styles.backHit} accessibilityRole="button">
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
});
