// VINTAGE · the key's chip · checking a tap (SUN)
//
// Each gold key may carry an NTAG 424 DNA chip. Tapped, the chip gives a
// link with two values: its encrypted PICC data (the chip's UID and a
// read counter that only goes up) and a MAC over them, made with keys only
// the club and the chip know (NXP's "Secure Unique NFC" message, SUN). This
// file checks such a tap, per NXP's application note AN12196 (section 3.4)
// and RFC 4493's AES-CMAC.
//
// Nothing calls it in build 76: no build reads a chip yet. It is here,
// tested against RFC 4493's and NXP's published vectors
// (tests/key-sun.test.ts), so the next phase starts from checked code.
// Per-chip key diversification (NXP AN10922), the `key` function that
// receives a tap, and keeping each chip's last counter (member_keys.
// last_counter, 0057) are later phases.
//
// AES itself is handed in (AesBlock): one 16-byte block, ECB, no padding.
// The tests pass node:crypto's aes-128-ecb with padding off; Deno's
// node:crypto offers the same. Web crypto has no CMAC and always pads, so
// it is not used. This file imports nothing.

/** One AES-128 block (16 bytes) under a 16-byte key, ECB, no padding: encrypt or decrypt. */
export type AesBlock = (key: Uint8Array, block: Uint8Array) => Uint8Array;

const BLOCK = 16;
/** RFC 4493's Rb for a 128-bit block. */
const RB = 0x87;

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) throw new Error("Not hex.");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** Uppercase hex, as NXP writes it. */
export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

function xor(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] ^ b[i];
  return out;
}

/** The block shifted left by one bit, with Rb folded in when the top bit fell off (RFC 4493, 2.3). */
function double(block: Uint8Array): Uint8Array {
  const out = new Uint8Array(BLOCK);
  for (let i = 0; i < BLOCK; i++) out[i] = ((block[i] << 1) | (i + 1 < BLOCK ? block[i + 1] >>> 7 : 0)) & 0xff;
  if (block[0] & 0x80) out[BLOCK - 1] ^= RB;
  return out;
}

function checkKey(key: Uint8Array): void {
  if (key.length !== BLOCK) throw new Error("An AES-128 key is 16 bytes.");
}

/** RFC 4493's subkeys K1 and K2 for `key`. */
export function cmacSubkeys(encrypt: AesBlock, key: Uint8Array): { k1: Uint8Array; k2: Uint8Array } {
  checkKey(key);
  const l = encrypt(key, new Uint8Array(BLOCK));
  const k1 = double(l);
  return { k1, k2: double(k1) };
}

/** AES-CMAC of `message` under `key` (RFC 4493): the full 16 bytes. */
export function aesCmac(encrypt: AesBlock, key: Uint8Array, message: Uint8Array): Uint8Array {
  const { k1, k2 } = cmacSubkeys(encrypt, key);
  const blocks = Math.max(1, Math.ceil(message.length / BLOCK));
  const complete = message.length > 0 && message.length % BLOCK === 0;
  const lastStart = (blocks - 1) * BLOCK;
  let last: Uint8Array;
  if (complete) {
    last = xor(message.subarray(lastStart, lastStart + BLOCK), k1);
  } else {
    const padded = new Uint8Array(BLOCK);
    const tail = message.subarray(lastStart);
    padded.set(tail);
    padded[tail.length] = 0x80;
    last = xor(padded, k2);
  }
  let x: Uint8Array = new Uint8Array(BLOCK);
  for (let i = 0; i < blocks - 1; i++) x = encrypt(key, xor(x, message.subarray(i * BLOCK, (i + 1) * BLOCK)));
  return encrypt(key, xor(x, last));
}

/** NXP's MACt: the CMAC's bytes 1, 3, 5, … 15 (counting from 0), 8 bytes. */
export function truncateMac(full: Uint8Array): Uint8Array {
  const out = new Uint8Array(8);
  for (let i = 0; i < 8; i++) out[i] = full[i * 2 + 1];
  return out;
}

