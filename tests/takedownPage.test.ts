import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler from "../api/takedown";
import { clientKey } from "@/takedown/clientKey";
import { requestText } from "@/takedown/page";

/**
 * The removal form at /takedown: anyone can ask us to remove something,
 * without an account, and the request reaches the admins through one
 * database call. The keys stay on the server, nothing is cached, nothing is
 * refused for volume, and when the database cannot be reached the request
 * goes by email instead, with every word in it.
 */

const SUPABASE = "https://stub.test";
const ANON = "anon-public-key";
const REMOVAL_KEY = "removal-request-key-0123456789-SERVER-ONLY";
const CLIENT_SECRET = "removal-client-secret-9876543210-SERVER-ONLY";
const HOST = "vintagesocial.app";

type Answer = { status: number; json: unknown } | "throw";

let calls: Array<{ url: string; init: RequestInit & { headers: Record<string, string> } }> = [];
let answer: Answer = { status: 200, json: [{ reference: "R-1234ABCD", remove_by: "2026-12-10T14:05:00+00:00", outcome: "received" }] };

beforeEach(() => {
  calls = [];
  answer = { status: 200, json: [{ reference: "R-1234ABCD", remove_by: "2026-12-10T14:05:00+00:00", outcome: "received" }] };
  vi.stubEnv("EXPO_PUBLIC_SUPABASE_URL", SUPABASE);
  vi.stubEnv("EXPO_PUBLIC_SUPABASE_ANON_KEY", ANON);
  vi.stubEnv("REMOVAL_REQUEST_KEY", REMOVAL_KEY);
  vi.stubEnv("REMOVAL_CLIENT_SECRET", CLIENT_SECRET);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit & { headers: Record<string, string> }) => {
    calls.push({ url, init });
    if (answer === "throw") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    const { status, json } = answer;
    return { ok: status >= 200 && status < 300, status, json: async () => json } as unknown as Response;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Every response this file has seen, so the keys can be looked for in all of them. */
const answered: Array<{ status: number; body: string; headers: Record<string, string> }> = [];

async function call(
  method: string,
  { query = {}, body, headers = {} }: { query?: Record<string, string | string[]>; body?: unknown; headers?: Record<string, string> } = {},
) {
  let status = 0;
  let sent = "";
  const out: Record<string, string> = {};
  const res = {
    setHeader: (k: string, v: string) => void (out[k] = v),
    status(s: number) {
      status = s;
      return this;
    },
    send(b: string) {
      sent = b;
    },
  };
  const req = Object.assign(body instanceof Readable ? body : {}, {
    method,
    query,
    headers: { host: HOST, "x-forwarded-host": HOST, ...headers },
    ...(body instanceof Readable ? {} : { body }),
  });
  await handler(req as never, res as never);
  const result = { status, body: sent, headers: out };
  answered.push(result);
  // Never cached, whatever the answer.
  expect(out["Cache-Control"], `${method} ${status}`).toBe("no-store");
  return result;
}

const fromSite = { origin: `https://${HOST}`, "content-type": "application/x-www-form-urlencoded", "x-real-ip": "203.0.113.42" };

const intimate = {
  kind: "intimate",
  email: "jane@example.com",
  name: "Jane Doe",
  acting_for: "self",
  relationship: "",
  locations: "https://vintagesocial.app/s/0123456789abcdef0123456789abcdef\r\n@someone",
  description: "A photograph of me, taken in private, posted without my consent.",
  good_faith: "yes",
  signature: "jane  doe",
  vintage_fax_7: "",
};

const copyright = {
  ...intimate,
  kind: "copyright",
  description: "My photograph of the harbour, posted as if it were theirs.",
  work: "The harbour at dusk, published on my own site in 2024.",
  accurate: "yes",
};

const other = {
  ...intimate,
  kind: "other",
  description: "A photograph of my house with the number showing clearly.",
};

const encode = (fields: Record<string, string>) => new URLSearchParams(fields).toString();

async function post(fields: Record<string, string>, headers: Record<string, string> = fromSite) {
  return call("POST", { body: encode(fields), headers });
}

function sentBody() {
  expect(calls).toHaveLength(1);
  return JSON.parse(String(calls[0].init.body)) as Record<string, unknown>;
}

describe("the removal form", () => {
  it("shows the intimate-image form by default, with its words and its statement, and no script", async () => {
    const { status, body, headers } = await call("GET");
    expect(status).toBe(200);
    expect(headers["Content-Type"]).toBe("text/html; charset=utf-8");
    expect(body).toContain("<title>Ask us to remove something · VINTAGE</title>");
    expect(body).toContain("<h1>Ask us to remove something</h1>");
    expect(body).toContain("You do not need an account. A person reads every request.");
    expect(body).toContain(
      "We remove an intimate image shared without consent as soon as we can, and no later than 48 hours after we receive a valid request, with the identical copies we know of. The member who posted it is told it was removed, never who asked.",
    );
    expect(body).toContain(
      'If the person shown is under 18, also report it to the National Center for Missing &amp; Exploited Children at <a href="https://report.cybertip.org/">report.cybertip.org</a>.',
    );
    expect(body).toContain('Writing to <a href="mailto:support@vintagesocial.app">support@vintagesocial.app</a> is just as good.');
    expect(body).toContain("This covers what is on VINTAGE only.");
    expect(body).toContain(
      "I have a good faith belief that the intimate image(s) identified above were published on VINTAGE without the consent of the person shown.",
    );
    expect(body).toContain('<input type="hidden" name="kind" value="intimate">');
    expect(body).toContain('<input id="email" name="email" type="email" maxlength="254"');
    expect(body).toContain("I am the person shown");
    expect(body).toContain("I am authorized to act for them");
    expect(body).toContain("Where it is");
    expect(body).toContain("What it shows");
    expect(body).toContain("Type your full name as your signature");
    expect(body).not.toContain('name="work"');
    expect(body).not.toContain('name="accurate"');
    // No script of any kind, and nothing from anyone else's server but the one link to NCMEC.
    expect(body).not.toMatch(/<script/i);
    expect(body.match(/https?:\/\/[^"<\s]+/g)).toEqual(["https://report.cybertip.org/"]);
    expect(calls).toHaveLength(0);
  });

  it("points to NCMEC on every form, since a picture of a child can come in under any kind", async () => {
    const sentence =
      'If the person shown is under 18, also report it to the National Center for Missing &amp; Exploited Children at <a href="https://report.cybertip.org/">report.cybertip.org</a>.';
    for (const kind of ["intimate", "copyright", "other"]) {
      const { body } = await call("GET", { query: { kind } });
      expect(body, kind).toContain(sentence);
      expect(body.match(/https?:\/\/[^"<\s]+/g), kind).toEqual(["https://report.cybertip.org/"]);
    }
  });

  it("links the three forms to each other at the top", async () => {
    const { body } = await call("GET", { query: { kind: "copyright" } });
    expect(body).toContain('<a href="/takedown?kind=intimate">An intimate image</a>');
    expect(body).toContain('<a href="/takedown?kind=copyright" aria-current="page">Copyright</a>');
    expect(body).toContain('<a href="/takedown?kind=other">Something else</a>');
  });

  it("asks a copyright notice for the work and both its statements", async () => {
    const { body } = await call("GET", { query: { kind: "copyright" } });
    expect(body).toContain('<input type="hidden" name="kind" value="copyright">');
    expect(body).toContain('<label for="work">The work</label>');
    expect(body).toContain("I am the owner of the work");
    expect(body).toContain("I have a good faith belief that this use is not authorized by the owner, its agent or the law.");
    expect(body).toContain(
      "The information in this notice is accurate, and under penalty of perjury I am the owner or authorized to act for the owner.",
    );
    expect(body).toContain('name="accurate"');
  });

  it("gives anything else its own statement, sent as the good-faith statement", async () => {
    const { body } = await call("GET", { query: { kind: "other" } });
    expect(body).toContain("I am asking for myself");
    expect(body).toMatch(
      /<input type="checkbox" name="good_faith" value="yes" required> <span>The information in this request is true to the best of my knowledge, and I ask in good faith\.<\/span>/,
    );
    expect(body).not.toContain('name="accurate"');
    expect(body).not.toContain("intimate image(s)");
  });

  it("falls back to the intimate-image form for a kind it does not know", async () => {
    const { body } = await call("GET", { query: { kind: "<b>dmca</b>" } });
    expect(body).toContain('<input type="hidden" name="kind" value="intimate">');
    expect(body).not.toContain("<b>dmca");
  });

  it("hides one field from people and password managers alike: no label, out of reach, out of the tab order", async () => {
    const { body } = await call("GET");
    expect(body).toContain(
      '<div class="aside" aria-hidden="true"><input type="text" name="vintage_fax_7" value="" autocomplete="off" tabindex="-1" aria-hidden="true"></div>',
    );
    expect(body).not.toMatch(/<label[^>]*for="vintage_fax_7"/);
    expect(body).toMatch(/\.aside \{ position: absolute; left: -10000px;/);
  });

  it("is set in the light print and the black page, as the phone is", async () => {
    const { body } = await call("GET");
    expect(body).toContain("@media (prefers-color-scheme: dark)");
    expect(body).toContain("--paper: #FAF6EF");
    expect(body).toContain("--paper: #000000");
  });

  it("may be found by a search engine", async () => {
    const { body, headers } = await call("GET");
    expect(body).not.toContain("noindex");
    expect(headers["X-Robots-Tag"]).toBeUndefined();
    for (const kind of ["intimate", "copyright", "other"]) {
      const tab = await call("GET", { query: { kind } });
      expect(tab.body, kind).not.toContain("noindex");
      expect(tab.headers["X-Robots-Tag"], kind).toBeUndefined();
    }
  });

  it("is never listed by a search engine once a share page's link is filled in, so the share's token is not", async () => {
    // Every share page links here with its own token; a share page is never listed, and this must not list it either.
    const link = "/s/0123456789abcdef0123456789abcdef";
    for (const query of [{ link }, { kind: "copyright", link }, { kind: "other", link }] as Record<string, string>[]) {
      const got = await call("GET", { query });
      expect(got.headers["X-Robots-Tag"], JSON.stringify(query)).toBe("noindex");
      expect(got.body).toContain(link);
    }
    expect((await call("HEAD", { query: { link } })).headers["X-Robots-Tag"]).toBe("noindex");
    // A ?link= that is empty once cleaned fills nothing in, and the form stays findable.
    expect((await call("GET", { query: { link: "  \u0000 " } })).headers["X-Robots-Tag"]).toBeUndefined();
  });

  it("puts a ?link= into Where it is, escaped and at most 500 characters", async () => {
    const link = '/s/0123456789abcdef0123456789abcdef"><script>alert(1)</script>';
    const { body } = await call("GET", { query: { link } });
    expect(body).not.toContain("<script>alert(1)</script>");
    expect(body).toContain(
      '<textarea id="locations" name="locations" rows="4" maxlength="2000" required>/s/0123456789abcdef0123456789abcdef&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;</textarea>',
    );
    // The other forms keep it.
    expect(body).toContain(`href="/takedown?kind=copyright&amp;link=${encodeURIComponent(link).replace(/'/g, "&#39;")}"`);

    const long = await call("GET", { query: { link: `/s/${"a".repeat(600)}` } });
    const filled = long.body.match(/name="locations"[^>]*>([^<]*)<\/textarea>/)?.[1] ?? "";
    expect(filled).toHaveLength(500);
  });

  it("answers HEAD as GET, without asking the database", async () => {
    const { status, headers } = await call("HEAD");
    expect(status).toBe(200);
    expect(headers["Content-Type"]).toBe("text/html; charset=utf-8");
    expect(calls).toHaveLength(0);
  });

  it("answers any other method with 405 and what it takes", async () => {
    for (const method of ["PUT", "DELETE", "PATCH", "OPTIONS"]) {
      const { status, headers } = await call(method, { headers: fromSite });
      expect(status, method).toBe(405);
      expect(headers.Allow, method).toBe("GET, HEAD, POST");
    }
    expect(calls).toHaveLength(0);
  });
});

describe("sending it", () => {
  it("files it with one call, as the anonymous role, with exactly the database's arguments", async () => {
    const { status } = await post(intimate);
    expect(status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${SUPABASE}/rest/v1/rpc/file_removal_request`);
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.headers.apikey).toBe(ANON);
    expect(calls[0].init.headers.Authorization).toBe(`Bearer ${ANON}`);
    const sent = sentBody();
    expect(Object.keys(sent)).toEqual([
      "p_key",
      "p_client",
      "p_kind",
      "p_email",
      "p_name",
      "p_acting_for",
      "p_relationship",
      "p_locations",
      "p_description",
      "p_work",
      "p_good_faith",
      "p_accurate",
      "p_signature",
      "p_statement_version",
      "p_suspect",
    ]);
    expect(sent).toEqual({
      p_key: REMOVAL_KEY,
      p_client: clientKey("203.0.113.42", CLIENT_SECRET),
      p_kind: "intimate",
      p_email: "jane@example.com",
      p_name: "Jane Doe",
      p_acting_for: "self",
      p_relationship: "",
      p_locations: "https://vintagesocial.app/s/0123456789abcdef0123456789abcdef\n@someone",
      p_description: "A photograph of me, taken in private, posted without my consent.",
      p_work: "",
      p_good_faith: true,
      p_accurate: false,
      p_signature: "jane  doe",
      p_statement_version: "1.2-1",
      p_suspect: false,
    });
    expect(sent.p_client).toMatch(/^[a-f0-9]{64}$/);
  });

  it("sends a code for the connection, never the address: x-real-ip, else the first x-forwarded-for, else nothing", async () => {
    await post(intimate);
    const fromReal = sentBody().p_client;
    expect(JSON.stringify(sentBody())).not.toContain("203.0.113");

    calls = [];
    const { "x-real-ip": _real, ...noReal } = fromSite;
    await post(intimate, { ...noReal, "x-forwarded-for": "203.0.113.9, 10.0.0.1" });
    // The same /24, so the same code.
    expect(sentBody().p_client).toBe(fromReal);

    calls = [];
    await post(intimate, noReal);
    expect(sentBody().p_client).toBe("");
  });

  it("says Received with the reference, and when an intimate image comes down at the latest", async () => {
    const { status, body } = await post(intimate);
    expect(status).toBe(200);
    expect(body).toContain("Received. Your reference is R-1234ABCD.");
    expect(body).toContain(
      "If the image is on VINTAGE and your request is complete, we will remove it by 14:05 UTC on Thursday 10 December 2026 at the latest, and write to jane@example.com.",
    );
    expect(body).toMatch(/<p>If the image is on VINTAGE/);
  });

  it("says a person will read the others", async () => {
    answer = { status: 200, json: [{ reference: "R-ABCDEF12", remove_by: null, outcome: "received" }] };
    for (const fields of [copyright, other]) {
      calls = [];
      const { status, body } = await post(fields);
      expect(status).toBe(200);
      expect(body).toContain("Received. Your reference is R-ABCDEF12.");
      expect(body).toContain("A person will read it and write to jane@example.com.");
      expect(body).not.toContain("If the image is on VINTAGE");
    }
  });

  it("sends a copyright notice with its work and its accuracy statement", async () => {
    await post(copyright);
    const sent = sentBody();
    expect(sent.p_kind).toBe("copyright");
    expect(sent.p_work).toBe("The harbour at dusk, published on my own site in 2024.");
    expect(sent.p_good_faith).toBe(true);
    expect(sent.p_accurate).toBe(true);
  });

  it("shows the same page whether the request was new or already received, and never whether anything matched", async () => {
    const first = await post(intimate);
    answer = { status: 200, json: [{ reference: "R-1234ABCD", remove_by: "2026-12-10T14:05:00+00:00", outcome: "already_received" }] };
    const again = await post(intimate);
    expect(again.status).toBe(200);
    expect(again.body).toBe(first.body);
    expect(first.body).not.toMatch(/already|matched|found/i);
  });

  it("files a request with the hidden field filled as possibly automated, and shows exactly what anyone else sees", async () => {
    const plain = await post(intimate);
    expect(sentBody().p_suspect).toBe(false);
    calls = [];
    const filled = await post({ ...intimate, vintage_fax_7: "https://spam.example" });
    expect(sentBody().p_suspect).toBe(true);
    expect(filled.status).toBe(plain.status);
    expect(filled.body).toBe(plain.body);
    // A mistake looks the same with it filled, too.
    const wrong = await post({ ...intimate, email: "nope" });
    const wrongFilled = await post({ ...intimate, email: "nope", vintage_fax_7: "x" });
    expect(wrongFilled.status).toBe(400);
    expect(wrongFilled.body).toBe(wrong.body);
  });

  it("reads a form Vercel has already parsed, and one still arriving, the same way", async () => {
    const parsed = await call("POST", { body: { ...intimate }, headers: fromSite });
    expect(parsed.status).toBe(200);
    expect(sentBody().p_signature).toBe("jane  doe");

    calls = [];
    const streamed = await call("POST", { body: Readable.from([Buffer.from(encode(intimate))]), headers: fromSite });
    expect(streamed.status).toBe(200);
    expect(sentBody().p_email).toBe("jane@example.com");
  });
});

describe("what it refuses, and why", () => {
  it("answers 403 to a form sent from anywhere else, before reading it", async () => {
    const elsewhere: Record<string, string>[] = [
      { ...fromSite, origin: "https://evil.example" },
      { ...fromSite, origin: `https://${HOST}.evil.example` },
      { ...fromSite, origin: "null" },
      { "content-type": "application/x-www-form-urlencoded" },
      { "content-type": "application/x-www-form-urlencoded", referer: "https://evil.example/takedown" },
    ];
    for (const headers of elsewhere) {
      const { status, body } = await post(intimate, headers);
      expect(status, JSON.stringify(headers)).toBe(403);
      expect(body).toContain("did not come from the form on this site");
      // Nothing it carried is shown back.
      expect(body).not.toContain("jane@example.com");
    }
    expect(calls).toHaveLength(0);
  });

  it("takes the Referer when there is no Origin", async () => {
    const { origin: _o, ...noOrigin } = fromSite;
    const { status } = await post(intimate, { ...noOrigin, referer: `https://${HOST}/takedown?kind=intimate` });
    expect(status).toBe(200);
  });

  it("answers 413 to more than 128 KB, however it arrives, and reads none of it", async () => {
    const big = { ...intimate, description: "x".repeat(129 * 1024) };
    expect((await post(big)).status).toBe(413);
    expect((await call("POST", { body: encode(intimate), headers: { ...fromSite, "content-length": String(128 * 1024 + 1) } })).status).toBe(413);
    expect((await call("POST", { body: { ...big }, headers: fromSite })).status).toBe(413);
    const streamed = await call("POST", { body: Readable.from([Buffer.from(encode(big))]), headers: fromSite });
    expect(streamed.status).toBe(413);
    expect(streamed.body).toContain("longer than the form takes");
    expect(streamed.body).not.toContain("xxxxxxxx");
    expect(calls).toHaveLength(0);
    // Exactly 128 KB is taken.
    const padded = encode(intimate);
    const exact = `${padded}&pad=${"x".repeat(128 * 1024 - padded.length - 5)}`;
    expect(Buffer.byteLength(exact)).toBe(128 * 1024);
    expect((await call("POST", { body: exact, headers: fromSite })).status).toBe(200);
  });

  it("takes the longest request the form allows, in any script, however it arrives", async () => {
    // A browser sends a Cyrillic letter as 6 bytes, a Chinese or Japanese one as 9 and an emoji as 12,
    // so a request the form and the database both take can be many times its length in characters.
    const longest = (fill: string) => ({
      ...copyright,
      email: `${"я".repeat(240)}@example.com`,
      name: "Я".repeat(120),
      acting_for: "authorized",
      relationship: "沢".repeat(120),
      locations: "写".repeat(2000),
      description: fill.repeat(4000),
      work: "Ж".repeat(1000),
      signature: "Я".repeat(120),
    });
    for (const fill of ["写", "ж", "é", "📷"]) {
      const fields = longest(fill);
      const body = encode(fields);
      expect(Buffer.byteLength(body), fill).toBeGreaterThan(16 * 1024);
      const length = { ...fromSite, "content-length": String(Buffer.byteLength(body)) };
      for (const sent of [body, { ...fields }, Readable.from([Buffer.from(body)])]) {
        calls = [];
        const { status } = await call("POST", { body: sent, headers: length });
        expect(status, `${fill} ${typeof sent}`).toBe(200);
        expect(sentBody().p_description).toBe(fill.repeat(4000));
      }
    }
  });

  it("answers 400 with the form refilled, escaped, and what to fix beside each field", async () => {
    const { status, body } = await post({
      ...intimate,
      email: "not an address",
      description: "Too short",
      name: 'Jane "<b>" Doe',
      signature: "Someone else",
    });
    expect(status).toBe(400);
    expect(body).toContain('<p class="alert" role="alert">Some of this needs another look. Each place is marked below.</p>');
    expect(body).toContain('<p class="error" id="email-error">Enter an email address we can write to.</p>');
    expect(body).toMatch(/<input id="email" name="email" type="email"[^>]*value="not an address" aria-invalid="true" aria-describedby="email-error">/);
    expect(body).toContain('<p class="error" id="description-error">Say what it shows, in at least 20 characters.</p>');
    expect(body).toContain('<p class="error" id="signature-error">');
    expect(body).toContain('value="Jane &quot;&lt;b&gt;&quot; Doe"');
    expect(body).not.toContain("<b>");
    // What was typed stays: the place, the statement, the choice.
    expect(body).toContain("https://vintagesocial.app/s/0123456789abcdef0123456789abcdef\n@someone</textarea>");
    expect(body).toMatch(/name="good_faith" value="yes" required checked>/);
    expect(body).toMatch(/name="acting_for" value="self" required checked>/);
    expect(calls).toHaveLength(0);
  });

  it("puts right a field the database names, beside that field", async () => {
    answer = { status: 400, json: { code: "22023", message: "invalid:email", details: null, hint: null } };
    const { status, body } = await post(intimate);
    expect(status).toBe(400);
    expect(body).toContain('<p class="error" id="email-error">Enter an email address we can write to.</p>');
    expect(body).toContain('value="jane@example.com"');
  });
});

describe("when the database cannot be reached", () => {
  async function unavailable(setup: () => void) {
    setup();
    const result = await post(intimate);
    expect(result.status).toBe(503);
    expect(result.body).toContain("This form cannot reach us just now. Send the same words by email instead: nothing you typed is lost.");
    return result;
  }

  it("says so, and hands back every word as an email and as text to copy", async () => {
    const { body } = await unavailable(() => vi.stubEnv("REMOVAL_REQUEST_KEY", ""));
    expect(calls).toHaveLength(0);
    const href = body.match(/<a href="(mailto:[^"]+)">/)?.[1]?.replace(/&amp;/g, "&") ?? "";
    expect(href.startsWith("mailto:support@vintagesocial.app?subject=")).toBe(true);
    const url = new URL(href);
    expect(url.searchParams.get("subject")).toBe("Intimate image shared without consent");
    const mailed = url.searchParams.get("body")!.replace(/\r\n/g, "\n");
    const check = await import("@/takedown/validate").then((m) => m.validateRemoval(intimate));
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    expect(mailed).toBe(requestText(check.input));
    for (const said of [
      "jane@example.com",
      "Jane Doe",
      "I am the person shown.",
      "https://vintagesocial.app/s/0123456789abcdef0123456789abcdef\n@someone",
      "A photograph of me, taken in private, posted without my consent.",
      "I have a good faith belief that the intimate image(s) identified above were published on VINTAGE without the consent of the person shown.",
      "Signed: jane  doe",
      "1.2-1",
    ]) {
      expect(mailed, said).toContain(said);
    }
    // The same words on the page, in case a mail app cuts a long link short.
    const shown = body.match(/<textarea class="copy" readonly[^>]*>([\s\S]*?)<\/textarea>/)?.[1] ?? "";
    expect(shown.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")).toBe(
      requestText(check.input),
    );
  });

  it("answers 503 without the website key, the connection secret, or the database's address", async () => {
    await unavailable(() => vi.stubEnv("REMOVAL_CLIENT_SECRET", ""));
    await unavailable(() => vi.stubEnv("EXPO_PUBLIC_SUPABASE_URL", ""));
    await unavailable(() => vi.stubEnv("EXPO_PUBLIC_SUPABASE_ANON_KEY", ""));
    expect(calls).toHaveLength(0);
  });

  it("answers 503 when the database refuses the key, has no such function yet, fails, or does not answer in time", async () => {
    for (const status of [401, 403, 404, 500, 502, 503]) {
      answer = { status, json: { message: "anything" } };
      await unavailable(() => {});
    }
    answer = "throw";
    await unavailable(() => {});
    // A 400 that names no field the person can put right is ours, not theirs.
    answer = { status: 400, json: { code: "22023", message: "invalid:statement_version" } };
    await unavailable(() => {});
    // A filing with no reference is not a filing.
    answer = { status: 200, json: [] };
    await unavailable(() => {});
  });

  it("answers the database's ceiling (busy, 53400, a 503) with the request as an email, never as refused", async () => {
    answer = { status: 503, json: { code: "53400", message: "busy", details: null, hint: null } };
    const { body } = await unavailable(() => {});
    expect(calls).toHaveLength(1);
    expect(body).toMatch(/<a href="mailto:support@vintagesocial\.app\?subject=/);
    expect(body).not.toContain("did not come from the form on this site");
  });

  it("never answers 429: the website has no limit of its own", async () => {
    for (let i = 0; i < 25; i++) expect((await post(intimate)).status).toBe(200);
  });

  it("carries a copyright notice's work and both statements into the email", async () => {
    vi.stubEnv("REMOVAL_CLIENT_SECRET", "");
    const { status, body } = await post(copyright);
    expect(status).toBe(503);
    const href = body.match(/<a href="(mailto:[^"]+)">/)![1].replace(/&amp;/g, "&");
    const url = new URL(href);
    expect(url.searchParams.get("subject")).toBe("Copyright notice");
    const mailed = url.searchParams.get("body")!;
    expect(mailed).toContain("The harbour at dusk, published on my own site in 2024.");
    expect(mailed).toContain("I have a good faith belief that this use is not authorized by the owner, its agent or the law.");
    expect(mailed).toContain("under penalty of perjury");
  });
});

describe("the routes", () => {
  it("serve /takedown from this function and /support from its page, ahead of the app's catch-all", () => {
    const config = JSON.parse(readFileSync(decodeURIComponent(new URL("../vercel.json", import.meta.url).pathname), "utf8")) as {
      rewrites: Array<{ source: string; destination: string }>;
    };
    const at = (source: string) => config.rewrites.findIndex((r) => r.source === source);
    expect(config.rewrites[at("/takedown")]).toEqual({ source: "/takedown", destination: "/api/takedown" });
    expect(config.rewrites[at("/support")]).toEqual({ source: "/support", destination: "/support.html" });
    const catchAll = at("/(.*)");
    expect(catchAll).toBe(config.rewrites.length - 1);
    expect(at("/takedown")).toBeLessThan(catchAll);
    expect(at("/support")).toBeLessThan(catchAll);
  });
});

describe("the keys", () => {
  it("never appear in any answer, its headers included", async () => {
    // Every answer this file has seen is looked at below; these make sure each kind of answer is among them.
    const before = answered.length;
    await call("GET");
    await call("HEAD");
    await call("PUT");
    await post(intimate, { ...fromSite, origin: "https://evil.example" });
    await post({ ...intimate, description: "x".repeat(129 * 1024) });
    await post({ ...intimate, email: "nope" });
    await post(intimate);
    await post(copyright);
    answer = { status: 401, json: { message: `bad key ${REMOVAL_KEY}` } };
    await post(intimate);
    answer = { status: 400, json: { message: "invalid:email" } };
    await post(intimate);
    answer = "throw";
    await post(intimate);
    expect(answered.slice(before).map((a) => a.status)).toEqual([200, 200, 405, 403, 413, 400, 200, 200, 503, 400, 503]);
    for (const { body, headers } of answered) {
      const all = body + JSON.stringify(headers);
      expect(all).not.toContain(REMOVAL_KEY);
      expect(all).not.toContain(CLIENT_SECRET);
      expect(all).not.toContain("SERVER-ONLY");
      expect(all).not.toContain("203.0.113");
    }
  });

  it("are never logged", async () => {
    const said = vi.spyOn(console, "log");
    const warned = vi.spyOn(console, "warn");
    const erred = vi.spyOn(console, "error");
    await post(intimate);
    answer = "throw";
    await post(intimate);
    expect(said).not.toHaveBeenCalled();
    expect(warned).not.toHaveBeenCalled();
    expect(erred).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
