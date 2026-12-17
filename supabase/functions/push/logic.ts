// VINTAGE · push · the parts that do not touch the database
//
// Kept apart from index.ts so they can be tested where the function does
// not run (vitest, tests/push-function.test.ts): no Deno globals, no
// network of their own, no imports. index.ts gives them its fetch.

export interface Message {
  to: string;
  title?: string;
  body: string;
  data: Record<string, string>;
  sound: "default" | null;
  /** Expo collapses notifications sharing a thread on the lock screen. */
  channelId?: string;
}

/** Expo takes at most a hundred notices a request. */
export const EXPO_BATCH = 100;
/** Requests to Expo in flight at once. */
export const EXPO_AT_ONCE = 4;
/** How long one request to Expo may take before it is given up on. */
export const EXPO_TIMEOUT_MS = 15_000;
/** Ids per database read: an `in` filter rides in the URL, which has a ceiling. */
export const IDS_PER_READ = 100;

/** The list without repeats, in runs of `size`. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const unique = [...new Set(items)];
  const out: T[][] = [];
  for (let i = 0; i < unique.length; i += size) out.push(unique.slice(i, i + size));
  return out;
}

/** Run `work` over the chunks, `atOnce` at a time; results in chunk order. */
export async function eachChunk<T, R>(
  chunks: T[][],
  atOnce: number,
  work: (chunk: T[], index: number) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(chunks.length);
  let next = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const index = next++;
      out[index] = await work(chunks[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, chunks.length) }, worker));
  return out;
}

export interface SendResult {
  sent: number;
  failed: number;
  /** Tokens Expo says no longer reach a device: to be forgotten. */
  dead: string[];
  /**
   * Each notice Expo took, by its ticket: whether it reached the device is
   * known only later, from its receipt (checkReceipts).
   */
  tickets: Ticket[];
}

