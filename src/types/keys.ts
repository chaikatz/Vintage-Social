/**
 * The members' keys (migrations 0057 and 0058), as the app reads them: the
 * member's own key, the admins' list of every key, the evenings, and what
 * Reception is told after a card is read or a member is found by name.
 * The database's JSON, key for key (src/api/keys.ts reads it).
 *
 * A door code never appears here: it leaves the database only inside the
 * member's own signed Wallet card.
 */

export type KeyStatus = "made" | "issued" | "lost" | "revoked";

/** The signed-in member's own live key (my_key). */
export interface MyKey {
  id: string;
  key_no: number;
  issued_at: string;
}

/** A key's holder as their profile is now. */
export interface KeyHolder {
  id: string;
  username: string;
  full_name: string | null;
  avatar_url: string | null;
  member_no: number | null;
  status: string;
}

/** A key as Admin → Keys shows it (admin_list_keys, admin_issue_key, admin_set_key_status). */
export interface KeyRecord {
  id: string;
  key_no: number;
  status: KeyStatus;
  holder: KeyHolder | null;
  issued_at: string | null;
  /** The issuing admin's username. */
  issued_by: string | null;
  status_changed_at: string;
  created_at: string;
  /** Whether a chip is bound to it (later builds). */
  has_chip: boolean;
}

/**
 * One Nº on record, as Admin → Keys lists it: its live key (made or
 * issued), or, where there is none, the newest key under it that was lost
 * or revoked.
 */
export interface KeyRow {
  key_no: number;
  live: KeyRecord | null;
  last: KeyRecord | null;
}

/** An evening (admin_create_event, admin_list_events), and how many came in. */
export interface ClubEvent {
  id: string;
  name: string;
  /** YYYY-MM-DD */
  held_on: string;
  created_at: string;
  admitted: number;
}

export type AdmitOutcome = "admitted" | "already_in" | "unknown_code" | "key_not_live" | "not_a_member";

export interface AdmittedMember {
  id: string;
  username: string;
  full_name: string | null;
  avatar_url: string | null;
}

/** What Reception is told (reception_admit, reception_admit_member). */
export interface Admission {
  outcome: AdmitOutcome;
  member: AdmittedMember | null;
  key_no: number | null;
  key_status: KeyStatus | null;
  /** When the key's status last changed (member_keys.status_changed_at). */
  key_status_at: string | null;
  /** The first admission's time, for admitted and already_in. */
  entered_at: string | null;
  /** The evening's count after this call. */
  admitted: number;
}

/** The member's Wallet card from the server (wallet-pass), or why there is none. */
export type WalletPass = { kind: "ready"; pass: string; serial: string } | { kind: "not_ready" } | { kind: "no_key" };
