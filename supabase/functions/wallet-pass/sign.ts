// VINTAGE · wallet-pass · the card's signature
//
// Apple's Wallet takes a card only when its manifest.json is signed with
// the club's Pass Type ID certificate: a detached PKCS#7 SignedData whose
// certificates are Apple's WWDR intermediate and the pass certificate, one
// signer (the pass certificate, SHA-256), and the signed attributes
// content type, signing time and message digest.
//
// node-forge does the work. It is handed in (index.ts passes
// npm:node-forge@1.4.0; the tests pass the same 1.4.0 from node_modules),
// so this file imports nothing, like logic.ts. ForgeLike names only the
// parts used here.
//
// Not any identity will do. The certificate a card is signed with must be
// the club's Pass Type ID certificate: its key the one given with it,
// issued by the WWDR certificate in use (its signature checked), its
// subject naming this pass type (UID) and this team (OU), as Apple's Pass
// Type ID certificates do, and in date when the card is signed. An "Apple
// Development" identity, an expired one, another pass type's or another
// team's would make a card Wallet refuses without saying why; here it is
// a SignerError instead. A .p12 holding more than one identity (a renewal
// export may hold the old and the new) gives the first that passes.
//
// Nothing here ever puts a PEM, a key or the password into an error or a
// log: an unreadable certificate or key, or one that is not the club's
// Pass Type ID certificate, is a SignerError, whose message is fixed.

/** A certificate's subject or issuer, as node-forge reads it: its DER's SHA-1 (hex) and its attributes. */
interface ForgeName {
  hash?: unknown;
  attributes?: { type?: unknown; value?: unknown }[];
}

/** One certificate, as node-forge reads it: only what the checks below look at. */
interface ForgeCertificate {
  publicKey?: { n?: { toString(radix: number): string } };
  issuer?: ForgeName;
  subject?: ForgeName;
  validity?: { notBefore?: unknown; notAfter?: unknown };
  /** On the issuing certificate: whether it signed `child` (forge checks the names, then the signature). */
  verify?(child: unknown): boolean;
}

/** The private key, as node-forge reads it: only its modulus is looked at. */
interface ForgePrivateKey {
  n?: { toString(radix: number): string };
}

interface ForgeSignedData {
  content?: unknown;
  addCertificate(cert: unknown): void;
  addSigner(signer: {
    key: unknown;
    certificate: unknown;
    digestAlgorithm: string;
    authenticatedAttributes: { type: string; value?: unknown }[];
  }): void;
  sign(options?: { detached?: boolean }): void;
  toAsn1(): unknown;
}

/** One bag of a PKCS#12 file, as node-forge reads it. */
interface ForgeBag {
  cert?: unknown;
  key?: unknown;
}

/** A PKCS#12 file, as node-forge reads it: only its bags are looked at. */
interface ForgePkcs12 {
  getBags(filter: { bagType: string }): Record<string, ForgeBag[] | undefined>;
}

/** The narrow part of node-forge this file uses. */
export interface ForgeLike {
  pki: {
    certificateFromPem(pem: string): unknown;
    decryptRsaPrivateKey(pem: string, password: string): unknown;
    oids: Record<string, string>;
  };
  pkcs7: { createSignedData(): unknown };
  pkcs12: { pkcs12FromAsn1(obj: unknown, strict: boolean, password: string): unknown };
  asn1: { toDer(obj: unknown): { getBytes(): string }; fromDer(bytes: string): unknown };
  util: { createBuffer(input: string, encoding?: string): unknown; decode64(input: string): string };
}

/**
 * The signer: either the .p12 Keychain Access exports (base64) and its
 * password, or the certificate's PEM, its encrypted key's PEM and that
 * key's password. A .p12, when given, wins; the unused fields are "".
 * WWDR is Apple's intermediate, always a PEM. The pass type and team ids
 * are the ones the certificate must name (WalletConfig carries all of
 * these, so the functions pass their config as it is).
 */
export interface SignerPems {
  passTypeId: string;
  teamId: string;
  signerP12Base64?: string;
  signerP12Password?: string;
  signerCertPem: string;
  signerKeyPem: string;
  signerKeyPassword: string;
  wwdrCertPem: string;
}

