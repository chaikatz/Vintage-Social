import { createHash, generateKeyPairSync, verify, type KeyObject } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { signManifest, SignerError, type SignerPems } from "../supabase/functions/wallet-pass/sign";
import { buildPkpass, type PassKey, type WalletConfig } from "../supabase/functions/wallet-pass/logic";
import { passImages } from "../supabase/functions/wallet-pass/images";

/**
 * The Wallet card's signature (supabase/functions/wallet-pass/sign.ts):
 * a detached PKCS#7 SignedData over manifest.json, as Apple asks. The
 * function passes npm:node-forge@1.4.0; these pass the same 1.4.0 from
 * node_modules. Every certificate and key here is made in memory for the
 * test (a stand-in "WWDR" authority and a pass certificate it signs) and
 * is never written into the repository: openssl reads them from a
 * temporary folder that is deleted afterwards.
 */

// node-forge has no types here; sign.ts names the parts it uses (ForgeLike).
const forge: any = createRequire(import.meta.url)("node-forge");

const OID = {
  data: "1.2.840.113549.1.7.1",
  contentType: "1.2.840.113549.1.9.3",
  messageDigest: "1.2.840.113549.1.9.4",
  signingTime: "1.2.840.113549.1.9.5",
  sha256: "2.16.840.1.101.3.4.2.1",
};

interface Pair {
  nodePrivate: KeyObject;
  nodePublic: KeyObject;
  forgePrivate: any;
  forgePublic: any;
}

function pair(): Pair {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    nodePrivate: privateKey,
    nodePublic: publicKey,
    forgePrivate: forge.pki.privateKeyFromPem(privateKey.export({ type: "pkcs1", format: "pem" }) as string),
    forgePublic: forge.pki.publicKeyFromPem(publicKey.export({ type: "spki", format: "pem" }) as string),
  };
}

function certificate(subject: { name?: string; shortName?: string; value: string }[], issuer: any, keys: Pair, signer: Pair, ca: boolean, serial: string) {
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.forgePublic;
  cert.serialNumber = serial;
  cert.validity.notBefore = new Date(Date.now() - 24 * 3600_000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 24 * 3600_000);
  cert.setSubject(subject);
  cert.setIssuer(issuer ?? subject);
  cert.setExtensions(
    ca
      ? [
          { name: "basicConstraints", cA: true },
          { name: "keyUsage", keyCertSign: true, cRLSign: true },
        ]
      : [
          { name: "basicConstraints", cA: false },
          { name: "keyUsage", digitalSignature: true },
        ],
  );
  cert.sign(signer.forgePrivate, forge.md.sha256.create());
  return cert;
}

const caKeys = pair();
const passKeys = pair();
const caSubject = [
  { name: "commonName", value: "Test Worldwide Developer Relations" },
  { name: "organizationName", value: "Test Authority" },
];
const caCert = certificate(caSubject, null, caKeys, caKeys, true, "01");
const passCert = certificate(
  [
    { name: "commonName", value: "Pass Type ID: pass.test.key" },
    { shortName: "OU", value: "TEAMID0000" },
  ],
  caSubject,
  passKeys,
  caKeys,
  false,
  "02",
);

const pems: SignerPems = {
  signerCertPem: forge.pki.certificateToPem(passCert),
  signerKeyPem: forge.pki.encryptRsaPrivateKey(passKeys.forgePrivate, "pw", { algorithm: "aes256" }),
  signerKeyPassword: "pw",
  wwdrCertPem: forge.pki.certificateToPem(caCert),
};

const manifest = new TextEncoder().encode(JSON.stringify({ "pass.json": "a".repeat(40), "icon.png": "b".repeat(40), "naïve": "ü" }));
const at = new Date("2026-12-20T18:30:05Z");

/** A PEM's first line, spelled at run time: no PEM armour is written into the repository, not even a test's. */
const armour = (label: string) => `${"-".repeat(5)}BEGIN ${label}${"-".repeat(5)}`;
/** A PEM with that armour around four bytes of nothing. */
const brokenPem = (label: string) => `${armour(label)}\nAAAA\n${"-".repeat(5)}END ${label}${"-".repeat(5)}\n`;
const binary = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");
const oidOf = (node: any) => forge.asn1.derToOid(node.value);

