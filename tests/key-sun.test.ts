import { createCipheriv, createDecipheriv } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  aesCmac,
  bytesToHex,
  cmacSubkeys,
  counterIsNewer,
  decryptPiccData,
  hexToBytes,
  sdmMac,
  sessionMacKey,
  sv2,
  truncateMac,
  verifySun,
  type AesBlock,
} from "../supabase/functions/_shared/sun";

/**
 * The key's chip, checked (supabase/functions/_shared/sun.ts). Nothing
 * calls it in build 76; it is held here to RFC 4493's AES-CMAC vectors
 * and to the SUN example in NXP's AN12196 (Rev. 2.0, section 3.4, Tables
 * 1, 2 and 4), so the phase that reads chips starts from checked code.
 * AES is node:crypto's, one block, ECB, no padding, as Deno will pass it.
 */

const encrypt: AesBlock = (key, block) => {
  const c = createCipheriv("aes-128-ecb", key, null);
  c.setAutoPadding(false);
  return new Uint8Array(Buffer.concat([c.update(block), c.final()]));
};
const decrypt: AesBlock = (key, block) => {
  const d = createDecipheriv("aes-128-ecb", key, null);
  d.setAutoPadding(false);
  return new Uint8Array(Buffer.concat([d.update(block), d.final()]));
};
const h = hexToBytes;
const hex = (b: Uint8Array) => bytesToHex(b).toLowerCase();

describe("AES-CMAC, RFC 4493's vectors", () => {
  const key = h("2b7e151628aed2a6abf7158809cf4f3c");
  const m40 = "6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e5130c81c46a35ce411";
  const m64 = m40 + "e5fbc1191a0a52eff69f2445df4f9b17ad2b417be66c3710";

  it("makes the subkeys", () => {
    const { k1, k2 } = cmacSubkeys(encrypt, key);
    expect(hex(k1)).toBe("fbeed618357133667c85e08f7236a8de");
    expect(hex(k2)).toBe("f7ddac306ae266ccf90bc11ee46d513b");
  });

  it("macs the empty message, one block, two and a half, and four", () => {
    expect(hex(aesCmac(encrypt, key, new Uint8Array(0)))).toBe("bb1d6929e95937287fa37d129b756746");
    expect(hex(aesCmac(encrypt, key, h("6bc1bee22e409f96e93d7e117393172a")))).toBe("070a16b46b4d4144f79bdd9dd04a287c");
    expect(hex(aesCmac(encrypt, key, h(m40)))).toBe("dfa66747de9ae63030ca32611497c827");
    expect(hex(aesCmac(encrypt, key, h(m64)))).toBe("51f0bebf7e3b9d92fc49741779363cfe");
  });

  it("refuses a key that is not 16 bytes", () => {
    expect(() => aesCmac(encrypt, new Uint8Array(15), new Uint8Array(0))).toThrow();
  });
});

