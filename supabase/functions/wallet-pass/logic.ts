// VINTAGE · wallet-pass · the parts that do not touch the network
//
// Kept apart from index.ts so they can be tested where the function does
// not run (vitest, tests/wallet-pass.test.ts): no Deno globals, no network,
// no imports. Deno needs a ".ts" ending on every import and the app's
// TypeScript settings refuse one, so this file imports nothing; the wallet
// function (../wallet/index.ts) uses it as well.
//
// What is here: which of the seven WALLET_* secrets are set (by name, never
// by value), the card's pass.json, its manifest (SHA-1 of every file, as
// Apple asks), the token Apple's Wallet shows the wallet function, and a
// small "stored" zip writer: a .pkpass is a zip, and a zip with no
// compression is a valid one. The signature itself is sign.ts's.

/** The seven secrets the card needs. Any one missing or blank: no card. */
export const WALLET_ENV = [
  "WALLET_PASS_TYPE_ID",
  "WALLET_TEAM_ID",
  "WALLET_SIGNER_CERT_PEM",
  "WALLET_SIGNER_KEY_PEM",
  "WALLET_SIGNER_KEY_PASSWORD",
  "WALLET_WWDR_CERT_PEM",
  "WALLET_AUTH_SECRET",
] as const;

export type WalletEnvName = (typeof WALLET_ENV)[number];

export interface WalletConfig {
  passTypeId: string;
  teamId: string;
  signerCertPem: string;
  signerKeyPem: string;
  signerKeyPassword: string;
  wwdrCertPem: string;
  authSecret: string;
  /** The back of the card's contact line (WALLET_CONTACT, optional). */
  contact: string;
}

export type WalletReadiness = { ready: true; config: WalletConfig } | { ready: false; missing: WalletEnvName[] };

/** What wallet_key_for_member and wallet_key_by_serial (0057) answer. */
export interface PassKey {
  id: string;
  key_no: number;
  issued_at: string;
  door_code: string;
  full_name: string | null;
  username: string;
  live: boolean;
  pass_updated_at: string;
}

export interface PassOptions {
  webServiceURL: string;
  authenticationToken: string;
}

/** The answer while the secrets, the database key or 0057 are missing. The app then shows no Wallet button. */
export const NOT_READY = { error: "wallet_not_ready" } as const;

/** The back of the card's contact line when WALLET_CONTACT is not set. */
export const DEFAULT_CONTACT = "vintagesocial.app";

/** The pass's images, in the order the zip carries them. */
export const PASS_IMAGE_NAMES = [
  "icon.png",
  "icon@2x.png",
  "icon@3x.png",
  "logo.png",
  "logo@2x.png",
  "logo@3x.png",
  "thumbnail.png",
  "thumbnail@2x.png",
  "thumbnail@3x.png",
] as const;

/** The QR's text: "VK1" and 64 uppercase hex characters (0057's private.new_door_code). */
export const DOOR_CODE = /^VK1[0-9A-F]{64}$/;

// ---------------------------------------------------------------------------
// the environment
// ---------------------------------------------------------------------------

/**
 * Whether every secret the card needs is set. Blank counts as missing. The
 * answer names what is missing and never holds a value of it, so it can be
 * logged. The pass type and team ids lose stray spaces from copying; the
 * PEMs, the password and the token secret are kept exactly as set.
 */
export function walletConfig(get: (name: string) => string | undefined): WalletReadiness {
  const value = (name: string): string | null => {
    const v = get(name);
    return typeof v === "string" && v.trim() !== "" ? v : null;
  };
  const missing = WALLET_ENV.filter((name) => value(name) === null);
  if (missing.length > 0) return { ready: false, missing };
  const must = (name: WalletEnvName) => value(name) as string;
  return {
    ready: true,
    config: {
      passTypeId: must("WALLET_PASS_TYPE_ID").trim(),
      teamId: must("WALLET_TEAM_ID").trim(),
      signerCertPem: must("WALLET_SIGNER_CERT_PEM"),
      signerKeyPem: must("WALLET_SIGNER_KEY_PEM"),
      signerKeyPassword: must("WALLET_SIGNER_KEY_PASSWORD"),
      wwdrCertPem: must("WALLET_WWDR_CERT_PEM"),
      authSecret: must("WALLET_AUTH_SECRET"),
      contact: get("WALLET_CONTACT")?.trim() || DEFAULT_CONTACT,
    },
  };
}

