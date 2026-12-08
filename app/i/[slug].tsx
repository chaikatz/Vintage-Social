import { Redirect, useLocalSearchParams } from "expo-router";
import { linkedCode } from "@/components/gate/door";
import { useBackToTheCard, useMemberStaysPut } from "@/components/gate/useDoor";

// A page at the door that breaks breaks only itself, not the whole app.
// There is no header and no tab bar here, so the way back is on the page
// (src/navigation/Recover.tsx): to the page before, or to Home, whose
// guard sends anyone not yet let in to the door or the waiting room.
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/**
 * https://vintagesocial.app/i/<slug>, the address a member shares
 * (inviteUrl), opened in the app by a universal link: from 1.2 the domain
 * is associated with the app (app.json, api/aasa.ts).
 *
 * The same invitation as vintage://invite/<slug> (app/invite/[slug].tsx),
 * carried to the card the same way, so the field is filled in and the
 * page can say who sent it. The code is taken in lower case, as the
 * database keeps it; one it could never take (an address mangled on its
 * way through a message) is dropped, and the card opens on its welcome.
 * Tapped while the card is open, it goes back to that card, which moves
 * on to the newer invitation (useBackToTheCard).
 */
export default function InvitationLink() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const code = linkedCode(slug);
  const cardOpen = useBackToTheCard(code);
  // A member already let in stays where they were (useMemberStaysPut).
  const staysPut = useMemberStaysPut();
  if (staysPut) return null;
  if (cardOpen) return null;
  return <Redirect href={{ pathname: "/(gate)/invite", params: { slug: code } }} />;
}
