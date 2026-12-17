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
// Nothing here ever puts a PEM, a key or the password into an error or a
// log: an unreadable certificate or key is a SignerError, whose message is
// fixed.

/** One certificate, as node-forge reads it: only the public key's modulus is looked at. */
interface ForgeCertificate {
  publicKey?: { n?: { toString(radix: number): string } };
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
 * WWDR is Apple's intermediate, always a PEM.
 */
export interface SignerPems {
  signerP12Base64?: string;
  signerP12Password?: string;
  signerCertPem: string;
  signerKeyPem: string;
  signerKeyPassword: string;
  wwdrCertPem: string;
}

/** The certificate or the key could not be read, or they do not belong together. The message never holds either. */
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

/**
 * The pass certificate and its key out of a .p12: every certificate and
 * every key in it is read, and the certificate kept is the one whose public
 * key the key belongs to (a Keychain export may carry more than one
 * certificate). Either one missing: a SignerError.
 */
function readP12(forge: ForgeLike, base64: string, password: string): { cert: unknown; key: unknown } {
  const oids = forge.pki.oids;
  const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.decode64(base64)), false, password) as ForgePkcs12;
  const bags = (type: string): ForgeBag[] => p12.getBags({ bagType: type })[type] ?? [];
  const certs = bags(oids.certBag).map((b) => b.cert).filter(Boolean);
  const keys = [...bags(oids.pkcs8ShroudedKeyBag), ...bags(oids.keyBag)].map((b) => b.key).filter(Boolean);
  for (const key of keys) {
    const keyN = modulus((key as ForgePrivateKey).n);
    const cert = certs.find((c) => keyN !== null && modulus((c as ForgeCertificate).publicKey?.n) === keyN);
    if (cert) return { cert, key };
  }
  throw new SignerError();
}

/** The pass certificate, the WWDR certificate and the key, read; or a SignerError. */
function readSigner(forge: ForgeLike, pems: SignerPems): { cert: unknown; wwdr: unknown; key: unknown } {
  let cert: unknown;
  let wwdr: unknown;
  let key: unknown;
  try {
    if (pems.signerP12Base64) {
      ({ cert, key } = readP12(forge, pems.signerP12Base64, pems.signerP12Password ?? ""));
    } else {
      cert = forge.pki.certificateFromPem(pems.signerCertPem);
      key = forge.pki.decryptRsaPrivateKey(pems.signerKeyPem, pems.signerKeyPassword);
    }
    wwdr = forge.pki.certificateFromPem(pems.wwdrCertPem);
  } catch {
    throw new SignerError();
  }
  if (!cert || !wwdr || !key) throw new SignerError();
  // A key that is not the certificate's own would sign a card Wallet refuses
  // without saying why; say it here instead.
  const certN = modulus((cert as ForgeCertificate).publicKey?.n);
  const keyN = modulus((key as ForgePrivateKey).n);
  if (!certN || !keyN || certN !== keyN) throw new SignerError();
  return { cert, wwdr, key };
}

/**
 * The DER bytes of a detached PKCS#7 SignedData over `manifest`, signed
 * with the pass certificate's key: certificates [WWDR, pass certificate],
 * digest SHA-256, signed attributes content type (data), signing time and
 * message digest. The attributes are given in DER order (each encodes
 * shorter than the next), so the signed SET is the one a verifier rebuilds.
 */
export function signManifest(forge: ForgeLike, manifest: Uint8Array, pems: SignerPems, signingTime: Date): Uint8Array {
  const { cert, wwdr, key } = readSigner(forge, pems);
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
