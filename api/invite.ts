import type { VercelRequest, VercelResponse } from "@vercel/node";

/**
 * The invitation page: https://<host>/i/<slug>
 *
 * This exists because a link-preview crawler does not run JavaScript. The
 * app's web build is a single-page bundle, so anything it renders is
 * invisible to iMessage — which is why an invitation used to arrive as a
 * grey bubble. Real HTML with real meta tags is the whole point of this
 * file.
 *
 * It says one thing the app could not: who invited you, before you have an
 * account. That is the reason to open it. Above the words turns the same
 * V as the landing page (public/3d), so an invitation and the front door
 * are one thing. Under all of it, edge to edge and as faint as it was
 * drawn, lies the owner's pencil drawing of an evening in a ballroom: the
 * same drawing that is printed on the invitation card inside the app.
 *
 * From release 1.3 each invitation is for one person (migration 0053):
 * its code (k7mq-x2pd-9hrt) is the link's ending, and is shown and copied
 * here as an old shared link's ending always was, so nothing in this file
 * changed for it. invite_link_owner names the member behind a live code;
 * a used, cancelled or lapsed one, like an unknown one or a shared link
 * past the day those closed, names nobody, and the page answers 404 "This
 * invitation is no longer open." The page says no more than that: it
 * cannot be used to tell a used invitation from one that never was.
 */

const SLUG = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

// The invitation is set exactly as the landing page is (public/home.html):
// the light print of src/theme — cream, ink, the same two faces — under the
// same turning V (public/3d), the name small in the corner, and the way in
// as a line of capitals signed with the short rule.
const PAPER = "#FAF6EF";
const INK = "#2B2620";
const INK_SOFT = "#6E655A";
const INK_FAINT = "#9C927F";
const SERIF = `Georgia, "Times New Roman", serif`;
const MONO = `"Courier New", Courier, monospace`;

/**
 * The owner's pencil drawing of an evening in a ballroom (the diners, the
 * dancers, the band, the blossom and the long pool), served from this site
 * (public/invite-ballroom.jpg): multiplied onto this page's own paper, so
 * its white is exactly the paper and every stroke is as faint as drawn.
 * The page shows plain paper until it arrives, and nothing moves when it
 * does. 1800 pixels across: the drawing's own 1484, enlarged once with a
 * sharp filter so a phone's screen has less to enlarge itself; 143 KB.
 *
 * It covers the screen and stays put while the words scroll over it. The
 * drawing is wider than a phone held upright, so it gives way on the left
 * (the blossom and the pool) and keeps the dancers, the band and the
 * couple at their table; on a screen wider than the drawing it gives way a
 * little at the top, under the ceiling, and keeps the room's people.
 */
const BALLROOM = "/invite-ballroom.jpg";
const BALLROOM_AT = "78% 60%";

/**
 * three.js for the mark, served from this site (public/3d/vendor, r184) —
 * the same map public/home.html carries. It must precede any module script.
 */
const THREE_IMPORT_MAP = `<script type="importmap">
{
  "imports": {
    "three": "/3d/vendor/three.module.js",
    "three/addons/controls/OrbitControls.js": "/3d/vendor/OrbitControls.js"
  }
}
</script>`;

/** Never put untrusted text into HTML unescaped — a display name is chosen
 * by a member, and this page is served to strangers. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Copy, with no library and nothing sent anywhere. The clipboard is written
 * inside the tap itself, as Safari requires; an older browser without the
 * Clipboard API gets a hidden textarea and execCommand. “Get started” copies
 * the link first and then goes to the App Store, so the invitation is
 * waiting to be pasted once the app is installed: the navigation waits for
 * the copy, but never more than 300 ms.
 *
 * The note under Get started says what the tap will do, never that it has
 * been done: Safari's own banner goes to the App Store without copying
 * anything. Only once a copy has gone through does the note say so, and a
 * copy that fails says so too, and points to the code.
 */
