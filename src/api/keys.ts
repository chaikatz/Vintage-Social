import { supabase } from "@/lib/supabase";
import { isDemoMode } from "@/lib/env";
import * as demo from "@/demo/store";
import { DEMO_IDS, DEMO_PROFILES } from "@/demo/fixtures";
import { functionMissing, noteRpcMissing, rpcKnownMissing } from "./rpcMissing";
import type {
  Admission,
  AdmitOutcome,
  AdmittedMember,
  ClubEvent,
  KeyHolder,
  KeyRecord,
  KeyStatus,
  MyKey,
  WalletPass,
} from "@/types/keys";
import { DOOR_CODE, KEY_COUNT, eveningDate, keyNumberText, todayIso, type FoundingIssue, type FoundingMember } from "@/utils/keys";

/**
 * The first hundred keys (migration 0057): the member's own key, the
 * admins' Keys and Reception, and the member's Wallet card.
 *
 * Every call goes through the database's own functions, which decide who
 * may do what (a member reads only their own key; Keys and Reception are
 * for admins, and refuse anyone else with "Admins only"). The four tables
 * themselves are closed to the app. A key's door code, the QR on its
 * Wallet card, never comes through here: it leaves the database only
 * inside the member's own signed card (the wallet-pass function).
 *
 * A build can reach members before the owner applies 0057. Until then a
 * read answers null (no key line on the profile, "Keys needs migration
 * 0057" for admins) and is not asked again for a while; a change says the
 * server isn't ready; the Wallet card is simply not offered. Nothing looks
 * broken.
 */

/** Said when the server does not have 0057 yet. */
export const KEYS_NOT_READY = "Keys aren’t ready on the server yet. Try again later.";

const STATUSES: readonly KeyStatus[] = ["made", "issued", "lost", "revoked"];
const OUTCOMES: readonly AdmitOutcome[] = ["admitted", "already_in", "unknown_code", "key_not_live", "not_a_member"];

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const whole = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const statusOf = (v: unknown): KeyStatus | null => (STATUSES.includes(v as KeyStatus) ? (v as KeyStatus) : null);

// ---------------------------------------------------------------------------
// What the database hands back, read with a default for anything missing.
// ---------------------------------------------------------------------------

function myKeyFrom(data: unknown): MyKey | null {
  if (!isRow(data) || whole(data.key_no) === null) return null;
  return { id: text(data.id) ?? "", key_no: whole(data.key_no) as number, issued_at: text(data.issued_at) ?? "" };
}

function holderFrom(data: unknown): KeyHolder | null {
  if (!isRow(data) || typeof data.id !== "string") return null;
  return {
    id: data.id,
    username: text(data.username) ?? "",
    full_name: text(data.full_name),
    avatar_url: text(data.avatar_url),
    member_no: whole(data.member_no),
    status: text(data.status) ?? "",
  };
}

function keyRecordFrom(data: unknown): KeyRecord | null {
  if (!isRow(data) || whole(data.key_no) === null) return null;
  const created = text(data.created_at) ?? "";
  return {
    id: text(data.id) ?? "",
    key_no: whole(data.key_no) as number,
    status: statusOf(data.status) ?? "made",
    holder: holderFrom(data.holder),
    issued_at: text(data.issued_at),
    issued_by: text(data.issued_by),
    status_changed_at: text(data.status_changed_at) ?? created,
    created_at: created,
    has_chip: data.has_chip === true,
  };
}

function eventFrom(data: unknown): ClubEvent | null {
  if (!isRow(data) || typeof data.id !== "string") return null;
  return {
    id: data.id,
    name: text(data.name) ?? "",
    held_on: text(data.held_on) ?? "",
    created_at: text(data.created_at) ?? "",
    admitted: whole(data.admitted) ?? 0,
  };
}

function memberFrom(data: unknown): AdmittedMember | null {
  if (!isRow(data) || typeof data.id !== "string") return null;
  return { id: data.id, username: text(data.username) ?? "", full_name: text(data.full_name), avatar_url: text(data.avatar_url) };
}