/** A notice Expo has taken: its ticket id, and the token it was for. */
export interface Ticket {
  id: string;
  token: string;
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/**
 * A fetch that gives up after `ms`: the request is aborted and the promise
 * rejects, as a dropped connection would. A signal the caller passes is
 * still honoured. For the database client, whose requests had none.
 */
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export function withDeadline(fetch: FetchLike, ms: number): FetchLike {
  return async (input, init = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    const outer = init.signal;
    const onAbort = () => controller.abort();
    if (outer) {
      if (outer.aborted) controller.abort();
      else outer.addEventListener("abort", onAbort, { once: true });
    }
    try {
      return await fetch(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onAbort);
    }
  };
}

/** POST JSON with a deadline; null when it fails or the deadline passes. */
async function postJson(fetch: Fetch, url: string, body: unknown, timeoutMs: number): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Hand the notices to Expo, a hundred a request, a few requests at once.
 * A request that hangs is given up on after `timeoutMs` and counted as
 * failed; one Expo is too busy for (429, 5xx) is tried once more after a
 * pause. A device Expo reports as gone (DeviceNotRegistered) is returned
 * in `dead`. Nothing here throws: a notice that cannot be sent is a notice
 * that was not sent, never a failed like or comment.
 */
export async function sendToExpo(
  messages: Message[],
  {
    fetch,
    url = "https://exp.host/--/api/v2/push/send",
    timeoutMs = EXPO_TIMEOUT_MS,
    batch = EXPO_BATCH,
    atOnce = EXPO_AT_ONCE,
    retryAfterMs = 1_000,
  }: { fetch: Fetch; url?: string; timeoutMs?: number; batch?: number; atOnce?: number; retryAfterMs?: number },
): Promise<SendResult> {
  const result: SendResult = { sent: 0, failed: 0, dead: [], tickets: [] };
  const batches: Message[][] = [];
  for (let i = 0; i < messages.length; i += batch) batches.push(messages.slice(i, i + batch));

  const post = (body: Message[]) => postJson(fetch, url, body, timeoutMs);

  await eachChunk(batches, atOnce, async (body) => {
    let res = await post(body);
    if (res && (res.status === 429 || res.status >= 500)) {
      await new Promise((r) => setTimeout(r, retryAfterMs));
      res = await post(body);
    }
    if (!res || !res.ok) {
      result.failed += body.length;
      return;
    }
    let tickets: { status?: string; id?: string; details?: { error?: string } }[] = [];
    try {
      const parsed = (await res.json()) as { data?: typeof tickets };
      tickets = Array.isArray(parsed?.data) ? parsed.data : [];
    } catch {
      tickets = [];
    }
    body.forEach((message, index) => {
      const ticket = tickets[index];
      if (ticket?.status === "ok") {
        result.sent++;
        if (typeof ticket.id === "string" && ticket.id) result.tickets.push({ id: ticket.id, token: message.to });
        return;
      }
      result.failed++;
      if (ticket?.details?.error === "DeviceNotRegistered") result.dead.push(message.to);
    });
  });
  return result;
}

// ---------------------------------------------------------------------------
// receipts: which devices turned out to be gone
// ---------------------------------------------------------------------------

/** Expo answers at most this many receipt ids a request (its own SDK's chunk). */
export const RECEIPTS_PER_REQUEST = 300;

export interface ReceiptResult {
  /** Ticket ids Expo answered for, whatever the answer. */
  answered: string[];
  /** Ticket ids whose device Apple or Google says is gone (DeviceNotRegistered). */
  dead: string[];
}

/**
 * Ask Expo how the notices behind these tickets went. A ticket says only
 * that Expo took a notice; whether Apple or Google could deliver it comes
 * later, in its receipt (Expo keeps them for a day and suggests asking
 * fifteen minutes on), and that is where a device that has gone away is
 * first reported. Three hundred ids a request, a few at once, each with a
 * deadline. Never throws: a receipt that cannot be read is simply not
 * answered, and the token it was for is kept.
 */
export async function checkReceipts(
  ids: string[],
  {
    fetch,
    url = "https://exp.host/--/api/v2/push/getReceipts",
    timeoutMs = EXPO_TIMEOUT_MS,
    batch = RECEIPTS_PER_REQUEST,
    atOnce = EXPO_AT_ONCE,
  }: { fetch: Fetch; url?: string; timeoutMs?: number; batch?: number; atOnce?: number },
): Promise<ReceiptResult> {
  const result: ReceiptResult = { answered: [], dead: [] };
  await eachChunk(chunk(ids, batch), atOnce, async (part) => {
    const res = await postJson(fetch, url, { ids: part }, timeoutMs);
    if (!res || !res.ok) return;
    let receipts: Record<string, { status?: string; details?: { error?: string } }> = {};
    try {
      const parsed = (await res.json()) as { data?: typeof receipts };
      receipts = parsed?.data && typeof parsed.data === "object" && !Array.isArray(parsed.data) ? parsed.data : {};
    } catch {
      receipts = {};
    }
    for (const id of part) {
      const receipt = receipts[id];
      if (!receipt) continue;
      result.answered.push(id);
      if (receipt.status === "error" && receipt.details?.error === "DeviceNotRegistered") result.dead.push(id);
    }
  });
  return result;
}

/** A ticket as push_tickets keeps it (0027): also when its notice was sent, by the database's clock. */
export interface KeptTicket extends Ticket {
  created_at: string;
}

/**
 * The tokens of devices a receipt says are gone, each with when the last
 * notice found undeliverable was sent to it. A receipt describes the
 * device as it was when the notice reached Apple or Google, not as it is
 * now: a row filed again since (push_tokens.updated_at after that time)
 * is a phone that came back, or one another member has signed in on
 * since (claim_push_token, 0036, moves the row to them and dates it), and
 * must be kept. So the row goes only if it was not filed after the notice.
 */
export function goneTokens(tickets: readonly KeptTicket[], dead: Iterable<string>): Map<string, string> {
  const deadIds = new Set(dead);
  const out = new Map<string, string>();
  for (const t of tickets) {
    if (!deadIds.has(t.id)) continue;
    const kept = out.get(t.token);
    if (kept === undefined || Date.parse(t.created_at) > Date.parse(kept)) out.set(t.token, t.created_at);
  }
  return out;
}

// ---------------------------------------------------------------------------
// long lists, a page at a time
// ---------------------------------------------------------------------------

/**
 * Every key of a long list, a page at a time, each page asked for as "the
 * next `size` after the last key of the page before" (keyset paging), so
 * no page re-reads the ones before it as an offset would. Each page is
 * handed to `onPage` before the next is read, so memory stays one page
 * deep. Stops at a short page, at a page that could not be read (null),
 * or after `max` keys.
 */
export async function eachPageByKey<K>(
  readPage: (after: K | null, size: number) => Promise<K[] | null>,
  onPage: (keys: K[]) => Promise<void>,
  { size, max }: { size: number; max: number },
): Promise<{ read: number; complete: boolean }> {
  let after: K | null = null;
  let read = 0;
  for (;;) {
    const want = Math.min(size, max - read);
    if (want <= 0) return { read, complete: false };
    const keys = await readPage(after, want);
    if (keys === null) return { read, complete: false };
    read += keys.length;
    if (keys.length > 0) await onPage(keys);
    if (keys.length < want) return { read, complete: true };
    after = keys[keys.length - 1];
  }
}

// ---------------------------------------------------------------------------
// On this day
// ---------------------------------------------------------------------------

/** A calendar day, in UTC, in an earlier year: [start, end). */
export interface Day {
  year: number;
  start: string;
  end: string;
}

/**
 * Today's month and day in every earlier year from `firstYear`, newest
 * year first: the windows a photograph's capture date must fall in to be
 * a memory today. A day that year did not have (29 February outside a
 * leap year) is left out, as the old month-and-day comparison left it
 * out. At most `span` years back, so a capture date a camera got wrong
 * (the year 1 is not unknown) cannot make the loop run for millennia.
 */
export function memoryDays(today: Date, firstYear: number, span = 200): Day[] {
  const month = today.getUTCMonth();
  const date = today.getUTCDate();
  const thisYear = today.getUTCFullYear();
  const out: Day[] = [];
  for (let year = thisYear - 1; year >= Math.max(firstYear, thisYear - span); year--) {
    const start = new Date(Date.UTC(year, month, date));
    if (start.getUTCMonth() !== month || start.getUTCDate() !== date) continue;
    const end = new Date(start.getTime() + 86_400_000);
    out.push({ year, start: start.toISOString(), end: end.toISOString() });
  }
  return out;
}

export interface MemoryPost {
  id: string;
  author_id: string;
  taken_at: string;
  location: string | null;
}

export interface Memory {
  id: string;
  yearsAgo: number;
  place: string | null;
}

/**
 * One memory per member: of their photographs taken on this day in an
 * earlier year, the furthest back. Rows from any year, in any order.
 */
export function pickMemories(rows: MemoryPost[], today: Date): Map<string, Memory> {
  const month = today.getUTCMonth() + 1;
  const day = today.getUTCDate();
  const year = today.getUTCFullYear();
  const byMember = new Map<string, Memory>();
  for (const p of rows) {
    const d = new Date(p.taken_at);
    if (d.getUTCMonth() + 1 !== month || d.getUTCDate() !== day) continue;
    const yearsAgo = year - d.getUTCFullYear();
    if (yearsAgo < 1) continue;
    const prev = byMember.get(p.author_id);
    if (!prev || yearsAgo > prev.yearsAgo) {
      byMember.set(p.author_id, { id: p.id, yearsAgo, place: p.location?.trim() || null });
    }
  }
  return byMember;
}

// ---------------------------------------------------------------------------
// who may call the function
// ---------------------------------------------------------------------------

/**
 * The key the function reads and writes the database with, and which one
 * it is (for the log; the key itself is never logged). The project's
 * secret key first: the platform gives the function its secret keys as a
 * JSON object by name (SUPABASE_SECRET_KEYS), and the one named "default"
 * is the project's own, or, with none of that name, any one of them (each
 * has the same rights). The legacy service key only when the project has
 * no secret key: the legacy keys stop working at the end of 2026 (0043).
 */
export function adminKey(
  secretKeys: string | null | undefined,
  legacyServiceKey: string | null | undefined,
): { key: string; kind: "secret" | "legacy" | "none" } {
  let named: unknown = null;
  try {
    named = secretKeys ? JSON.parse(secretKeys) : null;
  } catch {
    named = null;
  }
  if (named && typeof named === "object" && !Array.isArray(named)) {
    const keys = named as Record<string, unknown>;
    const isKey = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
    const key = isKey(keys["default"]) ? keys["default"] : Object.values(keys).find(isKey);
    if (key) return { key, kind: "secret" };
  }
  if (legacyServiceKey && legacyServiceKey.trim() !== "") return { key: legacyServiceKey, kind: "legacy" };
  return { key: "", kind: "none" };
}

/**
 * The header only the database's push_event sends (0040), holding the push
 * hook's secret (app_settings.push_hook.secret), which the database makes
 * and keeps, and the function reads there (`HookSecret`).
 */
export const PUSH_SECRET_HEADER = "x-push-secret";

/**
 * Whether a call is the database's own: its x-push-secret header is the
 * secret the function holds. The platform's JWT check is off for this
 * function (0043: the project's new keys are not JWTs, and the database
 * sends no key), so anyone can reach it; and when it was on, it admitted
 * anyone with the anon key, which every copy of the app carries. This is
 * the check that says who is calling. With no secret held, nothing is admitted: a
 * function that cannot tell its caller sends nothing rather than anything
 * to anyone. Compared in constant time.
 */
export function isDatabaseCaller(given: string | null | undefined, held: string | null | undefined): boolean {
  if (!held || !given) return false;
  if (given.length !== held.length) return false;
  let diff = 0;
  for (let i = 0; i < held.length; i++) diff |= given.charCodeAt(i) ^ held.charCodeAt(i);
  return diff === 0;
}

/**
 * The push hook's secret, as the function holds it (0040). The database
 * makes it and keeps it in app_settings.push_hook; the function reads it
 * there with its database key (`read`), keeps it a while, and reads it
 * again when it is old, or, no more than once in a while, when a call's
 * does not match (the hook rewritten since). A call with no secret at all
 * reads nothing. Calls that arrive together share one read, and a read is
 * given up on after `readMs` however it hangs (a body that stalls after
 * its headers, the client's own retries). A read that fails keeps what
 * was held: a blip must not turn the database's own calls away, and none
 * of them is ever sent again. There is one place the secret lives, the
 * database; nothing set on the function stands in for it. Time is the
 * monotonic clock, so a wall clock set back cannot stop the re-reads.
 */
export class HookSecret {
  private held = "";
  private readAt = Number.NEGATIVE_INFINITY;
  private lastError: string | null = null;
  private loggedAt = Number.NEGATIVE_INFINITY;
  private reading: Promise<void> | null = null;