/** The parts of the SignedData and its one SignerInfo, read straight from the ASN.1. */
function parse(der: Uint8Array) {
  const asn = forge.asn1.fromDer(binary(der));
  const message = forge.pkcs7.messageFromAsn1(asn);
  // ContentInfo { signedData OID, [0] SignedData { version, digestAlgorithms, contentInfo, [0] certificates, signerInfos } }
  const signedData = asn.value[1].value[0];
  const signerInfos = signedData.value[signedData.value.length - 1];
  const signer = signerInfos.value[0];
  // SignerInfo { version, issuerAndSerial, digestAlgorithm, [0] attributes, digestEncryptionAlgorithm, encryptedDigest }
  const [, issuerAndSerial, digestAlgorithm, attributes, , encryptedDigest] = signer.value;
  return { asn, message, signedData, signerInfos, issuerAndSerial, digestAlgorithm, attributes, encryptedDigest };
}

describe("signManifest", () => {
  const der = signManifest(forge, manifest, pems, at);
  const p = parse(der);

  it("is a detached SignedData: no content inside", () => {
    expect(oidOf(p.asn.value[0])).toBe("1.2.840.113549.1.7.2");
    expect(p.message.rawCapture.content).toBeUndefined();
    // contentInfo is the data type alone.
    const contentInfo = p.signedData.value[2];
    expect(contentInfo.value).toHaveLength(1);
    expect(oidOf(contentInfo.value[0])).toBe(OID.data);
  });

  it("carries the WWDR certificate and the pass certificate, in that order", () => {
    expect(p.message.certificates).toHaveLength(2);
    expect(p.message.certificates[0].subject.getField("CN").value).toBe("Test Worldwide Developer Relations");
    expect(p.message.certificates[1].subject.getField("CN").value).toBe("Pass Type ID: pass.test.key");
  });

  it("has one signer, the pass certificate, with SHA-256", () => {
    expect(p.signerInfos.value).toHaveLength(1);
    expect(oidOf(p.digestAlgorithm.value[0])).toBe(OID.sha256);
    const serial = forge.util.bytesToHex(p.issuerAndSerial.value[1].value);
    expect(serial).toBe(passCert.serialNumber);
  });

  it("signs content type, signing time and the manifest's SHA-256, in DER order", () => {
    const attrs = p.attributes.value.map((a: { value: unknown[] }) => ({ type: oidOf(a.value[0]), values: (a.value[1] as { value: unknown[] }).value }));
    expect(attrs.map((a: { type: string }) => a.type)).toEqual([OID.contentType, OID.signingTime, OID.messageDigest]);
    const of = (type: string) => attrs.find((a: { type: string }) => a.type === type).values[0];
    expect(oidOf(of(OID.contentType))).toBe(OID.data);
    expect(Buffer.from(of(OID.messageDigest).value, "latin1").toString("hex")).toBe(createHash("sha256").update(manifest).digest("hex"));
    expect(forge.asn1.utcTimeToDate(of(OID.signingTime).value).toISOString()).toBe(at.toISOString());
    // A SET OF in DER is sorted by its members' encodings; a verifier rebuilds it that way.
    const encoded = p.attributes.value.map((a: unknown) => Buffer.from(forge.asn1.toDer(a).getBytes(), "latin1"));
    const sorted = [...encoded].sort(Buffer.compare);
    expect(encoded.map((b: Buffer) => b.toString("hex"))).toEqual(sorted.map((b: Buffer) => b.toString("hex")));
  });

  it("is a signature by the pass certificate's key over the signed attributes", () => {
    const set = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, p.attributes.value);
    const signed = Buffer.from(forge.asn1.toDer(set).getBytes(), "latin1");
    const signature = Buffer.from(p.encryptedDigest.value, "latin1");
    expect(verify("sha256", signed, passKeys.nodePublic, signature)).toBe(true);
    expect(verify("sha256", signed, caKeys.nodePublic, signature)).toBe(false);
  });

  it.skipIf(!existsSync("/usr/bin/openssl"))("is accepted by openssl cms -verify against the authority", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "wallet-sign-"));
    try {
      writeFileSync(path.join(dir, "signature"), der);
      writeFileSync(path.join(dir, "manifest.json"), manifest);
      writeFileSync(path.join(dir, "ca.pem"), pems.wwdrCertPem);
      const run = (content: string) =>
        execFileSync(
          "/usr/bin/openssl",
          ["cms", "-verify", "-binary", "-inform", "DER", "-in", path.join(dir, "signature"), "-content", content,
            "-CAfile", path.join(dir, "ca.pem"), "-purpose", "any", "-out", path.join(dir, "out")],
          { stdio: "pipe" },
        );
      run(path.join(dir, "manifest.json"));
      expect(readFileSync(path.join(dir, "out"))).toEqual(Buffer.from(manifest));
      // A manifest changed by one byte is refused.
      const changed = Buffer.from(manifest);
      changed[2] ^= 1;
      writeFileSync(path.join(dir, "changed.json"), changed);
      expect(() => run(path.join(dir, "changed.json"))).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the key, as the owner may export it", () => {
  const check = (keyPem: string, password: string) => {
    const der = signManifest(forge, manifest, { ...pems, signerKeyPem: keyPem, signerKeyPassword: password }, at);
    const p = parse(der);
    const set = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, p.attributes.value);
    return verify("sha256", Buffer.from(forge.asn1.toDer(set).getBytes(), "latin1"), passKeys.nodePublic, Buffer.from(p.encryptedDigest.value, "latin1"));
  };

  it("reads an encrypted PKCS#8 key, as openssl pkey -aes256 writes it", () => {
    const pem = passKeys.nodePrivate.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: "owner's words" }) as string;
    expect(pem).toContain(armour("ENCRYPTED PRIVATE KEY"));
    expect(check(pem, "owner's words")).toBe(true);
  });

  it("reads an older encrypted RSA key, and an unencrypted one whatever the password", () => {
    const legacy = passKeys.nodePrivate.export({ type: "pkcs1", format: "pem", cipher: "aes-256-cbc", passphrase: "pw2" }) as string;
    expect(legacy).toContain("Proc-Type: 4,ENCRYPTED");
    expect(check(legacy, "pw2")).toBe(true);
    const plain = passKeys.nodePrivate.export({ type: "pkcs8", format: "pem" }) as string;
    expect(check(plain, "anything")).toBe(true);
  });
});

