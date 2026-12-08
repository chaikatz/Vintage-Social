import { supabase } from "@/lib/supabase";
import { isDemoMode } from "@/lib/env";
import type { ProfileRow } from "@/types/db";

/**
 * Who joined with your invitation.
 *
 * A plain read of the members whose record names you as the one who
 * invited them (`profiles.invited_by`, recorded when the invitation was
 * taken up), newest first, fifty at most: the members only, never an
 * applicant still waiting. Members read each other's profiles already
 * (0023); this reads nothing more than a profile page does.
 */
export type JoinedMember = Pick<ProfileRow, "id" | "username" | "full_name" | "avatar_url" | "approved_at">;

export async function fetchJoinedWithMyInvitation(myId: string): Promise<JoinedMember[]> {
  if (isDemoMode() || !myId) return [];
  const { data, error } = await supabase
    .from("profiles")
    .select("id, username, full_name, avatar_url, approved_at")
    .eq("invited_by", myId)
    .eq("status", "approved")
    .order("approved_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as JoinedMember[];
}