  constructor(
    /** The hook's secret as stored; throws when it could not be read. */
    private readonly read: () => Promise<unknown>,
    private readonly now: () => number = () => performance.now(),
    private readonly keptMs = 10 * 60_000,
    private readonly againMs = 15_000,
    private readonly readMs = 10_000,
    private readonly logEveryMs = 60_000,
  ) {}

  private refresh(): Promise<void> {
    if (!this.reading) {
      this.reading = (async () => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const secret = await Promise.race([
            Promise.resolve().then(() => this.read()),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error(`no answer in ${this.readMs} ms`)), this.readMs);
            }),
          ]);
          this.held = typeof secret === "string" ? secret : "";
          this.lastError = null;
        } catch (err) {
          // Not read: what was held stays. Said once a read, which is at most every againMs.
          this.lastError = err instanceof Error ? err.message : String(err);
          console.error(`The push hook could not be read: ${this.lastError}`);
        } finally {
          if (timer !== undefined) clearTimeout(timer);
        }
        this.readAt = this.now();
      })().finally(() => {
        this.reading = null;
      });
    }
    return this.reading;
  }

  /** Whether a call carrying `given` in its x-push-secret header is the database's. */
  async admits(given: string | null | undefined): Promise<boolean> {
    if (!given) return false;
    if (this.now() - this.readAt >= this.keptMs) await this.refresh();
    if (isDatabaseCaller(given, this.held)) return true;
    if (this.now() - this.readAt < this.againMs) return false;
    await this.refresh();
    return isDatabaseCaller(given, this.held);
  }

  /** Why every call is being refused, if one is: the hook has no secret, or it could not be read. */
  get trouble(): "no secret" | "unreadable" | null {
    if (this.held) return null;
    if (this.readAt === Number.NEGATIVE_INFINITY) return null;
    return this.lastError !== null ? "unreadable" : "no secret";
  }

  /**
   * What to log for a refused call, at most once every `logEveryMs`, or
   * null: the hook without a secret, a hook that could not be read, or a
   * call that came with no secret at all (the database's own calls carry
   * it from 0040, and with the platform's JWT check off, 0043, anyone can
   * reach the function, so such a call is most likely someone else's). A
   * call with a wrong secret is someone else's, and is not worth a line
   * each.
   */
  refusalNote(given: string | null | undefined): string | null {
    const trouble = this.trouble;
    let note: string | null = null;
    if (trouble === "no secret") note = "The push hook has no secret (0040 makes one): every call is refused";
    else if (trouble === "unreadable") note = `The push hook could not be read (${this.lastError}): calls are refused until it can be`;
    else if (!given) note = "A call without the push hook's secret was refused: not the database's, whose push_event always sends it (0040, 0043)";
    if (note === null) return null;
    const at = this.now();
    if (at - this.loggedAt < this.logEveryMs) return null;
    this.loggedAt = at;
    return note;
  }
}

