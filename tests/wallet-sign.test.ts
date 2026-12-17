import { createHash, generateKeyPairSync, sign as nodeSign, verify, type KeyObject } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { signManifest, SignerError, type SignerPems } from "../supabase/functions/wallet-pass/sign";
import { APPLE_WWDR_G4_PEM, buildPkpass, type PassKey, type WalletConfig } from "../supabase/functions/wallet-pass/logic";
import { passImages } from "../supabase/functions/wallet-pass/images";

/**
 * The Wallet card's signature (supabase/functions/wallet-pass/sign.ts):
 * a detached PKCS#7 SignedData over manifest.json, as Apple asks. The
 * function passes npm:node-forge@1.4.0; these pass the same 1.4.0 from
 * node_modules. Every certificate and key here is made in memory for the
 * test (a stand-in "WWDR" authority and a pass certificate it signs, with
 * the UID and OU a real Pass Type ID certificate carries, and the other
 * identities a signer must refuse) and is never written into the
 * repository: openssl reads them from a temporary folder that is deleted
 * afterwards.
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

/** A certificate's validity: from, to. */
type Validity = [Date, Date];

/** Around the signing time below and today, for years either way: the good certificates' validity. */
const CA_VALID: Validity = [new Date("2020-01-01T00:00:00Z"), new Date("2040-01-01T00:00:00Z")];
const VALID: Validity = [new Date("2026-01-01T00:00:00Z"), new Date("2036-01-01T00:00:00Z")];

type Name = { name?: string; shortName?: string; type?: string; value: string; valueTagClass?: number }[];

function unsigned(subject: Name, issuer: Name, keys: Pair, ca: boolean, serial: string, validity: Validity) {
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.forgePublic;
  cert.serialNumber = serial;
  cert.validity.notBefore = validity[0];
  cert.validity.notAfter = validity[1];
  cert.setSubject(subject);
  cert.setIssuer(issuer);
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
  return cert;
}

function certificate(subject: Name, issuer: Name | null, keys: Pair, signer: Pair, ca: boolean, serial: string, validity: Validity = ca ? CA_VALID : VALID) {
  const cert = unsigned(subject, issuer ?? subject, keys, ca, serial, validity);
  cert.sign(signer.forgePrivate, forge.md.sha256.create());
  return cert;
}

/**
 * The same, signed with SHA-224, which a verifier such as openssl checks
 * and node-forge 1.4.0 cannot (it knows no SHA-224): forge has no way to
 * write it, so node:crypto signs the TBSCertificate forge encodes.
 */
function sha224Certificate(subject: Name, issuer: Name, keys: Pair, signer: Pair, serial: string) {
  const cert = unsigned(subject, issuer, keys, false, serial, VALID);
  cert.signatureOid = cert.siginfo.algorithmOid = "1.2.840.113549.1.1.14"; // sha224WithRSAEncryption
  const tbs = Buffer.from(forge.asn1.toDer(forge.pki.getTBSCertificate(cert)).getBytes(), "latin1");
  cert.signature = nodeSign("sha224", tbs, signer.nodePrivate).toString("latin1");
  return cert;
}

/** The user ID attribute: a Pass Type ID certificate's pass type id. */
const UID = "0.9.2342.19200300.100.1.1";

/** A subject as Apple writes a Pass Type ID certificate's: UID the pass type id, CN, OU the team id, O, C. */
const passSubject = (passTypeId: string, teamId: string): Name => [
  { type: UID, value: passTypeId, valueTagClass: forge.asn1.Type.UTF8 },
  { name: "commonName", value: `Pass Type ID: ${passTypeId}`, valueTagClass: forge.asn1.Type.UTF8 },
  { shortName: "OU", value: teamId, valueTagClass: forge.asn1.Type.UTF8 },
  { name: "organizationName", value: "Test Club", valueTagClass: forge.asn1.Type.UTF8 },
  { name: "countryName", value: "US" },
];

