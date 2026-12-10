import { useEffect, useRef } from "react";
import { Animated, Easing } from "react-native";

/**
 * The film's clock: one value that runs from 0 to 1 over an item, on the
 * native driver, and says when it gets there. The bar's fill and the slow
 * move over a photograph are both drawn from it, so the picture and the
 * bar stop together when the film is paused or held, and go on together.
 *
 * The item ends with the animation itself, not a timer of its own. Where
 * it stands when it stops is worked out from the time it ran, so it never
 * waits on the native side to say, and is set back on the value at once:
 * going on again starts from exactly there. An item of no length (the end
 * card) never starts.
 *
 * Each item has a value of its own, made at 0 as the item is first drawn.
 * One value carried from item to item would still stand where the last
 * item ended when the next is first drawn, and be set back only after
 * that drawing reached the screen: the next bar would show full for a
 * frame, then empty.
 */
export function useReelClock(itemKey: string, ms: number, running: boolean, onDone: () => void): Animated.Value {
  const done = useRef(onDone);
  done.current = onDone;
  // Where the current item stands, which run of the clock is the live one, and the item's own value.
  const place = useRef<Place | null>(null);
  if (place.current == null || place.current.key !== itemKey) {
    place.current = { key: itemKey, at: 0, run: (place.current?.run ?? 0) + 1, progress: new Animated.Value(0) };
  }
  const { progress } = place.current;

  useEffect(() => {
    const here = place.current;
    if (here == null || here.key !== itemKey) return;
    if (!running || ms <= 0) {
      progress.stopAnimation();
      progress.setValue(here.at);
      return;
    }
    const run = ++here.run;
    const from = Math.min(1, Math.max(0, here.at));
    const startedAt = Date.now();
    progress.setValue(from);
    Animated.timing(progress, {
      toValue: 1,
      duration: Math.max(0, (1 - from) * ms),
      easing: Easing.linear,
      useNativeDriver: true,
    }).start(({ finished }) => {
      // Only the live run, on the item it was started for, may end it: a stop
      // arriving late from an earlier run never moves the film on.
      if (!finished || place.current !== here || here.run !== run) return;
      here.at = 1;
      done.current();
    });
    return () => {
      // Moved on to another item: this one's value is let go where it stands.
      if (place.current !== here) {
        progress.stopAnimation();
        return;
      }
      if (here.run !== run) return;
      here.run += 1;
      here.at = Math.min(1, from + (Date.now() - startedAt) / ms);
      progress.stopAnimation();
      progress.setValue(here.at);
    };
  }, [itemKey, ms, running, progress]);

  return progress;
}

interface Place {
  key: string;
  /** Where the item stands, 0 to 1, while its clock is stopped. */
  at: number;
  /** Bumped by each run of the clock, so only the live one may end the item. */
  run: number;
  progress: Animated.Value;
}
