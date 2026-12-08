import React from "react";
import { RefreshControl, ScrollView, StyleSheet, Text } from "react-native";
import { Redirect } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/providers/SessionProvider";
import { Screen } from "@/components/Screen";
import { LoadFailed } from "@/components/LoadFailed";
import { GrowthSections } from "@/components/admin/GrowthSections";
import { fetchGrowth } from "@/api/growth";
import { showAlert } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { colors, spacing, type } from "@/theme";

// A row that breaks this page breaks only this page, with the way back on
// it as well as in the header: opened from a link, an admin page is the
// first in its stack and has no back button (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/**
 * How the club is growing, counted by the database for admins only
 * (admin_growth, 0049): who joined and how, the applications and
 * invitations, and from release day how many new members settle in and
 * how many open the app. Counts drawn from opening days are withheld
 * below five. Read under the same key as the dashboard's line, so either
 * reads it once for both.
 */
export default function AdminGrowth() {
  // Opened by a link by someone who is not an admin: nothing is read for
  // them, and they are sent home below.
  const { isAdmin, profileLoaded } = useSession();
  const growth = useQuery({
    queryKey: ["admin-growth"],
    queryFn: fetchGrowth,
    enabled: isAdmin,
  });

  // Pulled down: read again, and said if that failed, while what was read before stays on screen.
  const refresh = () => {
    growth
      .refetch({ throwOnError: true })
      .catch((err) => showAlert("Couldn’t refresh Growth", errorMessage(err, "Nothing changed. Try again in a moment.")));
  };

  // After every hook: a member who is not an admin never sees this, even from a link.
  if (profileLoaded && !isAdmin) return <Redirect href="/(tabs)" />;

  return (
    <Screen padded={false}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={growth.isRefetching} onRefresh={refresh} tintColor={colors.inkFaint} />}
      >
        {growth.data ? (
          <GrowthSections growth={growth.data} />
        ) : growth.data === null ? (
          <Text style={styles.missing}>Growth needs migration 0049.</Text>
        ) : growth.isError ? (
          <LoadFailed what="Growth" onRetry={() => growth.refetch()} />
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  missing: { ...type.body, color: colors.inkSoft, marginTop: spacing.xl },
});