/**
 * The certificate or the key could not be read, they do not belong
 * together, or the certificate is not the club's Pass Type ID certificate
 * (issuer, pass type, team or dates). The message never holds any of them.
 */
export class SignerError extends Error {
  constructor() {
    super("The pass signer’s certificate or key could not be read.");
    this.name = "SignerError";
  }
}

function binaryString(bytes: Uint8Array): string {
  let out = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) out += String.fromCharCode(...bytes.subarray(i, i + step));
  return out;
}

function bytesOf(binary: string): Uint8Array {
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i) & 0xff;
  return out;
}

function modulus(of: { toString(radix: number): string } | undefined): string | null {
  try {
    return of ? of.toString(16) : null;
  } catch {
    return null;
  }
}

/** The user ID attribute (RFC 4519 "uid"): on a Pass Type ID certificate, the pass type id. */
const OID_UID = "0.9.2342.19200300.100.1.1";
/** organizationalUnitName: on a Pass Type ID certificate, the team id. */
const OID_OU = "2.5.4.11";

/**
 * forge's own words when it cannot check a signature of this kind at all
 * (a digest or padding it does not know), as opposed to one that is wrong.
 * Only these let the issuer be taken from the names alone.
 */
const UNCHECKABLE =
  /^(Could not compute certificate digest\. Unknown signature OID\.|Unsupported MGF function\.|Unsupported MGF hash function\.|Unsupported RSASSA-PSS hash function\.)$/;

/** Every value of one attribute in a subject, as text; null when one is not text. */
function attributeValues(name: ForgeName | undefined, oid: string): string[] | null {
  const values: string[] = [];
  for (const attribute of name?.attributes ?? []) {
    if (attribute.type !== oid) continue;
    if (typeof attribute.value !== "string") return null;
    values.push(attribute.value);
  }
  return values;
}

/** True when every value of the attribute is `expected`, and there is one. */
function namesOnly(name: ForgeName | undefined, oid: string, expected: string): boolean {
  const values = attributeValues(name, oid);
  return expected !== "" && values !== null && values.length > 0 && values.every((v) => v === expected);
}

/**
 * Whether `wwdr` issued `cert`: forge's verify checks that the issuer is
 * WWDR's subject and then the signature with WWDR's public key, and must
 * say true. A signature that does not check out (false, or a throw: forge
 * throws on most wrong signatures) is a no. Only when forge cannot check a
 * signature of that kind at all is the issuer taken from the names: the
 * certificate's issuer hash must be WWDR's subject hash.
 */
function issuedBy(wwdr: ForgeCertificate, cert: ForgeCertificate): boolean {
  const sameName = typeof cert.issuer?.hash === "string" && cert.issuer.hash !== "" && cert.issuer.hash === wwdr.subject?.hash;
  if (!sameName || typeof wwdr.verify !== "function") return false;
  try {
    return wwdr.verify(cert) === true;
  } catch (err) {
    const message = err !== null && typeof err === "object" ? (err as { message?: unknown }).message : undefined;
    return typeof message === "string" && UNCHECKABLE.test(message);
  }
}

/** A date's time, or NaN for anything that is not a date. */
function timeOf(d: unknown): number {
  return d !== null && typeof d === "object" && typeof (d as Date).getTime === "function" ? (d as Date).getTime() : NaN;
}

/** Whether `at` falls within the certificate's validity. NaN anywhere compares false, so a date that does not read is a no. */
function inDate(cert: ForgeCertificate, at: Date): boolean {
  const t = timeOf(at);
  return timeOf(cert.validity?.notBefore) <= t && t <= timeOf(cert.validity?.notAfter);
}

/**
 * Whether `cert` with `key` is the club's Pass Type ID identity: the key
 * is the certificate's own, WWDR issued it, its subject names this pass
 * type (UID) and this team (OU), and it is in date at `at`.
 */
