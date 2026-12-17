import type { Admission, ClubEvent, KeyHolder, KeyRecord, KeyRow } from "@/types/keys";
import { memberNumberText } from "@/utils/membership";
import { signatureDate } from "@/utils/time";

/**
 * The words of the members' keys (migrations 0057 and 0058): the key's Nº
 * as the key screen, the key on Invitations, the Wallet card, Admin → Keys
 * and Reception all write it, the keys an admin sees, and what Reception
 * says after a card is read or a member is found by name.
 *
 * Every member receives their key when they're accepted (0058), its Nº
 * their own member number, any whole number from 1. The first hundred keep
 * their line: "One of the first hundred."
 *
 * Reception's lines are quiet: a host reads them to themselves with a
 * guest in front of them. Nothing here is ever "denied" or "rejected": a
 * key that does not open is said plainly, in amber, and the host goes to
 * the list (src/components/keys/AdmissionCard.tsx).
 */

/** The first hundred keys, Nº 1 to 100: the club's first members, said so on their key. */
export const FIRST_HUNDRED = 100;

/** Whether a key is one of the first hundred: Nº 1 to 100. */
export function isFirstHundred(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= FIRST_HUNDRED;
}

/**
 * The largest Nº the database can hold (member_keys.key_no is a PostgreSQL
 * integer). Anything larger is refused on the phone, before asking.
 */
export const KEY_NO_MAX = 2_147_483_647;

/**
 * A door code, the QR on a member's Wallet card: VK1 and 64 upper-case
 * hexadecimal characters, about 244 random bits, never the member number
 * (private.new_door_code, 0057, which checks the same pattern).
 */
export const DOOR_CODE = /^VK1[0-9A-F]{64}$/;

/** Whether a scanned text is one of our door codes: trimmed and upper-cased first, as the server reads it. */
export function isDoorCode(text: string): boolean {
  return DOOR_CODE.test(text.trim().toUpperCase());
}

/**
 * `Nº 014`: the key's number, three digits at least and never cut short
 * (`Nº 1204`). The Wallet card and the database's refusals (0058) write
 * it the same way.
 */
export function keyNumberText(n: number): string {
  return "Nº " + String(n).padStart(3, "0");
}

/** The key to VoiceOver, which reads "Nº" badly: `Your key, number 14`. */
export function keyLabel(n: number): string {
  return `Your key, number ${n}`;
}

/**
 * A key's number as an admin types it: a whole number from 1, in digits
 * alone (`14`, or `014` as the Nº is written), or null for anything else.
 */
export function typedKeyNo(value: string): number | null {
  const typed = value.trim();
  if (!/^\d+$/.test(typed)) return null;
  const n = Number(typed);
  return Number.isSafeInteger(n) && n >= 1 && n <= KEY_NO_MAX ? n : null;
}

/** A holder's name: their full name, else their username; "No holder" for none. */
export function holderName(h: Pick<KeyHolder, "full_name" | "username"> | null | undefined): string {
  const full = h?.full_name?.trim();
  if (full) return full;
  const username = h?.username?.trim();
  return username ? username : "No holder";
}

/** A member's first name, large at Reception, and the rest of it, small: split at the first space of the full name. */
export function nameParts(m: { full_name: string | null; username: string }): { first: string; rest: string } {
  const full = m.full_name?.trim();
  if (!full) return { first: m.username, rest: "" };
  const space = full.search(/\s/);
  if (space < 0) return { first: full, rest: "" };
  return { first: full.slice(0, space), rest: full.slice(space + 1).trim() };
}

const two = (n: number) => String(n).padStart(2, "0");

