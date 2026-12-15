import React from "react";
import { FlatList, ScrollView, type FlatListProps, type LayoutChangeEvent, type ScrollViewProps } from "react-native";
import { useFeedScrollEnabled } from "@/utils/feedHold";
import { keepScrollToOneFinger } from "@/utils/pagerTouches";

/**
 * The lists that carry pinchable photographs: Home's feed, a member's
 * gallery, and the single post. Each is the list it always was, with two
 * things added so that a pinch on a photograph in it never moves the page
 * up or down (src/utils/feedHold.ts).
 *
 * The list's own pan is kept to one finger, as the tab pager's and the
 * Darkroom's are (src/utils/pagerTouches.ts). That is the native side,
 * decided before any finger lands: two fingers never start the list
 * scrolling, however quickly they move, where JavaScript would hear of the
 * pinch only after the list had begun to move with it. A binary without
 * the native module, and the browser, carry on without it.
 *
 * And the list stops scrolling at all while a photograph in it holds the
 * lists: from the second finger landing until both have lifted and the
 * picture is back in its frame, so the finger left down after the other
 * lifts does not scroll it either. When the hold comes and goes only the
 * list draws again, not the screen around it, and the cards in it, which
 * are memoised, stay as they are.
 *
 * A list turned off by its own screen (`scrollEnabled={false}`) stays off.
 */
export function FeedFlatList<T>({
  ref,
  scrollEnabled = true,
  onLayout,
  ...rest
}: FlatListProps<T> & { ref?: React.Ref<FlatList<T>> }) {
  const free = useFeedScrollEnabled();
  const list = React.useRef<FlatList<T> | null>(null);
  const attach = React.useCallback(
    (node: FlatList<T> | null) => {
      list.current = node;
      shareRef(ref, node);
    },
    [ref],
  );
  const laidOut = useOneFinger(list, onLayout);
  return <FlatList {...rest} ref={attach} scrollEnabled={scrollEnabled && free} onLayout={laidOut} />;
}

/** The single post's page: a plain scroll view, held as the lists are. */
export function FeedScrollView({ scrollEnabled = true, onLayout, ...rest }: ScrollViewProps) {
  const free = useFeedScrollEnabled();
  const scroll = React.useRef<ScrollView | null>(null);
  const laidOut = useOneFinger(scroll, onLayout);
  return <ScrollView {...rest} ref={scroll} scrollEnabled={scrollEnabled && free} onLayout={laidOut} />;
}

/**
 * The list's layout, which also tells the native side, once, that the
 * list's pan takes one finger: the first layout is the first moment its
 * native scroll view is sure to be there. The screen's own `onLayout`, if
 * it has one, is called as before.
 */
function useOneFinger(
  view: React.RefObject<unknown>,
  onLayout: ((e: LayoutChangeEvent) => void) | null | undefined,
): (e: LayoutChangeEvent) => void {
  const told = React.useRef(false);
  const own = React.useRef(onLayout);
  own.current = onLayout;
  return React.useCallback(
    (e: LayoutChangeEvent) => {
      own.current?.(e);
      if (told.current) return;
      told.current = true;
      void keepScrollToOneFinger(view.current);
    },
    [view],
  );
}

/** Hands the list to the screen's own ref, whichever kind it is. */
function shareRef<V>(ref: React.Ref<V> | undefined, node: V | null) {
  if (typeof ref === "function") ref(node);
  else if (ref) (ref as React.RefObject<V | null>).current = node;
}
