import { useCallback, useEffect, useRef } from "react";
import { useFocusEffect, useNavigation, useRouter } from "expo-router";
import { enterApp, useSession } from "@/providers/SessionProvider";
import { cardOpenIn, shouldGoIn } from "./door";

/**
 * Sends a signed-in visitor through the door, once (see `shouldGoIn`).
 * Waits while `busy`: a join in progress goes in by itself when it lands,
 * through the `goIn` returned here, which also counts as the once.
 * `invitation` goes with them, for the waiting room (`invitationCarried`).
 */
export function useDoorClosesBehind(busy: boolean, invitation?: string): () => Promise<void> {
  const { session } = useSession();
  const gone = useRef(false);
  // As it stands when the visitor goes in, not when goIn was made.
  const carried = useRef(invitation);
  carried.current = invitation;
  const goIn = useCallback(async () => {
    if (gone.current) return;
    gone.current = true;
    await enterApp(carried.current);
  }, []);
  const signedIn = Boolean(session);
  useEffect(() => {
    if (shouldGoIn(signedIn, busy, gone.current)) void goIn();
  }, [signedIn, busy, goIn]);
  return goIn;
}

/**
 * For the route a tapped invitation opens (app/i/[slug].tsx,
 * app/invite/[slug].tsx): when the card is already open beneath it, back
 * to that card, which is handed the link's code and moves on to it
 * (arrivalUpdate), and true, so the route draws nothing. Redirected, the
 * link laid a second card over the first, which stayed open beneath with
 * the old invitation and its own door, and could take the visitor in with
 * that one in the middle of the new card's join. False when no card is
 * open: the route redirects to a new one, as it always has.
 */
export function useBackToTheCard(code: string): boolean {
  const navigation = useNavigation();
  const router = useRouter();
  const open = cardOpenIn(navigation.getState()?.routes);
  useFocusEffect(
    useCallback(() => {
      if (open) router.dismissTo({ pathname: "/(gate)/invite", params: { slug: code } });
    }, [open, code, router]),
  );
  return open;
}