function admissionFrom(data: unknown): Admission {
  const row = isRow(data) ? data : {};
  return {
    outcome: OUTCOMES.includes(row.outcome as AdmitOutcome) ? (row.outcome as AdmitOutcome) : "unknown_code",
    member: memberFrom(row.member),
    key_no: whole(row.key_no),
    key_status: statusOf(row.key_status),
    key_status_at: text(row.key_status_at),
    entered_at: text(row.entered_at),
    admitted: whole(row.admitted) ?? 0,
  };
}

function listOf<T>(data: unknown, read: (row: unknown) => T | null): T[] {
  return Array.isArray(data) ? data.map(read).filter((x): x is T => x !== null) : [];
}

/** A change the database refused: its own words; "not ready" where it has no such function yet. */
function refused(error: unknown): never {
  if (functionMissing(error as { code?: unknown })) throw new Error(KEYS_NOT_READY);
  throw error;
}

// ---------------------------------------------------------------------------
// The member's own key
// ---------------------------------------------------------------------------

/** The member's own live key, or null: none, or a server without 0057 (not asked again for a while). Any other error throws. */
export async function fetchMyKey(): Promise<MyKey | null> {
  if (isDemoMode()) return demoMyKey();
  if (rpcKnownMissing("my_key")) return null;
  const { data, error } = await supabase.rpc("my_key");
  if (error) {
    if (!functionMissing(error)) throw error;
    noteRpcMissing("my_key");
    return null;
  }
  return myKeyFrom(data);
}

/** The member's own key reported lost: its card stops working at Reception at once. Its Nº. */
export async function reportMyKeyLost(): Promise<number> {
  if (isDemoMode()) return demoReportLost();
  const { data, error } = await supabase.rpc("report_my_key_lost");
  if (error) refused(error);
  return Number(data);
}

// ---------------------------------------------------------------------------
// Admin → Keys
// ---------------------------------------------------------------------------

/** Every key, live or not, for admins; null before 0057 (not asked again for a while). Any other error throws. */
export async function fetchKeys(): Promise<KeyRecord[] | null> {
  if (isDemoMode()) return demoListKeys();
  if (rpcKnownMissing("admin_list_keys")) return null;
  const { data, error } = await supabase.rpc("admin_list_keys");
  if (error) {
    if (!functionMissing(error)) throw error;
    noteRpcMissing("admin_list_keys");
    return null;
  }
  return listOf(data, keyRecordFrom);
}

/**
 * Admin: the approved members numbered 1 to 100, in number order, for
 * "Issue keys to the first hundred". Read as Admin → Members reads them
 * (profiles, under its own rules); nothing in the demo.
 */
export async function fetchFoundingMembers(): Promise<FoundingMember[]> {
  if (isDemoMode()) return [];
  const { data, error } = await supabase
    .from("profiles")
    .select("id, member_no, status, is_house")
    .eq("status", "approved")
    .gte("member_no", 1)
    .lte("member_no", KEY_COUNT)
    .order("member_no", { ascending: true });
  if (error) throw error;
  return (data ?? []) as FoundingMember[];
}

/** Key `keyNo` issued to a member. The database's own words when it refuses. */
export async function issueKey(keyNo: number, memberId: string): Promise<KeyRecord> {
  if (isDemoMode()) return demoIssueKey(keyNo, memberId);
  const { data, error } = await supabase.rpc("admin_issue_key", { p_key_no: keyNo, p_member: memberId });
  if (error) refused(error);
  const record = keyRecordFrom(data);
  if (!record) throw new Error(KEYS_NOT_READY);
  return record;
}

// ---------------------------------------------------------------------------
// "Issue keys to the first hundred", while it is under way
// ---------------------------------------------------------------------------

/**
 * The run, kept here rather than in Admin → Keys: from the first tap
 * (reading the members and the keys, then asking) to the last key. A
 * second tap starts nothing, and the page opened again in the middle
 * still says how far it has come, with its button off.
 */
export type FoundingRun = { phase: "reading" } | { phase: "issuing"; done: number; total: number };

/** The keys are read again after every this many, so the list fills in as it goes. */
export const FOUNDING_REREAD_EVERY = 10;

let foundingRun: FoundingRun | null = null;
const foundingWatchers = new Set<() => void>();

function setFoundingRun(next: FoundingRun | null): void {
  foundingRun = next;
  for (const watcher of foundingWatchers) watcher();
}

