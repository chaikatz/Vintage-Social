import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { showAlert, showPrompt } from "@/utils/alert";
import { Screen } from "@/components/Screen";
import { colors, radii, spacing, type } from "@/theme";
import { countApplications, countReports, fetchDefaultInviteQuota, setDefaultInviteQuota } from "@/api/moderation";
import { fetchGrowth } from "@/api/growth";
import { fetchLaunch } from "@/api/launch";
import { fetchKeys } from "@/api/keys";
import { launchDashboardLine } from "@/utils/launchWords";
import { keysDashboardLine } from "@/utils/keys";
import { useSession } from "@/providers/SessionProvider";
import { errorMessage } from "@/utils/errorMessage";

// A row that breaks this page breaks only this page, with the way back on
// it as well as in the header: opened from a report's notification (0032)
// or a link, an admin page is the first in its stack and has no back
// button (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/**
 * A queue's count as its row says it. A count that could not be read said
 * "0 open", and an admin with a report waiting was told there was none;
 * one still being read said 0 too, and now says nothing yet (a space
 * holds the line, so the row keeps its height). A count read before
 * keeps showing while it is read again.
 */
function countLine(count: { data?: number; isError: boolean }, say: (n: number) => string): string {
  if (count.data != null) return say(count.data);
  return count.isError ? "Couldn’t count them just now" : "\u00a0";
}

/** The admin dashboard. Only profiles with role = admin can see this. */
export default function AdminHome() {
  const router = useRouter();
  const { isAdmin, profileLoaded } = useSession();

  // How many wait, counted by the database: the rows themselves are read
  // on the screens that show them, a page at a time. Under the same keys
  // as those screens' lists, so a decision there counts again here.
  const pendingApps = useQuery({
    queryKey: ["admin-apps", "pending", "count"],
    queryFn: () => countApplications("pending"),
    enabled: isAdmin,
  });
  const openReports = useQuery({
    queryKey: ["admin-reports", "open", "count"],
    queryFn: () => countReports("open"),
    enabled: isAdmin,
  });
  // This week's active members, from the Growth screen's own read (the same key).
  const growth = useQuery({
    queryKey: ["admin-growth"],
    queryFn: fetchGrowth,
    enabled: isAdmin,
  });
  // Circle one and how far it is, from the Launch screen's own read (the same key).
  const launch = useQuery({
    queryKey: ["admin-launch"],
    queryFn: fetchLaunch,
    enabled: isAdmin,
  });
  // How many of the hundred keys are issued, from the Keys screen's own read (the same key).
  const keys = useQuery({
    queryKey: ["admin-keys"],
    queryFn: fetchKeys,
    enabled: isAdmin,
  });
  const queryClient = useQueryClient();
  const defaultQuota = useQuery({
    queryKey: ["admin-default-quota"],
    queryFn: fetchDefaultInviteQuota,
    enabled: isAdmin,
  });
  const setDefault = useMutation({
    mutationFn: setDefaultInviteQuota,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-default-quota"] }),
    onError: (err) => showAlert("Couldn’t change the invitations", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });
  const promptDefault = () =>
    showPrompt(
      "Invitations per new member",
      "Every member who joins from now on is given this many. Members already inside keep what they have.",
      (value) => {
        const n = Number.parseInt((value ?? "").trim(), 10);
        if (!Number.isInteger(n) || n < 0 || n > 1000) {
          showAlert("Not a number we can use", "Enter a whole number between 0 and 1000.");
          return;
        }
        setDefault.mutate(n);
      },
      // Not read yet: nothing to suggest, and the field opens empty (iOS puts this default in the
      // field, so a placeholder would be sent with what is typed). A number written in here was once
      // taken for production's, which is the admins' setting and changes.
      defaultQuota.data != null ? String(defaultQuota.data) : undefined,
    );

  if (profileLoaded && !isAdmin) return <Redirect href="/(tabs)" />;

  // Before 0049 there is nothing to count; under five active members the database does not say how many.
  const growthLine =
    growth.data === null
      ? "Growth needs migration 0049"
      : growth.data?.actives.week === null
        ? "Fewer than 5 active this week"
        : countLine({ data: growth.data?.actives.week ?? undefined, isError: growth.isError }, (n) => `${n} active this week`);

  // Before 0050 there is no Launch to read; then the first circle and how far it is.
  const launchLine =
    launch.data === null
      ? "Launch needs migration 0050"
      : launch.data
        ? launchDashboardLine(launch.data)
        : launch.isError
          ? "Couldn’t read it just now"
          : "\u00a0";

  const rows = [
    {
      icon: "inbox" as const,
      title: "Applications",
      sub: countLine(pendingApps, (n) => `${n} waiting for review`),
      href: "/admin/applications",
    },
    {
      icon: "flag" as const,
      title: "Reports",
      sub: countLine(openReports, (n) => `${n} open`),
      href: "/admin/reports",
    },
    {
      icon: "users" as const,
      title: "Members",
      sub: "Warn, suspend, reinstate",
      href: "/admin/members",
    },
    { icon: "trending-up" as const, title: "Growth", sub: growthLine, href: "/admin/growth" },
    { icon: "target" as const, title: "Launch", sub: launchLine, href: "/admin/launch" },
    { icon: "key" as const, title: "Keys", sub: keysDashboardLine(keys.data, keys.isError), href: "/admin/keys" },
    { icon: "user-check" as const, title: "Reception", sub: "Admit members at an evening", href: "/admin/reception" },
  ];

  return (
    <Screen>
      <Text style={styles.intro}>
        Decisions here are made by people. Nothing in VINTAGE bans or removes
        automatically.
      </Text>
      <Pressable style={styles.row} onPress={promptDefault}>
        <Feather name="mail" size={20} color={colors.ink} />
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>Invitations per member</Text>
          <Text style={styles.rowSub}>
            {defaultQuota.data != null ? `${defaultQuota.data} for each new member` : "The default allowance"}
          </Text>
        </View>
        <Feather name="edit-2" size={16} color={colors.inkFaint} />
      </Pressable>
      {rows.map((row) => (
        <Pressable key={row.href} style={styles.row} onPress={() => router.push(row.href)}>
          <Feather name={row.icon} size={20} color={colors.ink} />
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{row.title}</Text>
            <Text style={styles.rowSub}>{row.sub}</Text>
          </View>
          <Feather name="chevron-right" size={18} color={colors.inkFaint} />
        </Pressable>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: { ...type.caption, marginTop: spacing.lg, marginBottom: spacing.lg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.paperRaised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    marginBottom: spacing.md,
  },
  rowText: { flex: 1, marginLeft: spacing.md },
  rowTitle: { fontSize: 15, fontWeight: "600", color: colors.ink },
  rowSub: { fontSize: 12, color: colors.inkFaint, marginTop: 2 },
});
