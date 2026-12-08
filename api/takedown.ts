import type { VercelRequest, VercelResponse } from "@vercel/node";
import { backend, rpc } from "../src/share/backend";
import { clientKey } from "../src/takedown/clientKey";
import {
  HIDDEN_FIELD,
  STATEMENT_VERSION,
  kindOf,
  linkPrefill,
  takedownFormPage,
  takedownReceivedPage,
  takedownRefusedPage,
  takedownTooLongPage,
  takedownUnavailablePage,
} from "../src/takedown/page";
import { WORDS, readDraft, validateRemoval, type RemovalField, type RemovalInput } from "../src/takedown/validate";

/**
 * The removal form: https://<host>/takedown
 *
 * GET and HEAD show the form; POST sends it to the database's
 * `file_removal_request` (migration 0046), as the anonymous role with the
 * website's own key (REMOVAL_REQUEST_KEY) in the body, the way the share
 * pages send theirs. The database files every request up to a ceiling
 * (thirty a day from one connection, five hundred a day from everyone),
 * past which it answers 'busy' (a 503) and files nothing; it is told
 * whether this one looked automated (the hidden field was filled) and
 * which connection it came from, as a code it cannot turn back into an
 * address (src/takedown/clientKey.ts).
 *
 * When the database cannot be reached, or is busy, the page hands the
 * request back as an email with every word in it. The legal channel never
 * goes dark.
 *
 * Nothing here is ever logged: not a body, not a key, not an address. No
 * answer is ever cached.
 */

/**
 * The most a request may carry, urlencoded: sized to the largest valid
 * request in any script, so that only abuse is refused for length. The form
 * takes at most about 7,634 characters across its fields; a browser sends
 * each as up to 12 bytes once encoded (a Cyrillic letter is 6, a Chinese or
 * Japanese one 9, an emoji 12), about 92 KB, and the field names add a few
 * hundred more. Each field's own length is checked in characters by
 * validateRemoval, as the database counts them.
 */
const LIMIT = 128 * 1024;

/** The fields the form shows, where an `invalid:<field>` from the database can be put right by the person. */
const SHOWN: readonly RemovalField[] = [
  "email",
  "name",
  "acting_for",
  "relationship",
  "locations",
  "description",
  "work",
  "good_faith",
  "accurate",
  "signature",
];

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function send(res: VercelResponse, status: number, html: string) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(status).send(html);
}

/** The host the visitor asked for, as Vercel passes it on. */
function requestHost(req: VercelRequest): string {
  return first(req.headers["x-forwarded-host"] ?? req.headers.host).split(",")[0].trim().toLowerCase();
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return "";
  }
}

/** A form sent from this site's own page: its Origin, or failing that its Referer, names this host. */
function fromThisSite(req: VercelRequest): boolean {
  const host = requestHost(req);
  const origin = first(req.headers.origin).trim();
  const from = origin && origin !== "null" ? hostOf(origin) : hostOf(first(req.headers.referer).trim());
  return host !== "" && from === host;
}

/** The visitor's address as Vercel gives it: x-real-ip, else the first of x-forwarded-for. Used once, for the code. */
function visitorAddress(req: VercelRequest): string {
  const real = first(req.headers["x-real-ip"]).trim();
  if (real) return real;
  return first(req.headers["x-forwarded-for"]).split(",")[0].trim();
}

type Read = { ok: true; form: URLSearchParams } | { ok: false };

/**
 * The urlencoded body, never more than LIMIT. On Vercel the body has
 * usually been read and parsed already (`req.body`); otherwise it is read
 * here, and past the limit the rest is drained, not kept.
 */
async function readForm(req: VercelRequest): Promise<Read> {
  const declared = Number(first(req.headers["content-length"]));
  if (Number.isFinite(declared) && declared > LIMIT) return { ok: false };

  let body: unknown;
  try {
    body = (req as { body?: unknown }).body;
  } catch {
    // A body Vercel could not parse (say, broken JSON) is no form at all.
    return { ok: true, form: new URLSearchParams() };
  }

  if (typeof body === "string") {
    return Buffer.byteLength(body) > LIMIT ? { ok: false } : { ok: true, form: new URLSearchParams(body) };
  }
  if (Buffer.isBuffer(body)) {
    return body.length > LIMIT ? { ok: false } : { ok: true, form: new URLSearchParams(body.toString("utf8")) };
  }
  if (body && typeof body === "object") {
    const form = new URLSearchParams();
    for (const [key, raw] of Object.entries(body as Record<string, unknown>)) {
      for (const one of Array.isArray(raw) ? raw : [raw]) {
        if (one !== undefined && one !== null) form.append(key, String(one));
      }
    }
    return form.toString().length > LIMIT ? { ok: false } : { ok: true, form };
  }

  const stream = req as unknown as Partial<AsyncIterable<Buffer | string>>;
  if (typeof stream[Symbol.asyncIterator] !== "function") return { ok: true, form: new URLSearchParams() };
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream as AsyncIterable<Buffer | string>) {
    const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    size += bytes.length;
    // Keep reading to the end (Vercel bounds it) so the answer can still be sent, but keep nothing past the limit.
    if (size <= LIMIT) chunks.push(bytes);
  }
  if (size > LIMIT) return { ok: false };
  return { ok: true, form: new URLSearchParams(Buffer.concat(chunks).toString("utf8")) };
}

