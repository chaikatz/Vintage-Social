import React, { useMemo, useState, useSyncExternalStore } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/providers/SessionProvider";
import { Screen } from "@/components/Screen";
import { UserRow } from "@/components/UserRow";
import { Button } from "@/components/Button";
import { LoadFailed } from "@/components/LoadFailed";
import { KEYBOARD_DONE } from "@/components/KeyboardDone";
import {
  KEYS_NOT_READY,
  endFoundingRun,
  fetchFoundingMembers,
  fetchKeys,
  foundingRunNow,
  issueFoundingKeys,
  issueKey,
  setKeyStatus,
  startFoundingRun,
  watchFoundingRun,
} from "@/api/keys";
import { fetchMembers } from "@/api/moderation";
import { useDebounced } from "@/hooks/useDebounced";
import { showAlert, showPrompt } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { formatMemberNumber } from "@/utils/membership";
import {
  KEY_COUNT,
  foundingAskWords,
  foundingDoneWords,
  foundingIssued,
  foundingIssues,
  holderName,
  keyNumberText,
  keySlots,
  keysSummary,
  nothingToIssueWords,
  slotWords,
  suggestedKeyNo,
  type FoundingIssue,
  type FoundingMember,
} from "@/utils/keys";
import type { KeyRecord, KeySlot } from "@/types/keys";
import type { ProfileRow } from "@/types/db";
import { colors, radii, spacing, type } from "@/theme";

// A row that breaks this page breaks only this page, with the way back on
// it as well as in the header: opened from a link, an admin page is the
// first in its stack and has no back button (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/** A key's number, as typed: a whole number from 1 to 100, or null. */
function keyNoOf(value: string): number | null {
  const typed = value.trim();
  const n = Number.parseInt(typed, 10);
  return Number.isInteger(n) && n >= 1 && n <= KEY_COUNT && String(n) === typed ? n : null;
}

/** A name with its ’s: "Ana Duarte’s". */
const whose = (name: string) => `${name}’s`;

/**
 * Admin → Keys: the first hundred keys (0057), Nº 1 to 100, each with
 * who holds it and since when, or why nobody does. Keys are digital: each
 * is issued here, in the app, with nothing to hand over. All at once, each
 * approved member numbered 1 to 100 their own number (the owner's choice),
 * leaving out, and saying so, anyone whose key was revoked or whose number
 * is already another member's key; or one at a time, found by name, then
 * the Nº typed, any that is free. Their own member number is written in
 * for them only when they chose to show it (0041), it is one of the
 * hundred and it is free; it is never given without the admin seeing it
 * and keeping it. A live key can be marked lost or revoked; its card stops
 * working at Reception at once. The database decides each change
 * (admin_issue_key, admin_set_key_status) and refuses one in its own
 * words: a Nº already issued, a member who already holds one.
 */