/** `21:14`: the phone's own time, on the 24-hour clock. */
export function clockTime(iso: string): string {
  const d = new Date(iso);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** The local date a `YYYY-MM-DD` names, or null for anything else (no time zone moves it a day). */
function localDay(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const day = new Date(y, mo - 1, d, 12);
  day.setFullYear(y);
  if (day.getFullYear() !== y || day.getMonth() !== mo - 1 || day.getDate() !== d) return null;
  return day;
}

/** `2026-12-19` → `Saturday, December 19`: an evening's day, as the hosts say it. */
export function eveningDay(heldOn: string): string {
  const day = localDay(heldOn);
  if (!day) return heldOn;
  return `${WEEKDAYS[day.getDay()]}, ${MONTHS[day.getMonth()]} ${day.getDate()}`;
}

/** Today on the phone, as `YYYY-MM-DD`. */
export function todayIso(now: Date = new Date()): string {
  return `${String(now.getFullYear()).padStart(4, "0")}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** A typed evening's date: a real day written `YYYY-MM-DD`, or null. */
export function eveningDate(typed: string): string | null {
  const text = typed.trim();
  const day = localDay(text);
  if (!day || day.getFullYear() < 1000) return null;
  return text;
}

const isLive = (k: KeyRecord) => k.status === "made" || k.status === "issued";
/** A number that can be a key's Nº: a whole number from 1 to KEY_NO_MAX. */
const isKeyNo = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 1 && n <= KEY_NO_MAX;

/**
 * Every Nº on record, in order, each with its live key (made or issued),
 * and, where there is none, the newest key under it that was lost or
 * revoked: what Admin → Keys lists. Only the keys that exist, any Nº: a
 * Nº nobody was ever given is not listed.
 */
export function keyRows(records: readonly KeyRecord[] | null | undefined): KeyRow[] {
  const rows = new Map<number, KeyRow>();
  for (const k of records ?? []) {
    if (!Number.isSafeInteger(k.key_no) || k.key_no < 1) continue;
    let row = rows.get(k.key_no);
    if (!row) {
      row = { key_no: k.key_no, live: null, last: null };
      rows.set(k.key_no, row);
    }
    if (isLive(k)) {
      if (!row.live) row.live = k;
    } else if (!row.last || Date.parse(k.status_changed_at) > Date.parse(row.last.status_changed_at)) {
      row.last = k;
    }
  }
  const out = [...rows.values()].sort((a, b) => a.key_no - b.key_no);
  for (const row of out) if (row.live) row.last = null;
  return out;
}

/** A row's two lines in Admin → Keys: who holds it and since when, or that nobody does now, and why. */
export function keyRowWords(row: KeyRow): { title: string; line: string } {
  const live = row.live;
  if (live) {
    // A key on record as made, which nobody has been issued yet.
    if (live.status === "made") return { title: "Made", line: "Not issued yet" };
    if (!live.holder) return { title: "No holder", line: "Their account was deleted" };
    return { title: holderName(live.holder), line: `Since ${signatureDate(live.issued_at ?? live.status_changed_at)}` };
  }
  const last = row.last;
  if (!last) return { title: "Not issued", line: "" };
  const was = last.holder ? ` · was ${holderName(last.holder)}` : "";
  const date = signatureDate(last.status_changed_at);
  return { title: "Not issued", line: `${last.status === "lost" ? "Lost" : "Revoked"} on ${date}${was}` };
}

/** `120 issued · 2 lost · 1 revoked`: the keys, at a glance; lost and revoked only where no key is live under that Nº. */
export function keysSummary(rows: readonly KeyRow[]): string {
  const issued = rows.filter((r) => r.live?.status === "issued").length;
  const lost = rows.filter((r) => !r.live && r.last?.status === "lost").length;
  const revoked = rows.filter((r) => !r.live && r.last?.status === "revoked").length;
  return [`${issued} issued`, lost > 0 ? `${lost} lost` : null, revoked > 0 ? `${revoked} revoked` : null].filter(Boolean).join(" · ");
}

/** The Keys row on the admin dashboard: how many keys are issued; what it needs before 0057. */
export function keysDashboardLine(data: readonly KeyRecord[] | null | undefined, isError: boolean): string {
  if (data === null) return "Keys needs migration 0057";
  if (data) {
    const issued = data.filter((k) => k.status === "issued").length;
    return `${issued} ${issued === 1 ? "key" : "keys"} issued`;
  }
  return isError ? "Couldn’t read it just now" : "\u00a0";
}

/**
 * What Admin → Keys says of a member found by name: the Nº they hold, or,
 * holding none, the last key of theirs that was lost or revoked (why they
 * may need one by hand: 0058 never gives a member a key twice), or nothing.
 */
export function memberKeyWords(
  memberId: string,
  records: readonly KeyRecord[] | null | undefined,
): { holds: number | null; line: string | null } {
  let last: KeyRecord | null = null;
  for (const k of records ?? []) {
    if (k.holder?.id !== memberId) continue;
    if (k.status === "issued") return { holds: k.key_no, line: `holds ${keyNumberText(k.key_no)}` };
    if (k.status !== "lost" && k.status !== "revoked") continue;
    if (!last || Date.parse(k.status_changed_at) > Date.parse(last.status_changed_at)) last = k;
  }
  if (!last) return { holds: null, line: null };
  return { holds: null, line: `${keyNumberText(last.key_no)} ${last.status === "lost" ? "lost" : "revoked"}` };
}

/**
 * The Nº to write in when an admin issues a member a key by hand: their
 * own member number, as every member's key has it (0058), while no live
 * key holds that Nº. Only ever written in: the admin can give another free
 * Nº instead, though never another member's number (admin_issue_key
 * refuses it). None for a member without a number.
 */
export function suggestedKeyNo(member: { member_no: number | null }, records: readonly KeyRecord[] | null | undefined): number | null {
  const n = member.member_no;
  if (!isKeyNo(n)) return null;
  return (records ?? []).some((k) => k.key_no === n && isLive(k)) ? null : n;
}

/**
 * The highest member number Admin → Keys knows: its keys' holders'. Every
 * member receives their key when they're accepted (0058), and a key lost
 * or revoked keeps its holder on record. Null when no holder has one.
 */
export function highestMemberNo(records: readonly KeyRecord[] | null | undefined): number | null {
  let top: number | null = null;
  for (const k of records ?? []) {
    const n = k.holder?.member_no;
    if (isKeyNo(n) && (top === null || n > top)) top = n;
  }
  return top;
}

/**
 * What the prompt says beneath "Which key for …?" when an admin issues a
 * member a key by hand. Their own member number, written in, while it is
 * free. Held by another key: that key is revoked first, as any other
 * member's number is refused (admin_issue_key, 0058). No member number
 * (the App Review account): a Nº far above the members' own, as the member
 * later given that number would receive no key of their own.
 */
export function issuePromptWords(member: { member_no: number | null }, records: readonly KeyRecord[] | null | undefined): string {
  if (suggestedKeyNo(member, records) !== null) return "Their member number, as every member’s key has it.";
  const n = member.member_no;
  if (isKeyNo(n)) return `${keyNumberText(n)}, their member number, is held by another key. Revoke that one first.`;
  const top = highestMemberNo(records);
  const highest = top !== null ? ` (the highest is ${memberNumberText(top)})` : "";
  return `They have no member number. Choose a Nº far above the members’ own${highest}: a member later given it would receive no key.`;
}

/**
 * Said before a key is issued by hand under a Nº above every member number
 * Admin → Keys knows, unless it is the member's own: the member later
 * given that number would receive no key of their own, as 0058 gives a
 * member theirs only while no live key holds their Nº. Null for any other.
 */
export function laterMemberWords(
  keyNo: number,
  member: { member_no: number | null },
  records: readonly KeyRecord[] | null | undefined,
): string | null {
  if (keyNo === member.member_no) return null;
  const top = highestMemberNo(records);
  if (top !== null && keyNo <= top) return null;
  return `No member is numbered this high yet: the member later given ${memberNumberText(keyNo)} would receive no key of their own.`;
}

/**
 * The Activity note a member is sent when they receive their key, in the
 * owner's words: given at once when they're accepted (0058), or issued by
 * hand by an admin. The push function (supabase/functions/push/logic.ts),
 * 0057's admin_issue_key and 0058 carry the same text; tests hold them.
 */
export const KEY_NOTE = "You’ve received your Vintage Key.";

/** Whether an Activity note is the key note: it opens the member's key. */
export function isKeyNote(message: string | null | undefined): boolean {
  return typeof message === "string" && message.trim() === KEY_NOTE;
}

/** An admission as Reception shows it: from the server, or a card read on the phone that is not ours. */
export interface ShownAdmission extends Admission {
  local?: "not_our_card";
}

/**
 * Reception's one line under the name, and whether it asks for the
 * host's attention (in amber, with two ticks): anything but a member
 * admitted now.
 */
export function admissionWords(a: ShownAdmission): { line: string; attention: boolean } {
  if (a.local === "not_our_card") return { line: "Not a VINTAGE card. Find them by name.", attention: true };
  switch (a.outcome) {
    case "admitted":
      return { line: a.entered_at ? `In at ${clockTime(a.entered_at)}` : "In", attention: false };
    case "already_in":
      return { line: a.entered_at ? `Already in since ${clockTime(a.entered_at)}` : "Already in", attention: true };
    case "key_not_live":
      if (a.key_status === "lost") {
        return { line: a.key_status_at ? `Reported lost on ${signatureDate(a.key_status_at)}` : "Reported lost", attention: true };
      }
      if (a.key_status === "revoked") {
        return { line: a.key_status_at ? `Withdrawn on ${signatureDate(a.key_status_at)}` : "Withdrawn", attention: true };
      }
      if (a.key_status === "made") return { line: "Not issued yet", attention: true };
      return { line: "This key has no holder", attention: true };
    case "not_a_member":
      return { line: "Membership on hold", attention: true };
    case "unknown_code":
    default:
      return { line: "A card we don’t know. Find them by name.", attention: true };
  }
}

/** A QR read on the phone that is not one of our door codes: answered here, never sent to the server. */
export function notOurCard(admitted: number): ShownAdmission {
  return {
    outcome: "unknown_code",
    member: null,
    key_no: null,
    key_status: null,
    key_status_at: null,
    entered_at: null,
    admitted,
    local: "not_our_card",
  };
}

/** The small line under the first name: the rest of the name, and the key's Nº (`DUARTE · Nº 014` once set in capitals). */
export function admissionNameLine(a: Admission): string {
  const rest = a.member ? nameParts(a.member).rest : "";
  return `${rest}${rest && a.key_no ? " · " : ""}${a.key_no ? keyNumberText(a.key_no) : ""}`;
}

/** An evening's second line in Reception's list: its day, and how many came in. */
export function eveningLine(e: Pick<ClubEvent, "held_on" | "admitted">): string {
  return `${eveningDay(e.held_on)} · ${e.admitted} in`;
}