const caKeys = pair();
const passKeys = pair();
const caSubject: Name = [
  { name: "commonName", value: "Test Worldwide Developer Relations" },
  { name: "organizationName", value: "Test Authority" },
];
const caCert = certificate(caSubject, null, caKeys, caKeys, true, "01");
const passCert = certificate(passSubject("pass.test.key", "TEAMID0000"), caSubject, passKeys, caKeys, false, "02");

const pems: SignerPems = {
  passTypeId: "pass.test.key",
  teamId: "TEAMID0000",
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
    passTypeId: pems.passTypeId,
    teamId: pems.teamId,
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

/**
 * Several identities in one .p12, each certificate with its own key, as a
 * renewal export from Keychain Access may hold the old and the new. forge
 * writes one key a file, so each identity is written alone and their
 * SafeContents are joined under one AuthenticatedSafe and one MAC, made
 * as forge's own writer makes it (HMAC-SHA1, PKCS#12 key derivation).
 */
function p12OfIdentities(identities: { key: unknown; cert: unknown }[], password: string): string {
  const { asn1 } = forge;
  const U = asn1.Class.UNIVERSAL;
  const T = asn1.Type;
  const contents = identities.flatMap(({ key, cert }) => {
    const alone = forge.pkcs12.toPkcs12Asn1(key, [cert], password, { algorithm: "aes256", useMac: false });
    // PFX { version, authSafe ContentInfo { data, [0] { OCTET STRING: the AuthenticatedSafe's DER } } }
    return asn1.fromDer(alone.value[1].value[1].value[0].value).value;
  });
  const safe = asn1.toDer(asn1.create(U, T.SEQUENCE, true, contents)).getBytes();
  const salt = forge.random.getBytes(8);
  const count = 2048;
  const hmac = forge.hmac.create();
  hmac.start("sha1", forge.pkcs12.generateKey(password, new forge.util.ByteBuffer(salt), 3, count, 20));
  hmac.update(safe);
  const oid = (name: string) => asn1.create(U, T.OID, false, asn1.oidToDer(forge.pki.oids[name]).getBytes());
  const pfx = asn1.create(U, T.SEQUENCE, true, [
    asn1.create(U, T.INTEGER, false, asn1.integerToDer(3).getBytes()),
    asn1.create(U, T.SEQUENCE, true, [oid("data"), asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [asn1.create(U, T.OCTETSTRING, false, safe)])]),
    asn1.create(U, T.SEQUENCE, true, [
      asn1.create(U, T.SEQUENCE, true, [
        asn1.create(U, T.SEQUENCE, true, [oid("sha1"), asn1.create(U, T.NULL, false, "")]),
        asn1.create(U, T.OCTETSTRING, false, hmac.digest().getBytes()),
      ]),
      asn1.create(U, T.OCTETSTRING, false, salt),
      asn1.create(U, T.INTEGER, false, asn1.integerToDer(count).getBytes()),
    ]),
  ]);
  return forge.util.encode64(asn1.toDer(pfx).getBytes());
}

