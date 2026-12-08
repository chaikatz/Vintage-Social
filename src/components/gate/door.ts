import { describeSlugProblem, slugFromInput } from "@/utils/inviteLink";

/**
 * The door's two ways out, as plain rules (useDoor has the hook).
 *
 * Signed in, nobody belongs on the invitation card. Joining makes the
 * account first and takes up the invitation second, so a refusal of the
 * second (the last place taken, a dropped connection) left the new member
 * signed in on the card, where every further try was "User already
 * registered". And a member who opened an invitation link while signed in
 * could make a second account over the first, without the sign-out that
 * clears the first one's things from the phone. So once there is a
 * session, and nothing is being sent, the card goes in, once: the root
 * then says where this member belongs, the app or the waiting room, whose
 * "I have an invitation" takes the code with the account already made.
 */
export function shouldGoIn(signedIn: boolean, busy: boolean, gone: boolean): boolean {
  return signedIn && !busy && !gone;
}

/**
 * The invitation a signed-in visitor takes through the door: the one the
 * card was opened with (a link tapped by someone waiting), so that the
 * waiting room offers it rather than asking for it to be typed again. Not
 * once a join has been tried on the card: its own words said what became
 * of that invitation. Only a code the database could take.
 */
export function invitationCarried(arrivedWith: string, joinTried: boolean): string | undefined {
  if (joinTried) return undefined;
  const slug = slugFromInput(arrivedWith);
  return slug && !describeSlugProblem(slug) ? slug : undefined;
}

/**
 * A second invitation tapped while the card is open (a newer link, from
 * the same member or another): its code goes into the field if the field
 * is empty or still holds what the last link brought, and either way it
 * becomes the invitation the card arrived with, so the door carries it
 * (invitationCarried) and it is asked about at once. A code the visitor
 * typed is theirs and stays. Null when there is nothing to change: no new
 * link, the same one again, or none the database could take.
 */
export function arrivalUpdate(
  current: { code: string; arrivedWith: string },
  incoming: string | undefined,
): { code: string; arrivedWith: string } | null {
  const next = slugFromInput(incoming ?? "");
  if (!next || describeSlugProblem(next)) return null;
  if (next === slugFromInput(current.arrivedWith)) return null;
  const untouched = !current.code.trim() || current.code === current.arrivedWith;
  return { code: untouched ? next : current.code, arrivedWith: next };
}

/**
 * The code an invitation's web address carries to the card
 * (app/i/[slug].tsx): in lower case, as the database keeps it, or nothing
 * when it is not one the database could take, so the card opens on its
 * welcome rather than on a refusal of an address mangled in a message.
 */
export function linkedCode(slug: string | string[] | undefined): string {
  const code = (typeof slug === "string" ? slug : "").trim().toLowerCase();
  return code && !describeSlugProblem(code) ? code : "";
}

/**
 * Whether the invitation card is already open in the stack a tapped link
 * lands in (app/i/[slug].tsx, app/invite/[slug].tsx), under the link's own
 * route or further down. Then the link goes back to that card with its
 * code (useBackToTheCard), rather than opening a second one over it.
 */
export function cardOpenIn(routes: readonly { name: string }[] | undefined): boolean {
  return Boolean(routes?.some((route) => route.name === "(gate)/invite"));
}

/**
 * Who tapped an invitation's link, as far as the app knows yet: not known
 * while the session, or a signed-in member's profile, is still being read;
 * a member already let in; or anyone else (signed out, or waiting), for
 * whom the card is.
 */
export type LinkTapper = "reading" | "member" | "visitor";

export function linkTappedBy(session: unknown, profileLoaded: boolean, status: string | null | undefined): LinkTapper {
  if (session === undefined || (session && !profileLoaded)) return "reading";
  return session && status === "approved" ? "member" : "visitor";
}

/** What the back mark needs of the router. */
export interface DoorRouter {
  canGoBack(): boolean;
  back(): void;
  replace(href: "/"): void;
}

/**
 * The back mark at the door: the screen before, or, when the card is the
 * first screen there is (the app opened by a tapped invitation), the root,
 * which knows where the visitor belongs. `back()` with nothing behind it
 * did nothing, and the card had no way off it.
 */
export function backFromDoor(router: DoorRouter): void {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}
