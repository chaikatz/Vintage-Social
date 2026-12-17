import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import handler from "../api/invite";

/**
 * The invitation page is the only part of VINTAGE a stranger sees before
 * they have an account, and the only part a link-preview crawler reads. It
 * has to say who invited you, give away nothing about anyone else, and
 * survive a display name chosen by a member.
 */

type Row = { inviter: string; open: boolean };

const links: Record<string, Row[]> = {
  chai: [{ inviter: "Chai", open: true }],
  "chai-katz-photographs": [{ inviter: "Chai", open: true }],
  "spent-invite": [{ inviter: "Marguerite", open: false }],
};

function respond(slug: string) {
  return { ok: true, json: async () => links[slug] ?? [] } as unknown as Response;
}

let seen: string[] = [];

beforeEach(() => {
  seen = [];
  process.env.EXPO_PUBLIC_SUPABASE_URL = "https://stub.test";
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = "stub";
  delete process.env.VINTAGE_INSTALL_URL;
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    const { p_slug } = JSON.parse(init.body);
    seen.push(p_slug);
    return respond(p_slug);
  });
});

afterEach(() => vi.unstubAllGlobals());

async function get(slug: string, host = "vintage.example") {
  let status = 0;
  let body = "";
  const headers: Record<string, string> = {};
  const res = {
    setHeader: (k: string, v: string) => void (headers[k] = v),
    status(s: number) {
      status = s;
      return this;
    },
    send(b: string) {
      body = b;
    },
  };
  const req = { query: { slug }, headers: { "x-forwarded-host": host } };
  // The handler's Vercel types are wider than the two fields it reads.
  await handler(req as never, res as never);
  return { status, body, headers };
}

/** Lets the page's promises run out. */
const settle = () => new Promise((done) => setImmediate(done));

/**
 * The page's copy script, run against a stand-in for the page: the note's
 * first sentence as the page renders it, the Copy button, Get started, and
 * a clipboard that takes the text, refuses it (the hidden-textarea fallback
 * refuses too), never answers, or refuses it while the fallback copies.
 * The stand-in answers only the selectors the page's own markup matches,
 * and records what was written, what the fallback copied, each
 * preventDefault and each timer. Timers are held, never run unless a test
 * runs one, so only a copy can move the page on.
 */