describe("a certificate or key that cannot be used", () => {
  const refused = (change: Partial<SignerPems>) => {
    let caught: unknown = null;
    try {
      signManifest(forge, manifest, { ...pems, ...change }, at);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(SignerError);
    const message = (caught as Error).message;
    expect(message).toBe("The pass signer’s certificate or key could not be read.");
    expect(message).not.toMatch(/BEGIN|pw|PRIVATE/);
    expect(String(caught)).not.toContain("BEGIN");
  };

  it("a wrong password", () => refused({ signerKeyPassword: "not it" }));
  it("a key that is not a PEM", () => refused({ signerKeyPem: brokenPem("ENCRYPTED PRIVATE KEY") }));
  it("garbage for a key", () => refused({ signerKeyPem: "garbage" }));
  it("garbage for the pass certificate", () => refused({ signerCertPem: "garbage" }));
  it("garbage for the WWDR certificate", () => refused({ wwdrCertPem: brokenPem("CERTIFICATE") }));
  it("a key that is not the pass certificate's own", () => {
    const other = pair();
    refused({ signerKeyPem: forge.pki.encryptRsaPrivateKey(other.forgePrivate, "pw", { algorithm: "aes256" }) });
  });
});

/** The pass certificate and key as Keychain Access hands them over: one .p12, base64. */
const p12Of = (key: unknown, certs: unknown[], password: string, algorithm: "aes256" | "3des") =>
  forge.util.encode64(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(key, certs, password, { algorithm })).getBytes());