/** The read counter as the chip writes it: 3 bytes, least significant first. */
function counterBytes(counter: number): Uint8Array {
  if (!Number.isInteger(counter) || counter < 0 || counter > 0xffffff) throw new Error("A chip's counter is 0 to 16777215.");
  return new Uint8Array([counter & 0xff, (counter >>> 8) & 0xff, (counter >>> 16) & 0xff]);
}

/**
 * The chip's PICC data, decrypted with the SDM meta read key: one block,
 * AES-CBC with a zero IV, which on one block is ECB. Null unless the tag
 * byte says UID and counter are both mirrored and the UID is 7 bytes.
 */
export function decryptPiccData(
  decrypt: AesBlock,
  metaReadKey: Uint8Array,
  encrypted16: Uint8Array,
): { uid: Uint8Array; counter: number } | null {
  checkKey(metaReadKey);
  if (encrypted16.length !== BLOCK) return null;
  const plain = decrypt(metaReadKey, encrypted16);
  const tag = plain[0];
  if ((tag & 0xc0) !== 0xc0 || (tag & 0x0f) !== 7) return null;
  return { uid: plain.slice(1, 8), counter: plain[8] | (plain[9] << 8) | (plain[10] << 16) };
}

/** SV2 = 3C C3 00 01 00 80 ‖ UID (7) ‖ counter (3, LSB first): 16 bytes (AN12196, Table 1). */
export function sv2(uid: Uint8Array, counter: number): Uint8Array {
  if (uid.length !== 7) throw new Error("A chip's UID is 7 bytes.");
  const out = new Uint8Array(BLOCK);
  out.set([0x3c, 0xc3, 0x00, 0x01, 0x00, 0x80]);
  out.set(uid, 6);
  out.set(counterBytes(counter), 13);
  return out;
}

/** The session MAC key: CMAC of SV2 under the SDM file read key. */
export function sessionMacKey(encrypt: AesBlock, fileReadKey: Uint8Array, uid: Uint8Array, counter: number): Uint8Array {
  return aesCmac(encrypt, fileReadKey, sv2(uid, counter));
}

/** The SDM MAC the chip writes: MACt under the session key over `macInput` (empty when the MAC covers nothing else). */
export function sdmMac(
  encrypt: AesBlock,
  fileReadKey: Uint8Array,
  uid: Uint8Array,
  counter: number,
  macInput: Uint8Array = new Uint8Array(0),
): Uint8Array {
  return truncateMac(aesCmac(encrypt, sessionMacKey(encrypt, fileReadKey, uid, counter), macInput));
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export type SunResult = { ok: true; uid: string; counter: number } | { ok: false; reason: "format" | "picc" | "mac" };

/**
 * One tap, checked: the PICC data (32 hex characters) decrypts to a
 * mirrored UID and counter, and the MAC (16 hex characters) is the one the
 * chip would write for them. `format` for values that are not that hex,
 * `picc` for PICC data the meta read key does not open, `mac` for a MAC
 * that does not match (compared in constant time). Whether the counter is
 * newer than the last one seen is the caller's (counterIsNewer).
 */
export function verifySun(
  aes: { encrypt: AesBlock; decrypt: AesBlock },
  keys: { metaRead: Uint8Array; fileRead: Uint8Array },
  piccHex: string,
  macHex: string,
  macInput: Uint8Array = new Uint8Array(0),
): SunResult {
  if (!/^[0-9a-fA-F]{32}$/.test(piccHex) || !/^[0-9a-fA-F]{16}$/.test(macHex)) return { ok: false, reason: "format" };
  const picc = decryptPiccData(aes.decrypt, keys.metaRead, hexToBytes(piccHex));
  if (!picc) return { ok: false, reason: "picc" };
  const expected = sdmMac(aes.encrypt, keys.fileRead, picc.uid, picc.counter, macInput);
  if (!sameBytes(expected, hexToBytes(macHex))) return { ok: false, reason: "mac" };
  return { ok: true, uid: bytesToHex(picc.uid), counter: picc.counter };
}

/** Whether a tap's counter is past the last one kept: a replayed tap never is. No counter kept yet: any valid one is. */
export function counterIsNewer(last: number | null, seen: number): boolean {
  if (!Number.isInteger(seen) || seen < 0 || seen > 0xffffff) return false;
  return last === null || seen > last;
}