async function stage(body: string, clipboard: "works" | "refuses" | "hangs" | "fallback") {
  const { runInNewContext } = await import("node:vm");
  const script = body.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
  const said = body.match(/<span data-copied-note[^>]*>([^<]*)<\/span>/)?.[1];
  const clicks = new Map<object, (event: unknown) => void>();
  const written: string[] = [];
  const viaTextarea: string[] = [];
  const timers: { run: () => void; ms: number }[] = [];
  let prevented = 0;
  const element = (textContent: string, attributes: Record<string, string>) => {
    const el = {
      textContent,
      href: attributes.href ?? "",
      getAttribute: (name: string) => attributes[name] ?? null,
      addEventListener: (_type: string, listener: (event: unknown) => void) => void clicks.set(el, listener),
      click: (modifiers: Partial<Record<"metaKey" | "ctrlKey" | "shiftKey" | "altKey", boolean>> = {}) =>
        clicks.get(el)?.({
          preventDefault() {
            prevented += 1;
          },
          metaKey: false,
          ctrlKey: false,
          shiftKey: false,
          altKey: false,
          ...modifiers,
        }),
    };
    return el;
  };
  const attr = (pattern: RegExp) => body.match(pattern)?.[1]?.replace(/&amp;/g, "&") ?? "";
  const button = element("Copy invitation", { "data-copy": attr(/<button class="copy"[^>]*data-copy="([^"]*)"/) });
  const start = /<a class="cta"[^>]*data-copy=/.test(body)
    ? element("Get started", { href: attr(/<a class="cta" href="([^"]*)" data-copy=/), "data-copy": attr(/<a class="cta"[^>]*data-copy="([^"]*)"/) })
    : null;
  const note = said === undefined ? null : { textContent: said };
  const location = { href: "" };
  let area: { value: string } | null = null;
  const document = {
    querySelector: (selector: string) => (selector === "[data-copied-note]" ? note : selector === "a.cta[data-copy]" ? start : null),
    querySelectorAll: (selector: string) => (selector === "button.copy[data-copy]" ? [button] : []),
    createElement: () => (area = { value: "", style: {}, setAttribute() {}, select() {}, setSelectionRange() {} } as { value: string }),
    execCommand: (command: string) => {
      if (command === "copy" && area) viaTextarea.push(area.value);
      return clipboard === "fallback";
    },
    body: { appendChild() {}, removeChild() {} },
  };
  const navigator = {
    clipboard: {
      writeText: (text: string) => {
        written.push(text);
        if (clipboard === "works") return Promise.resolve();
        if (clipboard === "hangs") return new Promise<void>(() => {});
        return Promise.reject(new Error("refused"));
      },
    },
  };
  const setTimeout = (run: () => void, ms: number) => timers.push({ run, ms });
  runInNewContext(script, { document, navigator, location, setTimeout, clearTimeout: () => {} });
  return { note: note ?? { textContent: "" }, button, start, location, written, viaTextarea, timers, prevented: () => prevented };
}

describe("the invitation page", () => {
  it("turns the same V as the landing page above the words, from this site's own scripts", async () => {
    const { body } = await get("chai");
    expect(body).toContain('<script type="importmap">');
    expect(body).toContain("<vintage-stage");
    // Versioned so a browser holding a cached copy under the /3d/ cache header refreshes on deploy.
    expect(body).toMatch(/src="\/3d\/stage\.js\?v=\d+"/);
    expect(body).toMatch(/\/3d\/mark\.js\?v=\d+/);
    expect(body).toContain('"three": "/3d/vendor/three.module.js"');
    expect(body).not.toContain("unpkg");
    expect(body).toContain("<vintage-stage");
    expect(body).toContain("minimal");
    // Never a viewer toolbar or an export button on an invitation.
    expect(body).not.toMatch(/Download (OBJ|GLB)/);
  });

  it("is set as the landing page is: the name small in the corner, the way in as words", async () => {
    const { body } = await get("chai");
    expect(body).toContain('<a class="brand" href="/">VIN<span class="t">T</span>AGE<em>Members only</em></a>');
    expect(body).toContain('"Courier New", Courier, monospace');
    expect(body).not.toContain("Helvetica");
    expect(body).not.toContain("border-radius: 999px");
  });

  it("names the inviter, which is the reason to open it", async () => {
    const { status, body } = await get("chai-katz-photographs");
    expect(status).toBe(200);
    expect(body).toContain("<title>Chai invited you to VINTAGE</title>");
    expect(body).toContain('content="Chai invited you to VINTAGE"');
  });

  it("gives the crawler absolute URLs, since a relative og:image is dropped", async () => {
    const { body } = await get("chai");
    expect(body).toContain('content="https://vintage.example/invite-card.png"');
    expect(body).toContain('content="https://vintage.example/i/chai"');
  });

  it("sends someone without the app to the install link when there is one", async () => {
    process.env.VINTAGE_INSTALL_URL = "https://testflight.apple.com/join/abc";
    const { body } = await get("chai");
    expect(body).toContain("https://testflight.apple.com/join/abc");
    expect(body).toContain("vintage://invite/chai");
  });

  it("still shows the code once there is an install link, since the invitation is sent as the link alone", async () => {
    // The link does not survive installing the app; the code is what the
    // newcomer types then, and the message that carried it is gone.
    process.env.VINTAGE_INSTALL_URL = "https://apps.apple.com/app/id6808026151";
    const { body } = await get("chai");
    expect(body).toContain('<span class="code">chai</span>');
    expect(body).toContain("I have an invitation");
  });

  it("shows no code for a spent invitation, with or without an install link", async () => {
    process.env.VINTAGE_INSTALL_URL = "https://apps.apple.com/app/id6808026151";
    const { body } = await get("spent-invite");
    expect(body).not.toContain('class="code"');
  });

  it("falls back to the app's own scheme when there is no install link", async () => {
    const { body } = await get("chai");
    expect(body).toContain('class="cta" href="vintage://invite/chai"');
    expect(body).toContain("private testing");
  });

  it("says an invitation is spent and offers the application instead, never the invitation", async () => {
    const { status, body } = await get("spent-invite");
    expect(status).toBe(200);
    expect(body).toContain("invited you, but has no invitations left now.");
    expect(body).not.toContain("taken up");
    expect(body).toContain('<a class="cta" href="/apply">Apply for membership</a>');
    expect(body).toContain('<p class="note">Membership is by application or invitation.</p>');
    expect(body).not.toContain("vintage://invite/");
    expect(body).not.toContain("Copy invitation");
    expect(body).not.toContain("data-copy");
  });

  it("tells a stranger nothing about a link that does not exist", async () => {
    const { status, body } = await get("no-such-link");
    expect(status).toBe(404);
    expect(body).not.toContain("invited you to VINTAGE.");
    // The same way in as a spent invitation: the application.
    expect(body).toContain('<a class="cta" href="/apply">Apply for membership</a>');
    expect(body).not.toContain('class="code"');
    expect(body).not.toContain("Copy invitation");
  });

  it("offers no way in while it cannot check the invitation, not even the application", async () => {
    delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    const { status, body } = await get("chai");
    expect(status).toBe(503);
    expect(body).not.toContain('class="cta"');
    expect(body).not.toContain("Copy invitation");
  });

  it("normalises case, so a link retyped in caps still works", async () => {
    const { status } = await get("CHAI");
    expect(status).toBe(200);
    expect(seen).toEqual(["chai"]);
  });

  it("refuses a malformed slug before it reaches the database", async () => {
    for (const bad of ["../../etc/passwd", "ck", "-chai", "chai katz"]) {
      const { status } = await get(bad);
      expect(status, bad).toBe(404);
    }
    expect(seen).toEqual([]);
  });

  it("escapes a display name, which is text a member chose", async () => {
    links["xss-link"] = [{ inviter: "<script>alert(1)</script>", open: true }];
    const { body } = await get("xss-link");
    expect(body).not.toContain("<script>alert(1)</script>");
    expect(body).toContain("&lt;script&gt;");
  });

  // A misconfigured deployment must not masquerade as "no such link" —
  // that would answer 404 to every real invitation and look like working
  // software. It is also still not a way to probe for slugs: every input
  // gets the same answer when the database is unreachable.
  it("says 503, not 404, when it cannot reach the database", async () => {
    delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
    const { status, body, headers } = await get("chai");
    expect(status).toBe(503);
    expect(body).toContain("cannot be checked just now");
    expect(headers["Cache-Control"]).toBe("no-store");
  });

  it("says the same thing for every slug when the database is unreachable", async () => {
    delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    const real = await get("chai");
    const fake = await get("no-such-link");
    expect(real.status).toBe(503);
    expect(fake.status).toBe(503);
    expect(real.body).toBe(fake.body.replace("no-such-link", "chai"));
  });

  it("treats a Supabase error or timeout as unavailable, not as absent", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("network");
    });
    expect((await get("chai")).status).toBe(503);

    vi.stubGlobal("fetch", async () => ({ ok: false, json: async () => ({}) }) as unknown as Response);
    expect((await get("chai")).status).toBe(503);
  });

  it("copies the whole link from an open invitation, with or without an install link", async () => {
    const button = '<button class="copy" type="button" data-copy="https://vintage.example/i/chai">Copy invitation</button>';
    expect((await get("chai")).body).toContain(button);
    process.env.VINTAGE_INSTALL_URL = "https://apps.apple.com/app/id6808026151";
    expect((await get("chai")).body).toContain(button);
  });

  it("copies inside the tap, falls back to a hidden textarea, and says Copied", async () => {
    const { body } = await get("chai");
    const script = body.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
    expect(script).toContain("navigator.clipboard.writeText");
    expect(script).toContain("document.createElement('textarea')");
    expect(script).toContain("document.execCommand('copy')");
    expect(script).toContain("'Copied'");
    // Inline only: nothing is loaded from anywhere for it, and nothing is sent.
    expect(body).not.toMatch(/<script[^>]+src="https?:/);
    expect(script).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon/);
  });

  it("copies the link on Get started, then goes to the install link, waiting at most 300 ms", async () => {
    process.env.VINTAGE_INSTALL_URL = "https://apps.apple.com/app/id6808026151";
    const { body } = await get("chai");
    expect(body).toContain(
      '<a class="cta" href="https://apps.apple.com/app/id6808026151" data-copy="https://vintage.example/i/chai">Get started</a>',
    );
    expect(body).toContain('<a class="have" href="vintage://invite/chai">I already have VINTAGE</a>');
    const script = body.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
    expect(script).toContain("event.preventDefault()");
    expect(script).toContain("setTimeout(go, 300)");
    // It goes whether or not the copy went through, and the note says which.
    expect(script).toContain(
      "copy(start.getAttribute('data-copy')).then(function () { tell(true); go(); }, function () { tell(false); go(); });",
    );
    expect(script).toContain("location.href = href");
  });

  it("says to paste the invitation into Invitation, which is true on every build, and never to tap Paste", async () => {
    process.env.VINTAGE_INSTALL_URL = "https://apps.apple.com/app/id6808026151";
    const { body } = await get("chai");
    expect(body).toContain(
      '<p class="note"><span data-copied-note aria-live="polite">Get started copies your invitation.</span> In VINTAGE, choose “I have an invitation” and paste it into Invitation, or enter <span class="code">chai</span></p>',
    );
    expect(body).not.toMatch(/tap Paste/i);
  });

  it("never says the invitation is copied before it is: Safari's banner installs the app without copying anything", async () => {
    process.env.VINTAGE_INSTALL_URL = "https://apps.apple.com/app/id6808026151";
    const { body } = await get("chai");
    expect(body).toContain("apple-itunes-app");
    // As the page arrives, with or without its script.
    const page = body.replace(/<script[\s\S]*?<\/script>/g, "");
    expect(page).not.toMatch(/is copied|Copied/);

    for (const clipboard of ["works", "refuses"] as const) {
      // Copy invitation.
      let at = await stage(body, clipboard);
      expect(at.note.textContent, clipboard).toBe("Get started copies your invitation.");
      at.button.click();
      await settle();
      expect(at.note.textContent, clipboard).toBe(clipboard === "works" ? "Your invitation is copied." : "Couldn’t copy. Enter the code below.");
      expect(at.button.textContent, clipboard).toBe(clipboard === "works" ? "Copied" : "Couldn’t copy");

      // Get started: says which, and goes to the App Store either way.
      at = await stage(body, clipboard);
      expect(at.start).not.toBeNull();
      at.start?.click();
      await settle();
      expect(at.note.textContent, clipboard).toBe(clipboard === "works" ? "Your invitation is copied." : "Couldn’t copy. Enter the code below.");
      expect(at.location.href, clipboard).toBe("https://apps.apple.com/app/id6808026151");
    }
  });

  it("runs its own script: each button copies the link itself, and Get started goes only once the copy is done", async () => {
    process.env.VINTAGE_INSTALL_URL = "https://apps.apple.com/app/id6808026151";
    const { body } = await get("chai");
    const link = "https://vintage.example/i/chai";
    const store = "https://apps.apple.com/app/id6808026151";

    // Copy invitation writes the link, nothing else, and says so.
    let at = await stage(body, "works");
    at.button.click();
    await settle();
    expect(at.written).toEqual([link]);
    expect(at.button.textContent).toBe("Copied");

    // Get started: the link's own navigation is stopped, the link is written, and the App Store waits for the copy.
    at = await stage(body, "works");
    at.start?.click();
    expect(at.prevented()).toBe(1);
    expect(at.written).toEqual([link]);
    expect(at.location.href).toBe("");
    await settle();
    expect(at.location.href).toBe(store);
    // The 300 ms wait, once the copy has gone, goes nowhere a second time.
    at.location.href = "elsewhere";
    at.timers.find((t) => t.ms === 300)?.run();
    expect(at.location.href).toBe("elsewhere");

    // A copy that never answers: the App Store after 300 ms, not before.
    at = await stage(body, "hangs");
    at.start?.click();
    await settle();
    expect(at.written).toEqual([link]);
    expect(at.location.href).toBe("");
    const wait = at.timers.find((t) => t.ms === 300);
    expect(wait).toBeDefined();
    wait?.run();
    expect(at.location.href).toBe(store);

    // A modifier-click is the browser's own: nothing stopped, nothing copied, nowhere sent.
    for (const key of ["metaKey", "ctrlKey", "shiftKey", "altKey"] as const) {
      at = await stage(body, "works");
      at.start?.click({ [key]: true });
      await settle();
      expect({ key, prevented: at.prevented(), written: at.written, href: at.location.href }).toEqual({ key, prevented: 0, written: [], href: "" });
    }

    // writeText refused: the hidden textarea copies the same link, the page says it is copied, and Get started still goes.
    at = await stage(body, "fallback");
    at.button.click();
    await settle();
    expect(at.viaTextarea).toEqual([link]);
    expect(at.button.textContent).toBe("Copied");
    at = await stage(body, "fallback");
    at.start?.click();
    await settle();
    expect(at.viaTextarea).toEqual([link]);
    expect(at.note.textContent).toBe("Your invitation is copied.");
    expect(at.location.href).toBe(store);
  });

  it("says when Copy invitation fails on the page without an install link, where the note has nothing to change", async () => {
    const { body } = await get("chai");
    expect(body).not.toContain("<span data-copied-note");
    const at = await stage(body, "refuses");
    at.button.click();
    await settle();
    expect(at.button.textContent).toBe("Couldn’t copy");
    expect(at.start).toBeNull();
  });

  it("shows Safari's app banner only for an open invitation, and only once there is an install link", async () => {
    const banner = '<meta name="apple-itunes-app" content="app-id=6808026151, app-argument=https://vintage.example/i/chai">';
    expect((await get("chai")).body).not.toContain("apple-itunes-app");
    process.env.VINTAGE_INSTALL_URL = "https://apps.apple.com/app/id6808026151";
    expect((await get("chai")).body).toContain(banner);
    expect((await get("spent-invite")).body).not.toContain("apple-itunes-app");
    expect((await get("no-such-link")).body).not.toContain("apple-itunes-app");
  });

  it("escapes what it copies and what the banner hands the app", async () => {
    // The copied link and the banner's app-argument are built from the
    // visitor's host, so that is where the hostile value goes in.
    process.env.VINTAGE_INSTALL_URL = 'https://apps.apple.com/app/id6808026151?x="><b>';
    const { body } = await get("chai", 'vintage.example"><b>');
    expect(body).not.toContain('"><b>');
    const link = "https://vintage.example&quot;&gt;&lt;b&gt;/i/chai";
    expect(body).toContain(`<button class="copy" type="button" data-copy="${link}">Copy invitation</button>`);
    expect(body).toContain(
      `<a class="cta" href="https://apps.apple.com/app/id6808026151?x=&quot;&gt;&lt;b&gt;" data-copy="${link}">Get started</a>`,
    );
    expect(body).toContain(`<meta name="apple-itunes-app" content="app-id=6808026151, app-argument=${link}">`);
  });

  it("links the removal form from the foot, beside the documents", async () => {
    for (const slug of ["chai", "spent-invite", "no-such-link"]) {
      const { body } = await get(slug);
      expect(body, slug).toContain('<a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/takedown">Report or remove</a>');
    }
  });

  it("lets a crawler cache only briefly, and never indexes the page", async () => {
    const { body, headers } = await get("chai");
    expect(headers["Cache-Control"]).toContain("s-maxage=60");
    expect(body).toContain('name="robots" content="noindex"');
  });
});

