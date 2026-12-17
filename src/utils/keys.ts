import type { Admission, ClubEvent, KeyHolder, KeyRecord, KeySlot } from "@/types/keys";
import { showsMemberNumber } from "@/utils/membership";
import { signatureDate } from "@/utils/time";

/**
 * The words of the first hundred keys (migration 0057): the key's Nº as
 * the key screen, the profile line, the Wallet card, Admin → Keys and
 * Reception all write it, the hundred slots an admin sees, and what
 * Reception says after a card is read or a member is found by name.
 *
 * Reception's lines are quiet: a host reads them to themselves with a
 * guest in front of them. Nothing here is ever "denied" or "rejected": a
 * key that does not open is said plainly, in amber, and the host goes to
 * the list (src/components/keys/AdmissionCard.tsx).
 */

/** The first hundred: keys are numbered 1 to 100. */
export const KEY_COUNT = 100;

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

/** `Nº 014`: the key's number, three digits (the Wallet card writes it the same way). */
export function keyNumberText(n: number): string {
  return "Nº " + String(n).padStart(3, "0");
}

/** The line on the member's own profile: `YOUR KEY · Nº 014 ›`. */
export function keyLineText(n: number): string {
  return `YOUR KEY · ${keyNumberText(n)} ›`;
}

/** The same line to VoiceOver, which reads "Nº" badly. */
export function keyLineLabel(n: number): string {
  return `Your key, number ${n}`;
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

/**
 * The hundred Nº, each with its live key (made or issued), and, where
 * there is none, the newest key that was lost or revoked: what Admin →
 * Keys lists.
 */
export function keySlots(records: readonly KeyRecord[] | null | undefined): KeySlot[] {
  const slots: KeySlot[] = Array.from({ length: KEY_COUNT }, (_, i) => ({ key_no: i + 1, live: null, last: null }));
  for (const k of records ?? []) {
    if (!Number.isInteger(k.key_no) || k.key_no < 1 || k.key_no > KEY_COUNT) continue;
    const slot = slots[k.key_no - 1];
    if (isLive(k)) {
      if (!slot.live) slot.live = k;
    } else if (!slot.last || Date.parse(k.status_changed_at) > Date.parse(slot.last.status_changed_at)) {
      slot.last = k;
    }
  }
  for (const slot of slots) if (slot.live) slot.last = null;
  return slots;
}

/** A slot's two lines in Admin → Keys: who holds it, or that nobody does, and since when or why not. */
export function slotWords(slot: KeySlot): { title: string; line: string } {
  const live = slot.live;
  if (live) {
    // A key on record as made, which nobody has been issued yet.
    if (live.status === "made") return { title: "Made", line: "Not issued yet" };
    if (!live.holder) return { title: "No holder", line: "Their account was deleted" };
    return { title: holderName(live.holder), line: `Since ${signatureDate(live.issued_at ?? live.status_changed_at)}` };
  }
  const last = slot.last;
  if (!last) return { title: "Not issued", line: "" };
  const was = last.holder ? ` · was ${holderName(last.holder)}` : "";
  const date = signatureDate(last.status_changed_at);
  return { title: "Not issued", line: `${last.status === "lost" ? "Lost" : "Revoked"} on ${date}${was}` };
}

/** `14 issued · 85 not issued · 1 lost`: the hundred, at a glance. */
export function keysSummary(slots: readonly KeySlot[]): string {
  const issued = slots.filter((s) => s.live?.status === "issued").length;
  const live = slots.filter((s) => s.live).length;
  const lost = slots.filter((s) => !s.live && s.last?.status === "lost").length;
  return `${issued} issued · ${KEY_COUNT - live} not issued${lost > 0 ? ` · ${lost} lost` : ""}`;
}

/** The Keys row on the admin dashboard: how many are issued; null before 0057. */
export function keysDashboardLine(data: readonly KeyRecord[] | null | undefined, isError: boolean): string {
  if (data === null) return "Keys needs migration 0057";
  if (data) return `${data.filter((k) => k.status === "issued").length} of ${KEY_COUNT} issued`;
  return isError ? "Couldn’t read it just now" : "\u00a0";
}

/**
 * The Nº to write in for a member: their own member number, only when they
 * chose to show it (0041), while it is one of the hundred and that Nº is
 * free. A member who keeps their number hidden is offered none: the Nº is
 * on their Wallet card, beside their name, for anyone who sees it. Only
 * ever written in: the admin can give any free Nº instead.
 */
export function suggestedKeyNo(
  member: { member_no: number | null; show_member_no?: boolean | null },
  slots: readonly KeySlot[],
): number | null {
  if (!showsMemberNumber(member)) return null;
  const n = member.member_no;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > KEY_COUNT) return null;
  return slots[n - 1]?.live ? null : n;
}

/** A member as the first hundred are read for issuing at once. */
export interface FoundingMember {
  id: string;
  member_no: number | null;
  status: string;
  is_house?: boolean | null;
}

/** One key "Issue keys to the first hundred" gives: Nº `keyNo` to the member `memberId`. */
export interface FoundingIssue {
  keyNo: number;
  memberId: string;
}

/** What "Issue keys to the first hundred" would do now, and who it leaves for an admin to see to by hand. */
export interface FoundingPlan {
  /** The keys it gives, in Nº order. */
  issues: FoundingIssue[];
  /** Members whose own number is already another member's key, in number order. */
  taken: FoundingMember[];
  /** Members whose key an admin revoked, in number order: never given one back at once. */
  revoked: FoundingMember[];
  /** How many of the first hundred already hold a key. */
  holding: number;
}

