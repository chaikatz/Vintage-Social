import { supabase } from "@/lib/supabase";
import { isDemoMode } from "@/lib/env";
import { functionMissing, noteRpcMissing, rpcKnownMissing } from "./rpcMissing";

/**
 * That the member opened the app today: one row a member a UTC day,
 * kept by the database (note_presence, migration 0049) for the admins'
 * counts of who is active. Never throws: a day not noted is a day not
 * counted, and nothing the member sees depends on it.
 *
 * "noted" when the database took it (or in demo mode), "missing" where it
 * has no such function yet, "failed" on any other error.
 */
export async function notePresence(): Promise<"noted" | "missing" | "failed"> {
  if (isDemoMode()) return "noted";
  if (rpcKnownMissing("note_presence")) return "missing";
  try {
    const { error } = await supabase.rpc("note_presence");
    if (!error) return "noted";
    if (functionMissing(error)) {
      noteRpcMissing("note_presence");
      return "missing";
    }
    return "failed";
  } catch {
    return "failed";
  }
}
