/**
 * The tie an invitation made between two members, as one of them sees it
 * on the other's page: the member who invited you, or one who joined with
 * your invitation. Drawn only on those two members' views of each other.
 *
 * `invited_by` is part of each member's record in the club (0007). It is
 * compared only where both sides are known: an absent value on one side
 * never matches an absent value on the other.
 */
export function profileTie(me: { id: string; invited_by: string | null } | null | undefined, profile: { id: string; invited_by: string | null }): "invited-you" | "joined-with-yours" | null {
  if (!me || !me.id || !profile.id || profile.id === me.id) return null;
  if (me.invited_by != null && me.invited_by === profile.id) return "invited-you";
  if (profile.invited_by != null && profile.invited_by === me.id) return "joined-with-yours";
  return null;
}
