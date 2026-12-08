import { useCallback, useEffect, useRef } from "react";
import { useFocusEffect, useNavigation, useRouter } from "expo-router";
import { enterApp, useSession } from "@/providers/SessionProvider";
import { backFromDoor, cardOpenIn, linkTappedBy, shouldGoIn } from "./door";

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

/**
 * For the route a tapped invitation opens: a member already let in has no
 * use for the card, which takes anyone signed in through the door at once
 * (useDoorClosesBehind, enterApp), closing every screen they had open and
 * leaving them on Home without ever showing the invitation. From 1.2 an
 * invitation's web address opens the app, so a member checking their own
 * link in Messages, or tapping one a friend sent, lands here. They go back
 * to where they were instead, or to Home when the link opened the app
 * (backFromDoor), once. True while that is decided or done, and the route
 * draws nothing: until the session and a signed-in profile are read, who
 * tapped is not known. False for a visitor or someone waiting, who are
 * taken to the card as before.
 */
export function useMemberStaysPut(): boolean {
  const { session, profile, profileLoaded } = useSession();
  const router = useRouter();
  const who = linkTappedBy(session, profileLoaded, profile?.status);
  const gone = useRef(false);
  useEffect(() => {
    if (who !== "member" || gone.current) return;
    gone.current = true;
    backFromDoor(router);
  }, [who, router]);
  return who !== "visitor";
}
