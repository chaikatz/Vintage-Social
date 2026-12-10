import React, { useState } from "react";
import { FlatList, StyleSheet, Text, TextInput, View } from "react-native";
import { showAlert, showPrompt } from "@/utils/alert";
import { Redirect, useRouter } from "expo-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/providers/SessionProvider";
import { Screen } from "@/components/Screen";
import { UserRow } from "@/components/UserRow";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadFailed } from "@/components/LoadFailed";
import { colors, radii, spacing, type } from "@/theme";
import { adminDeleteAccount, fetchMembers, setInviteQuota, setSuspension, warnMember, type DeletionReason } from "@/api/moderation";
import { formatMemberNumber } from "@/utils/membership";
import { errorMessage } from "@/utils/errorMessage";
import { askDeleteAccount, canDeleteAccount, deletionStarted } from "@/utils/deleteAccountAsk";
import type { ProfileRow } from "@/types/db";
import { KEYBOARD_DONE } from "@/components/KeyboardDone";
import { useDebounced } from "@/hooks/useDebounced";

/**
 * How many members one read brings: fetchMembers (src/api/moderation.ts)
 * asks for the newest fifty, matching the search when there is one.
 */
const MEMBERS_READ = 50;

// A row that breaks this page breaks only this page, with the way back on
// it as well as in the header: opened from a report's notification (0032)
// or a link, an admin page is the first in its stack and has no back
// button (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/** Status, number and output — what a suspension decision is made against. */
function memberSubtitle(member: ProfileRow): string {
  const parts: string[] = [member.status];
  if (member.member_no !== null) parts.push(formatMemberNumber(member.member_no));
  parts.push(`${member.post_count} posts`);
  parts.push(`${member.invite_quota} invitations`);
  return parts.join(" · ");
}

/**
 * Member moderation: warnings and suspensions, each an explicit admin
 * decision with a note the member sees in their activity. From 1.3, an
 * account that is not approved (suspended, or never let in) can be
 * deleted, asked twice (0051): a member is suspended first.
 */