const COPY_SCRIPT = `
  <script>
    (function () {
      function viaTextarea(text) {
        var area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.setAttribute('aria-hidden', 'true');
        area.style.position = 'fixed';
        area.style.top = '0';
        area.style.left = '0';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        area.setSelectionRange(0, text.length);
        var copied = false;
        try { copied = document.execCommand('copy'); } catch (e) { copied = false; }
        document.body.removeChild(area);
        return copied;
      }
      function copy(text) {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text).catch(function () {
              if (!viaTextarea(text)) throw new Error('not copied');
            });
          }
        } catch (e) { /* the fallback below */ }
        return viaTextarea(text) ? Promise.resolve() : Promise.reject(new Error('not copied'));
      }
      var note = document.querySelector('[data-copied-note]');
      function tell(copied) {
        if (note) note.textContent = copied ? 'Your invitation is copied.' : 'Couldn’t copy. Enter the code below.';
      }
      Array.prototype.forEach.call(document.querySelectorAll('button.copy[data-copy]'), function (button) {
        var words = button.textContent;
        var timer = null;
        function say(text) {
          button.textContent = text;
          clearTimeout(timer);
          timer = setTimeout(function () { button.textContent = words; }, 2400);
        }
        button.addEventListener('click', function () {
          copy(button.getAttribute('data-copy')).then(function () {
            say('Copied');
            tell(true);
          }, function () {
            say('Couldn’t copy');
            tell(false);
          });
        });
      });
      var start = document.querySelector('a.cta[data-copy]');
      if (start) {
        start.addEventListener('click', function (event) {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          var href = start.href;
          var gone = false;
          function go() { if (!gone) { gone = true; location.href = href; } }
          setTimeout(go, 300);
          copy(start.getAttribute('data-copy')).then(function () { tell(true); go(); }, function () { tell(false); go(); });
        });
      }
    })();
  </script>`;

/**
 * An unknown link and a spent one look identical on purpose — the page
 * must not be usable to test whether a suffix exists. But a database this
 * page cannot reach is a different thing entirely, and collapsing the two
 * would mean a misconfigured deployment quietly answered 404 to every real
 * invitation. So the two are distinguished here and in the status code.
 */
type Lookup =
  | { state: "ok"; inviter: string | null; open: boolean }
  | { state: "unavailable" };

async function lookup(slug: string): Promise<Lookup> {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return { state: "unavailable" };

  try {
    const res = await fetch(`${url}/rest/v1/rpc/invite_link_owner`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_slug: slug }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return { state: "unavailable" };
    const rows = await res.json();
    const row = Array.isArray(rows) ? rows[0] : rows;
    return { state: "ok", inviter: row?.inviter ?? null, open: Boolean(row?.open) };
  } catch {
    return { state: "unavailable" };
  }
}

