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
 *
 * 1.4's publication says Share your year, and that an On this day
 * reminder may say where the member was. 1.3's keeps its own date: a
 * phone that never put 1.3's card away (it went from 1.2 or 1.1 straight
 * to 1.4) says 1.3's news first, then 1.4's, as 1.3 said 1.2's. Until
 * LEGAL_UPDATED is set to 1.4's own day (src/legal/documents.ts), the two
 * share 1.3's date and are one publication, 1.3's news first: what is
 * said if 1.3 and 1.4 reach members together.
 */

const FILE = "policy-news.json";
const KEY = "vintage.policy-news";

/**
 * 1.3's publication: the date LEGAL_UPDATED has on release-1.3, which a 1.3
 * phone writes when its card is put away, and its news, with 1.2's first.
 * If 1.3's date moves, this moves with it: while LEGAL_UPDATED is still
 * 1.3's date the two must be equal (tests/policy-news.test.ts).
 */
const UPDATED_1_3 = "December 15, 2026";
const NEWS_1_3 =
  "VINTAGE now notes the date you open the app, not the time, to count how many members use it; admins see only totals. A photograph the admins remove is kept privately for 90 days, or longer when the law requires it, even if its member deletes their account. On this day can now remind you of photographs on this iPhone, if you turn it on in Settings: it works that out on the phone and sends us nothing about your library. Admins can now note which circle of friends a member belongs to; only they see it. For each new member’s first week they see how many members follow them back, how many photographs the members they follow posted, and how many they posted, never what anyone opens or looks at. Each invitation is now for one person, and we keep who made it and who used it. Notices of new photographs come at most once an hour. When the admins delete an account, we keep that they did and why, never its name. A forgotten password is reset by an email sent through our email provider. And the three house rules are now in the Terms of Use, and in Settings.";

/**
 * This publication's news (LEGAL_UPDATED, 1.4's): Share your year, which
 * first ships in 1.3.1, so it names no version; then On this day's
 * reminders naming a place (src/memories/dayPlace.ts). That second
 * sentence is a DRAFT, waiting on the owner's approval with the Privacy
 * Policy's words for it (src/legal/documents.ts): if those are not
 * approved, it goes with them.
 */
const NEWS =
  "In December and January, you can share your Year in Film outside VINTAGE: a few pictures made on your phone from your own photographs, each as a print, with your places left out unless you add them. Nothing about it is noted. An On this day reminder may now say where you were that day, from the place on one of your own posts or where your library records the photographs were taken: it works that out on the phone and sends us nothing about your library.";

/**
 * The publications a member may not have been told of yet, oldest first:
 * 1.3's, then this one; while this one still has 1.3's date, one, saying both.
 */
const PUBLICATIONS: readonly { updated: string; body: string }[] =
  LEGAL_UPDATED === UPDATED_1_3
    ? [{ updated: LEGAL_UPDATED, body: `${NEWS_1_3} ${NEWS}` }]
    : [
        { updated: UPDATED_1_3, body: NEWS_1_3 },
        { updated: LEGAL_UPDATED, body: NEWS },
      ];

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

/** Whether an earlier publication's card was put away on this phone. */
function seenBefore(updated: string): boolean {
  return readDiskCache(FILE, KEY, seenDates)?.[updated] === true;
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
  const body = policyNewsText(
    approvedAt,
    PUBLICATIONS.map((p) => ({ updated: p.updated, seen: p.updated === LEGAL_UPDATED ? seenHere() : seenBefore(p.updated), body: p.body })),
  );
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
