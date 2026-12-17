// VINTAGE · wallet · the parts that do not touch the network
//
// Apple's PassKit web service, as the routes Wallet asks (Apple's "Wallet
// Passes Web Service Reference"): register a device for a card's updates,
// unregister it, list the cards changed since a tag, send a card's latest
// version, and take the device's log lines. Kept apart from index.ts so it
// can be tested where the function does not run (vitest,
// tests/wallet-service.test.ts): no Deno globals, no imports.

export type WalletRoute =
  | { kind: "register"; device: string; passTypeId: string; serial: string }
  | { kind: "unregister"; device: string; passTypeId: string; serial: string }
  | { kind: "updated"; device: string; passTypeId: string; since: string | null }
  | { kind: "latest"; passTypeId: string; serial: string }
  | { kind: "log" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A tag the function gave out: a timestamp, as PostgreSQL writes one into JSON. */
const TAG = /^\d{4}-\d{2}-\d{2}[T ][\d:.]+([+-]\d{2}(:?\d{2})?|Z)?$/;
/** wallet_registrations.device_library_id holds at most this many characters (0057). */
const DEVICE_MAX = 128;
/** The prefixes a request's path may carry: the platform's, the function's name, or none. */
const PREFIXES = ["/functions/v1/wallet", "/wallet"];

/** One query parameter, decoded without turning "+" into a space: a tag's "+00:00" must stay as it is. */
function queryValue(search: string, name: string): string | null {
  for (const part of search.replace(/^\?/, "").split("&")) {
    const eq = part.indexOf("=");
    const key = eq < 0 ? part : part.slice(0, eq);
    if (key !== name) continue;
    try {
      return decodeURIComponent(eq < 0 ? "" : part.slice(eq + 1));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Which of Apple's routes a request is, or null for anything else: another
 * method or path, an empty segment, a segment that does not decode, a
 * serial that is not a uuid, a device id longer than the table holds.
 * `since` is the passesUpdatedSince tag when it is one the function could
 * have given out, else null (every card the device has).
 */
export function parseWalletRoute(method: string, pathname: string, search: string): WalletRoute | null {
  let path = pathname;
  for (const prefix of PREFIXES) {
    if (path.startsWith(prefix + "/")) {
      path = path.slice(prefix.length);
      break;
    }
  }
  const raw = path.split("/");
  if (raw[0] !== "" || raw.length < 3) return null;
  let parts: string[];
  try {
    parts = raw.slice(1).map((p) => decodeURIComponent(p));
  } catch {
    return null;
  }
  if (parts.some((p) => p === "") || parts[0] !== "v1") return null;
  const m = method.toUpperCase();

  if (parts.length === 2 && parts[1] === "log") return m === "POST" ? { kind: "log" } : null;

  if (parts[1] === "passes" && parts.length === 4) {
    const [, , passTypeId, serial] = parts;
    if (m !== "GET" || !UUID.test(serial)) return null;
    return { kind: "latest", passTypeId, serial: serial.toLowerCase() };
  }

  if (parts[1] === "devices" && parts[3] === "registrations") {
    const device = parts[2];
    if (device.length > DEVICE_MAX) return null;
    if (parts.length === 5) {
      if (m !== "GET") return null;
      const tag = queryValue(search, "passesUpdatedSince");
      return { kind: "updated", device, passTypeId: parts[4], since: tag && TAG.test(tag) ? tag : null };
    }
    if (parts.length === 6) {
      const serial = parts[5];
      if (!UUID.test(serial)) return null;
      if (m === "POST") return { kind: "register", device, passTypeId: parts[4], serial: serial.toLowerCase() };
      if (m === "DELETE") return { kind: "unregister", device, passTypeId: parts[4], serial: serial.toLowerCase() };
    }
  }
  return null;
}

/** The card's token from `Authorization: ApplePass <token>`, or null. */
export function applePassToken(header: string | null | undefined): string | null {
  const match = /^\s*applepass\s+(\S+)\s*$/i.exec(header ?? "");
  return match ? match[1] : null;
}

/** Whether two tokens are the same, in time that does not depend on where they differ. A length mismatch is false. */
export function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** An HTTP date (RFC 7231's IMF-fixdate): "Thu, 17 Dec 2026 04:06:00 GMT". */
export function httpDate(iso: string): string {
  return new Date(iso).toUTCString();
}

/**
 * Whether the card is unchanged since the If-Modified-Since date Wallet
 * sends back: compared to the second, as an HTTP date carries no more.
 * No date, or one that does not read, is "changed".
 */
export function notModifiedSince(ifModifiedSince: string | null | undefined, updatedIso: string): boolean {
  if (!ifModifiedSince) return false;
  const since = Date.parse(ifModifiedSince);
  const updated = Date.parse(updatedIso);
  if (Number.isNaN(since) || Number.isNaN(updated)) return false;
  return Math.floor(updated / 1000) <= Math.floor(since / 1000);
}

/** The push token from a registration's body ({"pushToken": "…"}), or null when there is none or it is too long. */
export function pushTokenFrom(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const token = (body as { pushToken?: unknown }).pushToken;
  if (typeof token !== "string") return null;
  const t = token.trim();
  return t !== "" && t.length <= 256 ? t : null;
}

const LOG_LINES = 20;
const LOG_LINE_LENGTH = 300;

/** The device's log lines ({"logs": […]}), at most 20, each at most 300 characters, with no control characters. */
export function logLines(body: unknown): string[] {
  if (!body || typeof body !== "object") return [];
  const logs = (body as { logs?: unknown }).logs;
  if (!Array.isArray(logs)) return [];
  return logs
    .slice(0, LOG_LINES)
    .filter((l): l is string => typeof l === "string")
    .map((l) => l.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim().slice(0, LOG_LINE_LENGTH))
    .filter((l) => l !== "");
}

/**
 * The answer to "which cards changed": 200 with the serials and the tag to
 * ask with next time, or 204 when none did, as Apple asks.
 */
export function updatedAnswer(
  result: { serials: string[] | null; last_updated: string | null } | null,
): { status: 200 | 204; body: { serialNumbers: string[]; lastUpdated: string } | null } {
  const given: unknown = result?.serials;
  const serials = Array.isArray(given) ? given.filter((s): s is string => typeof s === "string") : [];
  if (serials.length === 0) return { status: 204, body: null };
  return { status: 200, body: { serialNumbers: serials, lastUpdated: result?.last_updated ?? "" } };
}
