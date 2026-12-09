import React, { useSyncExternalStore } from "react";
import { useRouter } from "expo-router";
import { CardButton, NoticeCard } from "@/components/NoticeOffer";
import { LEGAL_UPDATED } from "@/legal/documents";
import { readDiskCache, writeDiskCache } from "@/utils/diskCache";
import { policyNewsDue } from "@/utils/legalDate";

/**
 * What is new in the Privacy Policy, said once on each phone to the
 * members who were let in before it changed, as 1.1 said once that Where
 * could suggest places. Read it opens the policy; either button puts the
 * card away for this publication. The next publication (a new
 * LEGAL_UPDATED) is news again, and the body says that publication's news:
 * since 1.3, circles, a new member's first week and the house rules (1.2's
 * card said the opening days, removed photographs and On this day).
 */

const FILE = "policy-news.json";
const KEY = "vintage.policy-news";

/** The publications seen on this phone, by their date as LEGAL_UPDATED writes it. */
function seenDates(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

let seen: boolean | null = null;
const listeners = new Set<() => void>();

function seenHere(): boolean {
  if (seen === null) seen = readDiskCache(FILE, KEY, seenDates)?.[LEGAL_UPDATED] === true;
  return seen;
}

export function markPolicyNewsSeen(): void {
  seen = true;
  writeDiskCache(FILE, KEY, { ...(readDiskCache(FILE, KEY, seenDates) ?? {}), [LEGAL_UPDATED]: true });
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether the card is due for a member let in at `approvedAt`, on this phone. */
export function usePolicyNews(approvedAt: string | null | undefined): boolean {
  const wasSeen = useSyncExternalStore(subscribe, seenHere);
  return policyNewsDue({ approvedAt, seen: wasSeen, updated: LEGAL_UPDATED });
}

export function PolicyNews() {
  const router = useRouter();
  return (
    <NoticeCard
      eyebrow="PRIVACY POLICY"
      title="What is new."
      body="Admins can now note which circle of friends a member belongs to; only they see it. For each new member’s first week they see how many members follow them back, how many photographs the members they follow posted, and how many they posted, never what anyone opens or looks at. And the three house rules are now in the Terms of Use, and in Settings."
      testID="policy-news"
    >
      <CardButton
        title="Read it"
        hint="Opens the Privacy Policy."
        onPress={() => {
          router.push("/legal/privacy");
          markPolicyNewsSeen();
        }}
      />
      <CardButton title="Close" hint="Puts this away." quiet onPress={markPolicyNewsSeen} />
    </NoticeCard>
  );
}
