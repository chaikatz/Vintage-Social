import { useSyncExternalStore } from "react";
import { readDiskCache, writeDiskCache } from "@/utils/diskCache";

/**
 * Editorial (Preview): how a feed sets out each post, a trial.
 *
 * Editorial is the default (the owner's call for build 79): the same posts
 * and the same buttons, each set out as a print, the way a photograph is
 * shared from VINTAGE (see src/components/feed/EditorialPostCard.tsx), on
 * the paper chosen with it (src/utils/feedPaper.ts). Original is the feed
 * as it was before, kept for a member who picks it in Settings: a phone
 * that has stored "original" keeps it. Home reads it, and
 * so does the gallery, the feed a profile opens into; a post's own page
 * and every other screen keep the original card.
 *
 * A preference of the phone's, like the appearance: one small file in
 * Documents, read once when a feed first draws, written the moment it is
 * changed, never sent anywhere. Signing out leaves it, as it leaves the
 * light or dark print; it says how this phone shows a feed, not anything
 * about the member.
 *
 * The experiment is meant to come out cleanly. EDITORIAL_FEED_PREVIEW.md
 * says how, under "Taking it out of a branch that has it".
 */

export type FeedLayout = "original" | "editorial";

/** The choices, in the order Settings offers them. The first is the default. */
export const FEED_LAYOUTS: readonly { value: FeedLayout; label: string }[] = [
  { value: "editorial", label: "Editorial" },
  { value: "original", label: "Original" },
];

const FILE = "feed-layout.json";
const KEY = "vintage.feed-layout";

/** Anything but a stored "original" is the editorial feed, the default. */
export function parseFeedLayout(raw: unknown): FeedLayout {
  return raw === "original" ? "original" : "editorial";
}

let layout: FeedLayout | null = null;
const listeners = new Set<() => void>();

/** The layout in effect, read from the phone the first time it is asked for. */
export function getFeedLayout(): FeedLayout {
  if (layout === null) layout = readDiskCache(FILE, KEY, parseFeedLayout) ?? "editorial";
  return layout;
}

/** Takes effect at once on a feed already drawn, and is kept for the next launch. */
export function setFeedLayout(next: FeedLayout): void {
  if (getFeedLayout() === next) return;
  layout = next;
  writeDiskCache(FILE, KEY, next);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Subscribe a component to the layout, so a change in Settings redraws it. */
export function useFeedLayout(): FeedLayout {
  return useSyncExternalStore(subscribe, getFeedLayout, getFeedLayout);
}

/** Test seam: listen the way a component does, without rendering one. */
export function __subscribeForTest(listener: () => void): () => void {
  return subscribe(listener);
}

/** Test seam: forget what was read, so the next ask reads the phone again. */
export function __resetFeedLayoutForTest(): void {
  layout = null;
  listeners.clear();
}