describe("the signer as a .p12, the way the owner exports it", () => {
  const signerOf = (p12: string, password: string): SignerPems => ({
    signerP12Base64: p12,
    signerP12Password: password,
    signerCertPem: "",
    signerKeyPem: "",
    signerKeyPassword: "",
    wwdrCertPem: pems.wwdrCertPem,
  });

  for (const algorithm of ["aes256", "3des"] as const) {
    it(`signs exactly as the PEMs do, from a ${algorithm} .p12`, () => {
      const der = signManifest(forge, manifest, signerOf(p12Of(passKeys.forgePrivate, [passCert], "pw12", algorithm), "pw12"), at);
      const { message } = parse(der);
      expect(message.certificates.map((c: any) => c.subject.getField("CN").value)).toEqual([caCert.subject.getField("CN").value, "Pass Type ID: pass.test.key"]);
      expect(Buffer.from(der).equals(Buffer.from(signManifest(forge, manifest, pems, at)))).toBe(true);
    });
  }

  it("finds the pass certificate among others in the file", () => {
    const der = signManifest(forge, manifest, signerOf(p12Of(passKeys.forgePrivate, [caCert, passCert], "pw12", "aes256"), "pw12"), at);
    expect(Buffer.from(der).equals(Buffer.from(signManifest(forge, manifest, pems, at)))).toBe(true);
  });

  it("refuses a wrong password, garbage, and a key with no certificate of its own, without saying either", () => {
    const good = p12Of(passKeys.forgePrivate, [passCert], "pw12", "aes256");
    for (const signer of [
      signerOf(good, "not it"),
      signerOf("garbage", "pw12"),
      signerOf(p12Of(passKeys.forgePrivate, [caCert], "pw12", "aes256"), "pw12"),
    ]) {
      let caught: unknown;
      try {
        signManifest(forge, manifest, signer, at);
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(SignerError);
      expect(String((caught as Error).message)).not.toMatch(/pw12|not it|garbage/);
    }
  });
});

describe("a whole card, signed", () => {
  const config: WalletConfig = {
    passTypeId: "pass.test.key",
    teamId: "TEAMID0000",
    signerP12Base64: "",
    signerP12Password: "",
    ...pems,
    authSecret: "s",
    contact: "vintagesocial.app",
  };
  const key: PassKey = {
    id: "6f1c1a52-2f4a-4c55-9a39-0b9f2b1f0c11",
    key_no: 14,
    issued_at: "2026-12-20T18:30:00.123456+00:00",
    door_code: "VK1" + "AB".repeat(32),
    full_name: "Ana Duarte",
    username: "ana",
    live: true,
    pass_updated_at: "2026-12-20T18:30:00+00:00",
  };

  it.skipIf(!existsSync("/usr/bin/openssl") || !existsSync("/usr/bin/unzip"))(
    "unzips, and its signature verifies over its own manifest.json",
    async () => {
      const pkpass = await buildPkpass({
        config,
        key,
        options: { webServiceURL: "https://example.test/functions/v1/wallet", authenticationToken: "t".repeat(64) },
        images: passImages(),
        sign: (m) => signManifest(forge, m, config, at),
        at,
      });
      const dir = mkdtempSync(path.join(os.tmpdir(), "wallet-card-"));
      try {
        writeFileSync(path.join(dir, "card.pkpass"), pkpass);
        execFileSync("/usr/bin/unzip", ["-q", path.join(dir, "card.pkpass"), "-d", path.join(dir, "card")], { stdio: "pipe" });
        writeFileSync(path.join(dir, "ca.pem"), pems.wwdrCertPem);
        execFileSync(
          "/usr/bin/openssl",
          ["cms", "-verify", "-binary", "-inform", "DER", "-in", path.join(dir, "card", "signature"),
            "-content", path.join(dir, "card", "manifest.json"), "-CAfile", path.join(dir, "ca.pem"), "-purpose", "any",
            "-out", path.join(dir, "out")],
          { stdio: "pipe" },
        );
        const listed = JSON.parse(readFileSync(path.join(dir, "card", "manifest.json"), "utf8")) as Record<string, string>;
        for (const [name, sha1] of Object.entries(listed)) {
          expect(createHash("sha1").update(readFileSync(path.join(dir, "card", name))).digest("hex"), name).toBe(sha1);
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});

describe("sign.ts", () => {
  const source = readFileSync(path.resolve(import.meta.dirname, "../supabase/functions/wallet-pass/sign.ts"), "utf8");

  it("imports nothing: forge is handed in", () => {
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/require\(/);
  });

  it("uses no `any` a caller could catch", () => {
    expect(source).not.toMatch(/:\s*any\b|as any\b|<any>/);
  });
});
