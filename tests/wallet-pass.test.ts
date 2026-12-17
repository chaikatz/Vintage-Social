import { createHash, createHmac, generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { inflateSync, crc32 as zlibCrc32 } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import {
  adminKey,
  authenticationToken,
  base64,
  bearerToken,
  buildPkpass,
  crc32,
  DEFAULT_CONTACT,
  DOOR_CODE,
  FIRST_HUNDRED,
  fromBase64,
  HOUSE_LINE_FIRST_HUNDRED,
  HOUSE_LINE_LATER,
  houseLine,
  keyNumberText,
  manifestFor,
  NOT_READY,
  PASS_IMAGE_NAMES,
  passDate,
  passJson,
  passKeyFrom,
  rpcMissing,
  sha1Hex,
  utf8,
  APPLE_WWDR_G4_PEM,
  WALLET_ENV,
  WALLET_PEM_ENV,
  walletConfig,
  walletServiceUrl,
  zipStore,
  type PassKey,
  type WalletConfig,
} from "../supabase/functions/wallet-pass/logic";
import { PASS_IMAGES, passImages } from "../supabase/functions/wallet-pass/images";
import { adminKey as pushAdminKey } from "../supabase/functions/push/logic";

const forge = createRequire(import.meta.url)("node-forge");

/**
 * The member's Apple Wallet card (supabase/functions/wallet-pass): which
 * secrets make it ready, its pass.json, its manifest, the zip it travels
 * in, its images, and how the function answers. The signature is
 * tests/wallet-sign.test.ts's. The function is not deployed from here;
 * these test the code the owner deploys (KEYS.md).
 */

const root = path.resolve(import.meta.dirname, "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const noComments = (ts: string) => ts.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const ENV: Record<string, string> = {
  WALLET_PASS_TYPE_ID: "pass.test.key",
  WALLET_TEAM_ID: "TEAMID0000",
  WALLET_SIGNER_P12_BASE64: "p12-base64-stand-in",
  WALLET_SIGNER_P12_PASSWORD: "p12-password-stand-in",
  WALLET_AUTH_SECRET: "auth-secret-stand-in",
};

const CONFIG: WalletConfig = {
  passTypeId: "pass.test.key",
  teamId: "TEAMID0000",
  signerP12Base64: "p12-base64-stand-in",
  signerP12Password: "p12-password-stand-in",
  signerCertPem: "",
  signerKeyPem: "",
  signerKeyPassword: "",
  wwdrCertPem: APPLE_WWDR_G4_PEM,
  authSecret: "auth-secret-stand-in",
  contact: "vintagesocial.app",
};

/** The other way: three PEM secrets and no .p12. */
const PEM_ENV: Record<string, string> = {
  WALLET_PASS_TYPE_ID: "pass.test.key",
  WALLET_TEAM_ID: "TEAMID0000",
  WALLET_SIGNER_CERT_PEM: "cert-pem-stand-in",
  WALLET_SIGNER_KEY_PEM: "key-pem-stand-in",
  WALLET_SIGNER_KEY_PASSWORD: "password-stand-in",
  WALLET_AUTH_SECRET: "auth-secret-stand-in",
};

const CODE = "VK1" + "0123456789ABCDEF".repeat(4);

const KEY: PassKey = {
  id: "6f1c1a52-2f4a-4c55-9a39-0b9f2b1f0c11",
  key_no: 14,
  issued_at: "2026-12-20T18:30:00.123456+00:00",
  door_code: CODE,
  full_name: "  Ana Duarte ",
  username: "ana",
  live: true,
  pass_updated_at: "2026-12-20T18:30:00.123456+00:00",
};

const OPTIONS = { webServiceURL: "https://proj.supabase.co/functions/v1/wallet", authenticationToken: "a".repeat(64) };

describe("walletConfig: the five secrets", () => {
  it("lists the five names the owner sets, in order", () => {
    expect([...WALLET_ENV]).toEqual([
      "WALLET_PASS_TYPE_ID",
      "WALLET_TEAM_ID",
      "WALLET_SIGNER_P12_BASE64",
      "WALLET_SIGNER_P12_PASSWORD",
      "WALLET_AUTH_SECRET",
    ]);
    expect([...WALLET_PEM_ENV]).toEqual(["WALLET_SIGNER_CERT_PEM", "WALLET_SIGNER_KEY_PEM", "WALLET_SIGNER_KEY_PASSWORD"]);
    expect(NOT_READY).toEqual({ error: "wallet_not_ready" });
  });

  it("is not ready with any one missing or blank, and names only that one, never a value", () => {
    for (const name of WALLET_ENV) {
      for (const gone of [undefined, "", "   ", "\n"]) {
        const result = walletConfig((n) => (n === name ? gone : ENV[n]));
        expect(result, `${name}=${JSON.stringify(gone)}`).toEqual({ ready: false, missing: [name] });
        expect(JSON.stringify(result)).not.toMatch(/stand-in/);
      }
    }
    expect(walletConfig(() => undefined)).toEqual({ ready: false, missing: [...WALLET_ENV] });
  });

  it("is ready with all five, the ids trimmed, Apple's WWDR G4 built in, the rest as set", () => {
    const result = walletConfig((n) => (n === "WALLET_TEAM_ID" ? " TEAMID0000\n" : ENV[n]));
    expect(result).toEqual({ ready: true, config: CONFIG });
  });

  it("takes whitespace out of the .p12's base64, as a copy may wrap it", () => {
    const r = walletConfig((n) => (n === "WALLET_SIGNER_P12_BASE64" ? " p12-base64\n-stand-in \n" : ENV[n]));
    expect(r.ready && r.config.signerP12Base64).toBe("p12-base64-stand-in");
  });

  it("uses a WWDR PEM when one is set", () => {
    const r = walletConfig((n) => (n === "WALLET_WWDR_CERT_PEM" ? "wwdr-pem-stand-in" : ENV[n]));
    expect(r.ready && r.config.wwdrCertPem).toBe("wwdr-pem-stand-in");
  });

  it("takes the three PEM secrets instead, only when no .p12 secret is set", () => {
    const r = walletConfig((n) => PEM_ENV[n]);
    expect(r).toEqual({
      ready: true,
      config: { ...CONFIG, signerP12Base64: "", signerP12Password: "", signerCertPem: "cert-pem-stand-in", signerKeyPem: "key-pem-stand-in", signerKeyPassword: "password-stand-in" },
    });
    for (const name of WALLET_PEM_ENV) {
      expect(walletConfig((n) => (n === name ? "" : PEM_ENV[n]))).toEqual({ ready: false, missing: [name] });
    }
    // Half a .p12 with all the PEMs: the .p12 is what was meant, so its other half is named.
    expect(walletConfig((n) => (n === "WALLET_SIGNER_P12_PASSWORD" ? "pw" : PEM_ENV[n]))).toEqual({ ready: false, missing: ["WALLET_SIGNER_P12_BASE64"] });
  });

  it("carries Apple's WWDR G4, the authority Pass Type ID certificates are issued under", () => {
    const cert = forge.pki.certificateFromPem(APPLE_WWDR_G4_PEM);
    expect(cert.subject.getField("CN").value).toBe("Apple Worldwide Developer Relations Certification Authority");
    expect(cert.subject.getField("OU").value).toBe("G4");
    expect(cert.issuer.getField("CN").value).toBe("Apple Root CA");
    expect(cert.validity.notAfter.toISOString()).toBe("2030-12-10T00:00:00.000Z");
    const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
    const sha = forge.md.sha256.create().update(der).digest().toHex().toUpperCase().match(/../g)!.join(":");
    expect(sha).toBe("EA:47:57:88:55:38:DD:8C:B5:9F:F4:55:6F:67:60:87:D8:3C:85:E7:09:02:C1:22:E4:2C:08:08:B5:BC:E1:4C");
  });

  it("the contact line: vintagesocial.app unless WALLET_CONTACT says otherwise", () => {
    expect(DEFAULT_CONTACT).toBe("vintagesocial.app");
    const contact = (value: string | undefined) => {
      const r = walletConfig((n) => (n === "WALLET_CONTACT" ? value : ENV[n]));
      return r.ready ? r.config.contact : null;
    };
    expect(contact(undefined)).toBe("vintagesocial.app");
    expect(contact("  ")).toBe("vintagesocial.app");
    expect(contact(" hello@vintagesocial.app ")).toBe("hello@vintagesocial.app");
  });
});

describe("the database key, the session token and the address", () => {
  it("adminKey is push's own, the same answer for every case", () => {
    const cases: [string | undefined, string | undefined][] = [
      [JSON.stringify({ default: "sb_secret_one", other: "sb_secret_two" }), "legacy"],
      [JSON.stringify({ automations: "sb_secret_two" }), "legacy"],
      [undefined, "legacy"],
      ["not json", "legacy"],
      ['{"default": "  "}', ""],
      [undefined, undefined],
      ["{}", "   "],
    ];
    for (const [a, b] of cases) expect(adminKey(a, b)).toEqual(pushAdminKey(a, b));
    const body = (src: string) => src.slice(src.indexOf("export function adminKey("), src.indexOf("\n}\n", src.indexOf("export function adminKey(")));
    expect(body(read("supabase/functions/wallet-pass/logic.ts"))).toBe(body(read("supabase/functions/push/logic.ts")));
  });

  it("rpcMissing: PostgREST's and PostgreSQL's words for a function that is not there", () => {
    expect(rpcMissing({ code: "PGRST202" })).toBe(true);
    expect(rpcMissing({ code: "42883" })).toBe(true);
    expect(rpcMissing({ code: "42501" })).toBe(false);
    expect(rpcMissing(null)).toBe(false);
  });

  it("bearerToken: case-insensitive Bearer, trimmed, never empty", () => {
    expect(bearerToken("Bearer abc.def")).toBe("abc.def");
    expect(bearerToken("bearer   abc ")).toBe("abc");
    expect(bearerToken("BEARER abc")).toBe("abc");
    for (const none of [null, undefined, "", "Bearer", "Bearer   ", "Basic abc", "abc", "Bearer a b"]) {
      expect(bearerToken(none), String(none)).toBeNull();
    }
  });

  it("walletServiceUrl: the wallet function under the project's address", () => {
    expect(walletServiceUrl("https://proj.supabase.co")).toBe("https://proj.supabase.co/functions/v1/wallet");
    expect(walletServiceUrl("https://proj.supabase.co//")).toBe("https://proj.supabase.co/functions/v1/wallet");
    expect(walletServiceUrl("")).toBeNull();
    expect(walletServiceUrl(undefined)).toBeNull();
    expect(walletServiceUrl("proj.supabase.co")).toBeNull();
  });
});

describe("pass.json", () => {
  it("is exactly the card the spec draws", () => {
    expect(passJson(CONFIG, KEY, OPTIONS)).toStrictEqual({
      formatVersion: 1,
      passTypeIdentifier: "pass.test.key",
      teamIdentifier: "TEAMID0000",
      serialNumber: KEY.id,
      organizationName: "VINTAGE",
      description: "VINTAGE key Nº 014",
      foregroundColor: "rgb(230, 211, 166)",
      backgroundColor: "rgb(28, 25, 21)",
      labelColor: "rgb(185, 165, 122)",
      sharingProhibited: true,
      generic: {
        primaryFields: [{ key: "key", label: "KEY", value: "Nº 014" }],
        secondaryFields: [{ key: "member", label: "MEMBER", value: "Ana Duarte" }],
        backFields: [
          {
            key: "since",
            label: "Keyholder since",
            value: "2026-12-20T18:30:00Z",
            dateStyle: "PKDateStyleLong",
            timeStyle: "PKDateStyleNone",
          },
          {
            key: "house",
            label: "The house",
            value: "One of the first hundred keys. It is yours alone: show this card when you come.",
          },
          { key: "contact", label: "Contact", value: "vintagesocial.app" },
        ],
      },
      barcodes: [{ format: "PKBarcodeFormatQR", message: CODE, messageEncoding: "iso-8859-1" }],
      webServiceURL: "https://proj.supabase.co/functions/v1/wallet",
      authenticationToken: "a".repeat(64),
    });
    expect(HOUSE_LINE_FIRST_HUNDRED).toBe("One of the first hundred keys. It is yours alone: show this card when you come.");
  });

  it("is build 77's card for a key past the first hundred too, but for the house line", () => {
    const card = passJson(CONFIG, { ...KEY, key_no: 101 }, OPTIONS);
    const first = passJson(CONFIG, KEY, OPTIONS);
    const house = (c: Record<string, unknown>) =>
      (c.generic as { backFields: { key: string; value: string }[] }).backFields.find((f) => f.key === "house")?.value;
    expect(house(card)).toBe("Your key to VINTAGE. It is yours alone: show this card when you come.");
    expect(card.description).toBe("VINTAGE key Nº 101");
    expect((card.generic as { primaryFields: unknown[] }).primaryFields).toEqual([{ key: "key", label: "KEY", value: "Nº 101" }]);
    // Everything else is the first hundred's card, field for field.
    const strip = (c: Record<string, unknown>) => {
      const generic = c.generic as { primaryFields: unknown; backFields: { key: string }[] };
      return { ...c, description: null, generic: { ...generic, primaryFields: null, backFields: generic.backFields.filter((f) => f.key !== "house") } };
    };
    expect(strip(card)).toStrictEqual(strip(first));
    expect(Object.keys(card)).toEqual(Object.keys(first));
  });

  it("houseLine: the first hundred's line for Nº 1 to 100, the later line past it", () => {
    expect(FIRST_HUNDRED).toBe(100);
    for (const n of [1, 14, 99, 100]) expect(houseLine(n), String(n)).toBe(HOUSE_LINE_FIRST_HUNDRED);
    for (const n of [101, 250, 1000, 2147483647]) expect(houseLine(n), String(n)).toBe(HOUSE_LINE_LATER);
    expect(HOUSE_LINE_LATER).toBe("Your key to VINTAGE. It is yours alone: show this card when you come.");
    // Not one of the first hundred is never said of a later key; quiet words, the club's name in capitals.
    expect(HOUSE_LINE_LATER).not.toMatch(/hundred/i);
    for (const line of [HOUSE_LINE_FIRST_HUNDRED, HOUSE_LINE_LATER]) {
      // Keys are digital only: nothing to bring, and no door.
      expect(line).not.toMatch(/door|bring|denied|!/i);
      expect(line).toContain("It is yours alone: show this card when you come.");
    }
  });

  it("is voided only when the key is no longer live", () => {
    expect(passJson(CONFIG, KEY, OPTIONS)).not.toHaveProperty("voided");
    expect(passJson(CONFIG, { ...KEY, live: false }, OPTIONS).voided).toBe(true);
  });

  it("the QR is the door code, never the member number or the Nº", () => {
    const qr = (passJson(CONFIG, KEY, OPTIONS).barcodes as { message: string }[])[0].message;
    expect(qr).toBe(KEY.door_code);
    expect(qr).toMatch(DOOR_CODE);
    expect(DOOR_CODE.source).toBe("^VK1[0-9A-F]{64}$");
  });

  it("names the member by full name, else by username", () => {
    const member = (k: Partial<PassKey>) =>
      ((passJson(CONFIG, { ...KEY, ...k }, OPTIONS).generic as { secondaryFields: { value: string }[] }).secondaryFields[0].value);
    expect(member({})).toBe("Ana Duarte");
    expect(member({ full_name: null })).toBe("ana");
    expect(member({ full_name: "" })).toBe("ana");
    expect(member({ full_name: "   " })).toBe("ana");
  });

  it("never carries a logo text, an expiry, a relevant date, an NFC payload, places or a strip", () => {
    const text = JSON.stringify(passJson(CONFIG, { ...KEY, live: false }, OPTIONS));
    for (const k of ["logoText", "expirationDate", "relevantDate", "altText", "nfc", "locations", "strip", "member_no"]) {
      expect(text).not.toContain(`"${k}"`);
    }
  });

  it("passDate drops the fraction and writes UTC", () => {
    expect(passDate("2026-12-20T18:30:00.123456+00:00")).toBe("2026-12-20T18:30:00Z");
    expect(passDate("2026-12-20T19:30:00+01:00")).toBe("2026-12-20T18:30:00Z");
    expect(passDate("2026-12-20T18:30:00Z")).toBe("2026-12-20T18:30:00Z");
    expect(() => passDate("not a date")).toThrow();
  });

  it("keyNumberText: Nº and three digits, written whole past 999", () => {
    expect(keyNumberText(1)).toBe("Nº 001");
    expect(keyNumberText(14)).toBe("Nº 014");
    expect(keyNumberText(100)).toBe("Nº 100");
    expect(keyNumberText(101)).toBe("Nº 101");
    expect(keyNumberText(1234)).toBe("Nº 1234");
    expect(keyNumberText(14).charCodeAt(1)).toBe(0x00ba);
  });
});

describe("passKeyFrom: what the database said, read with care", () => {
  const row = {
    id: KEY.id.toUpperCase(),
    key_no: 14,
    issued_at: KEY.issued_at,
    door_code: CODE,
    full_name: "Ana Duarte",
    username: "ana",
    live: true,
    pass_updated_at: KEY.pass_updated_at,
  };

  it("takes wallet_key_for_member's and wallet_key_by_serial's PassKey", () => {
    expect(passKeyFrom(row)).toEqual({ ...row, id: KEY.id });
    // Since 0058 a key's Nº is its member's number: any whole number from 1, as PostgreSQL's integer holds.
    for (const key_no of [1, 100, 101, 1234, 2147483647]) expect(passKeyFrom({ ...row, key_no }), String(key_no)).toMatchObject({ key_no });
    expect(passKeyFrom({ ...row, full_name: null, username: "", live: false })).toMatchObject({ full_name: null, username: "", live: false });
    expect(passKeyFrom({ ...row, full_name: undefined })).toMatchObject({ full_name: null });
  });

  it("refuses anything else", () => {
    for (const bad of [
      null,
      undefined,
      "x",
      [row],
      { ...row, id: "14" },
      { ...row, key_no: 0 },
      { ...row, key_no: -14 },
      { ...row, key_no: 2147483648 },
      { ...row, key_no: Number.NaN },
      { ...row, key_no: Number.POSITIVE_INFINITY },
      { ...row, key_no: 1.5 },
      { ...row, key_no: "14" },
      { ...row, issued_at: null },
      { ...row, issued_at: "soon" },
      { ...row, door_code: CODE.toLowerCase() },
      { ...row, door_code: "14" },
      { ...row, full_name: 3 },
      { ...row, username: null },
      { ...row, live: "true" },
      { ...row, pass_updated_at: null },
    ]) {
      expect(passKeyFrom(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe("hashes, tokens and base64", () => {
  it("manifestFor: each file's SHA-1, as Node makes it, in name order", async () => {
    const files = { "pass.json": utf8('{"a":1}'), "icon.png": new Uint8Array([0, 1, 2, 255]), "empty.png": new Uint8Array(0) };
    const manifest = await manifestFor(files);
    expect(Object.keys(manifest)).toEqual(["empty.png", "icon.png", "pass.json"]);
    for (const [name, bytes] of Object.entries(files)) {
      expect(manifest[name], name).toBe(createHash("sha1").update(bytes).digest("hex"));
    }
    expect(await sha1Hex(utf8("abc"))).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
  });

  it("authenticationToken: Node's HMAC-SHA256 of the serial, 64 lowercase hex characters", async () => {
    const token = await authenticationToken("the secret", KEY.id);
    expect(token).toBe(createHmac("sha256", "the secret").update(KEY.id).digest("hex"));
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(await authenticationToken("another", KEY.id)).not.toBe(token);
  });

  it("base64 there and back, also for more than one chunk", () => {
    const big = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 7) & 0xff);
    expect(base64(big)).toBe(Buffer.from(big).toString("base64"));
    expect(Array.from(fromBase64(base64(big)))).toEqual(Array.from(big));
    expect(base64(new Uint8Array(0))).toBe("");
  });
});

// ---------------------------------------------------------------------------
// a reader for the zip, written here so the writer is not checked against itself
// ---------------------------------------------------------------------------

interface ReadEntry {
  name: string;
  method: number;
  crc: number;
  size: number;
  offset: number;
  data: Buffer;
  time: number;
  date: number;
}

function readZip(bytes: Uint8Array): { entries: ReadEntry[]; count: number } {
  const b = Buffer.from(bytes);
  const end = b.length - 22;
  expect(b.readUInt32LE(end)).toBe(0x06054b50);
  expect(b.readUInt16LE(end + 20)).toBe(0); // no comment
  const count = b.readUInt16LE(end + 10);
  expect(b.readUInt16LE(end + 8)).toBe(count);
  const centralSize = b.readUInt32LE(end + 12);
  const centralOffset = b.readUInt32LE(end + 16);
  expect(centralOffset + centralSize).toBe(end);
  const entries: ReadEntry[] = [];
  let at = centralOffset;
  for (let i = 0; i < count; i++) {
    expect(b.readUInt32LE(at)).toBe(0x02014b50);
    const method = b.readUInt16LE(at + 10);
    const time = b.readUInt16LE(at + 12);
    const date = b.readUInt16LE(at + 14);
    const crc = b.readUInt32LE(at + 16);
    const compressed = b.readUInt32LE(at + 20);
    const size = b.readUInt32LE(at + 24);
    const nameLength = b.readUInt16LE(at + 28);
    const extra = b.readUInt16LE(at + 30);
    const comment = b.readUInt16LE(at + 32);
    const offset = b.readUInt32LE(at + 42);
    const name = b.toString("latin1", at + 46, at + 46 + nameLength);
    expect(compressed).toBe(size);
    // The local header says the same.
    expect(b.readUInt32LE(offset)).toBe(0x04034b50);
    expect(b.readUInt16LE(offset + 8)).toBe(method);
    expect(b.readUInt32LE(offset + 14)).toBe(crc);
    expect(b.readUInt32LE(offset + 18)).toBe(size);
    expect(b.readUInt32LE(offset + 22)).toBe(size);
    const localName = b.readUInt16LE(offset + 26);
    const localExtra = b.readUInt16LE(offset + 28);
    expect(b.toString("latin1", offset + 30, offset + 30 + localName)).toBe(name);
    const start = offset + 30 + localName + localExtra;
    entries.push({ name, method, crc, size, offset, data: b.subarray(start, start + size), time, date });
    at += 46 + nameLength + extra + comment;
  }
  expect(at).toBe(end);
  return { entries, count };
}

describe("zipStore", () => {
  const files = [
    { name: "pass.json", data: utf8('{"formatVersion":1}') },
    { name: "empty", data: new Uint8Array(0) },
    { name: "bytes.png", data: Uint8Array.from({ length: 5000 }, (_, i) => (i * 31) & 0xff) },
  ];
  const at = new Date("2026-12-20T18:30:06Z");

  it("crc32 is zlib's", () => {
    for (const f of files) expect(crc32(f.data), f.name).toBe(zlibCrc32(Buffer.from(f.data)));
    expect(crc32(utf8("123456789"))).toBe(0xcbf43926);
  });

  it("writes every entry stored, in order, with right names, sizes, offsets, CRCs and time", () => {
    const zip = zipStore(files, at);
    const { entries, count } = readZip(zip);
    expect(count).toBe(3);
    expect(entries.map((e) => e.name)).toEqual(["pass.json", "empty", "bytes.png"]);
    let expectedOffset = 0;
    entries.forEach((e, i) => {
      expect(e.method).toBe(0);
      expect(e.offset).toBe(expectedOffset);
      expect(e.size).toBe(files[i].data.length);
      expect(e.crc).toBe(zlibCrc32(Buffer.from(files[i].data)));
      expect(Buffer.compare(e.data, Buffer.from(files[i].data))).toBe(0);
      // 18:30:06 UTC on 2026-12-20, in DOS fields.
      expect(e.time).toBe((18 << 11) | (30 << 5) | 3);
      expect(e.date).toBe(((2026 - 1980) << 9) | (12 << 5) | 20);
      expectedOffset += 30 + e.name.length + e.size;
    });
  });

  it("writes an empty zip as just the end record", () => {
    const zip = zipStore([], at);
    expect(zip.length).toBe(22);
    expect(readZip(zip).count).toBe(0);
  });

  it("refuses names that are not ASCII, repeated names, and more entries than a zip without zip64 holds", () => {
    expect(() => zipStore([{ name: "naïve.png", data: new Uint8Array(1) }], at)).toThrow();
    expect(() => zipStore([{ name: "", data: new Uint8Array(1) }], at)).toThrow();
    expect(() => zipStore([{ name: "a", data: new Uint8Array(1) }, { name: "a", data: new Uint8Array(1) }], at)).toThrow();
    const many = Array.from({ length: 65_536 }, (_, i) => ({ name: `f${i}`, data: new Uint8Array(0) }));
    expect(() => zipStore(many, at)).toThrow(/zip64/);
  });

  it("writes a date before 1980 as the first day a zip can say", () => {
    const { entries } = readZip(zipStore([files[0]], new Date("1970-01-01T00:00:00Z")));
    expect(entries[0].date).toBe((0 << 9) | (1 << 5) | 1);
    expect(entries[0].time).toBe(0);
  });

  it.skipIf(!existsSync("/usr/bin/unzip"))("passes unzip -t", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "wallet-zip-"));
    try {
      const file = path.join(dir, "test.zip");
      writeFileSync(file, zipStore(files, at));
      const out = execFileSync("/usr/bin/unzip", ["-t", file], { encoding: "utf8" });
      expect(out).toContain("No errors detected");
      for (const f of files) expect(out).toContain(f.name);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("buildPkpass", () => {
  const images = passImages();
  const signature = new Uint8Array([0x30, 0x82, 1, 2, 3]);
  let signed: Uint8Array | null = null;
  const build = () =>
    buildPkpass({
      config: CONFIG,
      key: KEY,
      options: OPTIONS,
      images,
      sign: (manifest) => {
        signed = manifest;
        return signature;
      },
      at: new Date("2026-12-20T18:30:00Z"),
    });

  it("holds pass.json, manifest.json, signature, then the nine images in name order", async () => {
    const { entries } = readZip(await build());
    expect(entries.map((e) => e.name)).toEqual(["pass.json", "manifest.json", "signature", ...[...PASS_IMAGE_NAMES].sort()]);
    expect(JSON.parse(entries[0].data.toString("utf8"))).toEqual(passJson(CONFIG, KEY, OPTIONS));
    for (const name of PASS_IMAGE_NAMES) {
      expect(Buffer.compare(entries.find((e) => e.name === name)!.data, Buffer.from(images[name])), name).toBe(0);
    }
  });

  it("its manifest covers every file but the manifest and the signature, with SHA-1", async () => {
    const { entries } = readZip(await build());
    const manifest = JSON.parse(entries[1].data.toString("utf8")) as Record<string, string>;
    expect(Object.keys(manifest).sort()).toEqual(["pass.json", ...PASS_IMAGE_NAMES].sort());
    for (const e of entries.filter((x) => x.name !== "manifest.json" && x.name !== "signature")) {
      expect(manifest[e.name], e.name).toBe(createHash("sha1").update(e.data).digest("hex"));
    }
  });

  it("its signature is sign()'s answer for exactly manifest.json's bytes", async () => {
    const { entries } = readZip(await build());
    expect(signed).not.toBeNull();
    expect(Buffer.compare(Buffer.from(signed!), entries[1].data)).toBe(0);
    expect(Array.from(entries[2].data)).toEqual(Array.from(signature));
  });

  it("refuses an image named like one of the card's own files", async () => {
    await expect(
      buildPkpass({ config: CONFIG, key: KEY, options: OPTIONS, images: { "pass.json": new Uint8Array(1) }, sign: () => signature }),
    ).rejects.toThrow();
  });
});

/**
 * A PNG's alpha, one byte a pixel, row by row: enough to see where a
 * picture is drawn. Only what the card's thumbnails are: 8-bit RGBA, not
 * interlaced (anything else fails the test).
 */
function alphaOf(png: Buffer): { width: number; height: number; alpha: Uint8Array } {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  expect([png[24], png[25], png[28]]).toEqual([8, 6, 0]);
  const idat: Buffer[] = [];
  for (let i = 8; i + 8 <= png.length; ) {
    const length = png.readUInt32BE(i);
    if (png.toString("latin1", i + 4, i + 8) === "IDAT") idat.push(png.subarray(i + 8, i + 8 + length));
    i += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const rgba = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= 4 ? rgba[y * stride + x - 4] : 0;
      const b = y > 0 ? rgba[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? rgba[(y - 1) * stride + x - 4] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const predicted = [0, a, b, (a + b) >> 1, paeth][filter];
      if (predicted === undefined) throw new Error(`PNG filter ${filter}`);
      rgba[y * stride + x] = (v + predicted) & 0xff;
    }
  }
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
  return { width, height, alpha };
}

describe("the images", () => {
  const assets = path.join(root, "supabase/functions/wallet-pass/assets");
  const SIZES: Record<string, [number | null, number]> = {
    "icon.png": [29, 29],
    "icon@2x.png": [58, 58],
    "icon@3x.png": [87, 87],
    "logo.png": [null, 30],
    "logo@2x.png": [null, 60],
    "logo@3x.png": [null, 90],
    // The whole key lying flat, at 3:2: Wallet shows a thumbnail between 2:3 and 3:2 uncropped in its 90 × 90 points.
    "thumbnail.png": [90, 60],
    "thumbnail@2x.png": [180, 120],
    "thumbnail@3x.png": [270, 180],
  };

  it("are the nine, in PASS_IMAGE_NAMES's order, and nothing else is in assets/ but the README", () => {
    expect(Object.keys(PASS_IMAGES)).toEqual([...PASS_IMAGE_NAMES]);
    expect(Object.keys(SIZES)).toEqual([...PASS_IMAGE_NAMES]);
    expect(readdirSync(assets).sort()).toEqual(["README.md", ...PASS_IMAGE_NAMES].sort());
  });

  it("images.ts is the committed PNGs, byte for byte", () => {
    const decoded = passImages();
    for (const name of PASS_IMAGE_NAMES) {
      expect(Buffer.compare(Buffer.from(decoded[name]), readFileSync(path.join(assets, name))), name).toBe(0);
    }
    expect(read("supabase/functions/wallet-pass/images.ts").split("\n")[0]).toBe(
      "// Generated by scripts/wallet-pass-images.mjs from ./assets. Do not edit.",
    );
    expect(execFileSync(process.execPath, [path.join(root, "scripts/wallet-pass-images.mjs"), "--check"], { encoding: "utf8" })).toContain(
      "images.ts matches",
    );
  });

  it("each is a PNG of the size Wallet expects", () => {
    for (const name of PASS_IMAGE_NAMES) {
      const png = readFileSync(path.join(assets, name));
      expect(png.subarray(0, 8).toString("hex"), name).toBe("89504e470d0a1a0a");
      expect(png.toString("latin1", 12, 16), name).toBe("IHDR");
      const width = png.readUInt32BE(16);
      const height = png.readUInt32BE(20);
      const [w, h] = SIZES[name];
      expect(height, name).toBe(h);
      if (w !== null) expect(width, name).toBe(w);
    }
    // The logo keeps the V's proportions at each scale, and stays well inside Wallet's 160 × 50 points.
    const width = (n: string) => readFileSync(path.join(assets, n)).readUInt32BE(16);
    expect(width("logo.png")).toBeLessThan(160);
    expect(Math.abs(width("logo@2x.png") - 2 * width("logo.png"))).toBeLessThanOrEqual(1);
    expect(Math.abs(width("logo@3x.png") - 3 * width("logo.png"))).toBeLessThanOrEqual(1);
  });

  it("the logo and thumbnail are transparent where they are not drawn; the icon is opaque", () => {
    // PNG colour type: 6 is RGBA, 2 is RGB.
    for (const name of PASS_IMAGE_NAMES) {
      const type = readFileSync(path.join(assets, name))[25];
      expect(type, name).toBe(name.startsWith("icon") ? 2 : 6);
    }
  });

  it("the thumbnail is the whole key lying flat: bow on the left, shaft, bit on the right, nothing cut off", () => {
    for (const name of ["thumbnail.png", "thumbnail@2x.png", "thumbnail@3x.png"]) {
      const { width, height, alpha } = alphaOf(readFileSync(path.join(assets, name)));
      const at = (x: number, y: number) => alpha[y * width + x];
      // Transparent all round its edges: the key ends inside the picture, so Wallet shows all of it.
      for (let x = 0; x < width; x++) expect(at(x, 0) + at(x, height - 1), `${name} top/bottom ${x}`).toBe(0);
      for (let y = 0; y < height; y++) expect(at(0, y) + at(width - 1, y), `${name} sides ${y}`).toBe(0);
      // Drawn across nearly its whole width, and less than two thirds of its height: lying flat.
      const cols = Array.from({ length: width }, (_, x) => Array.from({ length: height }, (_, y) => at(x, y)));
      const drawnX = cols.map((c, x) => (c.some((a) => a > 0) ? x : -1)).filter((x) => x >= 0);
      const drawnY = Array.from({ length: height }, (_, y) => y).filter((y) => cols.some((c) => c[y] > 0));
      expect(drawnX[drawnX.length - 1] - drawnX[0] + 1, name).toBeGreaterThanOrEqual(0.9 * width);
      expect(drawnY[drawnY.length - 1] - drawnY[0] + 1, name).toBeLessThan((2 / 3) * height);
      // The round bow (the tallest part) on the left, the thin shaft in the middle, the bit on the right.
      const tallest = (from: number, to: number) => Math.max(...cols.slice(from, to).map((c) => c.filter((a) => a > 127).length));
      const third = Math.floor(width / 3);
      const [left, middle, right] = [tallest(0, third), tallest(third, 2 * third), tallest(2 * third, width)];
      expect(left, name).toBeGreaterThan(2 * right);
      expect(right, name).toBeGreaterThan(middle);
      expect(middle, name).toBeLessThan(0.25 * left);
    }
  });

  it("the README gives the commands and sources, and how the owner replaces one", () => {
    const readme = read("supabase/functions/wallet-pass/assets/README.md");
    expect(readme).toContain("assets/icon.png");
    expect(readme).toContain("#E6D3A6");
    // The thumbnail: the whole key at 3:2, why, how it is made, and how a card already in Wallet gets it.
    expect(readme).toContain("90×60, 180×120, 270×180");
    expect(readme).toContain("### Why the thumbnail is 3:2");
    expect(readme).toMatch(/between 2:3 and 3:2 without cropping/);
    expect(readme).toContain("-extent $box");
    expect(readme).toContain("Remove Pass");
    expect(readme).not.toMatch(/medallion|ellipse/);
    expect(readme).toContain("node scripts/wallet-pass-images.mjs");
    expect(readme).toMatch(/same name and\s+the\s+same size/);
    expect(readme).not.toMatch(/assets\/demo\//);
  });
});

describe("the wallet-pass function", () => {
  const source = read("supabase/functions/wallet-pass/index.ts");
  const code = noComments(source);
  const serve = code.slice(code.indexOf("Deno.serve("));

  it("checks the method, then the secrets, before it reads the caller's session", () => {
    const method = serve.indexOf('if (req.method !== "POST") return json(405, { error: "post_only" });');
    const env = serve.indexOf("walletConfig((name) => Deno.env.get(name))");
    const getUser = serve.indexOf("admin.auth.getUser(");
    expect(method).toBeGreaterThan(0);
    expect(env).toBeGreaterThan(method);
    expect(serve.indexOf("return json(503, NOT_READY);")).toBeGreaterThan(env);
    expect(serve.indexOf("return json(503, NOT_READY);")).toBeLessThan(getUser);
    expect(getUser).toBeGreaterThan(env);
    expect(serve.indexOf('rpc("wallet_key_for_member"')).toBeGreaterThan(getUser);
  });

  it("asks the database for the caller's own key only, through 0057's service-role function", () => {
    expect(code).toContain('admin.rpc("wallet_key_for_member", { p_profile: userId })');
    expect(code).not.toMatch(/\.from\(/);
    expect(code.match(/\.rpc\(/g)).toHaveLength(1);
  });

  it("answers as the contract says", () => {
    expect(code).toContain('return json(405, { error: "post_only" });');
    expect(code).toContain('const NOT_SIGNED_IN = { error: "not_signed_in" } as const;');
    expect(code).toContain('const NO_KEY = { error: "no_key" } as const;');
    expect(code).toContain('const FAILED = { error: "failed" } as const;');
    expect(code).toContain("return json(401, NOT_SIGNED_IN);");
    expect(code).toContain("return json(403, NO_KEY);");
    expect(code).toContain("return json(200, { pass: base64(pkpass), serial: key.id });");
    expect(code).toMatch(/if \(rpcMissing\(error\)\) \{[^}]*return json\(503, NOT_READY\);/);
    expect(code).toMatch(/if \(err instanceof SignerError\) \{[^}]*return json\(503, NOT_READY\);/);
    expect(code).toContain('headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }');
  });

  it("imports node-forge 1.4.0 and the three local files, with Deno's endings", () => {
    expect(code).toContain('import forge from "npm:node-forge@1.4.0";');
    expect(code).toContain('import { createClient } from "npm:@supabase/supabase-js@2";');
    expect(code).toMatch(/from "\.\/logic\.ts";/);
    expect(code).toMatch(/from "\.\/sign\.ts";/);
    expect(code).toMatch(/from "\.\/images\.ts";/);
  });

  it("logs no certificate, key, token, door code or name", () => {
    const logs = [...code.matchAll(/console\.(log|warn|error)\(([^;]*)\);/g)].map((m) => m[2]);
    expect(logs.length).toBeGreaterThanOrEqual(6);
    for (const l of logs) {
      expect(l).not.toMatch(/config\.|pem|door_code|token|jwt|full_name|username|err\b|error\b|userId|key\.id/i);
    }
    expect(code).not.toMatch(/console\.(log|warn|error)\((err|error)\)/);
  });

  it("writes the web service's address from the project's own", () => {
    expect(code).toContain('walletServiceUrl(Deno.env.get("SUPABASE_URL"))');
    expect(code).toContain("webServiceURL: serviceUrl");
  });
});

describe("the function files", () => {
  it("logic.ts, sign.ts and images.ts import nothing and read no environment", () => {
    for (const f of ["logic.ts", "sign.ts", "images.ts"]) {
      const src = read(`supabase/functions/wallet-pass/${f}`);
      expect(src, f).not.toMatch(/^\s*import\s/m);
      expect(src, f).not.toMatch(/Deno\./);
    }
  });

  it("no certificate, key or project key is in the repository's new files", () => {
    for (const f of [
      "supabase/functions/wallet-pass/index.ts",
      "supabase/functions/wallet-pass/logic.ts",
      "supabase/functions/wallet-pass/sign.ts",
      "supabase/functions/wallet/index.ts",
      "supabase/functions/wallet/logic.ts",
      "supabase/functions/_shared/sun.ts",
      "KEYS.md",
      "supabase/config.toml",
    ]) {
      const text = read(f);
      // A PEM's armour, spelled at run time so this file does not carry it either.
      expect(text, f).not.toContain("-".repeat(5) + "BEGIN");
      expect(text, f).not.toMatch(/sb_secret_[A-Za-z0-9]|sb_publishable_[A-Za-z0-9]|eyJhbGciOi/);
    }
  });

  it(".gitignore keeps PEMs and cards out", () => {
    const ignore = read(".gitignore");
    const native = ignore.slice(ignore.indexOf("# Native"), ignore.indexOf("# Metro"));
    expect(native).toMatch(/^\*\.pem$/m);
    expect(native).toMatch(/^\*\.pkpass$/m);
    expect(native).toMatch(/^\*\.p12$/m);
  });

  it("config.toml turns the platform's JWT check off for both, with the deploy command", () => {
    const config = read("supabase/config.toml");
    expect(config).toMatch(/\n\[functions\.wallet-pass\]\nverify_jwt = false\n/);
    expect(config).toMatch(/\n\[functions\.wallet\]\nverify_jwt = false\n/);
    expect(config).toContain("`npx supabase functions deploy wallet-pass --project-ref <ref> --no-verify-jwt`");
    expect(config).toContain("`npx supabase functions deploy wallet --project-ref <ref> --no-verify-jwt`");
    // push's block is as it was.
    expect(config).toMatch(/\n\[functions\.push\]\nverify_jwt = false\n/);
  });
});

describe("KEYS.md, the owner's runbook", () => {
  const doc = read("KEYS.md");
  const flat = doc.replace(/\s+/g, " ");

  it("names the five secrets and the optional contact, and sets them by name only", () => {
    for (const name of [...WALLET_ENV, "WALLET_CONTACT"]) expect(doc, name).toContain(`npx supabase secrets set --project-ref <ref> ${name}=`);
    for (const name of WALLET_PEM_ENV) expect(doc, name).toContain(name);
    expect(doc).toContain("pass.com.vintage.social.key");
    expect(doc).toContain("base64 -i pass.p12 | tr -d '\\n'");
    expect(doc).toContain("Worldwide Developer Relations - G4");
    expect(doc).toContain("openssl pkey -aes256");
  });

  it("asks for a .p12 password in plain ASCII, never blank, and for the Pass Type ID certificate itself", () => {
    const step4 = flat.slice(flat.indexOf("4. Export the certificate **with its private key**"), flat.indexOf("Apple's intermediate, \"Worldwide Developer Relations - G4\""));
    expect(step4).toContain("Make the password plain ASCII: letters, digits and ordinary punctuation");
    expect(step4).toContain("It must not be blank: a blank secret counts as missing");
    expect(step4).toContain("export it again with a password");
    expect(step4).toContain('not an "Apple Development" or "Apple Distribution" one');
    const row = doc.split("\n").find((l) => l.startsWith("| `WALLET_SIGNER_P12_PASSWORD` |")) ?? "";
    expect(row).toContain("plain ASCII (letters, digits, ordinary punctuation), and not blank");
    expect(row).toContain("A blank secret counts as missing");
    expect(row).toContain("export it again with one");
  });

  it("puts things live in order: the policy words, 0057, wallet, wallet-pass, the secrets, the build", () => {
    const order = [
      "**The Privacy Policy and the App Store privacy label**",
      "**0057 on staging**",
      "npx supabase functions deploy wallet --project-ref <ref> --no-verify-jwt",
      "npx supabase functions deploy wallet-pass --project-ref <ref> --no-verify-jwt",
      "**The secrets**",
      "npx expo install --check",
    ];
    const at = order.map((s) => doc.indexOf(s));
    for (const [i, a] of at.entries()) expect(a, order[i]).toBeGreaterThan(0);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("has the smoke test, the way back, App Review, renewal and build 77", () => {
    for (const heading of ["## 5. Smoke test", "## 6. The way back", "## 7. App Review", "## 8. Renewing the certificate", "## 9. What build 77 adds"]) {
      expect(doc).toContain(heading);
    }
    expect(flat).toContain("Already in since 21:14");
    expect(flat).toContain("Reported lost on");
    expect(doc).toContain("supabase/tests/0057_rollback.sql");
    expect(flat).toMatch(/Per-evening codes/);
    expect(flat).toMatch(/NFC/);
  });

  it("says what build 78 changes on the card, and to deploy both functions before 0058", () => {
    const section = flat.slice(flat.indexOf("## 10. Build 78: the Wallet card"));
    expect(section.length).toBeGreaterThan(100);
    expect(section).toContain("the whole gold key lying flat");
    expect(section).toContain("3:2");
    expect(section).toContain(`Nº 1 to 100 keep "${HOUSE_LINE_FIRST_HUNDRED}"`);
    expect(section).toContain(`Every later Nº reads "${HOUSE_LINE_LATER}"`);
    expect(section).toContain("**before 0058 runs**");
    expect(section).toContain("Remove Pass");
    // Nothing about the signer, the secrets or the web service changes.
    expect(section).toContain("nothing is set again");
  });

  it("calls the host's mode Reception", () => {
    expect(doc).toContain("Reception");
    expect(doc).not.toMatch(/at the door|the door\b/i);
  });
});

// ---------------------------------------------------------------------------
// the function, run: index.ts bundled with esbuild and served by a stand-in Deno
// ---------------------------------------------------------------------------

type Handler = (req: Request) => Promise<Response>;
interface Fake {
  getUser: (jwt: string) => Promise<{ data: { user: { id: string } | null }; error: unknown }>;
  rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
}

/**
 * The function's index.ts as Deno would run it: bundled, with
 * npm:@supabase/supabase-js@2 replaced by a stand-in client that answers
 * as `fake` says and npm:node-forge@1.4.0 by node_modules' 1.4.0. Its
 * Deno.serve handler is returned. `env` is read as the function reads it.
 */
async function serveFunction(entry: string, env: Record<string, string | undefined>, fake: () => Fake): Promise<Handler> {
  const { build } = await import("esbuild");
  const result = await build({
    entryPoints: [path.join(root, entry)],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    logLevel: "silent",
    plugins: [
      {
        name: "deno-npm-stand-ins",
        setup(b) {
          b.onResolve({ filter: /^npm:@supabase\/supabase-js@2$/ }, () => ({ path: "supabase", namespace: "stand-in" }));
          b.onResolve({ filter: /^npm:node-forge@1\.4\.0$/ }, () => ({ path: "forge", namespace: "stand-in" }));
          b.onLoad({ filter: /^supabase$/, namespace: "stand-in" }, () => ({
            contents: "export function createClient(url, key) { return globalThis.__walletTest.client(url, key); }",
            loader: "js",
          }));
          b.onLoad({ filter: /^forge$/, namespace: "stand-in" }, () => ({ contents: "export default globalThis.__walletTest.forge;", loader: "js" }));
        },
      },
    ],
  });
  let handler: Handler | null = null;
  const g = globalThis as unknown as Record<string, unknown>;
  g.Deno = { env: { get: (name: string) => env[name] }, serve: (h: Handler) => (handler = h) };
  g.__walletTest = {
    forge: createRequire(import.meta.url)("node-forge"),
    client: () => ({ auth: { getUser: (jwt: string) => fake().getUser(jwt) }, rpc: (n: string, a: Record<string, unknown>) => fake().rpc(n, a) }),
  };
  const text = result.outputFiles[0].text + `\n// ${Math.random()}`;
  await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(text).toString("base64")}`);
  if (!handler) throw new Error("index.ts did not call Deno.serve");
  return handler;
}

/**
 * A stand-in "WWDR" authority and a pass certificate it signs, made in
 * memory for the run, with the UID (pass type id) and OU (team id) a real
 * Pass Type ID certificate carries; and, for the refusals, .p12s of
 * identities the signer must not take: an "Apple Development" one, an
 * expired one, and one another authority issued.
 */
function testSigner(): { cert: string; key: string; password: string; wwdr: string; p12: string; wrongP12: Record<string, string> } {
  const forge = createRequire(import.meta.url)("node-forge");
  const make = () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const priv = forge.pki.privateKeyFromPem(privateKey.export({ type: "pkcs1", format: "pem" }) as string);
    return { priv, pub: forge.pki.setRsaPublicKey(priv.n, priv.e) };
  };
  const ca = make();
  const other = make();
  const pass = make();
  const hour = 3600_000;
  const cert = (subject: unknown[], issuer: unknown[], signer: unknown, serial: string, from = -hour, to = hour, pub: unknown = pass.pub) => {
    const c = forge.pki.createCertificate();
    c.publicKey = pub;
    c.serialNumber = serial;
    c.validity.notBefore = new Date(Date.now() + from);
    c.validity.notAfter = new Date(Date.now() + to);
    c.setSubject(subject);
    c.setIssuer(issuer);
    c.sign(signer, forge.md.sha256.create());
    return c;
  };
  const p12 = (c: unknown) =>
    forge.util.encode64(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(pass.priv, [c], "run-password", { algorithm: "aes256" })).getBytes());
  const caName = [{ name: "commonName", value: "Test WWDR" }];
  const UID = "0.9.2342.19200300.100.1.1";
  const passName = [
    { type: UID, value: "pass.test.key" },
    { name: "commonName", value: "Pass Type ID: pass.test.key" },
    { shortName: "OU", value: "TEAMID0000" },
  ];
  const good = cert(passName, caName, ca.priv, "02");
  return {
    wwdr: forge.pki.certificateToPem(cert(caName, caName, ca.priv, "01", -hour, hour, ca.pub)),
    cert: forge.pki.certificateToPem(good),
    key: forge.pki.encryptRsaPrivateKey(pass.priv, "run-password", { algorithm: "aes256" }),
    password: "run-password",
    // The same certificate and key as Keychain Access exports them: one .p12, base64.
    p12: p12(good),
    wrongP12: {
      development: p12(
        cert(
          [
            { type: UID, value: "8A3F2B7C91" },
            { name: "commonName", value: "Apple Development: Ana Duarte (8A3F2B7C91)" },
            { shortName: "OU", value: "TEAMID0000" },
          ],
          caName,
          ca.priv,
          "03",
        ),
      ),
      expired: p12(cert(passName, caName, ca.priv, "04", -48 * hour, -24 * hour)),
      "another authority": p12(cert(passName, [{ name: "commonName", value: "Another Authority" }], other.priv, "05")),
    },
  };
}

describe("the wallet-pass function, run", () => {
  const signer = testSigner();
  const USER = "0b5d3f0e-1c1e-4a39-9a0d-6a8b2f1f7a01";
  const readyEnv = (): Record<string, string | undefined> => ({
    SUPABASE_URL: "https://proj.supabase.co/",
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_stand_in" }),
    WALLET_PASS_TYPE_ID: "pass.test.key",
    WALLET_TEAM_ID: "TEAMID0000",
    WALLET_SIGNER_P12_BASE64: signer.p12,
    WALLET_SIGNER_P12_PASSWORD: signer.password,
    // The run's stand-in authority, not Apple's built-in G4.
    WALLET_WWDR_CERT_PEM: signer.wwdr,
    WALLET_AUTH_SECRET: "auth-secret-for-the-run",
  });
  const row = { ...KEY, full_name: "Ana Duarte" };
  let env = readyEnv();
  let calls: string[] = [];
  let fake: Fake;
  const reset = () => {
    env = readyEnv();
    calls = [];
    fake = {
      getUser: async (jwt) => {
        calls.push("getUser");
        return jwt === "member-jwt" ? { data: { user: { id: USER } }, error: null } : { data: { user: null }, error: { status: 401 } };
      },
      rpc: async (name, args) => {
        calls.push(`${name}:${JSON.stringify(args)}`);
        return { data: row, error: null };
      },
    };
  };
  reset();
  const handler = serveFunction("supabase/functions/wallet-pass/index.ts", new Proxy({}, { get: (_t, n: string) => env[n] }), () => fake);
  const post = (headers: Record<string, string> = { Authorization: "Bearer member-jwt" }, method = "POST") =>
    handler.then((h) => h(new Request("https://proj.supabase.co/functions/v1/wallet-pass", { method, headers, body: method === "GET" ? undefined : "{}" })));
  const answer = async (res: Response) => ({ status: res.status, body: await res.json(), headers: res.headers });

  it("makes the member's card: 200, the .pkpass in base64, its serial", async () => {
    reset();
    const { status, body, headers } = await answer(await post());
    expect(status).toBe(200);
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(headers.get("Cache-Control")).toBe("no-store");
    expect(body.serial).toBe(KEY.id);
    expect(calls).toEqual(["getUser", `wallet_key_for_member:${JSON.stringify({ p_profile: USER })}`]);
    const { entries } = readZip(fromBase64(body.pass));
    expect(entries.map((e) => e.name).slice(0, 3)).toEqual(["pass.json", "manifest.json", "signature"]);
    const pass = JSON.parse(entries[0].data.toString("utf8"));
    expect(pass.webServiceURL).toBe("https://proj.supabase.co/functions/v1/wallet");
    expect(pass.authenticationToken).toBe(createHmac("sha256", "auth-secret-for-the-run").update(KEY.id).digest("hex"));
    expect(pass.barcodes[0].message).toBe(KEY.door_code);
    expect(pass.generic.secondaryFields[0].value).toBe("Ana Duarte");
    expect(pass).not.toHaveProperty("voided");
    expect(entries[2].data[0]).toBe(0x30); // DER SEQUENCE
    // The whole key at 3:2, byte for byte the committed thumbnails.
    for (const name of ["thumbnail.png", "thumbnail@2x.png", "thumbnail@3x.png"]) {
      const image = entries.find((e) => e.name === name);
      expect(image, name).toBeDefined();
      expect(Buffer.compare(image!.data, readFileSync(path.join(root, "supabase/functions/wallet-pass/assets", name))), name).toBe(0);
    }
    expect(entries.find((e) => e.name === "thumbnail@3x.png")!.data.readUInt32BE(16)).toBe(270);
    expect(entries.find((e) => e.name === "thumbnail@3x.png")!.data.readUInt32BE(20)).toBe(180);
  });

  it("makes a card for a member numbered past the first hundred (0058), with the later house line", async () => {
    reset();
    fake.rpc = async (name, args) => {
      calls.push(`${name}:${JSON.stringify(args)}`);
      return { data: { ...row, key_no: 214 }, error: null };
    };
    const { status, body } = await answer(await post());
    expect(status).toBe(200);
    const pass = JSON.parse(readZip(fromBase64(body.pass)).entries[0].data.toString("utf8"));
    expect(pass.generic.primaryFields).toEqual([{ key: "key", label: "KEY", value: "Nº 214" }]);
    expect(pass.description).toBe("VINTAGE key Nº 214");
    expect(pass.generic.backFields.find((f: { key: string }) => f.key === "house").value).toBe(
      "Your key to VINTAGE. It is yours alone: show this card when you come.",
    );
  });

  it("refuses any method but POST", async () => {
    reset();
    expect(await answer(await post({}, "GET"))).toMatchObject({ status: 405, body: { error: "post_only" } });
  });

  it("is not ready with a secret missing, before it reads the caller, and logs the name only", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      for (const name of WALLET_ENV) {
        reset();
        env[name] = " ";
        const { status, body } = await answer(await post());
        expect(status, name).toBe(503);
        expect(body).toEqual({ error: "wallet_not_ready" });
        expect(calls, name).toEqual([]);
      }
      const lines = said.mock.calls.map((c) => c.join(" "));
      expect(lines).toContain("wallet-pass: not ready, missing WALLET_AUTH_SECRET");
      for (const l of lines) expect(l).not.toMatch(/BEGIN|run-password|auth-secret-for-the-run|TEAMID0000/);
    } finally {
      said.mockRestore();
    }
  });

  it("answers 401 without a session, or with one auth does not know", async () => {
    reset();
    expect(await answer(await post({}))).toMatchObject({ status: 401, body: { error: "not_signed_in" } });
    expect(await answer(await post({ Authorization: "Bearer someone-else" }))).toMatchObject({ status: 401, body: { error: "not_signed_in" } });
    expect(calls).toEqual(["getUser"]);
  });

  it("answers 403 when the member holds no live key", async () => {
    reset();
    fake.rpc = async () => ({ data: null, error: null });
    expect(await answer(await post())).toMatchObject({ status: 403, body: { error: "no_key" } });
    fake.rpc = async () => ({ data: { ...row, live: false }, error: null });
    expect(await answer(await post())).toMatchObject({ status: 403, body: { error: "no_key" } });
  });

  it("is not ready before 0057, and fails quietly on any other database error", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      reset();
      fake.rpc = async () => ({ data: null, error: { code: "PGRST202", message: "not in the schema cache" } });
      expect(await answer(await post())).toMatchObject({ status: 503, body: { error: "wallet_not_ready" } });
      fake.rpc = async () => ({ data: null, error: { code: "57014", message: "canceled" } });
      expect(await answer(await post())).toMatchObject({ status: 500, body: { error: "failed" } });
      fake.rpc = async () => ({ data: { ...row, door_code: "14" }, error: null });
      expect(await answer(await post())).toMatchObject({ status: 500, body: { error: "failed" } });
    } finally {
      said.mockRestore();
    }
  });

  it("is not ready when the certificate or key cannot be read, and says so without them", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      reset();
      env.WALLET_SIGNER_P12_PASSWORD = "not the password";
      expect(await answer(await post())).toMatchObject({ status: 503, body: { error: "wallet_not_ready" } });
      reset();
      env.WALLET_SIGNER_P12_BASE64 = Buffer.from("not a p12").toString("base64");
      expect(await answer(await post())).toMatchObject({ status: 503, body: { error: "wallet_not_ready" } });
      const lines = said.mock.calls.map((c) => c.join(" "));
      expect(lines).toEqual([
        "wallet-pass: the signer certificate or key could not be read",
        "wallet-pass: the signer certificate or key could not be read",
      ]);
    } finally {
      said.mockRestore();
    }
  });

  it("is not ready when the identity is not the club's Pass Type ID certificate, and says so without it", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const wrong: [string, (e: Record<string, string | undefined>) => void][] = [
        ...Object.entries(signer.wrongP12).map(([what, p12]): [string, (e: Record<string, string | undefined>) => void] => [what, (e) => (e.WALLET_SIGNER_P12_BASE64 = p12)]),
        ["another pass type id", (e) => (e.WALLET_PASS_TYPE_ID = "pass.other.key")],
        ["another team id", (e) => (e.WALLET_TEAM_ID = "OTHERTEAM1")],
        ["Apple's own WWDR, which did not issue the run's certificate", (e) => (e.WALLET_WWDR_CERT_PEM = undefined)],
      ];
      for (const [what, change] of wrong) {
        reset();
        change(env);
        const { status, body } = await answer(await post());
        expect(status, what).toBe(503);
        expect(body, what).toEqual({ error: "wallet_not_ready" });
      }
      const lines = said.mock.calls.map((c) => c.join(" "));
      expect(lines).toEqual(wrong.map(() => "wallet-pass: the signer certificate or key could not be read"));
      // And the run's own identity still makes a card.
      reset();
      expect((await post()).status).toBe(200);
    } finally {
      said.mockRestore();
    }
  });
});