// ---------------------------------------------------------------------------
// a comment's notice (version 7, release 1.4)
// ---------------------------------------------------------------------------

/** The most of a comment a notice quotes, in characters, its ellipsis included. */
export const COMMENT_EXCERPT_MAX = 100;

/**
 * The words of a comment as a notice quotes them: on one line (each run
 * of spaces and line breaks one space), trimmed, and cut at
 * COMMENT_EXCERPT_MAX characters with an ellipsis. The cut never falls
 * inside an emoji drawn from several code points, or between a letter and
 * an accent written apart (wholeCut): an emoji at the cut is kept whole
 * or left out, never broken in two or changed. A comment of nothing but
 * spaces, or none, is "": the notice then says only that there was a
 * comment.
 *
 * The app's Activity row quotes a comment with the same words
 * (src/utils/commentNotice.ts, which cannot import this file: it runs on
 * the phone, this on Deno). The code of commentExcerpt, wholeCut,
 * joinsTheOneBefore and isFlagLetter is the same in both files, letter for
 * letter; tests/comment-notice.test.ts holds the two to each other.
 */
export function commentExcerpt(written: string | null | undefined, max = COMMENT_EXCERPT_MAX): string {
  const words = String(written ?? "").replace(/\s+/g, " ").trim();
  const characters = Array.from(words);
  if (characters.length <= max) return words;
  return characters.slice(0, wholeCut(characters, max - 1)).join("").trimEnd() + "…";
}