/** The run under way, or null. */
export function foundingRunNow(): FoundingRun | null {
  return foundingRun;
}

/** Told each time the run moves on, until the returned function is called. */
export function watchFoundingRun(watcher: () => void): () => void {
  foundingWatchers.add(watcher);
  return () => {
    foundingWatchers.delete(watcher);
  };
}

/** Taken at the first tap, before anything is read: false, and nothing changed, while one is under way. */
export function startFoundingRun(): boolean {
  if (foundingRun !== null) return false;
  setFoundingRun({ phase: "reading" });
  return true;
}

/** Over: every key tried, nothing to issue, a read that failed, or Cancel. */
export function endFoundingRun(): void {
  setFoundingRun(null);
}

/** How the keys went, as the phone counted them, and the first refusal, kept for its words. */
export interface FoundingTally {
  issued: number;
  refused: number;
  first: { error: unknown } | null;
}

/**
 * The keys issued one at a time, through the same admin_issue_key as by
 * hand, so the database still decides each one. One refused (a Nº taken
 * meanwhile) is counted, the first kept, and the rest go on. `reread` is
 * called after every FOUNDING_REREAD_EVERY keys but the last; the run is
 * left under way for the caller to read the keys and end it.
 */
export async function issueFoundingKeys(todo: readonly FoundingIssue[], reread?: () => void): Promise<FoundingTally> {
  const total = todo.length;
  const tally: FoundingTally = { issued: 0, refused: 0, first: null };
  setFoundingRun({ phase: "issuing", done: 0, total });
  for (const [i, t] of todo.entries()) {
    try {
      await issueKey(t.keyNo, t.memberId);
      tally.issued += 1;
    } catch (error) {
      tally.refused += 1;
      if (tally.first === null) tally.first = { error };
    }
    const done = i + 1;
    setFoundingRun({ phase: "issuing", done, total });
    if (done % FOUNDING_REREAD_EVERY === 0 && done < total) {
      try {
        reread?.();
      } catch {
        // A re-read that could not start leaves the list as it was; the keys go on.
      }
    }
  }
  return tally;
}

/** A live key marked lost or revoked. The database's own words when it refuses. */
export async function setKeyStatus(keyNo: number, status: "lost" | "revoked"): Promise<KeyRecord> {
  if (isDemoMode()) return demoSetStatus(keyNo, status);
  const { data, error } = await supabase.rpc("admin_set_key_status", { p_key_no: keyNo, p_status: status });
  if (error) refused(error);
  const record = keyRecordFrom(data);
  if (!record) throw new Error(KEYS_NOT_READY);
  return record;
}

// ---------------------------------------------------------------------------
// Reception
// ---------------------------------------------------------------------------

/** The latest evenings, for admins; null before 0057 (not asked again for a while). Any other error throws. */
export async function fetchEvents(): Promise<ClubEvent[] | null> {
  if (isDemoMode()) return demoListEvents();
  if (rpcKnownMissing("admin_list_events")) return null;
  const { data, error } = await supabase.rpc("admin_list_events");
  if (error) {
    if (!functionMissing(error)) throw error;
    noteRpcMissing("admin_list_events");
    return null;
  }
  return listOf(data, eventFrom);
}

/** A new evening, by its name and day (`YYYY-MM-DD`). The database's own words when it refuses. */
export async function createEvent(name: string, heldOn: string): Promise<ClubEvent> {
  if (isDemoMode()) return demoCreateEvent(name, heldOn);
  const { data, error } = await supabase.rpc("admin_create_event", { p_name: name, p_held_on: heldOn });
  if (error) refused(error);
  const event = eventFrom(data);
  if (!event) throw new Error(KEYS_NOT_READY);
  return event;
}

/** A card's QR read at an evening: who it is, and whether they are in now. */
export async function admitByCode(eventId: string, code: string): Promise<Admission> {
  if (isDemoMode()) return demoAdmitByCode(eventId, code);
  const { data, error } = await supabase.rpc("reception_admit", { p_event: eventId, p_code: code });
  if (error) refused(error);
  return admissionFrom(data);
}

