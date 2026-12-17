import React, { useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/providers/SessionProvider";
import { Screen } from "@/components/Screen";
import { UserRow } from "@/components/UserRow";
import { Button } from "@/components/Button";
import { LoadFailed } from "@/components/LoadFailed";
import { KEYBOARD_DONE } from "@/components/KeyboardDone";
import { fetchKeys, issueKey, setKeyStatus } from "@/api/keys";
import { fetchMembers } from "@/api/moderation";
import { useDebounced } from "@/hooks/useDebounced";
import { showAlert, showPrompt } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { formatMemberNumber } from "@/utils/membership";
import {
  holderName,
  issuePromptWords,
  keyNumberText,
  keyRowWords,
  keyRows,
  keysSummary,
  laterMemberWords,
  memberKeyWords,
  suggestedKeyNo,
  typedKeyNo,
} from "@/utils/keys";
import type { KeyRow } from "@/types/keys";
import type { ProfileRow } from "@/types/db";
import { colors, radii, spacing, type } from "@/theme";

// A row that breaks this page breaks only this page, with the way back on
// it as well as in the header: opened from a link, an admin page is the
// first in its stack and has no back button (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/** A name with its ’s: "Ana Duarte’s". */
const whose = (name: string) => `${name}’s`;

/**
 * Admin → Keys: every key on record (0057, 0058), by Nº, each with who
 * holds it and since when, or why nobody does now. Every member receives
 * their key when they're accepted, their own member number its Nº (0058):
 * nothing here gives keys out. Keys are digital, with nothing to hand
 * over. A live key can be marked lost or revoked; its card stops working
 * at Reception at once. And a key can be issued by hand: to a member whose
 * key was lost or revoked (never given one again on its own), or to one
 * without a member number. The member is found by name, then the Nº typed,
 * any that is free; their own member number is written in when it is
 * free, never given without the admin seeing it and keeping it. A Nº above
 * every member's number is a later member's own, who would then receive
 * none: the prompt steers a member without a number far above them, and
 * the confirmation says so. The database decides each change
 * (admin_issue_key, admin_set_key_status) and refuses one in its own
 * words: a Nº already issued, a member who already holds one, another
 * member's number.
 */
export default function AdminKeys() {
  const router = useRouter();
  // Opened by a link by someone who is not an admin: nothing is read for
  // them, and they are sent home below.
  const { isAdmin, profileLoaded } = useSession();
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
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
  const rows = useMemo(() => keyRows(keys.data), [keys.data]);

  // A key changes a member's own key screen and Invitations too, and the admin's own.
  const reread = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-keys"] }),
      queryClient.invalidateQueries({ queryKey: ["my-key"] }),
    ]);

  const issue = useMutation({
    mutationFn: ({ keyNo, member }: { keyNo: number; member: ProfileRow }) => issueKey(keyNo, member.id),
    onSuccess: (_record, { keyNo, member }) => {
      setQ("");
      showAlert("Issued", `${keyNumberText(keyNo)} is ${whose(holderName(member))}. They’ve been told.`);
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

  // A Nº above every member's number (not their own) is a later member's: said before it is issued (0058).
  const confirmIssue = (keyNo: number, member: ProfileRow) =>
    showAlert(
      `Issue ${keyNumberText(keyNo)} to ${holderName(member)}?`,
      ["They’re told at once, and can add it to Apple Wallet.", laterMemberWords(keyNo, member, keys.data)].filter(Boolean).join(" "),
      [
        { text: "Issue", onPress: () => issue.mutate({ keyNo, member }) },
        { text: "Cancel", style: "cancel" },
      ],
    );
  // Always asked, so any free Nº can be given: the member's own number is only written in.
  const askIssue = (member: ProfileRow) => {
    const suggested = suggestedKeyNo(member, keys.data);
    showPrompt(
      `Which key for ${holderName(member)}?`,
      issuePromptWords(member, keys.data),
      (value) => {
        const keyNo = typedKeyNo(value);
        if (keyNo === null) return showAlert("Not a number we can use", "Enter a whole number from 1.");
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
  const askRevoke = (row: KeyRow) => {
    const holder = row.live?.holder;
    showAlert(
      `Revoke ${keyNumberText(row.key_no)}?`,
      holder ? `${holderName(holder)} no longer holds it, and its card stops working at Reception.` : "Its card stops working at Reception.",
      [
        { text: "Revoke", style: "destructive", onPress: () => mark.mutate({ keyNo: row.key_no, status: "revoked" }) },
        { text: "Cancel", style: "cancel" },
      ],
    );
  };
  const openRow = (row: KeyRow) =>
    showAlert(`${keyNumberText(row.key_no)} · ${keyRowWords(row).title}`, undefined, [
      { text: "Mark lost", onPress: () => askMarkLost(row.key_no) },
      { text: "Revoke", style: "destructive", onPress: () => askRevoke(row) },
      { text: "Cancel", style: "cancel" },
    ]);

  // After every hook: a member who is not an admin never sees this, even from a link.
  if (profileLoaded && !isAdmin) return <Redirect href="/(tabs)" />;

  const data = keys.data;
  // Only members can hold a key: never a house account, nobody suspended or waiting.
  const found = q.trim() ? (members.data ?? []).filter((m) => m.status === "approved" && m.is_house !== true) : [];

  const header = data ? (
    <View style={styles.head}>
      <Text style={styles.lead}>
        Every member receives their key when they’re accepted. Here a key can be marked lost or revoked, and a new one issued by hand.
      </Text>
      <Text style={styles.summary}>{keysSummary(rows)}</Text>
      <Text style={styles.label} accessibilityRole="header">
        Issue a key by hand
      </Text>
      <TextInput
        inputAccessoryViewID={KEYBOARD_DONE}
        value={q}
        onChangeText={setQ}
        placeholder="Find a member"
        placeholderTextColor={colors.inkFaint}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
      />
      {found.length > 0 ? (
        <View style={styles.found}>
          {found.map((m) => {
            const theirs = memberKeyWords(m.id, data);
            const suggested = suggestedKeyNo(m, data);
            const number = m.member_no !== null ? formatMemberNumber(m.member_no) : null;
            const subtitle = [number, theirs.line].filter(Boolean).join(" · ");
            return (
              <UserRow
                key={m.id}
                username={m.username}
                avatarPath={m.avatar_url}
                title={m.full_name}
                subtitle={subtitle || null}
                onPress={() => router.push(`/user/${m.username}`)}
                right={
                  theirs.holds !== null ? undefined : (
                    <Button
                      title={suggested !== null ? `Issue ${keyNumberText(suggested)}…` : "Issue…"}
                      small
                      disabled={issue.isPending}
                      onPress={() => askIssue(m)}
                    />
                  )
                }
              />
            );
          })}
        </View>
      ) : null}
      <Text style={[styles.label, styles.listLabel]} accessibilityRole="header">
        Keys
      </Text>
    </View>
  ) : null;

  return (
    <Screen padded={false}>
      <FlatList
        data={data ? rows : []}
        keyExtractor={(r) => String(r.key_no)}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        ListHeaderComponent={header}
        refreshControl={<RefreshControl refreshing={keys.isRefetching} onRefresh={refresh} tintColor={colors.inkFaint} />}
        ListEmptyComponent={
          data === null ? (
            <Text style={styles.missing}>Keys needs migration 0057.</Text>
          ) : keys.isError ? (
            <LoadFailed what="the keys" onRetry={() => keys.refetch()} />
          ) : data ? (
            <Text style={styles.none}>No keys yet.</Text>
          ) : null
        }
        contentContainerStyle={styles.content}
        renderItem={({ item }) => <KeyRowItem row={item} onPress={item.live ? () => openRow(item) : undefined} />}
      />
    </Screen>
  );
}

/** One Nº: who holds it and since when, or why nobody does now. Only a live key opens its actions. */
function KeyRowItem({ row, onPress }: { row: KeyRow; onPress?: () => void }) {
  const words = keyRowWords(row);
  const label = [`Key ${row.key_no}`, words.title, words.line].filter(Boolean).join(", ");
  const inner = (
    <>
      <Text style={styles.no} numberOfLines={1}>
        {keyNumberText(row.key_no)}
      </Text>
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, !row.live && styles.rowFree]} numberOfLines={1}>
          {words.title}
        </Text>
        {words.line ? (
          <Text style={styles.rowLine} numberOfLines={2}>
            {words.line}
          </Text>
        ) : null}
      </View>
    </>
  );
  if (!onPress) {
    return (
      <View style={styles.row} accessible accessibilityLabel={label}>
        {inner}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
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
  head: { paddingTop: spacing.lg },
  lead: { ...type.caption, paddingHorizontal: spacing.lg },
  summary: { ...type.body, fontVariant: ["tabular-nums"], paddingHorizontal: spacing.lg, marginTop: spacing.sm },
  // Set as Reception's own section labels are (By name, Evenings).
  label: { ...type.label, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.sm },
  listLabel: { marginBottom: spacing.md },
  input: {
    marginHorizontal: spacing.lg,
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
  none: { ...type.body, color: colors.inkSoft, paddingHorizontal: spacing.lg },
  row: {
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
  // Nº 001 to Nº 99999 in one column; a longer Nº widens its own row, and the name takes the rest.
  no: { fontFamily: type.mono, fontSize: 13, letterSpacing: 1, color: colors.ink, minWidth: 72 },
  rowText: { flex: 1 },
  rowTitle: { ...type.body, fontWeight: "600" },
  rowFree: { fontWeight: "400", color: colors.inkFaint },
  rowLine: { ...type.caption, marginTop: 1 },
});
