import { useSyncExternalStore } from "react";

/**
 * Search's back arrow.
 *
 * Search is a tab, and a tab has no native header to carry a back button:
 * the tabs share one header (app/(tabs)/_layout.tsx), which draws the
 * arrow at its top left on Search, as every pushed screen's header has
 * its chevron there. Back means one of two things, and the page decides
 * which (searchBackStep): a member partway through a search — letters
 * typed, results up, or only the field in hand with the keyboard out — is
 * taken back to Search's start (the field emptied, the keyboard put away,
 * the photographs of Explore under it again); a member already at the
 * start goes back to the tab they came to Search from, or Home where that
 * is not known.
 *
 * As with tapping a tab again (src/utils/homeRefresh.ts), the header
 * cannot see what is typed and the page cannot see the header, so the tap
 * is passed as a plain event: the header says "back", the page answers.
 * Should no page answer (Search broken into its error page, which has its
 * own way out), the header says so, and goes Home itself.
 */
const listeners = new Set<() => void>();

export function onSearchBack(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The arrow tapped: false when nothing was there to answer it. */
export function emitSearchBack(): boolean {
  if (listeners.size === 0) return false;
  for (const listener of listeners) listener();
  return true;
}

export type SearchBackStep = "start" | "leave";

/**
 * What back does from where Search stands: "start", the search under way
 * is put away and Search goes back to how it opened; "leave", Search is
 * at its start already, and back is the tab the member came from. Any
 * letter in the field counts, a space too: the member put it there.
 */
export function searchBackStep({ query, focused }: { query: string; focused: boolean }): SearchBackStep {
  return query.length > 0 || focused ? "start" : "leave";
}

/** The five tabs, by the names their routes have in the pager. */
export type TabName = "index" | "search" | "create" | "activity" | "profile";
const TAB_NAMES: readonly string[] = ["index", "search", "create", "activity", "profile"];

function isTab(name: string): name is TabName {
  return TAB_NAMES.includes(name);
}

/**
 * Which tab is in front, and which was before it. Told by the pager each
 * time a tab comes into focus, however it got there (a tap on the bar, a
 * swipe, a link); a tab coming back into focus when a screen pushed over
 * it is put away is the same tab, and changes nothing. Kept for the life
 * of the app, on this phone only, and never sent anywhere.
 */
export function tabTrail(changed?: () => void) {
  let front: TabName = "index";
  let before: TabName | null = null;
  return {
    shown(name: string): void {
      if (!isTab(name) || name === front) return;
      before = front;
      front = name;
      changed?.();
    },
    /** The tab the member came to `here` from: the one in front before it, or Home when that is not known. */
    cameFrom(here: TabName): TabName {
      return before != null && before !== here ? before : "index";
    },
  };
}

/**
 * What the arrow says it will do, to a member listening with VoiceOver,
 * before it is tapped (its hint): what back does changes with where Search
 * stands, so the hint changes with it. "start", the search under way is
 * cleared; "leave", back is the tab the member came from, named as its
 * tab is; no page to answer (`null`: Search not drawn, or broken into its
 * error page), the header goes Home itself, and says so.
 */
export function searchBackHint(step: SearchBackStep | null, cameFrom: TabName): string {
  if (step === "start") return "Clears the search.";
  return `Goes back to ${TAB_TITLES[step === "leave" ? cameFrom : "index"]}.`;
}

/** Each tab by its title in the pager (app/(tabs)/_layout.tsx), as a member knows it. */
const TAB_TITLES: Record<TabName, string> = {
  index: "Home",
  search: "Search",
  create: "Post",
  activity: "Activity",
  profile: "Profile",
};

/**
 * Who is waiting to hear that what back would do has changed: the arrow,
 * while it is drawn. Told when Search says where it stands, and when a tab
 * comes into focus (the tab back would go to may be another now).
 */
const watchers = new Set<() => void>();

function watch(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

function changed(): void {
  for (const watcher of watchers) watcher();
}

/** Where Search stands, as the page last said; `null` while no page is there to answer the arrow. */
let standing: SearchBackStep | null = null;

/**
 * Search says where it stands, each time that changes (a letter typed, the
 * field taken or put down), and `null` as it goes; the arrow's hint
 * follows. What the arrow does is still the page's to decide when it is
 * tapped (onSearchBack): this is only what it says beforehand.
 */
export function tellSearchStep(step: SearchBackStep | null): void {
  if (step === standing) return;
  standing = step;
  changed();
}

/** The arrow's hint, kept as Search and the trail of tabs change (searchBackHint). */
export function useSearchBackHint(): string {
  return useSyncExternalStore(watch, readHint, readHint);
}

function readHint(): string {
  return searchBackHint(standing, tabs.cameFrom("search"));
}

/** The app's own trail, kept by the tab pager (app/(tabs)/_layout.tsx) and read by Search's back, and by its hint. */
export const tabs = tabTrail(changed);
