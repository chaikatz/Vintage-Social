import type { NoticeStatus } from "./push";
import { readDiskCache, writeDiskCache } from "./diskCache";

/**
 * When VINTAGE offers to send notices, and how often.
 *
 * Nothing is asked on arrival. An offer is a card with one button,
 * Continue, which puts the phone's own question (askForNotices); it has no
 * way to close it, as App Review asks of a message shown before the
 * system's question (Guideline 5.1.1(iv)), like the Post tab's own panel
 * (src/post/panels.ts). So it is offered sparingly: at most three times,
 * at least fourteen days apart, and once up it stays up for the rest of
 * that day, wherever it is offered (Home after a first post, Activity,
 * Invitations): one budget for all of them.
 *
 * Only while the phone has not been asked and may still be: once the
 * member has answered, either way, there is nothing to offer. Settings'
 * own link and the waiting room's button are the member's to tap and are
 * not offers; they are not counted here.
 *
 * The record is kept on the phone, one for each member who has signed in
 * on it, in the app's own folder (it is the member's answer, of a kind,
 * and is kept with the phone's backup).
 */

export interface NoticeAskRecord {
  v: 1;
  /** Offers started so far. */
  offers: number;
  /** The local day (YYYY-MM-DD) the last offer started, or null before any. */
  lastDay: string | null;
}

/** The most offers a member is ever shown. */
export const OFFERS_AT_MOST = 3;
/** Days at least between one offer's day and the next. */
export const OFFER_GAP_DAYS = 14;

export const NO_OFFERS: NoticeAskRecord = { v: 1, offers: 0, lastDay: null };

/** `show`: an offer started today, still up. `start`: a new one is due now. `none`: nothing. */
export type OfferState = "show" | "start" | "none";

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A local calendar day as YYYY-MM-DD. */
export function localDay(at: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

/** Calendar days from one YYYY-MM-DD to another; NaN when either is not one. */
function daysBetween(from: string, to: string): number {
  const a = DAY.exec(from);
  const b = DAY.exec(to);
  if (!a || !b) return Number.NaN;
  const utc = (m: RegExpExecArray) => Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

/**
 * Whether an offer is up, given the record, what the phone says now, and
 * today's local day.
 */
export function offerState(rec: NoticeAskRecord, status: NoticeStatus, canAskAgain: boolean, today: string): OfferState {
  if (status !== "undetermined" || !canAskAgain) return "none";
  if (rec.lastDay === today) return "show";
  if (rec.offers < OFFERS_AT_MOST && (rec.lastDay === null || daysBetween(rec.lastDay, today) >= OFFER_GAP_DAYS)) return "start";
  return "none";
}

/** The record once an offer has started today. */
export function recordOffer(rec: NoticeAskRecord, today: string): NoticeAskRecord {
  return { v: 1, offers: rec.offers + 1, lastDay: today };
}

/** A record read back, in its own shape only. */
export function parseNoticeAsk(raw: unknown): NoticeAskRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return null;
  if (typeof r.offers !== "number" || !Number.isInteger(r.offers) || r.offers < 0) return null;
  if (r.lastDay !== null && (typeof r.lastDay !== "string" || !DAY.test(r.lastDay))) return null;
  return { v: 1, offers: r.offers, lastDay: r.lastDay };
}

const FILE = "notice-ask.json";
const KEY = "vintage.notice-ask";

/** The file holds one record for each member, by id: the phone's own folder keeps one file, whoever is signed in. */
function byMember(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

/** This member's record, or none yet. */
export function readNoticeAsk(userId: string): NoticeAskRecord {
  return parseNoticeAsk(readDiskCache(FILE, KEY, byMember)?.[userId]) ?? NO_OFFERS;
}

export function writeNoticeAsk(userId: string, rec: NoticeAskRecord): void {
  writeDiskCache(FILE, KEY, { ...(readDiskCache(FILE, KEY, byMember) ?? {}), [userId]: rec });
}

/** Whatever shows an offer, told once the phone has been asked, from wherever it was asked. */
const asked = new Set<() => void>();

export function onNoticesAsked(listener: () => void): () => void {
  asked.add(listener);
  return () => {
    asked.delete(listener);
  };
}

/** The phone has just been asked (askForNotices): every offer looks again, and goes, as the answer is in. */
export function noticesAsked(): void {
  for (const listener of [...asked]) listener();
}