/**
 * The key the database is read with: the project's secret key (one named
 * "default" first, else any), or, on a project that has none, the legacy
 * service key, which stops working at the end of 2026. A copy of the push
 * function's adminKey (../push/logic.ts): function folders do not import
 * each other's files.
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
 * Whether a database call failed because the function is not there yet
 * (before 0057, or after its way back): PostgREST's "not in the schema
 * cache", or PostgreSQL's "no such function".
 */
export function rpcMissing(error: unknown): boolean {
  const code = String((error as { code?: unknown } | null | undefined)?.code ?? "");
  return code === "PGRST202" || code === "42883";
}

/**
 * A fetch that gives up after `ms`: the request is aborted and the promise
 * rejects, as a dropped connection would. A signal the caller passes is
 * still honoured. For the database client, as the push function has it.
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

/** The member's token from `Authorization: Bearer <token>`, or null. */
export function bearerToken(header: string | null | undefined): string | null {
  const match = /^\s*bearer\s+(\S+)\s*$/i.exec(header ?? "");
  return match ? match[1] : null;
}

/**
 * The address Apple's Wallet asks about the card (the wallet function),
 * from the project's own address. Null when that is not an http(s) URL.
 */
export function walletServiceUrl(supabaseUrl: string | null | undefined): string | null {
  const base = (supabaseUrl ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/\s]+/i.test(base)) return null;
  return `${base}/functions/v1/wallet`;
}

// ---------------------------------------------------------------------------
// the card
// ---------------------------------------------------------------------------

/** "Nº 014": the key's number as the card, the app and Reception write it. */
export function keyNumberText(n: number): string {
  return "Nº " + String(n).padStart(3, "0");
}

/** An ISO 8601 date as Wallet takes it: whole seconds, in UTC ("2026-12-20T18:30:00Z"). Wallet refuses a fraction. */
export function passDate(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) throw new Error("Not a date.");
  return at.toISOString().replace(/\.\d{3}Z$/, "Z");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The database's answer as a PassKey, or null when it is not one: a field
 * missing or of another kind, a number outside 1 to 100, a code that is
 * not a door code. The function then makes no card from it.
 */
export function passKeyFrom(data: unknown): PassKey | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const r = data as Record<string, unknown>;
  const text = (v: unknown): v is string => typeof v === "string";
  if (!text(r.id) || !UUID.test(r.id)) return null;
  if (typeof r.key_no !== "number" || !Number.isInteger(r.key_no) || r.key_no < 1 || r.key_no > 100) return null;
  if (!text(r.issued_at) || Number.isNaN(Date.parse(r.issued_at))) return null;
  if (!text(r.door_code) || !DOOR_CODE.test(r.door_code)) return null;
  if (r.full_name !== null && r.full_name !== undefined && !text(r.full_name)) return null;
  if (!text(r.username)) return null;
  if (typeof r.live !== "boolean") return null;
  if (!text(r.pass_updated_at) || Number.isNaN(Date.parse(r.pass_updated_at))) return null;
  return {
    id: r.id.toLowerCase(),
    key_no: r.key_no,
    issued_at: r.issued_at,
    door_code: r.door_code,
    full_name: text(r.full_name) ? r.full_name : null,
    username: r.username,
    live: r.live,
    pass_updated_at: r.pass_updated_at,
  };
}

/** The back of the card's line about the house. */
export const HOUSE_LINE =
  "One of the first hundred keys. It is yours alone: bring it, or this card, when you come. The card cannot be shared.";

/**
 * The card's pass.json. A generic card: the Nº in front, the member's name
 * under it, the QR (the key's door code, never the member number), and on
 * the back the date the key was handed over, the house line and the
 * contact. No expiry, no Share button, no logo text. A key no longer
 * live (lost, revoked, its holder gone) is voided.
 */
