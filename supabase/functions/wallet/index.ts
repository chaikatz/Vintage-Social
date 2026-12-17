// VINTAGE · wallet
//
// Apple's PassKit web service for the key cards wallet-pass makes. Every
// card names this function as its webServiceURL, so Apple's Wallet asks it:
//   POST   /v1/devices/{device}/registrations/{passTypeId}/{serial}
//            a device that holds the card asks to hear of its changes
//   DELETE /v1/devices/{device}/registrations/{passTypeId}/{serial}
//            it no longer does (the card was removed)
//   GET    /v1/devices/{device}/registrations/{passTypeId}?passesUpdatedSince=…
//            which of its cards changed since the tag it was given
//   GET    /v1/passes/{passTypeId}/{serial}
//            a card's latest version (voided once its key is lost or revoked)
//   POST   /v1/log
//            the device's own log lines, written to this function's log
//
// Build 76 keeps the registrations, so the club can reach every card later
// without asking a hundred members to add theirs again. It sends no pushes:
// telling a device that a card changed (APNs, with the pass certificate)
// is build 77's, with per-evening codes.
//
// Who may ask: Apple's Wallet. The routes about one card carry
// "Authorization: ApplePass <token>", the card's own token (HMAC of its
// serial under WALLET_AUTH_SECRET, logic.ts in wallet-pass), checked here
// before the database is asked anything. The platform's JWT check is off
// (supabase/config.toml): Wallet sends no Supabase key.
//
// The function reads no table itself; it calls 0057's service-role
// functions. It never logs a device id, a push token, a door code or a
// name. Until the five WALLET_* secrets, the database key and 0057 are all
// there, it answers 503 with nothing in the body. A card asked for while
// the signer is not the club's Pass Type ID identity (sign.ts: issued by
// the WWDR certificate in use, naming WALLET_PASS_TYPE_ID and
// WALLET_TEAM_ID, in date) is a 503 too; signManifest is handed the
// config, which carries both ids.
//
// Order: 0057, then this function, then wallet-pass:
//   npx supabase functions deploy wallet --project-ref <ref> --no-verify-jwt
// It imports wallet-pass's files, so it is deployed with the CLI, which
// bundles them. The way back: delete the function; cards in Wallet keep
// working at Reception, and simply hear of no changes.

import { createClient } from "npm:@supabase/supabase-js@2";
import forge from "npm:node-forge@1.4.0";
import {
  applePassToken,
  httpDate,
  logLines,
  notModifiedSince,
  parseWalletRoute,
  pushTokenFrom,
  sameToken,
  updatedAnswer,
} from "./logic.ts";
import {
  adminKey,
  authenticationToken,
  buildPkpass,
  passKeyFrom,
  rpcMissing,
  walletConfig,
  walletServiceUrl,
  withDeadline,
} from "../wallet-pass/logic.ts";
import { signManifest, SignerError, type ForgeLike } from "../wallet-pass/sign.ts";
import { passImages } from "../wallet-pass/images.ts";

/** How long one database request may take before it is given up on. */
const DB_TIMEOUT_MS = 10_000;