function isPassIdentity(cert: unknown, key: unknown, wwdr: ForgeCertificate, pems: SignerPems, at: Date): boolean {
  if (!cert || !key) return false;
  const c = cert as ForgeCertificate;
  // A key that is not the certificate's own would sign a card Wallet
  // refuses without saying why; say it here instead.
  const certN = modulus(c.publicKey?.n);
  const keyN = modulus((key as ForgePrivateKey).n);
  if (!certN || !keyN || certN !== keyN) return false;
  return (
    namesOnly(c.subject, OID_UID, pems.passTypeId) &&
    namesOnly(c.subject, OID_OU, pems.teamId) &&
    inDate(c, at) &&
    issuedBy(wwdr, c)
  );
}

/**
 * Every certificate and key pair out of a .p12, to be tried in turn: a
 * Keychain export may carry more than one certificate, and a renewal
 * export more than one identity (the old and the new, each with its key).
 */
function p12Pairs(forge: ForgeLike, base64: string, password: string): { cert: unknown; key: unknown }[] {
  const oids = forge.pki.oids;
  const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.decode64(base64)), false, password) as ForgePkcs12;
  const bags = (type: string): ForgeBag[] => p12.getBags({ bagType: type })[type] ?? [];
  const certs = bags(oids.certBag).map((b) => b.cert).filter(Boolean);
  const keys = [...bags(oids.pkcs8ShroudedKeyBag), ...bags(oids.keyBag)].map((b) => b.key).filter(Boolean);
  return keys.flatMap((key) => certs.map((cert) => ({ cert, key })));
}

/**
 * The pass certificate, the WWDR certificate and the key, read and
 * checked; or a SignerError. From a .p12, the first pair that is the
 * club's Pass Type ID identity at `at` is the one used.
 */
function readSigner(forge: ForgeLike, pems: SignerPems, at: Date): { cert: unknown; wwdr: unknown; key: unknown } {
  let found: { cert: unknown; wwdr: unknown; key: unknown } | null = null;
  try {
    const wwdr = forge.pki.certificateFromPem(pems.wwdrCertPem) as ForgeCertificate | null;
    if (wwdr) {
      const pairs = pems.signerP12Base64
        ? p12Pairs(forge, pems.signerP12Base64, pems.signerP12Password ?? "")
        : [{ cert: forge.pki.certificateFromPem(pems.signerCertPem), key: forge.pki.decryptRsaPrivateKey(pems.signerKeyPem, pems.signerKeyPassword) }];
      const pair = pairs.find(({ cert, key }) => isPassIdentity(cert, key, wwdr, pems, at));
      if (pair) found = { cert: pair.cert, wwdr, key: pair.key };
    }
  } catch {
    throw new SignerError();
  }
  if (!found) throw new SignerError();
  return found;
}

/**
 * The DER bytes of a detached PKCS#7 SignedData over `manifest`, signed
 * with the pass certificate's key once it is found to be the club's Pass
 * Type ID identity at `signingTime`: certificates [WWDR, pass certificate],
 * digest SHA-256, signed attributes content type (data), signing time and
 * message digest. The attributes are given in DER order (each encodes
 * shorter than the next), so the signed SET is the one a verifier rebuilds.
 */
export function signManifest(forge: ForgeLike, manifest: Uint8Array, pems: SignerPems, signingTime: Date): Uint8Array {
  const { cert, wwdr, key } = readSigner(forge, pems, signingTime);
  const oids = forge.pki.oids;
  const p7 = forge.pkcs7.createSignedData() as ForgeSignedData;
  // A byte buffer, not a string: forge would re-encode a string as UTF-8.
  p7.content = forge.util.createBuffer(binaryString(manifest));
  p7.addCertificate(wwdr);
  p7.addCertificate(cert);
  p7.addSigner({
    key,
    certificate: cert,
    digestAlgorithm: oids.sha256,
    authenticatedAttributes: [
      { type: oids.contentType, value: oids.data },
      { type: oids.signingTime, value: signingTime },
      { type: oids.messageDigest },
    ],
  });
  p7.sign({ detached: true });
  return bytesOf(forge.asn1.toDer(p7.toAsn1()).getBytes());
}
