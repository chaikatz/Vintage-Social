import { useSyncExternalStore } from "react";

/**
 * Search's back arrow.
 *
 * The arrow is for getting out of a search, and is there only while one
 * is under way: letters typed (a space too: the member put it there),
 * results up, or the field in hand with the keyboard out. On Search's
 * start, Explore, there is no arrow, and the tabs' header is as it was
 * before 1.3.1: the title alone. Back empties the field, puts the keyboard
 * away and leaves Search at its start, where the arrow goes again. It
 * never leaves Search for another tab: the tab bar is how a member goes
 * elsewhere.
 *
 * Search is a tab, and a tab has no native header to carry a back button:
 * the tabs share one header (app/(tabs)/_layout.tsx), which draws the
 * arrow (SearchArrow.tsx) at its top left on Search. The header cannot see
 * what is typed and the page cannot see the header, so the two speak as
 * tapping a tab again does (src/utils/homeRefresh.ts): the page says
 * whether a search is under way (tellSearching), the header draws the
 * arrow while it is (useSearchUnderWay), and a tap is passed back to the
 * page as a plain event (emitSearchBack). VoiceOver's escape (the
 * two-finger scrub) is the same back while a search is under way on
 * Search: the tabs' outermost view takes it then (backOutOfSearch).
 */
const listeners = new Set<() => void>();

export function onSearchBack(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The arrow tapped: false when no page was there to answer it. */
export function emitSearchBack(): boolean {
  if (listeners.size === 0) return false;
  for (const listener of listeners) listener();
  return true;
}

/**
 * Whether a search is under way, from what the page holds: anything in
 * the field (a space too), or the field in hand. Results are up only
 * while there is something in the field, so they are counted with it.
 */
export function searchUnderWay({ query, focused }: { query: string; focused: boolean }): boolean {
  return query.length > 0 || focused;
}

/** Who is waiting to hear that the arrow comes or goes: the header, while it is drawn. */
const watchers = new Set<() => void>();

function watch(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

/** Whether a search is under way, as the page last said; false while no page is there to say. */
let underWay = false;

/** Search says whether a search is under way each time that changes, and false as it goes. */
export function tellSearching(on: boolean): void {
  if (on === underWay) return;
  underWay = on;
  for (const watcher of watchers) watcher();
}

function readUnderWay(): boolean {
  return underWay;
}

/** Whether the arrow is drawn: a search is under way on Search. */
export function useSearchUnderWay(): boolean {
  return useSyncExternalStore(watch, readUnderWay, readUnderWay);
}

/**
 * Back, from the arrow or VoiceOver's escape: the page's to answer, the
 * search put away. Should no page answer (Search broken into its error
 * page, which has its own way out), the search is taken as over, and the
 * arrow and the escape go with it.
 */
export function backOutOfSearch(): void {
  if (!emitSearchBack()) tellSearching(false);
}