/**
 * Where to cut these characters (Array.from's, one a code point), at `at`
 * or before it, so what is kept never ends inside an emoji, or between a
 * letter and its accent. Many an emoji is drawn from several code points: a family or a
 * profession is emoji joined by U+200D (a family of three is five code
 * points), a flag is two letters (Japan's is J and P, U+1F1EF U+1F1F5),
 * and a skin tone, a selector or a keycap's frame follows the one it
 * changes (a waving hand and its tone, a heart and the selector that
 * colours it, a 1 in its keycap). Cut among them, a family is left one
 * person with a joiner hanging off it, a flag one boxed letter, a hand
 * without its skin tone. So the cut goes back to the first code point of
 * the emoji it would fall inside, and that emoji is left out whole. A
 * joined run that would leave nothing kept (a hundred emoji joined, which
 * no phone draws as one) is cut at `at` instead, as it falls.
 */
function wholeCut(characters: string[], at: number): number {
  let cut = at;
  while (cut > 0 && (joinsTheOneBefore(characters[cut]) || characters[cut - 1] === "\u200d")) cut--;
  if (cut === 0) cut = at;
  if (isFlagLetter(characters[cut])) {
    // Flag letters pair from the first of a run: an odd run kept ends on half a flag.
    let letters = 0;
    while (isFlagLetter(characters[cut - 1 - letters])) letters++;
    if (letters % 2 === 1) cut--;
  }
  return cut;
}

