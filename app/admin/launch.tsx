import React, { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/providers/SessionProvider";
import { Screen } from "@/components/Screen";
import { LoadFailed } from "@/components/LoadFailed";
import { UserRow } from "@/components/UserRow";
import { Button } from "@/components/Button";
import {
  fetchLaunch,
  markCircle,
  saveCircle,
  topUpInvitations,
  unmarkCircle,
  type Launch,
  type LaunchCircle,
  type LaunchMember,
  type LaunchOut,
} from "@/api/launch";
import { showAlert, showPrompt } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { SETTLED, applicationsLine, circleProgress, foundingLine, markedLine, newcomerLine, outCutLine, outLine } from "@/utils/launchWords";
import { colors, radii, spacing, type } from "@/theme";

// A row that breaks this page breaks only this page, with the way back on
// it as well as in the header: opened from a link, an admin page is the
// first in its stack and has no back button (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/** A circle's size, as typed: a whole number from 1 to 1000, or null. */
function sizeOf(value: string): number | null {
  const n = Number.parseInt(value.trim(), 10);
  return Number.isInteger(n) && n >= 1 && n <= 1000 && String(n) === value.trim() ? n : null;
}

const NOT_A_SIZE = () => showAlert("Not a number we can use", "Enter a whole number between 1 and 1000.");

/**
 * The admins' Launch screen: VINTAGE opens one circle of friends at a
 * time, and this is how far the first one is (admin_launch, 0050). The
 * circles an admin names and the members marked in them, with founding;
 * the members who have taken up every invitation, the latest first and
 * nothing else about them, each given more with one tap (not one whose
 * invitations an admin took down); how long applications have waited;
 * and each new member's first week, from follows and posts only. Only
 * admins see a mark, and nothing is kept about anyone who is not a
 * member. Read under the same key as the dashboard's line, so either
 * reads it once for both.
 */
export default function AdminLaunch() {
  const router = useRouter();
  // Opened by a link by someone who is not an admin: nothing is read for
  // them, and they are sent home below.
  const { isAdmin, profileLoaded } = useSession();
  const queryClient = useQueryClient();
  const launch = useQuery({
    queryKey: ["admin-launch"],
    queryFn: fetchLaunch,
    enabled: isAdmin,
  });
  // The circles whose members are shown, by id.
  const [shown, setShown] = useState<ReadonlySet<number>>(() => new Set());

  const reread = () => queryClient.invalidateQueries({ queryKey: ["admin-launch"] });

  const save = useMutation({
    mutationFn: ({ circle, name, target }: { circle: number | null; name: string; target: number }) => saveCircle(circle, name, target),
    onSuccess: reread,
    onError: (err) => showAlert("Couldn’t save the circle", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });
  const mark = useMutation({
    mutationFn: ({ circle, usernames }: { circle: number; usernames: string[] }) => markCircle(circle, usernames),
    onSuccess: (result) => {
      showAlert("Marked", markedLine(result));
      return reread();
    },
    onError: (err) => showAlert("Couldn’t mark them", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });
  const unmark = useMutation({
    mutationFn: (profileId: string) => unmarkCircle(profileId),
    onSuccess: reread,
    onError: (err) => showAlert("Couldn’t take them out", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });
  // One tap, no question: the member is told by the note admin_set_invite_quota files. A member whose
  // invitations an admin took down is not on the list (admin_launch, 0050), so this never hands them back.
  const topUp = useMutation({
    mutationFn: ({ member, step }: { member: LaunchOut; step: number }) => topUpInvitations(member, step),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-launch"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-members"] }),
      ]),
    onError: (err) => showAlert("Couldn’t give more invitations", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });

  // Pulled down: read again, and said if that failed, while what was read before stays on screen.
  const refresh = () => {
    launch
      .refetch({ throwOnError: true })
      .catch((err) => showAlert("Couldn’t refresh Launch", errorMessage(err, "Nothing changed. Try again in a moment.")));
  };

  const addCircle = () =>
    showPrompt("A new circle", "Its name, as only admins will see it.", (typed) =>
      showPrompt(`How many people does ${typed} hold?`, "The number you are aiming for. It can change.", (value) => {
        const target = sizeOf(value);
        if (target === null) return NOT_A_SIZE();
        save.mutate({ circle: null, name: typed, target });
      }),
    );
  const resize = (c: LaunchCircle) =>
    showPrompt(
      `How many people does ${c.name} hold?`,
      "The number you are aiming for. It can change.",
      (value) => {
        const target = sizeOf(value);
        if (target === null) return NOT_A_SIZE();
        save.mutate({ circle: c.id, name: c.name, target });
      },
      String(c.target),
    );
  const rename = (c: LaunchCircle) =>
    showPrompt(`Rename ${c.name}`, "Its name, as only admins will see it.", (typed) => save.mutate({ circle: c.id, name: typed, target: c.target }), c.name);
  const markIn = (c: LaunchCircle) =>
    showPrompt(`Mark members of ${c.name}`, "Their usernames, separated by spaces or commas. Only members are marked.", (value) =>
      mark.mutate({ circle: c.id, usernames: value.split(/[\s,]+/).filter(Boolean) }),
    );
  const takeOut = (c: LaunchCircle, member: LaunchMember) =>
    showAlert(`Take ${member.username} out of ${c.name}?`, undefined, [
      { text: "Take out", style: "destructive", onPress: () => unmark.mutate(member.id) },
      { text: "Cancel", style: "cancel" },
    ]);
  const toggle = (c: LaunchCircle) =>
    setShown((ids) => {
      const next = new Set(ids);
      if (next.has(c.id)) next.delete(c.id);
      else next.add(c.id);
      return next;
    });

  // After every hook: a member who is not an admin never sees this, even from a link.
  if (profileLoaded && !isAdmin) return <Redirect href="/(tabs)" />;

  const now = new Date();
  const data: Launch | null | undefined = launch.data;
  // The list holds the latest 200 who have run out; said when there are more.
  const cut = data ? outCutLine(data.invitations.out.length, data.invitations.out_total) : null;

  return (
    <Screen padded={false}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={launch.isRefetching} onRefresh={refresh} tintColor={colors.inkFaint} />}
      >
        {data ? (
          <>
            <View style={styles.section}>
              <Text style={styles.title} accessibilityRole="header">
                Circles
              </Text>
              <Text style={styles.lead}>
                Mark the members who belong to each circle. Only admins see a mark, and nothing is kept about anyone who is not a member.
              </Text>
              <Text style={styles.line}>{foundingLine(data.founding.limit, data.founding.last_number)}</Text>
              {data.circles.length === 0 ? <Text style={styles.line}>No circles yet.</Text> : null}
              {data.circles.map((c) => (
                <View key={c.id} style={styles.circle}>
                  <View style={styles.circleHead}>
                    <Text style={styles.circleName}>{c.name}</Text>
                    <Text style={styles.value}>{circleProgress(c)}</Text>
                  </View>
                  <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <View style={[styles.barFill, { width: `${Math.min(100, (c.marked / Math.max(1, c.target)) * 100)}%` }]} />
                  </View>
                  <View style={styles.actions}>
                    <Button title="Mark members" variant="secondary" small onPress={() => markIn(c)} />
                    <Button title="Size" variant="secondary" small onPress={() => resize(c)} />
                    <Button title="Rename" variant="secondary" small onPress={() => rename(c)} />
                    <Button title={shown.has(c.id) ? "Hide members" : "Show members"} variant="quiet" small onPress={() => toggle(c)} />
                  </View>
                  {shown.has(c.id) && c.members.length === 0 ? <Text style={styles.line}>Nobody marked yet.</Text> : null}
                  {shown.has(c.id) ? (
                    <View style={styles.members}>
                      {c.members.map((m) => (
                        <UserRow
                          key={m.id}
                          username={m.username}
                          avatarPath={null}
                          onPress={() => router.push(`/user/${m.username}`)}
                          right={<Button title="Take out" variant="danger" small onPress={() => takeOut(c, m)} />}
                        />
                      ))}
                    </View>
                  ) : null}
                </View>
              ))}
              <Button title="Add a circle" variant="secondary" small onPress={addCircle} style={styles.add} />
            </View>

            <View style={styles.section}>
              <Text style={styles.title} accessibilityRole="header">
                Out of invitations
              </Text>
              <Text style={styles.lead}>
                Members who have taken up every invitation they were given, the latest first. Anyone whose invitations an admin took down is left out.
              </Text>
              {data.invitations.out.length === 0 ? <Text style={styles.line}>Nobody has run out.</Text> : null}
            </View>
            {data.invitations.out.map((m) => (
              <UserRow
                key={m.id}
                username={m.username}
                avatarPath={m.avatar_url}
                title={m.full_name}
                subtitle={outLine(m)}
                onPress={() => router.push(`/user/${m.username}`)}
                right={
                  data.invitations.step > 0 ? (
                    <Button
                      title={`Give ${data.invitations.step} more`}
                      small
                      disabled={topUp.isPending}
                      onPress={() => topUp.mutate({ member: m, step: data.invitations.step })}
                    />
                  ) : undefined
                }
              />
            ))}
            {cut ? <Text style={[styles.line, styles.cut]}>{cut}</Text> : null}

            <View style={styles.section}>
              <Text style={styles.title} accessibilityRole="header">
                Applications
              </Text>
              <Pressable style={styles.link} onPress={() => router.push("/admin/applications")} accessibilityRole="button">
                <Text style={[styles.line, styles.linkText]}>{applicationsLine(data.applications)}</Text>
                <Feather name="chevron-right" size={18} color={colors.inkFaint} />
              </Pressable>
            </View>

            <View style={[styles.section, styles.last]}>
              <Text style={styles.title} accessibilityRole="header">
                New members
              </Text>
              <Text style={styles.lead}>
                {`Their first seven days: members they follow who follow them back (${SETTLED.mutual}), photographs from the members they follow (${SETTLED.friends}), and their own (${SETTLED.posts}). Nothing they open or look at is counted.`}
              </Text>
              {data.newcomers.length === 0 ? <Text style={styles.line}>Nobody has joined in the last 30 days.</Text> : null}
            </View>
            {data.newcomers.map((n) => (
              <UserRow
                key={n.id}
                username={n.username}
                avatarPath={n.avatar_url}
                title={n.full_name}
                subtitle={newcomerLine(n, now)}
                onPress={() => router.push(`/user/${n.username}`)}
              />
            ))}
          </>
        ) : data === null ? (
          <Text style={styles.missing}>Launch needs migration 0050.</Text>
        ) : launch.isError ? (
          <LoadFailed what="Launch" onRetry={() => launch.refetch()} />
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxl },
  section: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
  },
  last: { paddingBottom: spacing.sm },
  title: { ...type.label, marginBottom: spacing.sm },
  lead: { ...type.caption, marginBottom: spacing.sm },
  line: { ...type.body, marginTop: spacing.xs },
  value: { ...type.body, fontVariant: ["tabular-nums"] },
  missing: { ...type.body, color: colors.inkSoft, marginTop: spacing.xl, paddingHorizontal: spacing.lg },
  circle: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  circleHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: spacing.sm },
  circleName: { ...type.body, fontWeight: "600", flex: 1 },
  bar: {
    height: 4,
    borderRadius: radii.sm,
    backgroundColor: colors.paperSunken,
    marginTop: spacing.xs,
    overflow: "hidden",
  },
  barFill: { height: 4, backgroundColor: colors.ink },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginTop: spacing.sm },
  // UserRow keeps its own margins: the list runs to the page's edges, as the lists below do.
  members: { marginHorizontal: -spacing.lg, marginTop: spacing.xs },
  add: { alignSelf: "flex-start", marginTop: spacing.md },
  cut: { paddingHorizontal: spacing.lg, color: colors.inkSoft },
  link: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  linkText: { flex: 1, marginTop: 0 },
});