/** A member found by name and admitted by hand, once the host has compared their face with their portrait. */
export async function admitMember(eventId: string, memberId: string): Promise<Admission> {
  if (isDemoMode()) return demoAdmitMember(eventId, memberId);
  const { data, error } = await supabase.rpc("reception_admit_member", { p_event: eventId, p_member: memberId });
  if (error) refused(error);
  return admissionFrom(data);
}

// ---------------------------------------------------------------------------
// The Wallet card
// ---------------------------------------------------------------------------

/**
 * The member's Wallet card, made and signed on the server (wallet-pass).
 * Not ready (no card offered) until the owner has set the card's
 * certificates, or where the function is not there; no key for a member
 * who holds none. The demo has no card.
 */
export async function fetchWalletPass(): Promise<WalletPass> {
  if (isDemoMode()) return { kind: "not_ready" };
  const { data, error } = await supabase.functions.invoke("wallet-pass", { body: {} });
  return walletAnswer(data, error);
}

/**
 * What wallet-pass said, as the key screen takes it. An answer the
 * function gave with a status: 503 (its certificates are not set, or the
 * server has no 0057) and 404 (not deployed) are "not ready"; 403 is "no
 * key" when it says so, and "not ready" otherwise. Any other status, and
 * a request that never reached it, throws. A 200 without a card is "not
 * ready".
 */
export async function walletAnswer(data: unknown, error: unknown): Promise<WalletPass> {
  if (error) {
    const context = isRow(error) ? error.context : undefined;
    const status = isRow(context) ? context.status : undefined;
    if (typeof status !== "number") throw error;
    if (status === 503 || status === 404) return { kind: "not_ready" };
    if (status === 403) {
      const body = await jsonOf(context);
      return isRow(body) && body.error === "no_key" ? { kind: "no_key" } : { kind: "not_ready" };
    }
    throw error;
  }
  if (isRow(data) && typeof data.pass === "string" && data.pass.length > 0 && typeof data.serial === "string" && data.serial.length > 0) {
    return { kind: "ready", pass: data.pass, serial: data.serial };
  }
  return { kind: "not_ready" };
}