/**
 * Whether a code point is drawn as part of the one before it, never alone:
 * the joiner (U+200D), a variation selector (U+FE0E, U+FE0F), a skin tone
 * (U+1F3FB to U+1F3FF), the keycap's frame (U+20E3), a tag (U+E0020 to
 * U+E007F, which spell the flags of England, Scotland and Wales after a
 * black flag, U+1F3F4), or an accent written as its own code point
 * (U+0300 to U+036F).
 */
function joinsTheOneBefore(character: string | undefined): boolean {
  const code = character?.codePointAt(0) ?? 0;
  return (
    code === 0x200d ||
    code === 0xfe0e ||
    code === 0xfe0f ||
    (code >= 0x1f3fb && code <= 0x1f3ff) ||
    code === 0x20e3 ||
    (code >= 0xe0020 && code <= 0xe007f) ||
    (code >= 0x0300 && code <= 0x036f)
  );
}

/** One of the 26 letters (U+1F1E6 to U+1F1FF) two of which make a flag: J and P are Japan's. */
function isFlagLetter(character: string | undefined): boolean {
  const code = character?.codePointAt(0) ?? 0;
  return code >= 0x1f1e6 && code <= 0x1f1ff;
}

/**
 * A comment's notice, the owner's words for it: who, and what they wrote,
 * in curly quotes, as one line: "chai commented “cool”". It has no title,
 * as a like's and a follow's notice have none, so the phone shows the
 * app's name over it and the line under it, and the line alone says
 * everything. Without words to quote (a comment that could not be read,
 * or was removed before its notice went) it says what it always said:
 * "chai commented on your photograph." `who` is the commenter's username
 * (nameOf, index.ts); a notice with no one to name says "Someone", as
 * nameOf does for a member it cannot find.
 */
export function commentNoticeBody(who: string | null, written: string | null | undefined): string {
  const name = who || "Someone";
  const excerpt = commentExcerpt(written);
  return excerpt ? `${name} commented “${excerpt}”` : `${name} commented on your photograph.`;
}

// ---------------------------------------------------------------------------
// the inviter's note (0044)
// ---------------------------------------------------------------------------

/**
 * What an inviter's note is, from its words and the name of the member it
 * is from (`who`, the actor's username; null for a note with no actor):
 *   "member"   "<name> joined VINTAGE on your invitation." or "… You
 *              follow each other now.": it opens the new member's page
 *   "request"  "<name> joined VINTAGE on your invitation and asked to
 *              follow you.": it opens Requests, where the inviter answers
 *   null       anything else: the welcome, "Someone joined VINTAGE on your
 *              invitation." (across a block, with no actor), an admin's
 *              note, or a note that names someone else.
 */
/**
 * The note a member is sent when the club issues them a key (0057's
 * admin_issue_key, in the owner's words). Pushed, and it opens their key.
 * The app has the same words (src/utils/keys.ts KEY_NOTE); a test holds
 * the two, and the migration, to the same text.
 */
export const KEY_NOTE = "You’ve received your Vintage Key.";

/** Whether an admin note is the key note. */
export function isKeyNote(message: string | null | undefined): boolean {
  return typeof message === "string" && message.trim() === KEY_NOTE;
}

export function invitationNote(body: string, who: string | null): "member" | "request" | null {
  if (!who || who === "Someone") return null;
  if (!body.startsWith(who + " ")) return null;
  if (!body.includes(" joined VINTAGE on your invitation")) return null;
  return body.endsWith("and asked to follow you.") ? "request" : "member";
}

// ---------------------------------------------------------------------------
// held files (0047)
// ---------------------------------------------------------------------------

/** A removed photograph's record in held_files, as the function reads it. */
export interface HeldRow {
  post_id: string;
  author_id: string;
  media_path: string | null;
  thumb_path: string | null;
}

/** One file to move: from its public bucket's path to the private bucket held, and back. */
export interface HoldMove {
  bucket: "media" | "thumbnails";
  from: string;
  to: string;
}