const dbKey = adminKey(Deno.env.get("SUPABASE_SECRET_KEYS"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
if (dbKey.kind === "secret") console.log("wallet: the database key is the project's secret key");
else if (dbKey.kind === "legacy") console.warn("wallet: no secret key, so the legacy service key, which stops working at the end of 2026");
else console.error("wallet: no database key: SUPABASE_SECRET_KEYS and SUPABASE_SERVICE_ROLE_KEY are both empty");

const admin = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  dbKey.key,
  { auth: { persistSession: false }, global: { fetch: withDeadline((url, init) => fetch(url, init), DB_TIMEOUT_MS) } },
);

Deno.serve(async (req) => {
  const ready = walletConfig((name) => Deno.env.get(name));
  const serviceUrl = walletServiceUrl(Deno.env.get("SUPABASE_URL"));
  if (!ready.ready) {
    console.error("wallet: not ready, missing " + ready.missing.join(", "));
    return empty(503);
  }
  if (dbKey.kind === "none" || !serviceUrl) {
    console.error("wallet: not ready, no database key or project address");
    return empty(503);
  }
  const config = ready.config;

  const url = new URL(req.url);
  const route = parseWalletRoute(req.method, url.pathname, url.search);
  if (!route) return empty(404);

  if (route.kind === "log") {
    let body: unknown = null;
    try {
      body = await req.json();
    } catch {
      body = null;
    }
    for (const line of logLines(body)) console.log("wallet: device says: " + line);
    return empty(200);
  }

  if (route.passTypeId !== config.passTypeId) return empty(404);

  // The routes about one card: its own token, before anything is read.
  if (route.kind === "register" || route.kind === "unregister" || route.kind === "latest") {
    const given = applePassToken(req.headers.get("Authorization"));
    const expected = await authenticationToken(config.authSecret, route.serial);
    if (!given || !sameToken(given, expected)) return empty(401);
  }

  try {
    switch (route.kind) {
      case "register": {
        let body: unknown = null;
        try {
          body = await req.json();
        } catch {
          return empty(400);
        }
        const pushToken = pushTokenFrom(body);
        if (!pushToken) return empty(400);
        const { data, error } = await admin.rpc("wallet_register", {
          p_device: route.device,
          p_push_token: pushToken,
          p_serial: route.serial,
        });
        if (error) return failed(error, "wallet: a registration could not be written");
        if (data === "created") return empty(201);
        if (data === "exists") return empty(200);
        return empty(404);
      }

      case "unregister": {
        const { error } = await admin.rpc("wallet_unregister", { p_device: route.device, p_serial: route.serial });
        if (error) return failed(error, "wallet: a registration could not be removed");
        return empty(200);
      }

      case "updated": {
        const { data, error } = await admin.rpc("wallet_updated_serials", { p_device: route.device, p_since: route.since });
        if (error) return failed(error, "wallet: the changed cards could not be read");
        const answer = updatedAnswer(data as { serials: string[] | null; last_updated: string | null } | null);
        if (answer.status === 204) return empty(204);
        return new Response(JSON.stringify(answer.body), {
          status: 200,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      }

      case "latest": {
        const { data, error } = await admin.rpc("wallet_key_by_serial", { p_serial: route.serial });
        if (error) return failed(error, "wallet: a card's key could not be read");
        if (data === null || data === undefined) return empty(404);
        const key = passKeyFrom(data);
        if (!key) {
          console.error("wallet: a card's key came back in a shape this function does not know");
          return empty(500);
        }
        const lastModified = httpDate(key.pass_updated_at);
        if (notModifiedSince(req.headers.get("If-Modified-Since"), key.pass_updated_at)) {
          return new Response(null, { status: 304, headers: { "Last-Modified": lastModified } });
        }
        const pkpass = await buildPkpass({
          config,
          key,
          options: { webServiceURL: serviceUrl, authenticationToken: await authenticationToken(config.authSecret, key.id) },
          images: passImages(),
          sign: (manifest) => signManifest(forge as unknown as ForgeLike, manifest, config, new Date()),
        });
        // A copy on a plain ArrayBuffer, the body type Response's typings take.
        return new Response(new Uint8Array(pkpass), {
          status: 200,
          headers: { "Content-Type": "application/vnd.apple.pkpass", "Last-Modified": lastModified },
        });
      }
    }
  } catch (err) {
    if (err instanceof SignerError) {
      // Unreadable, or not the club's Pass Type ID identity (sign.ts); the line is fixed.
      console.error("wallet: the signer certificate or key could not be read");
      return empty(503);
    }
    console.error("wallet: a request could not be answered");
    return empty(500);
  }
});

/** 503 when 0057 is not there (or was taken back), else 500; the log line is fixed. */
function failed(error: unknown, note: string): Response {
  if (rpcMissing(error)) {
    console.error("wallet: not ready, 0057's functions are missing");
    return empty(503);
  }
  console.error(note);
  return empty(500);
}

function empty(status: number): Response {
  return new Response(null, { status });
}
