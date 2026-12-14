import React, { useSyncExternalStore } from "react";
import { useRouter } from "expo-router";
import { CardButton, NoticeCard } from "@/components/NoticeOffer";
import { LEGAL_UPDATED } from "@/legal/documents";
import { readDiskCache, writeDiskCache } from "@/utils/diskCache";
import { policyNewsDue, policyNewsText } from "@/utils/legalDate";

/**
 * What is new in the Privacy Policy, said once on each phone to the
 * members who were let in before it changed, as 1.1 said once that Where
 * could suggest places. Read it opens the policy; either button puts the
 * card away for this publication. The next publication (a new
 * LEGAL_UPDATED) is news again, and the body says that publication's news.
 * 1.2 is not released on its own, so 1.3's one publication says 1.2's
 * news first (the opening days, removed photographs and On this day), then
 * its own: circles, a new member's first week, invitations for one
 * person, notices of new photographs once an hour, the record of an
 * account the admins delete, the email that resets a password, and the
 * house rules. Every member let in before LEGAL_UPDATED reads all of it
 * once, on each phone.
 */

const FILE = "policy-news.json";
const KEY = "vintage.policy-news";

/** This publication's news (LEGAL_UPDATED, 1.3's), with 1.2's first. */
const NEWS =
  "VINTAGE now notes the date you open the app, not the time, to count how many members use it; admins see only totals. A photograph the admins remove is kept privately for 90 days, or longer when the law requires it, even if its member deletes their account. On this day can now remind you of photographs on this iPhone, if you turn it on in Settings: it works that out on the phone and sends us nothing about your library. Admins can now note which circle of friends a member belongs to; only they see it. For each new member’s first week they see how many members follow them back, how many photographs the members they follow posted, and how many they posted, never what anyone opens or looks at. Each invitation is now for one person, and we keep who made it and who used it. Notices of new photographs come at most once an hour. When the admins delete an account, we keep that they did and why, never its name. A forgotten password is reset by an email sent through our email provider. And the three house rules are now in the Terms of Use, and in Settings.";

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

/** Put away for this publication. */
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

/** The card, for a member let in at `approvedAt` (Home shows it while usePolicyNews says it is due). */
export function PolicyNews({ approvedAt }: { approvedAt: string | null | undefined }) {
  const router = useRouter();
  const body = policyNewsText(approvedAt, [{ updated: LEGAL_UPDATED, seen: seenHere(), body: NEWS }]);
  return (
    <NoticeCard
      eyebrow="PRIVACY POLICY"
      title="What is new."
      body={body}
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