const byNumber = (a: FoundingMember, b: FoundingMember) => (a.member_no ?? 0) - (b.member_no ?? 0);

/**
 * What "Issue keys to the first hundred" gives: each approved member
 * numbered 1 to 100 (never a house account) who holds no key, their own
 * number as their Nº, in Nº order. The owner chose this (key Nº = member
 * Nº, 17 December 2026); the key screen tells the member their Nº is on
 * their card. Keys are digital: issued in the app, nothing handed over.
 *
 * Read from every key on record (admin_list_keys). Left out, and said so
 * on screen: a member whose key an admin revoked (a revoked key with them
 * as its holder), who is never given one back at once, only by hand; and
 * a member whose own Nº is already issued to someone else. A member who
 * reported their key lost is given their Nº again, on a new key.
 */
export function foundingIssues(
  members: readonly FoundingMember[],
  records: readonly KeyRecord[] | null | undefined,
): FoundingPlan {
  const slots = keySlots(records);
  const holders = new Set<string>();
  const wasRevoked = new Set<string>();
  for (const k of records ?? []) {
    if (!k.holder) continue;
    if (k.status === "issued") holders.add(k.holder.id);
    else if (k.status === "revoked") wasRevoked.add(k.holder.id);
  }
  const plan: FoundingPlan = { issues: [], taken: [], revoked: [], holding: 0 };
  const given = new Set<number>();
  for (const m of members) {
    const n = m.member_no;
    if (m.status !== "approved" || m.is_house === true) continue;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > KEY_COUNT) continue;
    if (holders.has(m.id)) plan.holding += 1;
    else if (wasRevoked.has(m.id)) plan.revoked.push(m);
    else if (slots[n - 1]?.live?.status === "issued" || given.has(n)) plan.taken.push(m);
    else {
      given.add(n);
      plan.issues.push({ keyNo: n, memberId: m.id });
    }
  }
  plan.issues.sort((a, b) => a.keyNo - b.keyNo);
  plan.taken.sort(byNumber);
  plan.revoked.sort(byNumber);
  return plan;
}

/** How many of `issues` the keys on record show issued: Nº `keyNo`, live, to its member. */
export function foundingIssued(records: readonly KeyRecord[] | null | undefined, issues: readonly FoundingIssue[]): number {
  const live = new Set<string>();
  for (const k of records ?? []) if (k.status === "issued" && k.holder) live.add(`${k.key_no}:${k.holder.id}`);
  return issues.filter((t) => live.has(`${t.keyNo}:${t.memberId}`)).length;
}

const keysWord = (n: number) => `${n} ${n === 1 ? "key" : "keys"}`;

/** Who "Issue keys to the first hundred" leaves out, and why, for the admin to see to by hand; "" for nobody. */
function foundingLeftOut(plan: FoundingPlan): string {
  const taken = plan.taken.length;
  const revoked = plan.revoked.length;
  if (taken + revoked === 0) return "";
  const why =
    taken > 0 && revoked > 0
      ? "their number is already another member’s key, or their key was revoked"
      : taken > 0
        ? "their number is already another member’s key"
        : "their key was revoked";
  return `${taken + revoked} can’t: ${why}. Issue theirs by hand below.`;
}

/** The confirmation before the keys are issued: how many, what each member gets, and who can't have theirs. */
export function foundingAskWords(plan: FoundingPlan): { title: string; message: string } {
  const each =
    "Each approved member numbered 1 to 100 without a key gets their own number as their Nº. It shows on their profile and on their Wallet card.";
  return {
    title: `Issue ${keysWord(plan.issues.length)}?`,
    message: [each, foundingLeftOut(plan)].filter(Boolean).join(" "),
  };
}

/** Said when there is no key to issue at once, and why, true whoever was left out. */
export function nothingToIssueWords(plan: FoundingPlan): string {
  const leftOut = foundingLeftOut(plan);
  if (!leftOut) {
    return plan.holding === 0
      ? "No approved member is numbered 1 to 100 yet."
      : "Every approved member numbered 1 to 100 already holds a key.";
  }
  const lead = plan.holding === 0 ? "None can be issued at once." : "Every other approved member numbered 1 to 100 already holds a key.";
  return `${lead} ${leftOut}`;
}

/**
 * What the admin is told once the run is over: how many were issued (as
 * the keys read again say, where they could be read), how many weren't,
 * and why the first of those wasn't, in the app's words (`reason`, from
 * errorMessage; "" when it gave none fit to show).
 */
export function foundingDoneWords(issued: number, notIssued: number, reason: string): { title: string; message: string } {
  if (notIssued === 0) {
    return { title: "Keys issued", message: `${keysWord(issued)} issued. Each shows on its member’s profile, ready for Apple Wallet.` };
  }
  const why = reason ? (notIssued === 1 ? reason : `The first: ${reason}`) : "Try those again in a moment.";
  return {
    title: issued === 0 ? "No key was issued" : "Keys issued",
    message: `${issued} issued. ${notIssued} couldn’t be, and still ${notIssued === 1 ? "shows" : "show"} as not issued below. ${why}`,
  };
}

/**
 * The Activity note a member is sent when the club issues them a key, in
 * the owner's words. The push function (supabase/functions/push/logic.ts)
 * and 0057's admin_issue_key carry the same text; a test holds all three.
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