describe("NXP AN12196's SUN example", () => {
  const zero = new Uint8Array(16);

  it("decrypts the PICC data to UID 04DE5F1EACC040 and counter 61 (Table 2)", () => {
    const picc = decryptPiccData(decrypt, zero, h("EF963FF7828658A599F3041510671E88"));
    expect(picc).not.toBeNull();
    expect(bytesToHex(picc!.uid)).toBe("04DE5F1EACC040");
    expect(picc!.counter).toBe(61);
    expect(bytesToHex(decrypt(zero, h("EF963FF7828658A599F3041510671E88")))).toBe("C704DE5F1EACC0403D0000DA5CF60941");
  });

  it("lays out SV2 and makes the session MAC key (Table 4, steps 12 and 13)", () => {
    const uid = h("04DE5F1EACC040");
    expect(bytesToHex(sv2(uid, 61))).toBe("3CC30001008004DE5F1EACC0403D0000");
    expect(bytesToHex(sessionMacKey(encrypt, zero, uid, 61))).toBe("3FB5F6E3A807A03D5E3570ACE393776F");
  });

  it("makes the SDM MAC 94EED9EE65337086 over nothing (Table 4, step 14)", () => {
    expect(bytesToHex(sdmMac(encrypt, zero, h("04DE5F1EACC040"), 61))).toBe("94EED9EE65337086");
  });

  it("makes Table 1's session MAC key from a non-zero key, counter 1", () => {
    const uid = h("04C767F2066180");
    expect(bytesToHex(sv2(uid, 1))).toBe("3CC30001008004C767F2066180010000");
    expect(bytesToHex(sessionMacKey(encrypt, h("5ACE7E50AB65D5D51FD5BF5A16B8205B"), uid, 1))).toBe(
      "3A3E8110E05311F7A3FCF0D969BF2B48",
    );
  });

  it("verifies the whole tap, and says why one fails", () => {
    const aes = { encrypt, decrypt };
    const keys = { metaRead: zero, fileRead: zero };
    expect(verifySun(aes, keys, "EF963FF7828658A599F3041510671E88", "94EED9EE65337086")).toEqual({
      ok: true,
      uid: "04DE5F1EACC040",
      counter: 61,
    });
    // Lowercase hex is the same tap.
    expect(verifySun(aes, keys, "ef963ff7828658a599f3041510671e88", "94eed9ee65337086")).toMatchObject({ ok: true });

    for (const [picc, mac] of [
      ["EF963FF7828658A599F3041510671E8", "94EED9EE65337086"],
      ["EF963FF7828658A599F3041510671E88", "94EED9EE6533708"],
      ["XF963FF7828658A599F3041510671E88", "94EED9EE65337086"],
      ["EF963FF7828658A599F3041510671E88", "94EED9EE6533708G"],
      ["", ""],
    ]) {
      expect(verifySun(aes, keys, picc, mac), `${picc}/${mac}`).toEqual({ ok: false, reason: "format" });
    }

    const otherMeta = { metaRead: h("00000000000000000000000000000001"), fileRead: zero };
    expect(verifySun(aes, otherMeta, "EF963FF7828658A599F3041510671E88", "94EED9EE65337086")).toEqual({ ok: false, reason: "picc" });

    // One bit of the MAC flipped.
    expect(verifySun(aes, keys, "EF963FF7828658A599F3041510671E88", "94EED9EE65337087")).toEqual({ ok: false, reason: "mac" });
    // The right PICC data under another file read key.
    const otherFile = { metaRead: zero, fileRead: h("00000000000000000000000000000001") };
    expect(verifySun(aes, otherFile, "EF963FF7828658A599F3041510671E88", "94EED9EE65337086")).toEqual({ ok: false, reason: "mac" });
    // A MAC over more than nothing is a different MAC.
    expect(verifySun(aes, keys, "EF963FF7828658A599F3041510671E88", "94EED9EE65337086", new Uint8Array([1]))).toEqual({
      ok: false,
      reason: "mac",
    });
  });
});

describe("the parts", () => {
  it("truncateMac keeps the odd bytes", () => {
    const full = Uint8Array.from({ length: 16 }, (_, i) => i);
    expect(Array.from(truncateMac(full))).toEqual([1, 3, 5, 7, 9, 11, 13, 15]);
  });

  it("SV2 is the constant, the UID, then the counter least significant byte first", () => {
    const out = sv2(h("01020304050607"), 0x0a0b0c);
    expect(bytesToHex(out)).toBe("3CC30001008001020304050607" + "0C0B0A");
    expect(out.length).toBe(16);
    expect(() => sv2(h("010203"), 1)).toThrow();
    expect(() => sv2(h("01020304050607"), 0x1000000)).toThrow();
  });

  it("a PICC tag without both mirrors, or with another UID length, is not opened", () => {
    const key = new Uint8Array(16);
    for (const tag of [0x87, 0x47, 0xc4, 0x07]) {
      const block = new Uint8Array(16);
      block[0] = tag;
      expect(decryptPiccData(decrypt, key, encrypt(key, block)), tag.toString(16)).toBeNull();
    }
    expect(decryptPiccData(decrypt, key, new Uint8Array(15))).toBeNull();
  });

  it("hex both ways", () => {
    expect(bytesToHex(new Uint8Array([0, 15, 255]))).toBe("000FFF");
    expect(Array.from(hexToBytes("000fFF"))).toEqual([0, 15, 255]);
    expect(() => hexToBytes("abc")).toThrow();
    expect(() => hexToBytes("zz")).toThrow();
  });

  it("counterIsNewer: only a counter past the last one kept", () => {
    expect(counterIsNewer(null, 0)).toBe(true);
    expect(counterIsNewer(null, 61)).toBe(true);
    expect(counterIsNewer(60, 61)).toBe(true);
    expect(counterIsNewer(61, 61)).toBe(false);
    expect(counterIsNewer(62, 61)).toBe(false);
    expect(counterIsNewer(null, -1)).toBe(false);
    expect(counterIsNewer(null, 0x1000000)).toBe(false);
    expect(counterIsNewer(null, 1.5)).toBe(false);
  });
});

describe("sun.ts stays a library for later", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const source = readFileSync(path.join(root, "supabase/functions/_shared/sun.ts"), "utf8");

  it("imports nothing, and nothing in the functions or the app uses it yet", () => {
    expect(source).not.toMatch(/^\s*import\s/m);
    for (const f of ["supabase/functions/wallet-pass/index.ts", "supabase/functions/wallet/index.ts"]) {
      expect(readFileSync(path.join(root, f), "utf8"), f).not.toContain("_shared/sun");
    }
  });

  it("names the later phases", () => {
    expect(source).toContain("AN10922");
    expect(source).toContain("the `key` function");
  });
});