export default function AdminMembers() {
  const router = useRouter();
  // Opened by a link (vintage://admin/members) by someone who is not an
  // admin: nothing is read for them, and they are sent home below.
  const { isAdmin, profileLoaded } = useSession();
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");

  // Asked a beat after typing stops, as Search is, and the last answer
  // stays up while the next one comes: a read on every keystroke used to
  // blank the list between letters.
  const settledQ = useDebounced(q, 250);
  const members = useQuery({
    queryKey: ["admin-members", settledQ],
    queryFn: () => fetchMembers(settledQ),
    enabled: isAdmin,
    placeholderData: keepPreviousData,
  });
  // A full read may not be everyone: say so, and how to find the rest.
  const more =
    (members.data?.length ?? 0) >= MEMBERS_READ
      ? settledQ.trim()
        ? `The ${MEMBERS_READ} newest that match. Type more to find anyone else.`
        : `The ${MEMBERS_READ} newest. Search to find anyone else.`
      : null;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin-members"] });

  const warn = useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) => warnMember(id, note),
    onSuccess: () => showAlert("Warning sent"),
    onError: (err) => showAlert("Couldn’t send the warning", errorMessage(err, "The member hasn’t been warned. Try again in a moment.")),
  });

  const suspend = useMutation({
    mutationFn: ({ id, suspended, note }: { id: string; suspended: boolean; note: string }) =>
      setSuspension(id, suspended, note),
    onSuccess: refresh,
    onError: (err, { suspended }) =>
      showAlert(suspended ? "Couldn’t suspend" : "Couldn’t reinstate", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });

  // Deleting an account (0051): suspended at once, then gone, files and
  // all, within a few minutes (push version 6).
  const remove = useMutation({
    mutationFn: ({ member, reason }: { member: ProfileRow; reason: DeletionReason }) => adminDeleteAccount(member.id, reason),
    onSuccess: (_done, { member }) => {
      refresh();
      showAlert(...deletionStarted(member.username));
    },
    onError: (err) => showAlert("Couldn’t delete the account", errorMessage(err, "Nothing was deleted. Try again in a moment.")),
  });

  const quota = useMutation({
    mutationFn: ({ id, n }: { id: string; n: number }) => setInviteQuota(id, n),
    onSuccess: refresh,
    onError: (err) => showAlert("Couldn’t change the invitations", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });

  // The allowance as a whole number, typed: "8" means eight invitations,
  // not eight more. The member sees a note when it goes up. Taken below the
  // members they let in plus their live unused invitations, the newest of
  // those invitations are cancelled until it fits (admin_set_invite_quota,
  // 0053); a lower total that still fits cancels nothing.
  const promptQuota = (member: ProfileRow) => {
    showPrompt(
      `Invitations for ${member.username}`,
      `They have ${member.invite_quota} now. Enter the new total. If it is less than they have used and hold, their newest invitations not used yet are cancelled until it fits.`,
      (value) => {
        const n = Number.parseInt((value ?? "").trim(), 10);
        if (!Number.isInteger(n) || n < 0 || n > 1000) {
          showAlert("Not a number we can use", "Enter a whole number between 0 and 1000.");
          return;
        }
        quota.mutate({ id: member.id, n });
      },
      String(member.invite_quota),
    );
  };

  const promptWarn = (member: ProfileRow) => {
    showPrompt(
      `Warn ${member.username}`,
      "The member sees this note in their activity.",
      (note) => warn.mutate({ id: member.id, note }),
      "Please keep VINTAGE quiet and personal — this is a gentle warning from the admins.",
    );
  };

  const toggleSuspension = (member: ProfileRow) => {
    const suspending = member.status !== "suspended";
    showAlert(
      suspending ? `Suspend ${member.username}?` : `Reinstate ${member.username}?`,
      suspending
        ? "They will lose access until reinstated. This is a human decision — make it carefully."
        : "They will regain full access.",
      [
        {
          text: suspending ? "Suspend" : "Reinstate",
          style: suspending ? "destructive" : "default",
          onPress: () =>
            suspend.mutate({
              id: member.id,
              suspended: suspending,
              note: suspending ? "Suspended by admin decision" : "Reinstated by admin decision",
            }),
        },
        { text: "Cancel", style: "cancel" },
      ],
    );
  };

  // After every hook: a member who is not an admin never sees this, even from a link.
  if (profileLoaded && !isAdmin) return <Redirect href="/(tabs)" />;

  return (
    <Screen padded={false}>
      <View style={styles.searchWrap}>
        <TextInput
          inputAccessoryViewID={KEYBOARD_DONE}
          value={q}
          onChangeText={setQ}
          placeholder="Search members"
          placeholderTextColor={colors.inkFaint}
          autoCapitalize="none"
          style={styles.input}
        />
      </View>
      <FlatList
        data={members.data ?? []}
        keyExtractor={(m) => m.id}
        ListFooterComponent={more ? <Text style={styles.more}>{more}</Text> : null}
        ListEmptyComponent={
          members.isError ? (
            <LoadFailed what="the members" onRetry={() => members.refetch()} />
          ) : members.isFetched ? (
            <EmptyState title="No members found" />
          ) : null
        }
        renderItem={({ item }) => (
          <UserRow
            username={item.username}
            avatarPath={item.avatar_url}
            title={item.full_name}
            subtitle={memberSubtitle(item)}
            onPress={() => router.push(`/user/${item.username}`)}
            right={
              <View style={styles.actions}>
                <Button title="Invites" variant="secondary" small onPress={() => promptQuota(item)} />
                <Button title="Warn" variant="secondary" small onPress={() => promptWarn(item)} />
                <Button
                  title={item.status === "suspended" ? "Reinstate" : "Suspend"}
                  variant="danger"
                  small
                  onPress={() => toggleSuspension(item)}
                />
                {/* Only an account that is not approved: a member is suspended first. */}
                {canDeleteAccount(item) ? (
                  <Button title="Delete" variant="danger" small onPress={() => askDeleteAccount(item.username, (reason) => remove.mutate({ member: item, reason }))} />
                ) : null}
              </View>
            }
          />
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  searchWrap: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  input: {
    backgroundColor: colors.paperRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    fontSize: 15,
    color: colors.ink,
  },
  actions: { flexDirection: "row", gap: spacing.xs },
  more: { ...type.caption, textAlign: "center", paddingHorizontal: spacing.lg, paddingVertical: spacing.lg },
});