export default function AdminKeys() {
  const router = useRouter();
  // Opened by a link by someone who is not an admin: nothing is read for
  // them, and they are sent home below.
  const { isAdmin, profileLoaded } = useSession();
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  // "Issue keys to the first hundred", from the first tap to the last key: kept outside this page (src/api/keys.ts),
  // so the page opened again in the middle still counts, with its button off.
  const run = useSyncExternalStore(watchFoundingRun, foundingRunNow, foundingRunNow);
  const keys = useQuery({
    queryKey: ["admin-keys"],
    queryFn: fetchKeys,
    enabled: isAdmin,
  });
  // Asked a beat after typing stops, under the Members screen's own key, and the last answer stays up while the next
  // one comes.
  const settledQ = useDebounced(q, 250);
  const members = useQuery({
    queryKey: ["admin-members", settledQ],
    queryFn: () => fetchMembers(settledQ),
    enabled: isAdmin,
    placeholderData: keepPreviousData,
  });
  const slots = useMemo(() => keySlots(keys.data), [keys.data]);
  // Who holds which Nº now, by their profile's id.
  const held = useMemo(() => {
    const out = new Map<string, number>();
    for (const k of keys.data ?? []) if (k.status === "issued" && k.holder) out.set(k.holder.id, k.key_no);
    return out;
  }, [keys.data]);

  // A key changes a member's profile line too, and the admin's own.
  const reread = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-keys"] }),
      queryClient.invalidateQueries({ queryKey: ["my-key"] }),
    ]);

  const issue = useMutation({
    mutationFn: ({ keyNo, member }: { keyNo: number; member: ProfileRow }) => issueKey(keyNo, member.id),
    onSuccess: (_record, { keyNo, member }) => {
      setQ("");
      showAlert("Issued", `${keyNumberText(keyNo)} is ${whose(holderName(member))}. It shows on their profile now.`);
      return reread();
    },
    onError: (err) => showAlert("Couldn’t issue the key", errorMessage(err, "No key was issued. Try again in a moment.")),
  });
  const mark = useMutation({
    mutationFn: ({ keyNo, status }: { keyNo: number; status: "lost" | "revoked" }) => setKeyStatus(keyNo, status),
    onSuccess: reread,
    onError: (err) => showAlert("Couldn’t change the key", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });

  // Pulled down: read again, and said if that failed, while what was read before stays on screen.
  const refresh = () => {
    keys
      .refetch({ throwOnError: true })
      .catch((err) => showAlert("Couldn’t refresh the keys", errorMessage(err, "Nothing changed. Try again in a moment.")));
  };

  const confirmIssue = (keyNo: number, member: ProfileRow) =>
    showAlert(`Issue ${keyNumberText(keyNo)} to ${holderName(member)}?`, "It shows on their profile, ready for Apple Wallet.", [
      { text: "Issue", onPress: () => issue.mutate({ keyNo, member }) },
      { text: "Cancel", style: "cancel" },
    ]);
  // Always asked, so any free Nº can be given: the member's own number is only written in, and only for one who shows it.
  const askIssue = (member: ProfileRow) => {
    const suggested = suggestedKeyNo(member, slots);
    showPrompt(
      `Which key for ${holderName(member)}?`,
      "A number from 1 to 100 that isn’t issued.",
      (value) => {
        const keyNo = keyNoOf(value);
        if (keyNo === null) return showAlert("Not a number we can use", "Enter a whole number from 1 to 100.");
        confirmIssue(keyNo, member);
      },
      suggested !== null ? String(suggested) : undefined,
    );
  };

  const askMarkLost = (keyNo: number) =>
    showAlert(`Mark ${keyNumberText(keyNo)} lost?`, "Its card stops working at Reception at once. Issue them a new key when you’re ready.", [
      { text: "Mark lost", style: "destructive", onPress: () => mark.mutate({ keyNo, status: "lost" }) },
      { text: "Cancel", style: "cancel" },
    ]);
  const askRevoke = (slot: KeySlot) => {
    const holder = slot.live?.holder;
    showAlert(
      `Revoke ${keyNumberText(slot.key_no)}?`,
      holder ? `${holderName(holder)} no longer holds it, and its card stops working at Reception.` : "Its card stops working at Reception.",
      [
        { text: "Revoke", style: "destructive", onPress: () => mark.mutate({ keyNo: slot.key_no, status: "revoked" }) },
        { text: "Cancel", style: "cancel" },
      ],
    );
  };
  const openSlot = (slot: KeySlot) =>
    showAlert(`${keyNumberText(slot.key_no)} · ${slotWords(slot).title}`, undefined, [
      { text: "Mark lost", onPress: () => askMarkLost(slot.key_no) },
      { text: "Revoke", style: "destructive", onPress: () => askRevoke(slot) },
      { text: "Cancel", style: "cancel" },
    ]);

  // Every key as it is now, read past any read still on its way that began before the last key was issued.
  const keysNow = async () => {
    await queryClient.cancelQueries({ queryKey: ["admin-keys"] });
    return queryClient.fetchQuery({ queryKey: ["admin-keys"], queryFn: fetchKeys, staleTime: 0 });
  };

  // Every key tried (src/api/keys.ts), the list read again every ten and at the end, and the count said as the keys
  // read again show it: a key whose answer was lost on the way still counts if the database issued it.
  const runFounding = async (todo: FoundingIssue[]) => {
    try {
      const tally = await issueFoundingKeys(todo, () => void queryClient.invalidateQueries({ queryKey: ["admin-keys"] }));
      let issued = tally.issued;
      try {
        const records = await keysNow();
        if (records) issued = foundingIssued(records, todo);
      } catch {
        // Not read again: the phone's own count stands.
      }
      void queryClient.invalidateQueries({ queryKey: ["my-key"] });
      const reason = tally.first ? errorMessage(tally.first.error, "") : "";
      const words = foundingDoneWords(issued, todo.length - issued, reason);
      showAlert(words.title, words.message);
    } finally {
      endFoundingRun();
    }
  };
  // Taken at the first tap, before anything is read: a second tap, or this page opened again meanwhile, starts
  // nothing. Given back when there is nothing to issue, a read fails, or the admin cancels.
  const askFounding = async () => {
    if (!startFoundingRun()) return;
    let members: FoundingMember[];
    let records: KeyRecord[] | null;
    try {
      [members, records] = await Promise.all([fetchFoundingMembers(), keysNow()]);
    } catch (err) {
      endFoundingRun();
      return showAlert("Couldn’t read the members and their keys", errorMessage(err, "No key was issued. Try again in a moment."));
    }
    if (records === null) {
      endFoundingRun();
      return showAlert("Couldn’t issue the keys", KEYS_NOT_READY);
    }
    const plan = foundingIssues(members, records);
    if (plan.issues.length === 0) {
      endFoundingRun();
      return showAlert("Nothing to issue", nothingToIssueWords(plan));
    }
    const ask = foundingAskWords(plan);
    showAlert(ask.title, ask.message, [
      { text: "Issue", onPress: () => void runFounding(plan.issues) },
      { text: "Cancel", style: "cancel", onPress: endFoundingRun },
    ]);
  };

  // After every hook: a member who is not an admin never sees this, even from a link.
  if (profileLoaded && !isAdmin) return <Redirect href="/(tabs)" />;

  const data = keys.data;
  // Only members can hold a key: never a house account, nobody suspended or waiting.
  const found = q.trim() ? (members.data ?? []).filter((m) => m.status === "approved" && m.is_house !== true) : [];

  const header = data ? (
    <View style={styles.head}>
      <Text style={styles.lead}>The first hundred keys. A member’s key shows on their profile, ready for Apple Wallet.</Text>
      <Text style={styles.summary}>{keysSummary(slots)}</Text>
      <Button
        title={run?.phase === "issuing" ? `Issuing… ${run.done} of ${run.total}` : "Issue keys to the first hundred"}
        variant="secondary"
        small
        disabled={run !== null || issue.isPending}
        onPress={() => void askFounding()}
        style={styles.bulk}
      />
      <TextInput
        inputAccessoryViewID={KEYBOARD_DONE}
        value={q}
        onChangeText={setQ}
        placeholder="Find a member to issue a key to"
        placeholderTextColor={colors.inkFaint}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
      />
      {found.length > 0 ? (
        <View style={styles.found}>
          {found.map((m) => {
            const holds = held.get(m.id);
            const suggested = suggestedKeyNo(m, slots);
            const number = m.member_no !== null ? formatMemberNumber(m.member_no) : null;
            const subtitle = [number, holds !== undefined ? `holds ${keyNumberText(holds)}` : null].filter(Boolean).join(" · ");
            return (
              <UserRow
                key={m.id}
                username={m.username}
                avatarPath={m.avatar_url}
                title={m.full_name}
                subtitle={subtitle || null}
                onPress={() => router.push(`/user/${m.username}`)}
                right={
                  holds !== undefined ? undefined : (
                    <Button
                      title={suggested !== null ? `Issue ${keyNumberText(suggested)}…` : "Issue…"}
                      small
                      disabled={issue.isPending || run !== null}
                      onPress={() => askIssue(m)}
                    />
                  )
                }
              />
            );
          })}
        </View>
      ) : null}
    </View>
  ) : null;

  return (
    <Screen padded={false}>
      <FlatList
        data={data ? slots : []}
        keyExtractor={(s) => String(s.key_no)}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        ListHeaderComponent={header}
        refreshControl={<RefreshControl refreshing={keys.isRefetching} onRefresh={refresh} tintColor={colors.inkFaint} />}
        ListEmptyComponent={
          data === null ? (
            <Text style={styles.missing}>Keys needs migration 0057.</Text>
          ) : keys.isError ? (
            <LoadFailed what="the keys" onRetry={() => keys.refetch()} />
          ) : null
        }
        contentContainerStyle={styles.content}
        renderItem={({ item }) => <SlotRow slot={item} onPress={item.live ? () => openSlot(item) : undefined} />}
      />
    </Screen>
  );
}

