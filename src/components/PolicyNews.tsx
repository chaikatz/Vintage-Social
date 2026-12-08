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
 * LEGAL_UPDATED) is news again.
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
      body="VINTAGE now notes the date you open the app, not the time, to count how many members use it; admins see only totals. A photograph the admins remove is kept privately for 90 days, or longer when the law requires it, even if its member deletes their account. And On this day can now remind you of photographs on this iPhone, if you turn it on in Settings: it works that out on the phone and sends us nothing about your library."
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
