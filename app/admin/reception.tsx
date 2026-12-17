import React, { useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import * as Haptics from "expo-haptics";
import { useKeepAwake } from "expo-keep-awake";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/providers/SessionProvider";
import { Screen } from "@/components/Screen";
import { UserRow } from "@/components/UserRow";
import { Button } from "@/components/Button";
import { LoadFailed } from "@/components/LoadFailed";
import { KEYBOARD_DONE } from "@/components/KeyboardDone";
import { AdmissionCard } from "@/components/keys/AdmissionCard";
import { CardScanner } from "@/components/keys/CardScanner";
import { admitByCode, admitMember, createEvent, fetchEvents } from "@/api/keys";
import { fetchMembers } from "@/api/moderation";
import { useDebounced } from "@/hooks/useDebounced";
import { showAlert, showPrompt } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import {
  admissionWords,
  eveningDate,
  eveningLine,
  holderName,
  isDoorCode,
  notOurCard,
  todayIso,
  type ShownAdmission,
} from "@/utils/keys";
import type { Admission, ClubEvent } from "@/types/keys";
import type { ProfileRow } from "@/types/db";
import { colors, radii, spacing, type } from "@/theme";

// A row that breaks this page breaks only this page, with the way back on
// it as well as in the header: opened from a link, an admin page is the
// first in its stack and has no back button (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/** The second of two ticks comes this long after the first. */
const SECOND_TICK_MS = 150;

/** A search by name asks the server from this many letters. */
const NAME_FROM = 2;

/**
 * Reception (0057): admins admitting members at one of the club's
 * evenings. The host chooses tonight's evening (or makes one), then holds
 * up the member's Wallet card to the camera. Reception shows the
 * member's portrait, large, to compare with the face in front of them,
 * their first name, and one quiet line; one light tick for a member let
 * in, two for anything that needs a look ("Already in since 21:14", a key
 * reported lost, a card we don't know), always in amber, never red. Each
 * member is admitted once an evening: the database decides, even with two
 * hosts at once. Without a card, the host finds the member by name, and
 * admits them by hand once they have compared their face with their
 * portrait.
 *
 * A code that is not one of ours is answered here and never sent. The
 * screen stays awake while Reception is open.
 */
export default function Reception() {
  const router = useRouter();
  // Opened by a link by someone who is not an admin: nothing is read for
  // them, and they are sent home below.
  const { isAdmin, profileLoaded } = useSession();
  const queryClient = useQueryClient();
  useKeepAwake("reception");
  const events = useQuery({
    queryKey: ["admin-events"],
    queryFn: fetchEvents,
    enabled: isAdmin,
  });
  const [q, setQ] = useState("");
  const settledQ = useDebounced(q, 250);
  // Under the Members screen's own key once there is a name to look for: a shorter one is asked of nobody, under a key
  // of its own, so the empty answer never stands in for the Members screen's newest fifty.
  const asked = settledQ.trim().length < NAME_FROM ? null : settledQ;
  const members = useQuery({
    queryKey: ["admin-members", asked],
    queryFn: () => (asked === null ? Promise.resolve([]) : fetchMembers(asked)),
    enabled: isAdmin,
    placeholderData: keepPreviousData,
  });
  // The evening chosen: undefined until the host chooses, when tonight's alone is taken; null for none.
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const [admission, setAdmission] = useState<ShownAdmission | null>(null);
  const [busy, setBusy] = useState(false);
  // Each result shown afresh, so the page brings it into view.
  const [shown, setShown] = useState(0);
  const scroll = useRef<ScrollView>(null);
  const secondTick = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (secondTick.current != null) clearTimeout(secondTick.current);
    },
    [],
  );

  const create = useMutation({
    mutationFn: ({ name, heldOn }: { name: string; heldOn: string }) => createEvent(name, heldOn),
    onSuccess: (event) => {
      queryClient.setQueryData<ClubEvent[] | null>(["admin-events"], (old) => [event, ...(old ?? []).filter((e) => e.id !== event.id)]);
      setChosen(event.id);
      return queryClient.invalidateQueries({ queryKey: ["admin-events"] });
    },
    onError: (err) => showAlert("Couldn’t add the evening", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });

  const list = events.data;
  const today = todayIso();
  const tonight = list ? list.filter((e) => e.held_on === today) : [];
  // Tonight's evening, alone today and nothing chosen yet: taken, and kept as chosen, so an evening that runs past
  // midnight stays on screen when the date turns.
  const taken = chosen === undefined && tonight.length === 1 ? tonight[0].id : null;
  useEffect(() => {
    if (taken !== null) setChosen(taken);
  }, [taken]);

  // After every hook: a member who is not an admin never sees this, even from a link.
  if (profileLoaded && !isAdmin) return <Redirect href="/(tabs)" />;

  const eventId = chosen !== undefined ? chosen : taken;
  const event = list?.find((e) => e.id === eventId) ?? null;
  const count = admission?.admitted ?? event?.admitted ?? 0;

  /** One light tick for a member let in; two for anything that needs a look. Quietly nothing where there is none. */
  const tick = (times: 1 | 2) => {
    if (Platform.OS === "web") return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    if (times === 2) {
      secondTick.current = setTimeout(() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      }, SECOND_TICK_MS);
    }
  };

  const show = (a: ShownAdmission) => {
    setAdmission(a);
    setShown((n) => n + 1);
    tick(admissionWords(a).attention ? 2 : 1);
  };

  const admitted = (a: Admission) => {
    show(a);
    return queryClient.invalidateQueries({ queryKey: ["admin-events"] });
  };

  // A card held up to the camera. Ours are read by the server; anything else is answered here and never sent.
  const scan = (text: string) => {
    if (!event || busy || admission) return;
    if (!isDoorCode(text)) {
      show(notOurCard(count));
      return;
    }
    setBusy(true);
    admitByCode(event.id, text.trim().toUpperCase())
      .then((a) => {
        setBusy(false);
        return admitted(a);
      })
      .catch((err) => {
        // The camera stays off until the host has read this: the same card, still in the frame, is not sent again
        // behind it, and on a poor signal the alerts never pile up.
        showAlert("Couldn’t check the card", errorMessage(err, "Nothing was recorded. Try again in a moment."), [
          { text: "OK", onPress: () => setBusy(false) },
        ]);
      });
  };

  const admitByHand = (member: ProfileRow) => {
    if (!event || busy) return;
    setBusy(true);
    admitMember(event.id, member.id)
      .then((a) => {
        setQ("");
        return admitted(a);
      })
      .catch((err) => {
        showAlert("Couldn’t admit them", errorMessage(err, "Nothing was recorded. Try again in a moment."));
      })
      .finally(() => setBusy(false));
  };

  const askAdmit = (member: ProfileRow) =>
    showAlert(`Admit ${holderName(member)}?`, "Compare their face with their portrait first.", [
      { text: "Admit", onPress: () => admitByHand(member) },
      { text: "Cancel", style: "cancel" },
    ]);

  const next = () => {
    setAdmission(null);
    scroll.current?.scrollTo({ y: 0, animated: true });
  };

  const newEvening = () =>
    showPrompt("A new evening", "Its name, as hosts will see it.", (name) =>
      showPrompt(
        "Which day?",
        "Year, month and day, like 2026-12-19.",
        (typed) => {
          const heldOn = eveningDate(typed);
          if (heldOn === null) return showAlert("Not a date we can use", "Write it as year, month and day, like 2026-12-19.");
          create.mutate({ name, heldOn });
        },
        todayIso(),
      ),
    );

  const changeEvening = () => {
    setChosen(null);
    setAdmission(null);
    setQ("");
  };

  const found = asked !== null && q.trim().length >= NAME_FROM ? (members.data ?? []).filter((m) => m.status === "approved" && m.is_house !== true) : [];
  const searched = asked !== null && q.trim().length >= NAME_FROM && members.isFetched && !members.isPlaceholderData && !members.isFetching;

  return (
    <Screen padded={false}>
      <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {list === null ? (
          <Text style={styles.missing}>Reception needs migration 0057.</Text>
        ) : events.isError && !list ? (
          <LoadFailed what="the evenings" onRetry={() => events.refetch()} />
        ) : !list ? null : event ? (
          <>
            <View style={styles.section}>
              <Text style={styles.eventName} accessibilityRole="header">
                {event.name}
              </Text>
              <Text style={styles.eventLine}>{eveningLine({ held_on: event.held_on, admitted: count })}</Text>
              <Button title="Change evening" variant="quiet" small onPress={changeEvening} style={styles.change} />
            </View>

            <View style={styles.section}>
              <CardScanner active={!admission && !busy} onCode={scan} />
              <Text style={styles.caption}>Hold the member’s card in the frame.</Text>
            </View>

            {admission ? (
              <View
                key={shown}
                style={styles.section}
                onLayout={(e) => scroll.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - spacing.md), animated: true })}
              >
                <AdmissionCard admission={admission} onNext={next} />
              </View>
            ) : null}

            <View style={styles.section}>
              <Text style={styles.label} accessibilityRole="header">
                By name
              </Text>
              <TextInput
                inputAccessoryViewID={KEYBOARD_DONE}
                value={q}
                onChangeText={setQ}
                placeholder="Find a member by name"
                placeholderTextColor={colors.inkFaint}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
              />
            </View>
            {found.map((m) => (
              <UserRow
                key={m.id}
                username={m.username}
                avatarPath={m.avatar_url}
                title={m.full_name}
                onPress={() => router.push(`/user/${m.username}`)}
                right={<Button title="Admit" small disabled={busy} onPress={() => askAdmit(m)} />}
              />
            ))}
            {searched && found.length === 0 ? <Text style={styles.none}>Nobody by that name.</Text> : null}
          </>
        ) : (
          <View style={styles.section}>
            <Text style={styles.label} accessibilityRole="header">
              Evenings
            </Text>
            {list.length === 0 ? <Text style={styles.empty}>No evenings yet.</Text> : null}
            {list.map((e) => (
              <Pressable
                key={e.id}
                onPress={() => setChosen(e.id)}
                style={({ pressed }) => [styles.evening, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`${e.name}, ${eveningLine(e)}`}
              >
                <View style={styles.eveningText}>
                  <Text style={styles.eveningName}>{e.name}</Text>
                  <Text style={styles.eveningSub}>{eveningLine(e)}</Text>
                </View>
                <Feather name="chevron-right" size={18} color={colors.inkFaint} />
              </Pressable>
            ))}
            <Button title="New evening" variant="secondary" small onPress={newEvening} disabled={create.isPending} style={styles.add} />
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxl },
  section: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  missing: { ...type.body, color: colors.inkSoft, marginTop: spacing.xl, paddingHorizontal: spacing.lg },
  eventName: { ...type.title },
  eventLine: { ...type.caption, marginTop: spacing.xs, fontVariant: ["tabular-nums"] },
  change: { alignSelf: "flex-start", marginTop: spacing.sm, marginLeft: -spacing.md },
  caption: { ...type.caption, textAlign: "center", marginTop: spacing.sm },
  label: { ...type.label, marginBottom: spacing.sm },
  input: {
    backgroundColor: colors.paperRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    fontSize: 15,
    color: colors.ink,
    marginBottom: spacing.sm,
  },
  none: { ...type.body, color: colors.inkSoft, paddingHorizontal: spacing.lg, marginTop: spacing.sm },
  empty: { ...type.body, color: colors.inkSoft, marginBottom: spacing.sm },
  evening: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.paperRaised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    marginBottom: spacing.sm,
    minHeight: 44,
  },
  pressed: { opacity: 0.6 },
  eveningText: { flex: 1 },
  eveningName: { ...type.body, fontWeight: "600" },
  eveningSub: { ...type.caption, marginTop: 2 },
  add: { alignSelf: "flex-start", marginTop: spacing.sm },
});
