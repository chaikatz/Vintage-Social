import React from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { showAlert } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { Screen } from "@/components/Screen";
import { Avatar } from "@/components/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { LoadFailed } from "@/components/LoadFailed";
import { colors, radii, spacing, type } from "@/theme";
import { fetchBlockedProfiles, unblockMember } from "@/api/blocks";
import { useSession } from "@/providers/SessionProvider";
import { useNameFace } from "@/utils/nameFace";
import { useOpenProfile } from "@/hooks/useOpenProfile";
import { memberLabel } from "@/components/memberLabel";

// A row that breaks this screen breaks only this screen, with the way back on its
// page as well as in its header: a screen opened from a link has no back button
// (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/** The members you have blocked, and the way back. */
export default function Blocked() {
  const queryClient = useQueryClient();
  const { session, refreshProfile } = useSession();
  const userId = session?.user?.id ?? "";
  // Editorial (Preview): each member's username, in the names' face.
  const face = useNameFace();
  // Face and name open the member's page, as in every list of members; Unblock stands beside them.
  const openMember = useOpenProfile();

  const blocked = useQuery({
    queryKey: ["blocked", userId],
    queryFn: () => fetchBlockedProfiles(userId),
    enabled: Boolean(userId),
  });

  const unblock = useMutation({
    mutationFn: (id: string) => unblockMember(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["blocked", userId] });
      queryClient.invalidateQueries();
      // Your own profile, with its Followers and Following counts, is held
      // by the session and not in a query, so the line above does not reach
      // it. It is read again here as it is after a block.
      refreshProfile().catch(() => undefined);
    },
    onError: (err) => showAlert("Couldn’t unblock", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });

  if (blocked.isError && !blocked.data) {
    return (
      <Screen padded={false}>
        <LoadFailed what="the members you blocked" onRetry={() => blocked.refetch()} />
      </Screen>
    );
  }

  return (
    <Screen padded={false}>
      <FlatList
        data={blocked.data ?? []}
        keyExtractor={(p) => p.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <Text style={styles.intro}>
            A blocked member cannot see your photographs or profile, and you will not see theirs. Neither
            of you is told.
          </Text>
        }
        ListEmptyComponent={
          blocked.isFetched ? <EmptyState title="Nobody blocked" body="You can block a member from their profile." /> : null
        }
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Pressable
              style={styles.person}
              onPress={() => openMember(item.username)}
              accessibilityRole="button"
              accessibilityLabel={memberLabel(item.username, item.full_name)}
            >
              <Avatar path={item.avatar_url} username={item.username} size={40} />
              <View style={styles.rowText}>
                <Text style={[styles.username, face(15, "alone")]}>{item.username}</Text>
                {item.full_name ? <Text style={styles.fullName}>{item.full_name}</Text> : null}
              </View>
            </Pressable>
            <Pressable
              style={styles.unblock}
              onPress={() => unblock.mutate(item.id)}
              disabled={unblock.isPending}
              accessibilityRole="button"
              accessibilityLabel={`Unblock ${item.username}`}
            >
              <Text style={styles.unblockText}>Unblock</Text>
            </Pressable>
          </View>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: spacing.xxl },
  intro: { ...type.caption, paddingHorizontal: spacing.lg, paddingVertical: spacing.lg, lineHeight: 19 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
  },
  person: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.md },
  rowText: { flex: 1 },
  username: { fontSize: 15, color: colors.ink },
  fullName: { ...type.caption, marginTop: 1 },
  unblock: {
    paddingVertical: 6,
    paddingHorizontal: spacing.md,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.paperRaised,
  },
  unblockText: { fontSize: 13, fontWeight: "600", color: colors.ink },
});
