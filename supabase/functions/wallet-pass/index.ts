// VINTAGE · wallet-pass
//
// The member's Apple Wallet card for their key. The app (build 76, the key
// screen) calls it with supabase.functions.invoke("wallet-pass") and the
// member's own session; the function answers with the card, signed, as
// base64, and the app hands it to Apple's Add sheet. One card per key, QR
// only: the QR holds the key's door code (0057), a random value that is
// never the member number, read at Reception.
//
// Who may have a card: the signed-in member, for their own live key, while
// they are an approved member (wallet_key_for_member, 0057, which only the
// service role may call). The function reads no table itself.
//
// The platform's JWT check is off for this function (supabase/config.toml):
// it understands only the legacy JWT keys, which stop working at the end
// of 2026. The function checks the caller's own session token itself,
// with auth.getUser, before it reads anything, as the push function
// checks its caller's secret.
//
// Until the owner has set all five WALLET_* secrets (KEYS.md), the
// database key is there and 0057 is applied, every call is answered 503
// {"error":"wallet_not_ready"}, and the app shows no Wallet button. So is
// a call whose signer is not the club's Pass Type ID identity: sign.ts
// takes only a certificate issued by the WWDR certificate in use, naming
// WALLET_PASS_TYPE_ID (UID) and WALLET_TEAM_ID (OU), in date, with its own
// key; signManifest is handed the config, which carries both ids. The
// secrets are read by name; their values are never logged, and neither is
// a session token, a door code or a name.
//
// Order: 0057, then the wallet function (Apple's web service, which every
// card names as its webServiceURL), then this one, both deployed with
//   npx supabase functions deploy wallet --project-ref <ref> --no-verify-jwt
//   npx supabase functions deploy wallet-pass --project-ref <ref> --no-verify-jwt
// The way back: unset the WALLET_* secrets (the button goes away at once;
// cards already in Wallet keep showing their QR), or delete the function.
// 0057's rollback (supabase/tests/0057_rollback.sql) comes after both
// functions are gone.

import { createClient } from "npm:@supabase/supabase-js@2";
import forge from "npm:node-forge@1.4.0";
import {
  adminKey,
  authenticationToken,
  base64,
  bearerToken,
  buildPkpass,
  NOT_READY,
  passKeyFrom,
  rpcMissing,
  walletConfig,
  walletServiceUrl,
  withDeadline,
} from "./logic.ts";
import { signManifest, SignerError, type ForgeLike } from "./sign.ts";
import { passImages } from "./images.ts";

/** How long one database or auth request may take before it is given up on. */
const DB_TIMEOUT_MS = 10_000;

const NOT_SIGNED_IN = { error: "not_signed_in" } as const;
const NO_KEY = { error: "no_key" } as const;
const FAILED = { error: "failed" } as const;

// The database is read with the project's secret key, or, on a project that
// has none, the legacy service key (adminKey, logic.ts). Which one is said
// once, when the function starts; never the key.
const dbKey = adminKey(Deno.env.get("SUPABASE_SECRET_KEYS"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
if (dbKey.kind === "secret") console.log("wallet-pass: the database key is the project's secret key");
else if (dbKey.kind === "legacy") console.warn("wallet-pass: no secret key, so the legacy service key, which stops working at the end of 2026");
else console.error("wallet-pass: no database key: SUPABASE_SECRET_KEYS and SUPABASE_SERVICE_ROLE_KEY are both empty");

const admin = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  dbKey.key,
  { auth: { persistSession: false }, global: { fetch: withDeadline((url, init) => fetch(url, init), DB_TIMEOUT_MS) } },
);

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "post_only" });

  // The secrets first: without them there is no card to make, whoever asks.
  const ready = walletConfig((name) => Deno.env.get(name));
  if (!ready.ready) {
    console.error("wallet-pass: not ready, missing " + ready.missing.join(", "));
    return json(503, NOT_READY);
  }
  const config = ready.config;
  const serviceUrl = walletServiceUrl(Deno.env.get("SUPABASE_URL"));
  if (dbKey.kind === "none" || !serviceUrl) {
    console.error("wallet-pass: not ready, no database key or project address");
    return json(503, NOT_READY);
  }

  // Then who is asking: the member's own session.
  const jwt = bearerToken(req.headers.get("Authorization"));
  if (!jwt) return json(401, NOT_SIGNED_IN);
  const { data: who, error: whoError } = await admin.auth.getUser(jwt);
  const userId = who?.user?.id;
  if (whoError || !userId) return json(401, NOT_SIGNED_IN);

  // Their live key, if they hold one and are an approved member.
  const { data, error } = await admin.rpc("wallet_key_for_member", { p_profile: userId });
  if (error) {
    if (rpcMissing(error)) {
      console.error("wallet-pass: not ready, wallet_key_for_member is missing (0057)");
      return json(503, NOT_READY);
    }
    console.error("wallet-pass: the key could not be read");
    return json(500, FAILED);
  }
  if (data === null || data === undefined) return json(403, NO_KEY);
  const key = passKeyFrom(data);
  if (!key) {
    console.error("wallet-pass: the key came back in a shape this function does not know");
    return json(500, FAILED);
  }
  if (!key.live) return json(403, NO_KEY);

  try {
    const pkpass = await buildPkpass({
      config,
      key,
      options: { webServiceURL: serviceUrl, authenticationToken: await authenticationToken(config.authSecret, key.id) },
      images: passImages(),
      sign: (manifest) => signManifest(forge as unknown as ForgeLike, manifest, config, new Date()),
    });
    return json(200, { pass: base64(pkpass), serial: key.id });
  } catch (err) {
    if (err instanceof SignerError) {
      // Unreadable, or not the club's Pass Type ID identity (sign.ts); the line is fixed.
      console.error("wallet-pass: the signer certificate or key could not be read");
      return json(503, NOT_READY);
    }
    console.error("wallet-pass: the card could not be made");
    return json(500, FAILED);
  }
});

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