/** A response's JSON body, or null if it has none that parses. */
async function jsonOf(response: unknown): Promise<unknown> {
  const json = (response as { json?: unknown }).json;
  if (typeof json !== "function") return null;
  try {
    return await (json as () => Promise<unknown>).call(response);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// The demo: four keys, one evening, answering as the database would, in
// its words and by its rules. It has no Wallet card.
// ---------------------------------------------------------------------------

interface DemoKey {
  id: string;
  key_no: number;
  holder_id: string | null;
  status: KeyStatus;
  door_code: string;
  issued_at: string | null;
  issued_by: string | null;
  status_changed_at: string;
  created_at: string;
}

interface DemoEntry {
  event_id: string;
  profile_id: string;
  key_id: string | null;
  method: "card" | "by_hand";
  entered_at: string;
}

interface DemoEvent {
  id: string;
  name: string;
  held_on: string;
  created_at: string;
}

/** A demo door code: VK1 and 64 hexadecimal characters, as the database's are, never a member number. */
const demoCode = (n: number) => "VK1DE30" + n.toString(16).toUpperCase().padStart(60, "0");

function demoKeysAtStart(): DemoKey[] {
  const at = (day: number) => `2026-12-${String(day).padStart(2, "0")}T19:30:00.000Z`;
  const issued = (n: number, holder: string, day: number): DemoKey => ({
    id: `demo-key-${n}`,
    key_no: n,
    holder_id: holder,
    status: "issued",
    door_code: demoCode(n),
    issued_at: at(day),
    issued_by: DEMO_IDS.admin,
    status_changed_at: at(day),
    created_at: at(day),
  });
  return [
    issued(1, DEMO_IDS.admin, 1),
    issued(2, DEMO_IDS.elena, 1),
    issued(3, DEMO_IDS.tomas, 2),
    // June reported hers lost: the Nº is free again, and her card opens nothing.
    { ...issued(4, DEMO_IDS.june, 2), status: "lost", status_changed_at: at(9) },
  ];
}

function demoEventsAtStart(now: Date): DemoEvent[] {
  return [{ id: "demo-evening-1", name: "First evening", held_on: todayIso(now), created_at: now.toISOString() }];
}

let demoKeys: DemoKey[] = demoKeysAtStart();
let demoEvents: DemoEvent[] = demoEventsAtStart(new Date());
let demoEntries: DemoEntry[] = [];
let demoMade = 4;

/** Put the demo's keys and evenings back as they were (tests). */
export function resetDemoKeys(): void {
  demoKeys = demoKeysAtStart();
  demoEvents = demoEventsAtStart(new Date());
  demoEntries = [];
  demoMade = 4;
}

/** The door code on the card of the demo's live key `keyNo`, or null (tests). */
export function demoDoorCode(keyNo: number): string | null {
  return demoKeys.find((k) => k.key_no === keyNo && (k.status === "issued" || k.status === "made"))?.door_code ?? null;
}

const demoProfile = (id: string | null) => (id ? demo.demoFetchProfileById(id) : null);
const demoMe = () => demo.demoCurrentProfile();
const demoIsMember = (p: { status: string; is_house?: boolean } | null) => p !== null && p.status === "approved" && p.is_house !== true;

function demoAdminsOnly(): void {
  if (demoMe()?.role !== "admin") {
    throw Object.assign(new Error("Admins only"), { code: "42501" });
  }
}

function demoRecord(k: DemoKey): KeyRecord {
  const h = demoProfile(k.holder_id);
  const by = demoProfile(k.issued_by) ?? DEMO_PROFILES.find((p) => p.id === k.issued_by) ?? null;
  return {
    id: k.id,
    key_no: k.key_no,
    status: k.status,
    holder: h
      ? { id: h.id, username: h.username, full_name: h.full_name, avatar_url: h.avatar_url, member_no: h.member_no, status: h.status }
      : null,
    issued_at: k.issued_at,
    issued_by: by?.username ?? null,
    status_changed_at: k.status_changed_at,
    created_at: k.created_at,
    has_chip: false,
  };
}

const issuedTo = (memberId: string) => demoKeys.find((k) => k.holder_id === memberId && k.status === "issued");

function demoMyKey(): MyKey | null {
  const me = demoMe();
  const k = me ? issuedTo(me.id) : undefined;
  return k ? { id: k.id, key_no: k.key_no, issued_at: k.issued_at ?? k.created_at } : null;
}

function demoReportLost(): number {
  const me = demoMe();
  const k = me ? issuedTo(me.id) : undefined;
  if (!k) throw new Error("You don’t hold a key.");
  k.status = "lost";
  k.status_changed_at = new Date().toISOString();
  return k.key_no;
}

function demoListKeys(): KeyRecord[] {
  demoAdminsOnly();
  return [...demoKeys]
    .sort((a, b) => a.key_no - b.key_no || b.created_at.localeCompare(a.created_at))
    .map(demoRecord);
}

function demoIssueKey(keyNo: number, memberId: string): KeyRecord {
  demoAdminsOnly();
  if (!Number.isInteger(keyNo) || keyNo < 1 || keyNo > KEY_COUNT) throw new Error("A key’s number is from 1 to 100.");
  if (!demoIsMember(demoProfile(memberId))) throw new Error("Only an approved member can hold a key.");
  if (demoKeys.some((k) => k.key_no === keyNo && k.status === "issued")) throw new Error(`${keyNumberText(keyNo)} is already issued.`);
  const held = issuedTo(memberId);
  if (held) throw new Error(`They already hold ${keyNumberText(held.key_no)}.`);
  const now = new Date().toISOString();
  const by = demoMe()?.id ?? null;
  // A Nº made on the server and not yet issued is the same key, issued now; otherwise a new key, with a new code.
  const made = demoKeys.find((x) => x.key_no === keyNo && x.status === "made");
  if (made) {
    Object.assign(made, { status: "issued", holder_id: memberId, issued_at: now, issued_by: by, status_changed_at: now });
    return demoRecord(made);
  }
  demoMade += 1;
  const k: DemoKey = {
    id: `demo-key-${demoMade}`,
    key_no: keyNo,
    holder_id: memberId,
    status: "issued",
    door_code: demoCode(demoMade),
    issued_at: now,
    issued_by: by,
    status_changed_at: now,
    created_at: now,
  };
  demoKeys.push(k);
  return demoRecord(k);
}

function demoSetStatus(keyNo: number, status: string): KeyRecord {
  demoAdminsOnly();
  if (status !== "lost" && status !== "revoked") throw new Error("A key is marked lost or revoked.");
  if (!Number.isInteger(keyNo) || keyNo < 1 || keyNo > KEY_COUNT) throw new Error("A key’s number is from 1 to 100.");
  const k = demoKeys.find((x) => x.key_no === keyNo && (x.status === "made" || x.status === "issued"));
  if (!k) throw new Error(`${keyNumberText(keyNo)} isn’t issued.`);
  k.status = status;
  k.status_changed_at = new Date().toISOString();
  return demoRecord(k);
}

const demoCount = (eventId: string) => demoEntries.filter((e) => e.event_id === eventId).length;

function demoEvent(e: DemoEvent): ClubEvent {
  return { id: e.id, name: e.name, held_on: e.held_on, created_at: e.created_at, admitted: demoCount(e.id) };
}

function demoListEvents(): ClubEvent[] {
  demoAdminsOnly();
  return [...demoEvents]
    .sort((a, b) => b.held_on.localeCompare(a.held_on) || b.created_at.localeCompare(a.created_at))
    .slice(0, 100)
    .map(demoEvent);
}

function demoCreateEvent(name: string, heldOn: string): ClubEvent {
  demoAdminsOnly();
  const trimmed = (name ?? "").trim();
  if (trimmed.length < 1 || trimmed.length > 60) throw new Error("An evening’s name is 1 to 60 characters.");
  const day = eveningDate(heldOn ?? "");
  if (!day) throw new Error("Choose the evening’s date.");
  const e: DemoEvent = { id: `demo-evening-${demoEvents.length + 1}`, name: trimmed, held_on: day, created_at: new Date().toISOString() };
  demoEvents.push(e);
  return demoEvent(e);
}

function demoAdmission(eventId: string, outcome: AdmitOutcome, memberId: string | null, key: DemoKey | null, enteredAt: string | null): Admission {
  const p = demoProfile(memberId);
  return {
    outcome,
    member: p ? { id: p.id, username: p.username, full_name: p.full_name, avatar_url: p.avatar_url } : null,
    key_no: key?.key_no ?? null,
    key_status: key?.status ?? null,
    key_status_at: key?.status_changed_at ?? null,
    entered_at: enteredAt,
    admitted: demoCount(eventId),
  };
}

function demoAdmit(eventId: string, memberId: string, key: DemoKey | null, method: DemoEntry["method"]): Admission {
  const there = demoEntries.find((e) => e.event_id === eventId && e.profile_id === memberId);
  if (there) return demoAdmission(eventId, "already_in", memberId, key, there.entered_at);
  const entry: DemoEntry = { event_id: eventId, profile_id: memberId, key_id: key?.id ?? null, method, entered_at: new Date().toISOString() };
  demoEntries.push(entry);
  return demoAdmission(eventId, "admitted", memberId, key, entry.entered_at);
}

function demoEvening(eventId: string): void {
  demoAdminsOnly();
  if (!demoEvents.some((e) => e.id === eventId)) throw new Error("No such evening.");
}

function demoAdmitByCode(eventId: string, code: string): Admission {
  demoEvening(eventId);
  const wanted = (code ?? "").trim().toUpperCase();
  const k = DOOR_CODE.test(wanted) ? demoKeys.find((x) => x.door_code === wanted) : undefined;
  if (!k) return demoAdmission(eventId, "unknown_code", null, null, null);
  if (k.status !== "issued" || !k.holder_id) return demoAdmission(eventId, "key_not_live", k.holder_id, k, null);
  if (demoProfile(k.holder_id)?.status !== "approved") return demoAdmission(eventId, "not_a_member", k.holder_id, k, null);
  return demoAdmit(eventId, k.holder_id, k, "card");
}

function demoAdmitMember(eventId: string, memberId: string): Admission {
  demoEvening(eventId);
  const p = demoProfile(memberId);
  if (!p) throw new Error("No such member.");
  const k = issuedTo(memberId) ?? null;
  if (!demoIsMember(p)) return demoAdmission(eventId, "not_a_member", memberId, k, null);
  return demoAdmit(eventId, memberId, k, "by_hand");
}
