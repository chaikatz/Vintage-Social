import { createContext, useContext, useEffect, useRef } from "react";

/**
 * Tapping Search, Activity or Profile while already on it, as Home's
 * "again" is (src/utils/homeRefresh.ts) and Post's (src/post/again.ts):
 * the tab bar says "again", and the page goes back to its top, smoothly,
 * as Home's feed does. Tapping a tab you are not on is plain navigation,
 * and says nothing here. Home and Post keep their own, which do more than
 * go to the top (Home asks for what is new; Post selects the newest
 * photograph); these three only go to the top.
 *
 * As with Home's, the tab bar cannot see the page's list and the page
 * cannot see the tab bar, so the tap is passed as a plain event, one set
 * of listeners for each tab. Nothing is queued: a tap with no listener is
 * a tap that did nothing, which is what it should be.
 */
export type AgainTab = "search" | "activity" | "profile";

const listeners: Record<AgainTab, Set<() => void>> = {
  search: new Set(),
  activity: new Set(),
  profile: new Set(),
};

export function onTabAgain(tab: AgainTab, listener: () => void): () => void {
  listeners[tab].add(listener);
  return () => listeners[tab].delete(listener);
}

export function emitTabAgain(tab: AgainTab): void {
  for (const listener of listeners[tab]) listener();
}

/**
 * What a page scrolls with: a list (FlatList) is taken to an offset, a
 * plain scroll view (ScrollView) to a point. Either is enough here.
 */
export type Scroller =
  | { scrollToOffset(params: { offset: number; animated?: boolean | null }): void }
  | { scrollTo(options: { y?: number; animated?: boolean }): void };

/** Back to the top, animated, as Home's feed goes. Nothing there (a list not drawn yet) is nothing done. */
export function scrollToTop(scroller: Scroller | null | undefined): void {
  if (!scroller) return;
  if ("scrollToOffset" in scroller) scroller.scrollToOffset({ offset: 0, animated: true });
  else scroller.scrollTo({ y: 0, animated: true });
}

/**
 * The tab a page is drawn on, for the lists drawn inside it. The profile's
 * grid, timeline, eras, places, map and movie are each their own scroll
 * view, and the same ones are drawn on a member's page, which is no tab
 * at all. So the Profile tab says which tab it is (`AgainTabContext`), and
 * each of them, under it, goes to its top when that tab is tapped again;
 * on a member's page nothing says so, and nothing listens.
 */
export const AgainTabContext = createContext<AgainTab | null>(null);

/**
 * Takes `ref`'s scroll view to its top when its tab is tapped again: the
 * `tab` given, or, where none is, the one the page says it is on
 * (`AgainTabContext`). `also` is anything more the view puts back with it
 * (a magnified timeline pulled up past its own top comes down to it).
 * The latest `also` is the one called, so it may read the latest state.
 */
export function useTopOnAgain(ref: { readonly current: Scroller | null }, { tab, also }: { tab?: AgainTab; also?: () => void } = {}): void {
  const scope = useContext(AgainTabContext);
  const on = tab ?? scope;
  const more = useRef(also);
  more.current = also;
  useEffect(() => {
    if (!on) return;
    return onTabAgain(on, () => {
      scrollToTop(ref.current);
      more.current?.();
    });
  }, [on, ref]);
}
