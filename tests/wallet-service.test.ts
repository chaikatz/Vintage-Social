import { createHmac, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import {
  applePassToken,
  httpDate,
  logLines,
  notModifiedSince,
  parseWalletRoute,
  pushTokenFrom,
  sameToken,
  updatedAnswer,
} from "../supabase/functions/wallet/logic";

/**
 * The wallet function (supabase/functions/wallet): Apple's PassKit web
 * service for the key cards. Wallet registers a device for a card's
 * changes, unregisters it, asks which cards changed, fetches a card's
 * latest version and sends its log. Build 76 keeps the registrations and
 * serves the latest card; pushing a change is build 77's.
 */

const root = path.resolve(import.meta.dirname, "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const noComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const SERIAL = "6f1c1a52-2f4a-4c55-9a39-0b9f2b1f0c11";
const TYPE = "pass.com.vintage.social.key";
const DEVICE = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
const PREFIXES = ["", "/wallet", "/functions/v1/wallet"];

describe("parseWalletRoute", () => {
  it("reads every route, with or without the function's prefixes", () => {
    for (const p of PREFIXES) {
      expect(parseWalletRoute("POST", `${p}/v1/devices/${DEVICE}/registrations/${TYPE}/${SERIAL}`, ""), p).toEqual({
        kind: "register",
        device: DEVICE,
        passTypeId: TYPE,
        serial: SERIAL,
      });
      expect(parseWalletRoute("DELETE", `${p}/v1/devices/${DEVICE}/registrations/${TYPE}/${SERIAL}`, ""), p).toEqual({
        kind: "unregister",
        device: DEVICE,
        passTypeId: TYPE,
        serial: SERIAL,
      });
      expect(parseWalletRoute("GET", `${p}/v1/devices/${DEVICE}/registrations/${TYPE}`, ""), p).toEqual({
        kind: "updated",
        device: DEVICE,
        passTypeId: TYPE,
        since: null,
      });
      expect(parseWalletRoute("GET", `${p}/v1/passes/${TYPE}/${SERIAL}`, ""), p).toEqual({ kind: "latest", passTypeId: TYPE, serial: SERIAL });
      expect(parseWalletRoute("POST", `${p}/v1/log`, ""), p).toEqual({ kind: "log" });
    }
  });

  it("decodes each segment, and takes a serial in capitals as the same serial", () => {
    expect(parseWalletRoute("GET", `/v1/passes/pass.com.vintage%2Esocial.key/${SERIAL.toUpperCase()}`, "")).toEqual({
      kind: "latest",
      passTypeId: TYPE,
      serial: SERIAL,
    });
  });

  it("refuses other methods", () => {
    expect(parseWalletRoute("GET", `/v1/devices/${DEVICE}/registrations/${TYPE}/${SERIAL}`, "")).toBeNull();
    expect(parseWalletRoute("PUT", `/v1/devices/${DEVICE}/registrations/${TYPE}/${SERIAL}`, "")).toBeNull();
    expect(parseWalletRoute("POST", `/v1/devices/${DEVICE}/registrations/${TYPE}`, "")).toBeNull();
    expect(parseWalletRoute("DELETE", `/v1/passes/${TYPE}/${SERIAL}`, "")).toBeNull();
    expect(parseWalletRoute("GET", "/v1/log", "")).toBeNull();
    expect(parseWalletRoute("OPTIONS", "/v1/log", "")).toBeNull();
  });

  it("refuses other paths, empty segments, bad escapes, a long device id and a serial that is not a uuid", () => {
    for (const p of [
      "/",
      "",
      "/v1",
      "/v2/log",
      "/v1/log/",
      "/v1//log",
      "/wallet",
      "/functions/v1/wallet",
      "/other/v1/log",
      "/wallet/wallet/v1/log",
      `/v1/devices/${DEVICE}/registrations/${TYPE}/${SERIAL}/more`,
      `/v1/devices//registrations/${TYPE}/${SERIAL}`,
      `/v1/devices/${DEVICE}/registrations//${SERIAL}`,
      `/v1/devices/${DEVICE}/registration/${TYPE}/${SERIAL}`,
      `/v1/devices/${DEVICE}/registrations/${TYPE}/14`,
      `/v1/devices/${DEVICE}/registrations/${TYPE}/not-a-uuid`,
      `/v1/devices/${"d".repeat(129)}/registrations/${TYPE}/${SERIAL}`,
      `/v1/devices/%E0%A4%A/registrations/${TYPE}/${SERIAL}`,
      `/v1/passes/${TYPE}`,
      `/v1/passes/${TYPE}/${SERIAL}/x`,
      `/v1/passes//${SERIAL}`,
      `/v1/passes/${TYPE}/${SERIAL}0`,
    ]) {
      for (const m of ["GET", "POST", "DELETE"]) expect(parseWalletRoute(m, p, ""), `${m} ${p}`).toBeNull();
    }
    // A device id at the table's limit is still one.
    expect(parseWalletRoute("POST", `/v1/devices/${"d".repeat(128)}/registrations/${TYPE}/${SERIAL}`, "")).toMatchObject({ kind: "register" });
  });

  it("takes passesUpdatedSince only when it is a tag the function gave out", () => {
    const since = (search: string) => {
      const r = parseWalletRoute("GET", `/v1/devices/${DEVICE}/registrations/${TYPE}`, search);
      return r && r.kind === "updated" ? r.since : "not a route";
    };
    expect(since("?passesUpdatedSince=2026-12-20T18:30:00.123456+00:00")).toBe("2026-12-20T18:30:00.123456+00:00");
    expect(since("?passesUpdatedSince=2026-12-20T18%3A30%3A00.123456%2B00%3A00")).toBe("2026-12-20T18:30:00.123456+00:00");
    expect(since("?passesUpdatedSince=2026-12-20T18:30:00Z")).toBe("2026-12-20T18:30:00Z");
    expect(since("?passesUpdatedSince=2026-12-20%2018:30:00+00")).toBe("2026-12-20 18:30:00+00");
    expect(since("?x=1&passesUpdatedSince=2026-12-20T18:30:00-0500")).toBe("2026-12-20T18:30:00-0500");
    expect(since("passesUpdatedSince=2026-12-20T18:30:00Z")).toBe("2026-12-20T18:30:00Z");
    for (const bad of ["", "?", "?passesUpdatedSince=", "?passesUpdatedSince=yesterday", "?passesUpdatedSince=1734719400",
      "?passesUpdatedSince=2026-12-20", "?passesUpdatedSince=%E0%A4%A", "?passesUpdatedSince=2026-12-20T18:30:00Z;drop",
      "?passesupdatedsince=2026-12-20T18:30:00Z"]) {
      expect(since(bad), bad).toBeNull();
    }
  });
});

describe("the card's token and the dates", () => {
  it("applePassToken: case-insensitive ApplePass, trimmed", () => {
    expect(applePassToken("ApplePass abc123")).toBe("abc123");
    expect(applePassToken("applepass   abc123 ")).toBe("abc123");
    expect(applePassToken("APPLEPASS abc123")).toBe("abc123");
    for (const none of [null, undefined, "", "ApplePass", "ApplePass  ", "Bearer abc123", "abc123", "ApplePass a b"]) {
      expect(applePassToken(none), String(none)).toBeNull();
    }
  });

  it("sameToken: equal only when every character is, and false on a length mismatch", () => {
    const t = "a".repeat(64);
    expect(sameToken(t, t)).toBe(true);
    expect(sameToken(t, "a".repeat(63) + "b")).toBe(false);
    expect(sameToken(t, "b" + "a".repeat(63))).toBe(false);
    expect(sameToken(t, t.slice(1))).toBe(false);
    expect(sameToken("", "")).toBe(true);
  });

  it("httpDate: RFC 7231's form", () => {
    expect(httpDate("2026-12-20T18:30:05.123456+00:00")).toBe("Sun, 20 Dec 2026 18:30:05 GMT");
    expect(httpDate("2026-12-20T19:30:05+01:00")).toBe("Sun, 20 Dec 2026 18:30:05 GMT");
  });

  it("notModifiedSince: to the second, and a date that does not read is a change", () => {
    const updated = "2026-12-20T18:30:05.900000+00:00";
    expect(notModifiedSince("Sun, 20 Dec 2026 18:30:05 GMT", updated)).toBe(true);
    expect(notModifiedSince("Sun, 20 Dec 2026 18:30:06 GMT", updated)).toBe(true);
    expect(notModifiedSince("Sun, 20 Dec 2026 18:30:04 GMT", updated)).toBe(false);
    expect(notModifiedSince(httpDate(updated), updated)).toBe(true);
    expect(notModifiedSince(null, updated)).toBe(false);
    expect(notModifiedSince("", updated)).toBe(false);
    expect(notModifiedSince("yesterday", updated)).toBe(false);
    expect(notModifiedSince("Sun, 20 Dec 2026 18:30:05 GMT", "not a date")).toBe(false);
  });
});

describe("the bodies Wallet sends", () => {
  it("pushTokenFrom: a token of 1 to 256 characters", () => {
    expect(pushTokenFrom({ pushToken: "abc" })).toBe("abc");
    expect(pushTokenFrom({ pushToken: " abc " })).toBe("abc");
    expect(pushTokenFrom({ pushToken: "x".repeat(256) })).toBe("x".repeat(256));
    for (const bad of [null, undefined, "abc", [], {}, { pushToken: "" }, { pushToken: "  " }, { pushToken: 12 }, { pushToken: "x".repeat(257) }]) {
      expect(pushTokenFrom(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("logLines: at most twenty, each at most 300 characters, with no control characters", () => {
    expect(logLines({ logs: ["one", "two"] })).toEqual(["one", "two"]);
    expect(logLines({ logs: Array.from({ length: 30 }, (_, i) => `line ${i}`) })).toHaveLength(20);
    expect(logLines({ logs: ["x".repeat(500)] })[0]).toHaveLength(300);
    expect(logLines({ logs: ["a\nwallet: forged\r\tline\u0000\u001b[31m\u2028end"] })).toEqual(["a wallet: forged line [31m end"]);
    expect(logLines({ logs: [12, null, "kept", { a: 1 }, "   "] })).toEqual(["kept"]);
    for (const none of [null, undefined, "logs", {}, { logs: "one" }, { logs: null }]) expect(logLines(none)).toEqual([]);
  });

  it("updatedAnswer: the serials and the tag, or 204 when none changed", () => {
    expect(updatedAnswer({ serials: [SERIAL], last_updated: "2026-12-20T18:30:00.123456+00:00" })).toEqual({
      status: 200,
      body: { serialNumbers: [SERIAL], lastUpdated: "2026-12-20T18:30:00.123456+00:00" },
    });
    expect(updatedAnswer({ serials: [], last_updated: "2026-12-20T18:30:00+00:00" })).toEqual({ status: 204, body: null });
    expect(updatedAnswer({ serials: null, last_updated: null })).toEqual({ status: 204, body: null });
    expect(updatedAnswer(null)).toEqual({ status: 204, body: null });
  });

  it("a tag the function gives out is one it takes back", () => {
    const answer = updatedAnswer({ serials: [SERIAL], last_updated: "2026-12-20T18:30:00.123456+00:00" });
    const tag = answer.body!.lastUpdated;
    const r = parseWalletRoute("GET", `/v1/devices/${DEVICE}/registrations/${TYPE}`, `?passesUpdatedSince=${tag}`);
    expect(r).toMatchObject({ kind: "updated", since: tag });
    const encoded = parseWalletRoute("GET", `/v1/devices/${DEVICE}/registrations/${TYPE}`, `?passesUpdatedSince=${encodeURIComponent(tag)}`);
    expect(encoded).toMatchObject({ kind: "updated", since: tag });
  });
});

describe("the wallet function", () => {
  const source = read("supabase/functions/wallet/index.ts");
  const code = noComments(source);
  const serve = code.slice(code.indexOf("Deno.serve("));

  it("is not ready without the secrets, the database key and the address, before it reads the route", () => {
    const env = serve.indexOf("walletConfig((name) => Deno.env.get(name))");
    expect(env).toBeGreaterThan(0);
    expect(serve.indexOf("return empty(503);")).toBeGreaterThan(env);
    expect(serve.indexOf("return empty(503);")).toBeLessThan(serve.indexOf("parseWalletRoute("));
    expect(serve).toContain('if (dbKey.kind === "none" || !serviceUrl)');
  });

  it("answers 404 for an unknown route or another pass type, before the card's token is checked", () => {
    expect(serve).toContain("if (!route) return empty(404);");
    const typeCheck = serve.indexOf("if (route.passTypeId !== config.passTypeId) return empty(404);");
    expect(typeCheck).toBeGreaterThan(serve.indexOf("if (!route) return empty(404);"));
    expect(typeCheck).toBeLessThan(serve.indexOf("applePassToken("));
  });

  it("checks the card's own token before each read or write about that card", () => {
    const check = serve.indexOf("if (!given || !sameToken(given, expected)) return empty(401);");
    expect(check).toBeGreaterThan(0);
    expect(serve).toContain('if (route.kind === "register" || route.kind === "unregister" || route.kind === "latest") {');
    expect(serve).toContain("const expected = await authenticationToken(config.authSecret, route.serial);");
    for (const rpc of ['rpc("wallet_register"', 'rpc("wallet_unregister"', 'rpc("wallet_key_by_serial"', 'rpc("wallet_updated_serials"']) {
      expect(serve.indexOf(rpc), rpc).toBeGreaterThan(check);
    }
    // The only route that reads without a card's token is the list of changes, which says only serials.
    expect(serve.indexOf('rpc("wallet_updated_serials"')).toBeGreaterThan(serve.indexOf('case "updated"'));
  });

  it("answers registrations, changes and cards as Apple asks", () => {
    expect(code).toContain('if (data === "created") return empty(201);');
    expect(code).toContain('if (data === "exists") return empty(200);');
    expect(code).toMatch(/const pushToken = pushTokenFrom\(body\);\s+if \(!pushToken\) return empty\(400\);/);
    expect(code).toContain("if (answer.status === 204) return empty(204);");
    expect(code).toContain('if (notModifiedSince(req.headers.get("If-Modified-Since"), key.pass_updated_at)) {');
    expect(code).toContain('headers: { "Content-Type": "application/vnd.apple.pkpass", "Last-Modified": lastModified }');
    expect(code).toMatch(/if \(data === null \|\| data === undefined\) return empty\(404\);/);
    expect(code).toContain('for (const line of logLines(body)) console.log("wallet: device says: " + line);');
  });

  it("reads no table, and 0057's absence is 503", () => {
    expect(code).not.toMatch(/\.from\(/);
    expect(code).toMatch(/if \(rpcMissing\(error\)\) \{[^}]*return empty\(503\);/);
  });

  it("imports its own logic and wallet-pass's, with Deno's endings", () => {
    for (const spec of ['"./logic.ts"', '"../wallet-pass/logic.ts"', '"../wallet-pass/sign.ts"', '"../wallet-pass/images.ts"', '"npm:node-forge@1.4.0"', '"npm:@supabase/supabase-js@2"']) {
      expect(code, spec).toContain(`from ${spec};`);
    }
  });

  it("logs no device id, push token, door code or name: only fixed words and the device's own log lines", () => {
    // Every console call's argument, with its string literals taken out: what is left are the names it logs.
    const sf = ts.createSourceFile("index.ts", source, ts.ScriptTarget.Latest, true);
    const logged: string[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && /^console\.(log|warn|error)$/.test(node.expression.getText(sf))) {
        const strip = (n: ts.Node): string =>
          ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) ? "" : n.getChildren(sf).length ? n.getChildren(sf).map(strip).join(" ") : n.getText(sf);
        logged.push(node.arguments.map(strip).join(" "));
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    expect(logged.length).toBeGreaterThanOrEqual(8);
    for (const l of logged) {
      expect(l).not.toMatch(/\bdevice\b|pushToken|push_token|door_code|full_name|username|serial|\berr\b|\berror\b|body|req\b|config/i);
    }
    // The one value logged is a device's own log line, cleaned by logLines.
    expect(logged.filter((l) => /\bline\b/.test(l))).toHaveLength(1);
  });
});

describe("wallet/logic.ts", () => {
  it("imports nothing and reads no environment", () => {
    const src = read("supabase/functions/wallet/logic.ts");
    expect(src).not.toMatch(/^\s*import\s/m);
    expect(src).not.toMatch(/Deno\./);
  });
});

// ---------------------------------------------------------------------------
// the function, run: index.ts bundled with esbuild and served by a stand-in Deno
// ---------------------------------------------------------------------------

type Handler = (req: Request) => Promise<Response>;
type Rpc = (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;

/**
 * The function's index.ts as Deno would run it: bundled, with
 * npm:@supabase/supabase-js@2 replaced by a stand-in client whose rpc is
 * `rpc()`, and npm:node-forge@1.4.0 by node_modules' 1.4.0. Its
 * Deno.serve handler is returned. `env` is read as the function reads it.
 */
async function serveFunction(entry: string, env: Record<string, string | undefined>, rpc: () => Rpc): Promise<Handler> {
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
    client: () => ({ auth: { getUser: async () => ({ data: { user: null }, error: { status: 401 } }) }, rpc: (n: string, a: Record<string, unknown>) => rpc()(n, a) }),
  };
  const text = result.outputFiles[0].text + `\n// ${Math.random()}`;
  await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(text).toString("base64")}`);
  if (!handler) throw new Error("index.ts did not call Deno.serve");
  return handler;
}

/**
 * A stand-in "WWDR" authority and a pass certificate it signs, made in
 * memory for the run, with the UID (pass type id) and OU (team id) a real
 * Pass Type ID certificate carries; and, for the refusals, certificates
 * for the same key the signer must not take: an "Apple Development" one,
 * an expired one, and one another authority issued.
 */
function testSigner(): { cert: string; key: string; password: string; wwdr: string; wrongCerts: Record<string, string> } {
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
  const cert = (pub: unknown, subject: unknown[], issuer: unknown[], signer: unknown, serial: string, from = -hour, to = hour) => {
    const c = forge.pki.createCertificate();
    c.publicKey = pub;
    c.serialNumber = serial;
    c.validity.notBefore = new Date(Date.now() + from);
    c.validity.notAfter = new Date(Date.now() + to);
    c.setSubject(subject);
    c.setIssuer(issuer);
    c.sign(signer, forge.md.sha256.create());
    return forge.pki.certificateToPem(c);
  };
  const caName = [{ name: "commonName", value: "Test WWDR" }];
  const UID = "0.9.2342.19200300.100.1.1";
  const passName = [
    { type: UID, value: TYPE },
    { name: "commonName", value: `Pass Type ID: ${TYPE}` },
    { shortName: "OU", value: "TEAMID0000" },
  ];
  return {
    wwdr: cert(ca.pub, caName, caName, ca.priv, "01"),
    cert: cert(pass.pub, passName, caName, ca.priv, "02"),
    key: forge.pki.encryptRsaPrivateKey(pass.priv, "run-password", { algorithm: "aes256" }),
    password: "run-password",
    wrongCerts: {
      development: cert(
        pass.pub,
        [
          { type: UID, value: "8A3F2B7C91" },
          { name: "commonName", value: "Apple Development: Ana Duarte (8A3F2B7C91)" },
          { shortName: "OU", value: "TEAMID0000" },
        ],
        caName,
        ca.priv,
        "03",
      ),
      expired: cert(pass.pub, passName, caName, ca.priv, "04", -48 * hour, -24 * hour),
      "another authority": cert(pass.pub, passName, [{ name: "commonName", value: "Another Authority" }], other.priv, "05"),
    },
  };
}

/** One stored entry of a zip, found by its local header. */
function zipEntry(zip: Uint8Array, name: string): Buffer | null {
  const b = Buffer.from(zip);
  let at = 0;
  while (b.readUInt32LE(at) === 0x04034b50) {
    const size = b.readUInt32LE(at + 18);
    const nameLength = b.readUInt16LE(at + 26);
    const extra = b.readUInt16LE(at + 28);
    const start = at + 30 + nameLength + extra;
    if (b.toString("latin1", at + 30, at + 30 + nameLength) === name) return b.subarray(start, start + size);
    at = start + size;
  }
  return null;
}

describe("the wallet function, run", () => {
  const signer = testSigner();
  const SECRET = "auth-secret-for-the-run";
  const token = createHmac("sha256", SECRET).update(SERIAL).digest("hex");
  const CODE = "VK1" + "0123456789ABCDEF".repeat(4);
  const KEY = {
    id: SERIAL,
    key_no: 14,
    issued_at: "2026-12-20T18:30:00.123456+00:00",
    door_code: CODE,
    full_name: "Ana Duarte",
    username: "ana",
    live: true,
    pass_updated_at: "2026-12-21T09:00:00.500000+00:00",
  };
  const readyEnv = (): Record<string, string | undefined> => ({
    SUPABASE_URL: "https://proj.supabase.co",
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_stand_in" }),
    WALLET_PASS_TYPE_ID: TYPE,
    WALLET_TEAM_ID: "TEAMID0000",
    WALLET_SIGNER_CERT_PEM: signer.cert,
    WALLET_SIGNER_KEY_PEM: signer.key,
    WALLET_SIGNER_KEY_PASSWORD: signer.password,
    WALLET_WWDR_CERT_PEM: signer.wwdr,
    WALLET_AUTH_SECRET: SECRET,
  });
  let env = readyEnv();
  let calls: { name: string; args: Record<string, unknown> }[] = [];
  let answers: Record<string, { data: unknown; error: unknown }> = {};
  const reset = () => {
    env = readyEnv();
    calls = [];
    answers = {
      wallet_register: { data: "created", error: null },
      wallet_unregister: { data: true, error: null },
      wallet_updated_serials: { data: { serials: [SERIAL], last_updated: KEY.pass_updated_at }, error: null },
      wallet_key_by_serial: { data: KEY, error: null },
    };
  };
  reset();
  const rpc: Rpc = async (name, args) => {
    calls.push({ name, args });
    return answers[name] ?? { data: null, error: { code: "PGRST202" } };
  };
  const handler = serveFunction("supabase/functions/wallet/index.ts", new Proxy({}, { get: (_t, n: string) => env[n] }), () => rpc);
  const ask = async (method: string, p: string, init: { auth?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
    const headers: Record<string, string> = { ...(init.headers ?? {}) };
    if (init.auth !== undefined) headers.Authorization = init.auth;
    const body = init.body === undefined ? undefined : typeof init.body === "string" ? init.body : JSON.stringify(init.body);
    return (await handler)(new Request(`https://proj.supabase.co${p}`, { method, headers, body }));
  };
  const reg = `/wallet/v1/devices/${DEVICE}/registrations/${TYPE}/${SERIAL}`;

  it("registers a device with the card's token: 201, then 200, and 404 for a card it does not know", async () => {
    reset();
    const first = await ask("POST", reg, { auth: `ApplePass ${token}`, body: { pushToken: "f00d" } });
    expect(first.status).toBe(201);
    expect(calls).toEqual([{ name: "wallet_register", args: { p_device: DEVICE, p_push_token: "f00d", p_serial: SERIAL } }]);
    answers.wallet_register = { data: "exists", error: null };
    expect((await ask("POST", reg, { auth: `ApplePass ${token}`, body: { pushToken: "f00d" } })).status).toBe(200);
    answers.wallet_register = { data: "unknown", error: null };
    expect((await ask("POST", reg, { auth: `ApplePass ${token}`, body: { pushToken: "f00d" } })).status).toBe(404);
  });

  it("refuses a registration without the card's own token, before the database is asked", async () => {
    reset();
    for (const auth of [undefined, "", `ApplePass ${"0".repeat(64)}`, `Bearer ${token}`, `ApplePass ${token.slice(1)}`]) {
      expect((await ask("POST", reg, { auth, body: { pushToken: "f00d" } })).status, String(auth)).toBe(401);
      expect((await ask("DELETE", reg, { auth })).status, String(auth)).toBe(401);
      expect((await ask("GET", `/v1/passes/${TYPE}/${SERIAL}`, { auth })).status, String(auth)).toBe(401);
    }
    // Another card's token is not this one's.
    const other = createHmac("sha256", SECRET).update("7f1c1a52-2f4a-4c55-9a39-0b9f2b1f0c11").digest("hex");
    expect((await ask("POST", reg, { auth: `ApplePass ${other}`, body: { pushToken: "f00d" } })).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("answers 400 to a registration without a push token", async () => {
    reset();
    for (const body of ["not json", {}, { pushToken: "" }, { pushToken: "x".repeat(257) }]) {
      expect((await ask("POST", reg, { auth: `ApplePass ${token}`, body })).status, JSON.stringify(body)).toBe(400);
    }
    expect(calls).toEqual([]);
  });

  it("unregisters: 200", async () => {
    reset();
    expect((await ask("DELETE", `/functions/v1/wallet/v1/devices/${DEVICE}/registrations/${TYPE}/${SERIAL}`, { auth: `ApplePass ${token}` })).status).toBe(200);
    expect(calls).toEqual([{ name: "wallet_unregister", args: { p_device: DEVICE, p_serial: SERIAL } }]);
  });

  it("lists the changed cards with the tag to ask with next, or 204", async () => {
    reset();
    const res = await ask("GET", `/v1/devices/${DEVICE}/registrations/${TYPE}?passesUpdatedSince=2026-12-20T00:00:00+00:00`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ serialNumbers: [SERIAL], lastUpdated: KEY.pass_updated_at });
    expect(calls).toEqual([{ name: "wallet_updated_serials", args: { p_device: DEVICE, p_since: "2026-12-20T00:00:00+00:00" } }]);
    answers.wallet_updated_serials = { data: { serials: [], last_updated: null }, error: null };
    expect((await ask("GET", `/v1/devices/${DEVICE}/registrations/${TYPE}`)).status).toBe(204);
    expect(calls[1].args).toEqual({ p_device: DEVICE, p_since: null });
  });

  it("sends the latest card, signed; 304 when Wallet has it; voided once the key is not live", async () => {
    reset();
    const res = await ask("GET", `/v1/passes/${TYPE}/${SERIAL}`, { auth: `ApplePass ${token}` });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/vnd.apple.pkpass");
    expect(res.headers.get("Last-Modified")).toBe("Mon, 21 Dec 2026 09:00:00 GMT");
    const zip = new Uint8Array(await res.arrayBuffer());
    const pass = JSON.parse(zipEntry(zip, "pass.json")!.toString("utf8"));
    expect(pass).toMatchObject({ serialNumber: SERIAL, authenticationToken: token, webServiceURL: "https://proj.supabase.co/functions/v1/wallet" });
    expect(pass).not.toHaveProperty("voided");
    expect(zipEntry(zip, "signature")![0]).toBe(0x30);

    const again = await ask("GET", `/v1/passes/${TYPE}/${SERIAL}`, {
      auth: `ApplePass ${token}`,
      headers: { "If-Modified-Since": "Mon, 21 Dec 2026 09:00:00 GMT" },
    });
    expect(again.status).toBe(304);
    expect(again.headers.get("Last-Modified")).toBe("Mon, 21 Dec 2026 09:00:00 GMT");

    answers.wallet_key_by_serial = { data: { ...KEY, live: false, full_name: null, username: "" }, error: null };
    const voided = await ask("GET", `/v1/passes/${TYPE}/${SERIAL}`, { auth: `ApplePass ${token}` });
    expect(JSON.parse(zipEntry(new Uint8Array(await voided.arrayBuffer()), "pass.json")!.toString("utf8")).voided).toBe(true);

    answers.wallet_key_by_serial = { data: null, error: null };
    expect((await ask("GET", `/v1/passes/${TYPE}/${SERIAL}`, { auth: `ApplePass ${token}` })).status).toBe(404);
  });

  it("sends the latest card of a key numbered past the first hundred (0058), with the whole key and the later house line", async () => {
    reset();
    answers.wallet_key_by_serial = { data: { ...KEY, key_no: 1234 }, error: null };
    const res = await ask("GET", `/v1/passes/${TYPE}/${SERIAL}`, { auth: `ApplePass ${token}` });
    expect(res.status).toBe(200);
    const zip = new Uint8Array(await res.arrayBuffer());
    const pass = JSON.parse(zipEntry(zip, "pass.json")!.toString("utf8"));
    expect(pass.generic.primaryFields).toEqual([{ key: "key", label: "KEY", value: "Nº 1234" }]);
    expect(pass.generic.backFields.find((f: { key: string }) => f.key === "house").value).toBe(
      "Your key to VINTAGE. It is yours alone: show this card when you come.",
    );
    const thumbnail = zipEntry(zip, "thumbnail@3x.png")!;
    expect([thumbnail.readUInt32BE(16), thumbnail.readUInt32BE(20)]).toEqual([270, 180]);
  });

  it("answers 404 to another pass type and to paths it does not know, and asks nothing", async () => {
    reset();
    expect((await ask("POST", `/v1/devices/${DEVICE}/registrations/pass.other/${SERIAL}`, { auth: `ApplePass ${token}`, body: { pushToken: "f00d" } })).status).toBe(404);
    expect((await ask("GET", `/v1/passes/pass.other/${SERIAL}`, { auth: `ApplePass ${token}` })).status).toBe(404);
    expect((await ask("GET", "/v1/nothing")).status).toBe(404);
    expect(calls).toEqual([]);
  });

  it("writes the device's log lines, cleaned, and nothing else", async () => {
    reset();
    const said = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      expect((await ask("POST", "/v1/log", { body: { logs: ["Web service error for pass.test: 401\nforged"] } })).status).toBe(200);
      expect(said.mock.calls.map((c) => c.join(" "))).toEqual(["wallet: device says: Web service error for pass.test: 401 forged"]);
    } finally {
      said.mockRestore();
    }
  });

  it("is not ready (503, empty) without a secret or before 0057", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      reset();
      env.WALLET_AUTH_SECRET = "";
      const res = await ask("POST", reg, { auth: `ApplePass ${token}`, body: { pushToken: "f00d" } });
      expect(res.status).toBe(503);
      expect(await res.text()).toBe("");
      reset();
      answers = {};
      expect((await ask("POST", reg, { auth: `ApplePass ${token}`, body: { pushToken: "f00d" } })).status).toBe(503);
      expect((await ask("GET", `/v1/devices/${DEVICE}/registrations/${TYPE}`)).status).toBe(503);
      answers.wallet_key_by_serial = { data: null, error: { code: "57014" } };
      expect((await ask("GET", `/v1/passes/${TYPE}/${SERIAL}`, { auth: `ApplePass ${token}` })).status).toBe(500);
      for (const l of said.mock.calls.map((c) => c.join(" "))) expect(l).not.toMatch(new RegExp(`${DEVICE}|f00d|${CODE}|Ana|${SECRET}`));
    } finally {
      said.mockRestore();
    }
  });

  it("is not ready (503, empty) to send a card while the signer is not the club's Pass Type ID identity", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const wrong: [string, (e: Record<string, string | undefined>) => void][] = [
        ...Object.entries(signer.wrongCerts).map(([what, pem]): [string, (e: Record<string, string | undefined>) => void] => [what, (e) => (e.WALLET_SIGNER_CERT_PEM = pem)]),
        ["another team id", (e) => (e.WALLET_TEAM_ID = "OTHERTEAM1")],
        ["Apple's own WWDR, which did not issue the run's certificate", (e) => (e.WALLET_WWDR_CERT_PEM = undefined)],
      ];
      for (const [what, change] of wrong) {
        reset();
        change(env);
        const res = await ask("GET", `/v1/passes/${TYPE}/${SERIAL}`, { auth: `ApplePass ${token}` });
        expect(res.status, what).toBe(503);
        expect(await res.text(), what).toBe("");
      }
      expect(said.mock.calls.map((c) => c.join(" "))).toEqual(wrong.map(() => "wallet: the signer certificate or key could not be read"));
      // And the run's own identity still sends the card.
      reset();
      expect((await ask("GET", `/v1/passes/${TYPE}/${SERIAL}`, { auth: `ApplePass ${token}` })).status).toBe(200);
    } finally {
      said.mockRestore();
    }
  });
});