export function passJson(config: WalletConfig, key: PassKey, options: PassOptions): Record<string, unknown> {
  const number = keyNumberText(key.key_no);
  const pass: Record<string, unknown> = {
    formatVersion: 1,
    passTypeIdentifier: config.passTypeId,
    teamIdentifier: config.teamId,
    serialNumber: key.id,
    organizationName: "VINTAGE",
    description: `VINTAGE key ${number}`,
    foregroundColor: "rgb(230, 211, 166)",
    backgroundColor: "rgb(28, 25, 21)",
    labelColor: "rgb(185, 165, 122)",
    sharingProhibited: true,
    generic: {
      primaryFields: [{ key: "key", label: "KEY", value: number }],
      secondaryFields: [{ key: "member", label: "MEMBER", value: key.full_name?.trim() || key.username }],
      backFields: [
        {
          key: "since",
          label: "Keyholder since",
          value: passDate(key.issued_at),
          dateStyle: "PKDateStyleLong",
          timeStyle: "PKDateStyleNone",
        },
        { key: "house", label: "The house", value: HOUSE_LINE },
        { key: "contact", label: "Contact", value: config.contact },
      ],
    },
    barcodes: [{ format: "PKBarcodeFormatQR", message: key.door_code, messageEncoding: "iso-8859-1" }],
    webServiceURL: options.webServiceURL,
    authenticationToken: options.authenticationToken,
  };
  if (!key.live) pass.voided = true;
  return pass;
}

// ---------------------------------------------------------------------------
// bytes
// ---------------------------------------------------------------------------

/** A copy whose buffer is a plain ArrayBuffer, which crypto.subtle's types ask for (TypeScript 5.7 and later). */
function plain(bytes: Uint8Array) {
  return new Uint8Array(bytes);
}

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** Base64 of the bytes, a chunk at a time so a large file does not overflow the call stack. */
export function base64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * The card's authentication token: HMAC-SHA256 of its serial under
 * WALLET_AUTH_SECRET, in lowercase hex (64 characters). Wallet shows it to
 * the wallet function as "ApplePass <token>"; only a card the club made
 * carries it, and the function works it out again rather than storing it.
 */
export async function authenticationToken(secret: string, serial: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", plain(utf8(secret)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, plain(utf8(serial))));
}

/** SHA-1 of the bytes in lowercase hex: what Apple's manifest asks for. */
export async function sha1Hex(bytes: Uint8Array): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-1", plain(bytes)));
}

/** manifest.json's contents: every file's SHA-1, by name, in name order. */
export async function manifestFor(files: Record<string, Uint8Array>): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of Object.keys(files).sort()) out[name] = await sha1Hex(files[name]);
  return out;
}