function page({
  slug,
  inviter,
  open,
  install,
  origin,
  unavailable = false,
}: {
  slug: string;
  inviter: string | null;
  open: boolean;
  install: string | null;
  origin: string;
  unavailable?: boolean;
}): string {
  const known = Boolean(inviter);
  const title = known ? `${inviter} invited you to VINTAGE` : "You're invited to VINTAGE";
  const description = known
    ? open
      ? "A members' club for photographs. Someone put your name forward."
      : "They have no invitations left now."
    : "A members' club for photographs, by invitation only.";

  const heading = unavailable
    ? "This invitation cannot be checked just now. Try again in a moment."
    : known
      ? open
        ? `${escapeHtml(inviter!)} invited you to VINTAGE.`
        : `${escapeHtml(inviter!)} invited you, but has no invitations left now.`
      : "This invitation is no longer open.";

  // The app's own scheme, so someone who already has VINTAGE lands straight
  // on the card with the suffix filled in rather than retyping it.
  const appLink = `vintage://invite/${slug}`;

  // The whole link, which is what the newcomer pastes into Invitation once
  // the app is installed: the message that carried it may be gone by then.
  const link = `${origin}/i/${slug}`;

  // Safari's own banner offers the App Store, and hands the app this link
  // once it is installed. Only for an open invitation, and only once there
  // is a public install to offer.
  const banner =
    open && install
      ? `\n<meta name="apple-itunes-app" content="${escapeHtml(`app-id=6808026151, app-argument=${link}`)}">`
      : "";

  const copyButton = `<button class="copy" type="button" data-copy="${escapeHtml(link)}">Copy invitation</button>`;

  // The card is the same for every invitation, so it is a static file
  // rather than something rendered per request: nothing to fail at the
  // moment a crawler asks for it. The URL must be absolute — a relative
  // og:image is silently dropped by several crawlers, iMessage included,
  // and an invitation without its card is the grey bubble this page
  // exists to avoid.
  //
  // Deliberately impersonal: the inviter's name is on the page, not baked
  // into the image. A name in the shared picture could be forged by
  // anyone who edits the URL before passing it on.
  const card = `${origin}/invite-card.png`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${escapeHtml(`${origin}/i/${slug}`)}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:image" content="${escapeHtml(card)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${escapeHtml(card)}">
<meta name="robots" content="noindex">${banner}
${THREE_IMPORT_MAP}
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; color: ${INK}; }
  /* The paper is the page's own; the body is clear, so the drawing laid under it shows through. */
  html { background: ${PAPER}; }
  /* The drawing, under everything: the screen's size whatever the toolbars do, so it never rescales as Safari's bars come and go. */
  .ballroom {
    position: fixed; z-index: -1; left: 0; top: 0; width: 100%; height: 100vh; height: 100lvh;
    background: ${PAPER} url("${BALLROOM}") ${BALLROOM_AT} / cover no-repeat; pointer-events: none;
  }
  body { font: 400 17px/1.6 ${SERIF}; -webkit-font-smoothing: antialiased; }
  /* The landing page's wordmark at 36% — every measure scaled the same; the rule hangs from the T itself. */
  .brand {
    position: absolute; z-index: 2; left: 24px; top: calc(env(safe-area-inset-top) + 22px);
    text-decoration: none; font: 400 15px/18px ${SERIF}; letter-spacing: 4px; color: ${INK};
  }
  .brand .t { position: relative; display: inline-block; }
  .brand .t::after {
    content: ""; position: absolute; top: 100%; margin-top: 3px;
    left: calc((100% - 4px) / 2); transform: translateX(-50%);
    width: 9px; height: 1px; background: ${INK}; opacity: .85;
  }
  /* Said quietly beneath the name: thin, italic, faint, left-aligned with it. */
  .brand em { display: block; margin-top: 6px; font: italic 300 7px/1 ${SERIF}; letter-spacing: .3px; text-indent: 0; color: ${INK_FAINT}; }
  vintage-stage:not(:defined) { visibility: hidden; }
  /* Clear, not paper: the drawing shows through around the V, which turns over the ballroom. */
  vintage-stage { --stage-bg: transparent; --stage-ink: ${INK}; display: block; width: 100vw; height: 48vh; }
  main { max-width: 430px; margin: 0 auto; padding: 0 40px max(32px, env(safe-area-inset-bottom)); text-align: center; }
  .eyebrow { font: 400 10px/1 ${MONO}; letter-spacing: 3px; text-transform: uppercase; color: ${INK_FAINT}; }
  h1 { font-weight: 400; font-size: clamp(20px, 2.4vw, 26px); line-height: 1.45; margin: 14px 0 22px; text-wrap: pretty; color: ${INK}; }
  /* The way in: a line of capitals signed with the short rule, as at the door. */
  .cta, .have {
    display: inline-flex; flex-direction: column; align-items: center; text-decoration: none;
    font: 400 11px/1 ${MONO}; letter-spacing: 2.4px; text-indent: 2.4px; text-transform: uppercase; color: ${INK};
    padding: 14px 10px; -webkit-tap-highlight-color: transparent;
  }
  .cta::after, .have::after { content: ""; width: 26px; height: 1px; background: ${INK}; opacity: .8; margin-top: 7px; }
  .cta:active, .have:active { opacity: .8; }
  .have { display: flex; margin: 2px auto 0; color: ${INK_SOFT}; }
  .have::after { opacity: .5; }
  /* Copy is said as the other ways are: a quieter line of capitals, no box. */
  .copy {
    display: flex; flex-direction: column; align-items: center; margin: 2px auto 0;
    -webkit-appearance: none; appearance: none; background: none; border: 0; cursor: pointer;
    font: 400 11px/1 ${MONO}; letter-spacing: 2.4px; text-indent: 2.4px; text-transform: uppercase; color: ${INK_SOFT};
    padding: 14px 10px; -webkit-tap-highlight-color: transparent;
  }
  .copy::after { content: ""; width: 26px; height: 1px; background: ${INK}; opacity: .5; margin-top: 7px; }
  .copy:active { opacity: .8; }
  .note { color: ${INK_SOFT}; font-size: 15px; line-height: 1.6; margin: 24px 0 0; }
  .code { display: block; margin-top: 10px; font: 400 15px/1.4 ${MONO}; color: ${INK}; letter-spacing: 3px;
          /* A long suffix should wrap between characters rather than run off
             the page, but a short one must never be split mid-word. */
          overflow-wrap: anywhere; }
  .foot {
    margin-top: 44px; display: flex; flex-direction: column; align-items: center; gap: 6px;
    font: 400 9px/1.3 ${MONO}; letter-spacing: 2.5px; text-transform: uppercase; color: ${INK_FAINT};
  }
  .foot::before { content: ""; width: 24px; height: 1px; background: ${INK}; opacity: .5; margin-bottom: 12px; }
  .foot a { color: inherit; text-decoration: none; }
  @media (max-width: 600px) { vintage-stage { height: 42vh; } }
</style>
</head>
<body>
  <div class="ballroom" aria-hidden="true"></div>
  <a class="brand" href="/">VIN<span class="t">T</span>AGE<em>Members only</em></a>
  <vintage-stage minimal aria-label="The VINTAGE mark, a serif V, turning"></vintage-stage>
  <main>
    <div class="eyebrow">By invitation</div>
    <h1>${heading}</h1>
    ${
      open && install
        ? `<a class="cta" href="${escapeHtml(install)}" data-copy="${escapeHtml(link)}">Get started</a>
           <a class="have" href="${escapeHtml(appLink)}">I already have VINTAGE</a>
           ${copyButton}
           <p class="note"><span data-copied-note aria-live="polite">Get started copies your invitation.</span> In VINTAGE, choose “I have an invitation” and paste it into Invitation, or enter <span class="code">${escapeHtml(slug)}</span></p>`
        : open
          ? `<a class="cta" href="${escapeHtml(appLink)}">Open VINTAGE</a>
             ${copyButton}
             <p class="note">
               VINTAGE is in private testing. If you do not have it yet, ask the member
               who invited you — your invitation is
               <span class="code">${escapeHtml(slug)}</span>
             </p>`
          : unavailable
            ? ""
            : `<a class="cta" href="/apply">Apply for membership</a>
               <p class="note">Membership is by application or invitation.</p>`
    }
    <div class="foot"><span>Members only · Est. 2026</span><span><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/takedown">Report or remove</a></span></div>
  </main>${open ? COPY_SCRIPT : ""}
  <script src="/3d/stage.js?v=4"></script>
  <script type="module">
    import { mountVintageMark } from '/3d/mark.js?v=4';
    mountVintageMark(document.querySelector('vintage-stage'), { fill: 1.6 }).catch(() => {});
  </script>
</body>
</html>`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const raw = String(req.query.slug ?? "").trim().toLowerCase();
  const slug = SLUG.test(raw) ? raw : "";

  const found: Lookup = slug ? await lookup(slug) : { state: "ok", inviter: null, open: false };
  const unavailable = found.state === "unavailable";
  const inviter = found.state === "ok" ? found.inviter : null;
  const open = found.state === "ok" && found.open;
  const install = process.env.VINTAGE_INSTALL_URL ?? null;

  // Vercel sets x-forwarded-host to the host the visitor actually asked
  // for, which is what the crawler must be pointed back at — VERCEL_URL is
  // the deployment's own name and would break on a custom domain.
  const host = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "");
  const proto = host.startsWith("localhost") ? "http" : "https";
  const origin = host ? `${proto}://${host}` : "";

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  // Short cache: an invitation can close at any moment, and a crawler
  // holding a stale "open" for a day is worse than a slightly slower page.
  // Never cache a failure — the deployment may be minutes from being fixed.
  res.setHeader("Cache-Control", unavailable ? "no-store" : "public, max-age=0, s-maxage=60");

  // 503, not 404: the link may well be real and we simply could not ask.
  const status = unavailable ? 503 : inviter ? 200 : 404;
  res.status(status).send(page({ slug, inviter, open, install, origin, unavailable }));
}
