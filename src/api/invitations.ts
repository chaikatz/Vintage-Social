import { supabase } from "@/lib/supabase";
import { isDemoMode } from "@/lib/env";
import * as demo from "@/demo/store";
import { functionMissing } from "./rpcMissing";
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

/**
 * An invitation for one person (migration 0053).
 *
 * Each invitation is made for one person the member knows, and lets one
 * person in: it is spent when they join, and a leaked one lets in one
 * person, not fifty. The member sees the ones not used yet, and may
 * cancel any of them; one nobody uses lapses after 30 days. The database
 * keeps nothing about the person it is for: a code, when it was made,
 * when it lapses, and who used it.
 */
export interface UnusedInvitation {
  id: string;
  code: string;
  created_at: string;
  expires_at: string;
}

export interface MyInvitations {
  unused: UnusedInvitation[];
  /** Whether another can be made. Never shown as a number (the owner's decision A). */
  left: number;
  /** The member's old shared link, from before 1.3, while it still lets people in; until: the day it closes, if one is set. */
  shared: { slug: string; until: string | null } | null;
}

/** Said when the server does not have 0053 yet. */
export const INVITATIONS_NOT_READY = "Invitations aren’t ready on the server yet. Try again later.";

export async function fetchMyInvitations(): Promise<MyInvitations> {
  if (isDemoMode()) return demo.demoMyInvitations();
  const { data, error } = await supabase.rpc("my_invitations");
  if (error) {
    if (functionMissing(error)) throw new Error(INVITATIONS_NOT_READY);
    throw error;
  }
  const row = (data ?? {}) as Partial<MyInvitations>;
  return {
    unused: Array.isArray(row.unused) ? row.unused : [],
    left: Number(row.left ?? 0),
    shared: row.shared && typeof row.shared.slug === "string" ? { slug: row.shared.slug, until: row.shared.until ?? null } : null,
  };
}

/** A new invitation for one person: its id, its code and when it lapses. The database's own words when it refuses. */
export async function makeInvitation(): Promise<{ id: string; code: string; expires_at: string }> {
  if (isDemoMode()) return demo.demoMakeInvitation();
  const { data, error } = await supabase.rpc("create_invitation");
  if (error) {
    if (functionMissing(error)) throw new Error(INVITATIONS_NOT_READY);
    throw error;
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.id || !row?.code) throw new Error("No invitation was made. Try again in a moment.");
  return { id: String(row.id), code: String(row.code), expires_at: String(row.expires_at) };
}

/** Cancel one of the member's unused invitations: true when it was. */
export async function cancelInvitation(id: string): Promise<boolean> {
  if (isDemoMode()) return demo.demoCancelInvitation(id);
  const { data, error } = await supabase.rpc("cancel_invitation", { p_id: id });
  if (error) throw error;
  return Boolean(data);
}

/** Close the member's old shared link: no one else joins through it. */
export async function closeSharedLink(): Promise<void> {
  if (isDemoMode()) return demo.demoCloseSharedLink();
  const { error } = await supabase.rpc("close_shared_link");
  if (error) throw error;
}
