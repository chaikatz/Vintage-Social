import { supabase } from "@/lib/supabase";
import { isDemoMode } from "@/lib/env";
import { functionMissing, noteRpcMissing, rpcKnownMissing } from "./rpcMissing";

/**
 * A member's word that they are 18 or over.
 *
 * Recorded by the database (attest_adult, migration 0048) against the
 * caller, with where they gave it. Where the database has no such function
 * yet, nothing is recorded and nothing fails: the door goes on as before.
 */

/** Where the member said it: applying, joining on an invitation, or in the waiting room. */
export type AdultVia = "apply" | "invite" | "waiting_room";

export async function attestAdult(via: AdultVia): Promise<void> {
  if (isDemoMode() || rpcKnownMissing("attest_adult")) return;
  const { error } = await supabase.rpc("attest_adult", { p_via: via });
  if (!error) return;
  if (functionMissing(error)) {
    noteRpcMissing("attest_adult");
    return;
  }
  throw error;
}