// ---------------------------------------------------------------------------
// the zip
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** The zip's CRC-32 (IEEE 802.3) of the bytes. */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** MS-DOS time and date fields, in UTC; before 1980 is written as 1980-01-01, the first day a zip can say. */
function dosTime(at: Date): { time: number; date: number } {
  const year = at.getUTCFullYear();
  if (Number.isNaN(at.getTime()) || year < 1980) return { time: 0, date: (0 << 9) | (1 << 5) | 1 };
  const y = Math.min(year, 2107) - 1980;
  return {
    time: (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | Math.floor(at.getUTCSeconds() / 2),
    date: (y << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
  };
}

const ZIP_MAX_ENTRIES = 0xffff;
const ZIP_MAX_BYTES = 0xffffffff;
const LOCAL_HEADER = 30;
const CENTRAL_HEADER = 46;
const END_RECORD = 22;
/** Zip 2.0: what most readers expect to see, though stored entries need only 1.0. */
const ZIP_VERSION = 20;

/**
 * A zip of the entries, each stored as it is (method 0, no compression),
 * in the order given: local headers and data, the central directory, the
 * end record. No zip64: more than 65,535 entries, an entry or a zip of
 * 4 GB or more, a name that is not plain ASCII, or two entries with one
 * name are refused.
 */
export function zipStore(entries: { name: string; data: Uint8Array }[], at: Date = new Date()): Uint8Array {
  if (entries.length > ZIP_MAX_ENTRIES) throw new Error("Too many files for a zip without zip64.");
  const seen = new Set<string>();
  for (const e of entries) {
    if (!/^[\x20-\x7e]+$/.test(e.name)) throw new Error("A zip entry's name must be plain ASCII.");
    if (seen.has(e.name)) throw new Error("Two zip entries share a name.");
    seen.add(e.name);
    if (e.data.length >= ZIP_MAX_BYTES) throw new Error("A file too large for a zip without zip64.");
  }
  const { time, date } = dosTime(at);
  const named = entries.map((e) => ({ ...e, nameBytes: utf8(e.name), crc: crc32(e.data) }));
  const localSize = named.reduce((sum, e) => sum + LOCAL_HEADER + e.nameBytes.length + e.data.length, 0);
  const centralSize = named.reduce((sum, e) => sum + CENTRAL_HEADER + e.nameBytes.length, 0);
  if (localSize + centralSize + END_RECORD >= ZIP_MAX_BYTES) throw new Error("Too large for a zip without zip64.");

  const out = new Uint8Array(localSize + centralSize + END_RECORD);
  const view = new DataView(out.buffer);
  let pos = 0;
  const u16 = (v: number) => {
    view.setUint16(pos, v, true);
    pos += 2;
  };
  const u32 = (v: number) => {
    view.setUint32(pos, v >>> 0, true);
    pos += 4;
  };
  const put = (bytes: Uint8Array) => {
    out.set(bytes, pos);
    pos += bytes.length;
  };

  const offsets: number[] = [];
  for (const e of named) {
    offsets.push(pos);
    u32(0x04034b50);
    u16(ZIP_VERSION);
    u16(0); // flags
    u16(0); // stored
    u16(time);
    u16(date);
    u32(e.crc);
    u32(e.data.length);
    u32(e.data.length);
    u16(e.nameBytes.length);
    u16(0); // extra
    put(e.nameBytes);
    put(e.data);
  }
  const centralStart = pos;
  named.forEach((e, i) => {
    u32(0x02014b50);
    u16(ZIP_VERSION); // made by: MS-DOS, 2.0
    u16(ZIP_VERSION);
    u16(0);
    u16(0);
    u16(time);
    u16(date);
    u32(e.crc);
    u32(e.data.length);
    u32(e.data.length);
    u16(e.nameBytes.length);
    u16(0); // extra
    u16(0); // comment
    u16(0); // disk
    u16(0); // internal attributes
    u32(0); // external attributes
    u32(offsets[i]);
    put(e.nameBytes);
  });
  const centralLength = pos - centralStart;
  u32(0x06054b50);
  u16(0);
  u16(0);
  u16(named.length);
  u16(named.length);
  u32(centralLength);
  u32(centralStart);
  u16(0); // comment
  return out;
}

// ---------------------------------------------------------------------------
// the .pkpass
// ---------------------------------------------------------------------------

export interface PkpassInput {
  config: WalletConfig;
  key: PassKey;
  options: PassOptions;
  /** The images by file name (images.ts's passImages()). */
  images: Record<string, Uint8Array>;
  /** The detached PKCS#7 signature of exactly these bytes (sign.ts's signManifest). */
  sign: (manifest: Uint8Array) => Uint8Array | Promise<Uint8Array>;
  /** The zip entries' time; now when not given. */
  at?: Date;
}

const RESERVED = new Set(["pass.json", "manifest.json", "signature"]);

/**
 * The card, as the bytes of a .pkpass: pass.json, manifest.json (the
 * SHA-1 of pass.json and of every image), signature (over manifest.json's
 * bytes, exactly), then the images in name order.
 */
export async function buildPkpass({ config, key, options, images, sign, at }: PkpassInput): Promise<Uint8Array> {
  const names = Object.keys(images).sort();
  for (const name of names) if (RESERVED.has(name)) throw new Error("An image may not be named like the card's own files.");
  const passBytes = utf8(JSON.stringify(passJson(config, key, options)));
  const files: Record<string, Uint8Array> = { "pass.json": passBytes };
  for (const name of names) files[name] = images[name];
  const manifestBytes = utf8(JSON.stringify(await manifestFor(files)));
  const signature = await sign(manifestBytes);
  return zipStore(
    [
      { name: "pass.json", data: passBytes },
      { name: "manifest.json", data: manifestBytes },
      { name: "signature", data: signature },
      ...names.map((name) => ({ name, data: images[name] })),
    ],
    at,
  );
}