/** One Nº: who holds it and since when, or why nobody does. Only a live key opens its actions. */
function SlotRow({ slot, onPress }: { slot: KeySlot; onPress?: () => void }) {
  const words = slotWords(slot);
  const label = [`Key ${slot.key_no}`, words.title, words.line].filter(Boolean).join(", ");
  const inner = (
    <>
      <Text style={styles.no}>{keyNumberText(slot.key_no)}</Text>
      <View style={styles.slotText}>
        <Text style={[styles.slotTitle, !slot.live && styles.slotFree]} numberOfLines={1}>
          {words.title}
        </Text>
        {words.line ? (
          <Text style={styles.slotLine} numberOfLines={2}>
            {words.line}
          </Text>
        ) : null}
      </View>
    </>
  );
  if (!onPress) {
    return (
      <View style={styles.slot} accessible accessibilityLabel={label}>
        {inner}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.slot, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Mark it lost, or revoke it."
    >
      {inner}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxl },
  head: { paddingTop: spacing.lg, paddingBottom: spacing.md },
  lead: { ...type.caption, paddingHorizontal: spacing.lg },
  summary: { ...type.body, fontVariant: ["tabular-nums"], paddingHorizontal: spacing.lg, marginTop: spacing.sm },
  bulk: { alignSelf: "flex-start", marginHorizontal: spacing.lg, marginTop: spacing.md },
  input: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    backgroundColor: colors.paperRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    fontSize: 15,
    color: colors.ink,
  },
  found: { marginTop: spacing.sm },
  missing: { ...type.body, color: colors.inkSoft, marginTop: spacing.xl, paddingHorizontal: spacing.lg },
  slot: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    minHeight: 52,
  },
  pressed: { opacity: 0.6 },
  no: { fontFamily: type.mono, fontSize: 13, letterSpacing: 1, color: colors.ink, width: 64 },
  slotText: { flex: 1 },
  slotTitle: { ...type.body, fontWeight: "600" },
  slotFree: { fontWeight: "400", color: colors.inkFaint },
  slotLine: { ...type.caption, marginTop: 1 },
});