/**
 * The files of a removed photograph to move into the private bucket held:
 * each of its photograph (media) and thumbnail (thumbnails) that is a file
 * of its author's, in their own folder, as the app judges a path its own
 * (src/api/posts.ts, src/utils/storagePath.ts): never an address (the
 * house seed's https: photographs, a file: placeholder), never another
 * member's folder, never a path that climbs out of one. In held it is
 * kept under the photograph's id, by bucket: <post id>/<bucket>/<name>.
 */
export function holdPlan(row: HeldRow): HoldMove[] {
  const out: HoldMove[] = [];
  const add = (bucket: HoldMove["bucket"], path: string | null) => {
    if (!path || /^[a-z]+:/i.test(path)) return;
    const segments = path.split("/");
    if (segments.length < 2 || segments[0] === "" || segments[0] !== row.author_id) return;
    if (segments.some((s) => s === "" || s === "." || s === "..")) return;
    out.push({ bucket, from: path, to: `${row.post_id}/${bucket}/${segments[segments.length - 1]}` });
  };
  add("media", row.media_path);
  add("thumbnails", row.thumb_path);
  return out;
}

// ---------------------------------------------------------------------------
// an account the admins delete (0051, version 6's purge door)
// ---------------------------------------------------------------------------

/**
 * The buckets a member's own files are in, each under a folder named with
 * their id: the three the app empties when a member deletes their own
 * account (src/api/account.ts). Never held, whose folders are photographs'
 * ids, kept for the record (0047).
 */
export const PURGE_BUCKETS = ["media", "thumbnails", "avatars"] as const;

/** A folder's files in removes of at most `size` (Storage takes a list a call). */
export function purgeBatches(paths: readonly string[], size = 100): string[][] {
  return chunk(paths, size);
}

// ---------------------------------------------------------------------------
// new photographs, at most one notice an hour (0052, version 6's post_digest door)
// ---------------------------------------------------------------------------

/**
 * What post_notice_digest (0052) gives for a member owed a notice: at most
 * two usernames, the latest to post first, how many members posted, and
 * how many photographs and short films.
 */
export interface DigestRow {
  follower_id: string;
  names: string[];
  authors: number;
  photographs: number;
  films: number;
}

/** "a photograph", "4 photographs"; "a short film", "2 short films". */
function howMany(n: number, one: string, many: string): string {
  return n === 1 ? `a ${one}` : `${n} ${many}`;
}

/**
 * The words of a combined notice, by username as every notice is, and
 * never a count of people: "mara posted 4 photographs.", "mara and ben
 * posted 3 photographs and a short film.", "mara, ben and others posted 9
 * photographs."
 */
export function postDigestBody(row: Pick<DigestRow, "names" | "authors" | "photographs" | "films">): string {
  const names = row.names.filter((n) => typeof n === "string" && n.length > 0);
  const [a, b] = names;
  const who = !a ? "Someone you follow" : row.authors <= 1 || !b ? a : row.authors === 2 ? `${a} and ${b}` : `${a}, ${b} and others`;
  const parts: string[] = [];
  if (row.photographs > 0) parts.push(howMany(row.photographs, "photograph", "photographs"));
  if (row.films > 0) parts.push(howMany(row.films, "short film", "short films"));
  const what = parts.length > 0 ? parts.join(" and ") : "a photograph";
  return `${who} posted ${what}.`;
}

/**
 * Where a combined notice opens: one member's photographs, their page (by
 * username, as every build opens it); more than one, Home. An explicit
 * route wins on every build (src/utils/pushRoute.ts).
 */
export function postDigestData(row: Pick<DigestRow, "names" | "authors">): Record<string, string> {
  const name = row.names.find((n) => typeof n === "string" && n.length > 0);
  if (row.authors <= 1 && name) return { kind: "post", username: name };
  return { kind: "post", route: "/(tabs)" };
}

/**
 * Whether a database call failed because the function is not there yet
 * (before its migration, or after its way back): PostgREST's "not in the
 * schema cache", or PostgreSQL's "no such function".
 */
export function rpcMissing(error: unknown): boolean {
  const code = String((error as { code?: unknown } | null | undefined)?.code ?? "");
  return code === "PGRST202" || code === "42883";
}