/** signManifest refuses `signer` with the one fixed SignerError, and says nothing of it. */
function expectRefused(signer: SignerPems, signingTime: Date = at) {
  let caught: unknown = null;
  try {
    signManifest(forge, manifest, signer, signingTime);
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(SignerError);
  expect((caught as Error).message).toBe("The pass signer’s certificate or key could not be read.");
  expect(String(caught)).not.toMatch(/BEGIN|pw|pass\.|TEAM|Development/);
}

/** The pass certificate's serial (hex) in a signature's one SignerInfo. */
const signerSerial = (der: Uint8Array) => forge.util.bytesToHex(parse(der).issuerAndSerial.value[1].value);

describe("only the club's Pass Type ID identity signs", () => {
  const otherCaKeys = pair();
  const otherCaSubject: Name = [
    { name: "commonName", value: "Another Authority" },
    { name: "organizationName", value: "Elsewhere" },
  ];
  const good = passSubject("pass.test.key", "TEAMID0000");
  /** As PEMs, the certificate with the pass key (so only the identity checks can refuse it). */
  const asPems = (cert: unknown): SignerPems => ({ ...pems, signerCertPem: forge.pki.certificateToPem(cert) });
  /** As a .p12 with the pass key. */
  const asP12 = (cert: unknown): SignerPems => ({
    ...pems,
    signerP12Base64: p12Of(passKeys.forgePrivate, [cert], "pw12", "aes256"),
    signerP12Password: "pw12",
    signerCertPem: "",
    signerKeyPem: "",
    signerKeyPassword: "",
  });

  const wrong: [string, unknown][] = [
    [
      "an Apple Development identity, though WWDR issued it for the same team",
      certificate(
        [
          { type: UID, value: "8A3F2B7C91" },
          { name: "commonName", value: "Apple Development: Ana Duarte (8A3F2B7C91)" },
          { shortName: "OU", value: "TEAMID0000" },
          { name: "organizationName", value: "Ana Duarte" },
          { name: "countryName", value: "US" },
        ],
        caSubject,
        passKeys,
        caKeys,
        false,
        "20",
      ),
    ],
    ["an expired one", certificate(good, caSubject, passKeys, caKeys, false, "21", [new Date("2025-01-01T00:00:00Z"), new Date("2026-06-01T00:00:00Z")])],
    ["one not valid yet", certificate(good, caSubject, passKeys, caKeys, false, "22", [new Date("2027-01-01T00:00:00Z"), new Date("2030-01-01T00:00:00Z")])],
    ["one another authority issued", certificate(good, otherCaSubject, passKeys, otherCaKeys, false, "23")],
    ["one that names the WWDR as its issuer but another key signed", certificate(good, caSubject, passKeys, otherCaKeys, false, "24")],
    ["one signed by itself", certificate(good, good, passKeys, passKeys, false, "25")],
    ["another pass type's", certificate(passSubject("pass.other.key", "TEAMID0000"), caSubject, passKeys, caKeys, false, "26")],
    ["another team's", certificate(passSubject("pass.test.key", "OTHERTEAM1"), caSubject, passKeys, caKeys, false, "27")],
    [
      "one with the right name and team but no UID",
      certificate(
        [
          { name: "commonName", value: "Pass Type ID: pass.test.key" },
          { shortName: "OU", value: "TEAMID0000" },
        ],
        caSubject,
        passKeys,
        caKeys,
        false,
        "28",
      ),
    ],
  ];

  for (const [what, cert] of wrong) {
    it(`refuses ${what}, as PEMs and as a .p12`, () => {
      expectRefused(asPems(cert));
      expectRefused(asP12(cert));
    });
  }

  it("takes the pass type and team from the signer it is given", () => {
    expectRefused({ ...pems, passTypeId: "pass.other.key" });
    expectRefused({ ...pems, teamId: "OTHERTEAM1" });
    expectRefused({ ...pems, passTypeId: "" });
    expectRefused({ ...pems, teamId: "" });
  });

  it("is in date at the signing time, not only today", () => {
    expectRefused(pems, new Date("2025-12-31T23:59:59Z"));
    expectRefused(pems, new Date("2036-01-01T00:00:01Z"));
    expect(signerSerial(signManifest(forge, manifest, pems, new Date("2026-01-01T00:00:00Z")))).toBe("02");
  });

  it("is issued by the WWDR certificate in use: the stand-in pass certificate is not Apple's G4's", () => {
    expectRefused({ ...pems, wwdrCertPem: APPLE_WWDR_G4_PEM });
  });

  it("checks WWDR's signature: forge's verify says the impostor's is not WWDR's, and the pass certificate's is", () => {
    const impostor = forge.pki.certificateFromPem(forge.pki.certificateToPem(wrong[4][1]));
    let said: unknown;
    try {
      said = caCert.verify(impostor);
    } catch (err) {
      said = err;
    }
    expect(said === false || said instanceof Error).toBe(true);
    expect(caCert.verify(forge.pki.certificateFromPem(pems.signerCertPem))).toBe(true);
  });

  it("takes the issuer from the names only when forge cannot check that kind of signature at all", () => {
    // SHA-224: openssl checks it; forge 1.4.0 knows no SHA-224 and says so.
    const sha224 = sha224Certificate(good, caSubject, passKeys, caKeys, "30");
    const pem = forge.pki.certificateToPem(sha224);
    expect(() => caCert.verify(forge.pki.certificateFromPem(pem))).toThrow(/^Could not compute certificate digest\. Unknown signature OID\.$/);
    expect(signerSerial(signManifest(forge, manifest, { ...pems, signerCertPem: pem }, at))).toBe("30");
    // Another authority's, signed the same way: its issuer is not the WWDR's subject.
    expectRefused({ ...pems, signerCertPem: forge.pki.certificateToPem(sha224Certificate(good, otherCaSubject, passKeys, otherCaKeys, "31")) });
  });

  describe("a .p12 from a renewal, holding the old identity and the new", () => {
    const oldKeys = pair();
    const newKeys = pair();
    const expired: Validity = [new Date("2025-01-01T00:00:00Z"), new Date("2026-01-01T00:00:00Z")];
    const oldIdentity = { key: oldKeys.forgePrivate, cert: certificate(good, caSubject, oldKeys, caKeys, false, "40", expired) };
    const newIdentity = { key: newKeys.forgePrivate, cert: certificate(good, caSubject, newKeys, caKeys, false, "41") };
    const fromP12 = (p12: string): SignerPems => ({ ...asP12(passCert), signerP12Base64: p12 });
    /** Whether the signature is over the signed attributes by this key. */
    const signedBy = (der: Uint8Array, keys: Pair) => {
      const p = parse(der);
      const set = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, p.attributes.value);
      return verify("sha256", Buffer.from(forge.asn1.toDer(set).getBytes(), "latin1"), keys.nodePublic, Buffer.from(p.encryptedDigest.value, "latin1"));
    };

    it("signs with the new one, whichever comes first in the file", () => {
      for (const order of [[oldIdentity, newIdentity], [newIdentity, oldIdentity]]) {
        const der = signManifest(forge, manifest, fromP12(p12OfIdentities(order, "pw12")), at);
        expect(signerSerial(der)).toBe("41");
        expect(parse(der).message.certificates.map((c: any) => c.serialNumber)).toEqual(["01", "41"]);
        expect(signedBy(der, newKeys)).toBe(true);
        expect(signedBy(der, oldKeys)).toBe(false);
      }
    });

    it("signs with the new certificate when both are for the same key", () => {
      const oldSameKey = certificate(good, caSubject, passKeys, caKeys, false, "42", expired);
      const der = signManifest(forge, manifest, fromP12(p12Of(passKeys.forgePrivate, [oldSameKey, passCert], "pw12", "aes256")), at);
      expect(signerSerial(der)).toBe("02");
      expect(Buffer.from(der).equals(Buffer.from(signManifest(forge, manifest, pems, at)))).toBe(true);
    });

    it("refuses a file whose identities are all wrong: the old one, and an Apple Development one", () => {
      const devKeys = pair();
      const dev = {
        key: devKeys.forgePrivate,
        cert: certificate(
          [
            { type: UID, value: "8A3F2B7C91" },
            { name: "commonName", value: "Apple Development: Ana Duarte (8A3F2B7C91)" },
            { shortName: "OU", value: "TEAMID0000" },
          ],
          caSubject,
          devKeys,
          caKeys,
          false,
          "43",
        ),
      };
      expectRefused(fromP12(p12OfIdentities([oldIdentity, dev], "pw12")));
    });
  });
});

describe("a whole card, signed", () => {
  const config: WalletConfig = {
    ...pems,
    signerP12Base64: "",
    signerP12Password: "",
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
