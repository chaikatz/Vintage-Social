import { supabase } from "@/lib/supabase";
import { isDemoMode } from "@/lib/env";
import { functionMissing, noteRpcMissing, rpcKnownMissing } from "./rpcMissing";

/**
 * How the club is growing, for the admins' Growth screen: counted by the
 * database (admin_growth, migration 0049), which refuses anyone but an
 * admin. Counts drawn from members' opening days (note_presence) are
 * withheld below five, so no one member's days can be read from them.
 * Rates and shares are fractions from 0 to 1, rounded to two places.
 */

/** A count drawn from members' opening days: null when it is below five, and not shown. */
export type Withheld = number | null;
export interface Growth {
  as_of: string;
  presence_since: string | null;
  members: { total: number; joined_7d: number; joined_30d: number };
  joins_by_route: Record<"invitation" | "application" | "other", { d7: number; d30: number; all: number }>;
  applications: { pending: number; waitlisted: number; rejected: number; median_days_to_decision: number | null };
  invitations: {
    members_with_link: number; members_who_invited: number; allowance_left: number;
    within_14d: { cohort: number; redeemed: number; per_new_member: number | null };
    top_inviters_30d: { username: string; joined: number }[];
  };
  activation: null | { cohort: number; activated: Withheld; rate: number | null; mutual_5: number; posts_3: number; days_3: Withheld };
  actives: { day: Withheld; week: Withheld; month: Withheld; weekly: { week_start: string; actives: Withheld }[] };
  posting: { week_actives: Withheld; week_posted: Withheld; week_share: number | null; month_actives: Withheld; month_posted: Withheld; month_share: number | null };
}

/** What the demo shows: fixed, with some counts withheld, as a small club's would be. */
export const DEMO_GROWTH: Growth = {
  as_of: "2026-12-08T09:00:00.000Z",
  presence_since: "2026-11-09T00:00:00.000Z",
  members: { total: 48, joined_7d: 3, joined_30d: 11 },
  joins_by_route: {
    invitation: { d7: 2, d30: 8, all: 31 },
    application: { d7: 1, d30: 3, all: 15 },
    other: { d7: 0, d30: 0, all: 2 },
  },
  applications: { pending: 4, waitlisted: 6, rejected: 9, median_days_to_decision: 2.5 },
  invitations: {
    members_with_link: 40,
    members_who_invited: 17,
    allowance_left: 74,
    within_14d: { cohort: 11, redeemed: 7, per_new_member: 0.64 },
    top_inviters_30d: [
      { username: "elena.marchetti", joined: 3 },
      { username: "tomas.lindqvist", joined: 2 },
    ],
  },
  activation: { cohort: 11, activated: 6, rate: 0.55, mutual_5: 7, posts_3: 6, days_3: null },
  actives: {
    day: null,
    week: 21,
    month: 37,
    weekly: [
      { week_start: "2026-11-09", actives: null },
      { week_start: "2026-11-16", actives: 12 },
      { week_start: "2026-11-23", actives: 19 },
      { week_start: "2026-11-30", actives: 21 },
    ],
  },
  posting: { week_actives: 21, week_posted: 9, week_share: 0.43, month_actives: 37, month_posted: 22, month_share: 0.59 },
};

/** The club's growth; null where the database has no such function yet. Any other error throws. */
export async function fetchGrowth(): Promise<Growth | null> {
  if (isDemoMode()) return DEMO_GROWTH;
  if (rpcKnownMissing("admin_growth")) return null;
  const { data, error } = await supabase.rpc("admin_growth");
  if (error) {
    if (!functionMissing(error)) throw error;
    noteRpcMissing("admin_growth");
    return null;
  }
  return (data as Growth | null) ?? null;
}
