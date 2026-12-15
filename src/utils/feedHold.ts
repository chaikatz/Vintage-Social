import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

/**
 * Whether the lists that carry photographs may scroll up and down right now.
 *
 * A photograph in the feed is pinched to look closer (src/components/PostMedia.tsx).
 * The list around it went on scrolling under the fingers all the while: the
 * owner, on build 69, "when u zoom into posts the page moves with it if you
 * move ... The feed should not move up and down." The pinch is the
 * photograph's own, so while it lasts the list stands still: from the moment
 * the second finger lands until the last has lifted. The photograph holds
 * the lists for that long, and no longer: a list held still cannot take
 * over a touch that began while it was held, so a flick made while the
 * picture was still springing back never scrolled, and was read as a tap
 * on whatever it began on. Every list that draws a photograph (Home, a
 * member's gallery, the single post) reads the hold and turns its
 * scrolling off while it is held. One finger
 * scrolls as it always did; a double tap still likes, a tap on a clip is
 * still its sound.
 *
 * The same shape as the tab pager's hold (src/utils/tabSwipe.ts), with one
 * thing more: the app put away with a hold still out lets go of every hold,
 * so a pinch cut off by the phone itself can never leave a list stuck. A
 * hold let go of that way is gone for good, and letting go of it again
 * later does nothing to any hold taken since.
 */
const holds = new Set<object>();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

let watching = false;

/** Listens, once, for the app going into the background, and lets go of every hold when it does. */
function watchBackground() {
  if (watching) return;
  watching = true;
  try {
    AppState.addEventListener("change", (state) => {
      if (state === "background") dropFeedHolds();
    });
  } catch {
    // No app state to hear (a test, a browser without it): the holds are let go by their gestures.
  }
}

function take(): object {
  const hold = {};
  holds.add(hold);
  watchBackground();
  emit();
  return hold;
}

function letGo(hold: object) {
  if (holds.delete(hold)) emit();
}

/** Hold the lists still. Returns the release; releasing twice is harmless. */
export function holdFeedScroll(): () => void {
  const hold = take();
  return () => letGo(hold);
}

/**
 * One pinch's hold on the lists, for a photograph whose pinch can be cut
 * short. Taken as the second finger lands and let go as the last lifts;
 * and let go by the photograph itself as it leaves the screen. Taking it
 * again while it is held keeps the one hold. A hold the background let go
 * of is no longer held, so taking it after that holds the lists afresh,
 * whether or not the pinch it was taken for has said it is done.
 */
export function feedGestureHold(): { take: () => void; release: () => void } {
  let hold: object | null = null;
  return {
    take() {
      if (hold && holds.has(hold)) return;
      hold = take();
    },
    release() {
      const held = hold;
      hold = null;
      if (held) letGo(held);
    },
  };
}

/** Lets go of every hold at once: the app has gone into the background. */
export function dropFeedHolds(): void {
  if (holds.size === 0) return;
  holds.clear();
  emit();
}

/** For tests: how many holds are outstanding. */
export function feedScrollHolds(): number {
  return holds.size;
}

/** Whether the lists may scroll: true unless a photograph is being pinched. */
export function useFeedScrollEnabled(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => holds.size === 0,
    () => true,
  );
}