type Filed =
  | { state: "filed"; reference: string; removeBy: string | null }
  | { state: "invalid"; field: RemovalField }
  | { state: "unavailable" };

/** One call to the database. Every answer but a filing or a field to fix is "unavailable". */
async function file(key: string, client: string, input: RemovalInput, suspect: boolean): Promise<Filed> {
  try {
    const res = await rpc("file_removal_request", {
      p_key: key,
      p_client: client,
      p_kind: input.kind,
      p_email: input.email,
      p_name: input.name,
      p_acting_for: input.actingFor,
      p_relationship: input.relationship,
      p_locations: input.locations,
      p_description: input.description,
      p_work: input.work,
      p_good_faith: input.goodFaith,
      p_accurate: input.accurate,
      p_signature: input.signature,
      p_statement_version: STATEMENT_VERSION,
      p_suspect: suspect,
    });
    if (!res) return { state: "unavailable" };
    if (res.ok) {
      const rows = (await res.json()) as unknown;
      const row = (Array.isArray(rows) ? rows[0] : rows) as { reference?: unknown; remove_by?: unknown } | null | undefined;
      if (!row || typeof row.reference !== "string" || !row.reference) return { state: "unavailable" };
      // `received` and `already_received` are answered alike.
      return { state: "filed", reference: row.reference, removeBy: typeof row.remove_by === "string" ? row.remove_by : null };
    }
    if (res.status === 400) {
      const error = (await res.json().catch(() => null)) as { message?: unknown } | null;
      const named = typeof error?.message === "string" ? /^invalid:([a-z_]+)$/.exec(error.message)?.[1] : undefined;
      const shown = SHOWN.find((f) => f === named);
      if (shown) return { state: "invalid", field: shown };
    }
    // 401 or 403 (the key), 404 (no function yet), any 5xx (a 503 when past the ceiling): the form cannot reach us.
    return { state: "unavailable" };
  } catch {
    // A timeout, or no network.
    return { state: "unavailable" };
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Every answer: a form, a reference, an email address. None is kept anywhere.
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");

  const method = String(req.method ?? "GET").toUpperCase();

  if (method === "GET" || method === "HEAD") {
    const kind = kindOf(req.query?.kind);
    const link = linkPrefill(req.query?.link);
    // The form itself may be found by a search engine; a copy of it filled
    // in from a share page's link may not, or the share's token would be
    // listed with it.
    if (link) res.setHeader("X-Robots-Tag", "noindex");
    // HEAD is answered with the same headers; the server sends no body for it.
    send(res, 200, takedownFormPage({ kind, draft: { locations: link }, link }));
    return;
  }

  if (method !== "POST") {
    res.setHeader("Allow", "GET, HEAD, POST");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.status(405).send("This page takes GET, HEAD and POST.");
    return;
  }

  // 1. Sent from this site's own page.
  if (!fromThisSite(req)) {
    send(res, 403, takedownRefusedPage());
    return;
  }

  // 2. No more than the form takes.
  const read = await readForm(req);
  if (!read.ok) {
    send(res, 413, takedownTooLongPage());
    return;
  }
  const form = read.form;

  // 3. Every rule, with what to fix next to each field.
  const draft = readDraft(form);
  const kind = kindOf(draft.kind);
  const check = validateRemoval(form);
  if (!check.ok) {
    send(res, 400, takedownFormPage({ kind, draft, errors: check.errors }));
    return;
  }

  // 4. The hidden field: filed as possibly automated, and nothing the visitor sees changes.
  const suspect = (form.get(HIDDEN_FIELD) ?? "").trim() !== "";

  const b = backend();
  if (!b || !b.removalKey || !b.clientSecret) {
    send(res, 503, takedownUnavailablePage(check.input));
    return;
  }

  // 5. The connection, as a code the database cannot turn back into an address.
  const client = clientKey(visitorAddress(req), b.clientSecret);

  // 6. File it.
  const filed = await file(b.removalKey, client, check.input, suspect);
  if (filed.state === "filed") {
    send(
      res,
      200,
      takedownReceivedPage({ kind: check.input.kind, reference: filed.reference, removeBy: filed.removeBy, email: check.input.email }),
    );
    return;
  }
  if (filed.state === "invalid") {
    send(res, 400, takedownFormPage({ kind, draft, errors: { [filed.field]: WORDS[filed.field] } }));
    return;
  }
  send(res, 503, takedownUnavailablePage(check.input));
}
