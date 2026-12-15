/**
 * The room a page's list leaves under its last row.
 *
 * On a tab, the tab bar is under the page, and the bar already stands
 * clear of the home indicator: its own padding is the bottom inset
 * (app/(tabs)/_layout.tsx). A list there that added the inset again would
 * end in a band of empty paper as tall as the home indicator's, over the
 * bar. So on a tab the list leaves only its own margin; on a screen of
 * its own (a member's page, pushed over the tabs), the list runs to the
 * foot of the screen, and leaves the inset under its margin as well.
 */
export function pageFoot(bottomInset: number, onTab: boolean, margin: number, least = margin): number {
  if (onTab) return least;
  const inset = Number.isFinite(bottomInset) && bottomInset > 0 ? bottomInset : 0;
  return Math.max(least, inset + margin);
}
