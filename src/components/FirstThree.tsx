import React, { useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { CardButton, NoticeCard } from "@/components/NoticeOffer";
import { darkroomAvailable } from "@/darkroom/source";
import { colors, radii, spacing } from "@/theme";
import { readDiskCache, writeDiskCache } from "@/utils/diskCache";
import { firstThreeState, type FirstThreeProgress } from "@/utils/firstThree";
import type { ProfileRow } from "@/types/db";

/**
 * Your first three, as Home and the member's own empty grid show it: three
 * small frames that fill as photographs are posted, the way into the
 * Memory Room, the way to Search, and Not now. It asks for nothing (the
 * room asks for the library itself, from its own first page), so it can
 * be put away; put away, it stays away on this phone. When it is shown is
 * src/utils/firstThree.ts.
 */

const FILE = "first-three.json";
const KEY = "vintage.first-three";

/** The file holds each member's put-away, by id: the phone keeps one file, whoever is signed in. */
function byMember(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

const putAway = new Map<string, boolean>();
const listeners = new Set<() => void>();

function isPutAway(userId: string): boolean {
  let known = putAway.get(userId);
  if (known === undefined) {
    known = readDiskCache(FILE, KEY, byMember)?.[userId] === true;
    putAway.set(userId, known);
  }
  return known;
}

/** Not now: put away for good, on this phone, for this member. */
export function dismissFirstThree(userId: string): void {
  putAway.set(userId, true);
  writeDiskCache(FILE, KEY, { ...(readDiskCache(FILE, KEY, byMember) ?? {}), [userId]: true });
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The card's progress while it is due for this member, or null. */
export function useFirstThree(userId: string, profile: ProfileRow | null | undefined): FirstThreeProgress | null {
  const dismissed = useSyncExternalStore(subscribe, () => (userId ? isPutAway(userId) : true));
  if (!userId || !profile) return null;
  return firstThreeState({
    status: profile.status,
    postCount: profile.post_count,
    approvedAt: profile.approved_at,
    now: Date.now(),
    dismissed,
  });
}

export function FirstThree({ userId, done }: { userId: string; done: number }) {
  const router = useRouter();
  const filled = Math.max(0, Math.min(3, done));
  return (
    <NoticeCard
      eyebrow="YOUR FIRST THREE"
      title="Three photographs you never posted."
      body="The Memory Room finds them on this iPhone: this day in other years, or one from the back of the drawer."
      testID="first-three"
      extra={
        <View style={styles.frames} accessible accessibilityLabel={`${filled} of 3 posted`}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={[styles.frame, i < filled && styles.frameFilled]} />
          ))}
        </View>
      }
    >
      <CardButton
        title="Open the Memory Room"
        hint="Opens the Memory Room."
        onPress={() => {
          if (darkroomAvailable()) router.push("/darkroom");
          else router.navigate("/(tabs)/create");
        }}
      />
      <CardButton title="Find members in Search" hint="Opens Search." quiet onPress={() => router.navigate("/(tabs)/search")} />
      <CardButton title="Not now" hint="Puts this away." quiet onPress={() => dismissFirstThree(userId)} />
    </NoticeCard>
  );
}

const styles = StyleSheet.create({
  frames: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  frame: {
    width: 28,
    height: 34,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.paper,
  },
  frameFilled: { backgroundColor: colors.ink, borderColor: colors.ink },
});