/** A JPEG's width and height, from its first start-of-frame marker. */
function jpegSize(jpeg: Buffer): { width: number; height: number } | null {
  let i = 2;
  while (i + 9 < jpeg.length) {
    if (jpeg[i] !== 0xff) return null;
    const marker = jpeg[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return { height: jpeg.readUInt16BE(i + 5), width: jpeg.readUInt16BE(i + 7) };
    i += 2 + jpeg.readUInt16BE(i + 2);
  }
  return null;
}

/**
 * The owner's pencil drawing of an evening in a ballroom lies under the
 * whole page, faint, as it lies under the invitation card in the app. It
 * must not cost a word its legibility, a crawler its card, or a stranger a
 * request to anyone else's server, and nothing a member typed can reach it.
 */
describe("the ballroom under the invitation page", () => {
  const root = path.resolve(__dirname, "..");
  const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
  const styleOf = (body: string) => body.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";

  it("is served from this site, a JPEG wide enough for a phone at @3x and light enough to arrive quickly", () => {
    const file = path.join(root, "public/invite-ballroom.jpg");
    expect(existsSync(file)).toBe(true);
    const jpeg = readFileSync(file);
    expect(jpeg[0]).toBe(0xff);
    expect(jpeg[1]).toBe(0xd8);
    // The drawing's own 1484 pixels, enlarged once: 1800 by 1286, its proportions kept.
    expect(jpegSize(jpeg)).toEqual({ width: 1800, height: 1286 });
    expect(jpeg.length).toBeLessThan(300_000);
    // Not the crawler's card: that stays the picture iMessage shows.
    expect(jpeg.equals(readFileSync(path.join(root, "public/invite-card.png")))).toBe(false);
  });

  it("lies under everything, edge to edge, fixed to the screen, on the page's own paper", async () => {
    const { body } = await get("chai");
    const style = styleOf(body);
    // The first thing in the page, hidden from screen readers.
    expect(body).toMatch(/<body>\s*<div class="ballroom" aria-hidden="true"><\/div>\s*<a class="brand"/);
    expect(body.match(/class="ballroom"/g)).toHaveLength(1);
    const layer = style.match(/\.ballroom \{([\s\S]*?)\}/)?.[1] ?? "";
    expect(layer).toContain("position: fixed; z-index: -1; left: 0; top: 0; width: 100%; height: 100vh; height: 100lvh;");
    // Covered, toward the dancers and the couple, on the paper until it arrives.
    expect(layer).toContain('background: #FAF6EF url("/invite-ballroom.jpg") 78% 60% / cover no-repeat;');
    expect(layer).toContain("pointer-events: none;");
    // The paper is the page's (the canvas under the layer); the body is clear, or it would cover the drawing.
    expect(style).toContain("html { background: #FAF6EF; }");
    expect(style).toMatch(/html, body \{ margin: 0; min-height: 100%; color: #2B2620; \}/);
    expect(style).not.toMatch(/body \{[^}]*background/);
  });

  it("lets the drawing show through round the V: the stage is clear on this page, and only here", async () => {
    const { body } = await get("chai");
    expect(styleOf(body)).toContain("vintage-stage { --stage-bg: transparent; --stage-ink: #2B2620;");
    expect(styleOf(body)).not.toContain("--stage-bg: #FAF6EF");
    // The stage is clear wherever --stage-bg says so, and its scene is drawn on a clear canvas: no paper box, no flash.
    const stage = read("public/3d/stage.js");
    expect(stage).toContain("background: var(--stage-bg, transparent);");
    expect(stage).toContain("new THREE.WebGLRenderer({ antialias: true, alpha: true })");
    expect(stage).not.toMatch(/setClearColor|scene\.background/);
    expect(read("public/3d/mark.js")).not.toMatch(/setClearColor|\.background\s*=/);
    // The front door keeps its stage on paper: the drawing is the invitation's alone.
    const home = read("public/home.html");
    expect(home).toContain("--stage-bg: var(--paper);");
    expect(home).not.toContain("invite-ballroom");
  });

  it("is the same on every invitation page: open, spent, no longer open, and while it cannot check", async () => {
    const open = await get("chai");
    const spent = await get("spent-invite");
    const gone = await get("no-such-link");
    delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    const unchecked = await get("chai");
    expect([open.status, spent.status, gone.status, unchecked.status]).toEqual([200, 200, 404, 503]);
    for (const page of [spent, gone, unchecked]) {
      expect(styleOf(page.body)).toBe(styleOf(open.body));
      expect(page.body).toContain('<div class="ballroom" aria-hidden="true"></div>');
    }
  });

  it("takes nothing from the request: the drawing and the page's style are the same whatever name or link", async () => {
    links["xss-link"] = [{ inviter: '</style><div class="ballroom" style="background:url(https://evil.example/x)">', open: true }];
    const plain = await get("chai");
    const hostile = await get("xss-link", "evil.example");
    expect(styleOf(hostile.body)).toBe(styleOf(plain.body));
    expect(hostile.body.match(/<style>/g)).toHaveLength(1);
    expect(hostile.body.match(/<\/style>/g)).toHaveLength(1);
    expect(hostile.body.match(/class="ballroom"/g)).toHaveLength(1);
    expect(hostile.body).toContain("&lt;/style&gt;&lt;div class=&quot;ballroom&quot;");
    // The drawing's address is the site's own path, never the host the request named.
    expect(styleOf(hostile.body)).not.toContain("evil.example");
  });

  it("asks no one else's server for it, and leaves the crawler's card as it was", async () => {
    const { body } = await get("chai");
    for (const [, url] of styleOf(body).matchAll(/url\(([^)]*)\)/g)) expect(url).toMatch(/^"\/[^/]/);
    expect(body).toContain('<meta property="og:image" content="https://vintage.example/invite-card.png">');
    expect(body).toContain('<meta name="twitter:image" content="https://vintage.example/invite-card.png">');
    expect(body).toContain('<meta property="og:image:width" content="1200">');
    expect(body).toContain('<meta property="og:image:height" content="630">');
    expect(body.match(/invite-ballroom/g)).toHaveLength(1);
    expect(body).not.toMatch(/<meta[^>]+invite-ballroom/);
  });
});
