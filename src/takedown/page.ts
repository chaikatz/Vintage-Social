import { WORDS, type RemovalDraft, type RemovalErrors, type RemovalField, type RemovalInput, type RemovalKind } from "./validate";

/**
 * The removal form at /takedown, and the pages it answers with.
 *
 * Anyone can ask us to remove something here, without an account: an
 * intimate image shared without consent, a copyright notice, or anything
 * else. A person reads every request. The pages are set as the legal pages
 * are (scripts/build-legal.mjs), in the light print and, when the phone is
 * dark, the black page; they carry no script and load nothing from
 * anywhere else. Every value that came from a visitor is escaped.
 *
 * Pure: HTML from a few fields, so every page can be tested without a
 * server. No imports from the app's React Native code.
 */

/** The version of the statements below. Changing a statement's words changes this. */
export const STATEMENT_VERSION = "1.2-1";

export const SUPPORT_EMAIL = "support@vintagesocial.app";

/** The statements each kind is sent with, exactly as the person ticks them. */
export const STATEMENTS = {
  intimate: {
    good_faith:
      "I have a good faith belief that the intimate image(s) identified above were published on VINTAGE without the consent of the person shown.",
  },
  copyright: {
    good_faith: "I have a good faith belief that this use is not authorized by the owner, its agent or the law.",
    accurate:
      "The information in this notice is accurate, and under penalty of perjury I am the owner or authorized to act for the owner.",
  },
  other: {
    good_faith: "The information in this request is true to the best of my knowledge, and I ask in good faith.",
  },
} as const;

/** What each kind is called where it is chosen, and the reason it is filed under. */
const KIND = {
  intimate: { tab: "An intimate image", heading: "An intimate image shared without consent", reason: "Intimate image shared without consent" },
  copyright: { tab: "Copyright", heading: "A copyright notice", reason: "Copyright notice" },
  other: { tab: "Something else", heading: "Something else", reason: "Removal request" },
} as const;

/** Who is asking, said as each kind says it. */
const SELF: Record<RemovalKind, string> = {
  intimate: "I am the person shown",
  copyright: "I am the owner of the work",
  other: "I am asking for myself",
};
const AUTHORIZED = "I am authorized to act for them";

/** The name of the hidden field. Nobody can see it or reach it; a program filling every field fills it. */
export const HIDDEN_FIELD = "vintage_fax_7";

/** At most this much of a `?link=` is put into the form. */
const LINK_LIMIT = 500;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** The kind a link or a form asks for; an intimate image when it asks for none. */
export function kindOf(raw: unknown): RemovalKind {
  const value = String(Array.isArray(raw) ? raw[0] : raw ?? "").trim().toLowerCase();
  return value === "copyright" || value === "other" ? value : "intimate";
}

/** A `?link=` as the form takes it: one line, at most 500 characters. */
export function linkPrefill(raw: unknown): string {
  const value = String(Array.isArray(raw) ? raw[0] : raw ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .trim();
  return [...value].slice(0, LINK_LIMIT).join("").trim();
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** `14:05 UTC on Thursday 10 December 2026`, or null for anything that is not a time. */
export function utcTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())} UTC on ${DAYS[at.getUTCDay()]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()}`;
}

const STYLE = `
  :root {
    color-scheme: light dark;
    --paper: #FAF6EF; --raised: #FFFDF8; --ink: #2B2620; --soft: #6E655A; --faint: #9C927F;
    --rule: #E6DECF; --edge: #D5CBB8; --accent: #A65B2A; --danger: #A03B2E;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --paper: #000000; --raised: #1C1C1E; --ink: #FFFFFF; --soft: #AEAEB2; --faint: #8E8E93;
      --rule: #38383A; --edge: #48484A; --accent: #FFFFFF; --danger: #FF453A;
    }
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 16px/1.6 Georgia, "Times New Roman", serif; -webkit-font-smoothing: antialiased; }
  main { max-width: 640px; margin: 0 auto; padding: 48px 20px 80px; }
  .wordmark { font-size: 28px; letter-spacing: 6px; margin: 0 0 4px; }
  .wordmark a { color: inherit; text-decoration: none; }
  .eyebrow { font: 11px/1 "Courier New", monospace; letter-spacing: 2.4px; text-transform: uppercase; color: var(--faint); margin: 0 0 32px; }
  h1 { font-size: 26px; font-weight: normal; margin: 0 0 8px; }
  h2 { font-size: 18px; font-weight: normal; margin: 32px 0 8px; }
  p { margin: 0 0 14px; }
  a { color: var(--accent); }
  hr { border: 0; border-top: 1px solid var(--rule); margin: 40px 0 16px; }
  .foot { font: 10px/1.6 "Courier New", monospace; letter-spacing: 2px; text-transform: uppercase; color: var(--faint); }
  .foot a { color: inherit; }
  .kinds { display: flex; flex-wrap: wrap; gap: 8px 20px; margin: 24px 0 8px; padding: 0; list-style: none;
           font: 11px/1.4 "Courier New", monospace; letter-spacing: 1.8px; text-transform: uppercase; }
  .kinds a { color: var(--soft); text-decoration: none; border-bottom: 1px solid transparent; padding-bottom: 3px; }
  .kinds a[aria-current="page"] { color: var(--ink); border-bottom-color: var(--ink); }
  .alert { border-left: 2px solid var(--danger); padding: 4px 0 4px 12px; color: var(--ink); }
  form { margin-top: 24px; }
  .field { margin: 0 0 22px; }
  label, legend { display: block; font-size: 16px; margin: 0 0 6px; }
  .hint { color: var(--soft); font-size: 14px; margin: -2px 0 8px; }
  .error { color: var(--danger); font-size: 14px; margin: 0 0 8px; }
  input[type="text"], input[type="email"], textarea {
    display: block; width: 100%; padding: 10px 12px; border: 1px solid var(--edge); border-radius: 0;
    background: var(--raised); color: var(--ink); font: 16px/1.5 Georgia, "Times New Roman", serif;
  }
  textarea { resize: vertical; }
  [aria-invalid="true"] { border-color: var(--danger); }
  fieldset { border: 0; margin: 0 0 22px; padding: 0; }
  .choice { display: flex; gap: 10px; align-items: flex-start; margin: 0 0 10px; font-size: 16px; }
  .choice input { margin-top: 5px; flex: none; accent-color: var(--ink); }
  .statement { padding: 12px 0 0; border-top: 1px solid var(--rule); }
  button {
    -webkit-appearance: none; appearance: none; margin-top: 8px; padding: 14px 28px; border: 1px solid var(--ink); border-radius: 0;
    background: var(--ink); color: var(--paper); font: 12px/1 "Courier New", monospace; letter-spacing: 2.4px; text-transform: uppercase; cursor: pointer;
  }
  .aside { position: absolute; left: -10000px; top: auto; width: 1px; height: 1px; overflow: hidden; }
  .lead { font-size: 18px; }
  .copy { min-height: 240px; font: 14px/1.5 "Courier New", monospace; }
`;

const FOOT = `<a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Use</a> · <a href="/support">Support</a>`;

function shell(title: string, body: string, description = "Ask VINTAGE to remove something. No account needed; a person reads every request."): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · VINTAGE</title>
<meta name="description" content="${escapeHtml(description)}">
<style>${STYLE}</style>
</head>
<body>
<main>
  <p class="wordmark"><a href="/">VINTAGE</a></p>
  <p class="eyebrow">Members only · Est. 2026</p>
${body}
  <hr>
  <p class="foot">${FOOT}</p>
</main>
</body>
</html>
`;
}

const TITLE = "Ask us to remove something";

const support = `<a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>`;

/** Every form carries it: a picture of a child can come in under any kind. */
const NCMEC = `  <p>If the person shown is under 18, also report it to the National Center for Missing &amp; Exploited Children at <a href="https://report.cybertip.org/">report.cybertip.org</a>.</p>`;

/** What each kind's form says before its fields. */
function about(kind: RemovalKind): string {
  if (kind === "intimate") {
    return `  <p>We remove an intimate image shared without consent as soon as we can, and no later than 48 hours after we receive a valid request, with the identical copies we know of. The member who posted it is told it was removed, never who asked.</p>
${NCMEC}`;
  }
  if (kind === "copyright") {
    return `  <p>For a photograph or other work of yours that is on VINTAGE without your permission. We remove what a valid notice identifies and tell the member who posted it, who may send a counter-notice.</p>
${NCMEC}`;
  }
  return `  <p>For anything else on VINTAGE you believe should not be there, such as a photograph of you or something about you.</p>
${NCMEC}`;
}

export interface FormPageInput {
  kind: RemovalKind;
  /** What to refill the form with: a `?link=`, or what was sent. */
  draft?: Partial<RemovalDraft>;
  /** What to fix, next to each field. */
  errors?: RemovalErrors;
  /** A `?link=` to keep when another kind is chosen. */
  link?: string;
}

function errorFor(errors: RemovalErrors, name: RemovalField): { note: string; attrs: string } {
  const words = errors[name];
  if (!words) return { note: "", attrs: "" };
  return {
    note: `\n      <p class="error" id="${name}-error">${escapeHtml(words)}</p>`,
    attrs: ` aria-invalid="true" aria-describedby="${name}-error"`,
  };
}

/** The form for one kind, empty or refilled, with what to fix next to each field. */
export function takedownFormPage({ kind, draft = {}, errors = {}, link = "" }: FormPageInput): string {
  const value = (key: keyof RemovalDraft) => {
    const v = draft[key];
    return typeof v === "string" ? escapeHtml(v) : "";
  };
  const tabs = (["intimate", "copyright", "other"] as const)
    .map((k) => {
      const href = `/takedown?kind=${k}${link ? `&link=${encodeURIComponent(link)}` : ""}`;
      return `<li><a href="${escapeHtml(href)}"${k === kind ? ' aria-current="page"' : ""}>${KIND[k].tab}</a></li>`;
    })
    .join("");

  const email = errorFor(errors, "email");
  const name = errorFor(errors, "name");
  const acting = errorFor(errors, "acting_for");
  const relationship = errorFor(errors, "relationship");
  const locations = errorFor(errors, "locations");
  const description = errorFor(errors, "description");
  const work = errorFor(errors, "work");
  const goodFaith = errorFor(errors, "good_faith");
  const accurate = errorFor(errors, "accurate");
  const signature = errorFor(errors, "signature");
  const kindError = errors.kind ? `\n  <p class="error">${escapeHtml(errors.kind)}</p>` : "";
  const alert =
    Object.keys(errors).length > 0
      ? `\n  <p class="alert" role="alert">Some of this needs another look. Each place is marked below.</p>`
      : "";

  const checked = (on: boolean | undefined) => (on ? " checked" : "");
  const statements = STATEMENTS[kind];

  const workField =
    kind === "copyright"
      ? `
    <div class="field">
      <label for="work">The work</label>
      <p class="hint">What the work is, and where you published it, if you did.</p>${work.note}
      <textarea id="work" name="work" rows="3" maxlength="1000" required${work.attrs}>${value("work")}</textarea>
    </div>`
      : "";

  const accurateField =
    kind === "copyright"
      ? `
    <div class="field">${accurate.note}
      <label class="choice"><input type="checkbox" name="accurate" value="yes" required${checked(draft.accurate)}${accurate.attrs}> <span>${escapeHtml(STATEMENTS.copyright.accurate)}</span></label>
    </div>`
      : "";

  const body = `  <h1>${TITLE}</h1>
  <p>You do not need an account. A person reads every request.</p>
  <ul class="kinds">${tabs}</ul>
  <h2>${KIND[kind].heading}</h2>
${about(kind)}
  <p>Writing to ${support} is just as good.</p>
  <p>This covers what is on VINTAGE only.</p>${alert}${kindError}
  <form method="post" action="/takedown" accept-charset="utf-8">
    <input type="hidden" name="kind" value="${kind}">
    <div class="aside" aria-hidden="true"><input type="text" name="${HIDDEN_FIELD}" value="" autocomplete="off" tabindex="-1" aria-hidden="true"></div>
    <div class="field">
      <label for="email">Your email address</label>
      <p class="hint">We write to you here about this request, and use it for nothing else.</p>${email.note}
      <input id="email" name="email" type="email" maxlength="254" autocomplete="email" required value="${value("email")}"${email.attrs}>
    </div>
    <div class="field">
      <label for="name">Your full name</label>${name.note}
      <input id="name" name="name" type="text" maxlength="120" autocomplete="name" required value="${value("name")}"${name.attrs}>
    </div>
    <fieldset>
      <legend>Who you are</legend>${acting.note}
      <label class="choice"><input type="radio" name="acting_for" value="self" required${checked(draft.actingFor === "self")}${acting.attrs}> <span>${SELF[kind]}</span></label>
      <label class="choice"><input type="radio" name="acting_for" value="authorized"${checked(draft.actingFor === "authorized")}${acting.attrs}> <span>${AUTHORIZED}</span></label>
    </fieldset>
    <div class="field">
      <label for="relationship">If you act for them, your relationship to them</label>
      <p class="hint">For example: their parent, their lawyer, their agent.</p>${relationship.note}
      <input id="relationship" name="relationship" type="text" maxlength="120" autocomplete="off" value="${value("relationship")}"${relationship.attrs}>
    </div>
    <div class="field">
      <label for="locations">Where it is</label>
      <p class="hint">Share links, /post/ links or usernames, one to a line, up to 10.</p>${locations.note}
      <textarea id="locations" name="locations" rows="4" maxlength="2000" required${locations.attrs}>${value("locations")}</textarea>
    </div>
    <div class="field">
      <label for="description">What it shows</label>
      <p class="hint">At least 20 characters.</p>${description.note}
      <textarea id="description" name="description" rows="5" maxlength="4000" required${description.attrs}>${value("description")}</textarea>
    </div>${workField}
    <div class="field statement">${goodFaith.note}
      <label class="choice"><input type="checkbox" name="good_faith" value="yes" required${checked(draft.goodFaith)}${goodFaith.attrs}> <span>${escapeHtml(statements.good_faith)}</span></label>
    </div>${accurateField}
    <div class="field">
      <label for="signature">Type your full name as your signature</label>${signature.note}
      <input id="signature" name="signature" type="text" maxlength="120" autocomplete="off" required value="${value("signature")}"${signature.attrs}>
    </div>
    <button type="submit">Send</button>
  </form>`;

  return shell(TITLE, body);
}

export interface ReceivedPageInput {
  kind: RemovalKind;
  reference: string;
  /** For an intimate image: when it is removed by, at the latest. */
  removeBy: string | null;
  email: string;
}

/** The same page whether or not anything in the club matched: the database never says, and neither does this. */
export function takedownReceivedPage({ kind, reference, removeBy, email }: ReceivedPageInput): string {
  const to = escapeHtml(email);
  const when = utcTime(removeBy);
  const next =
    kind === "intimate"
      ? when
        ? `If the image is on VINTAGE and your request is complete, we will remove it by ${when} at the latest, and write to ${to}.`
        : `If the image is on VINTAGE and your request is complete, we will remove it no later than 48 hours after we received it, and write to ${to}.`
      : `A person will read it and write to ${to}.`;
  const body = `  <h1>${TITLE}</h1>
  <p class="lead">Received. Your reference is ${escapeHtml(reference)}.</p>
  <p>${next}</p>
  <p>To add anything, write to ${support} and give the reference.</p>`;
  return shell("Received", body);
}

/** The request as words, for an email: everything that was typed, and the statements given. */
export function requestText(input: RemovalInput): string {
  const who =
    input.actingFor === "authorized" ? `${AUTHORIZED}: ${input.relationship}` : SELF[input.kind];
  const statements = STATEMENTS[input.kind];
  const given: string[] = [statements.good_faith];
  if (input.kind === "copyright" && input.accurate) given.push(STATEMENTS.copyright.accurate);
  const parts = [
    KIND[input.kind].reason,
    `Email: ${input.email}\nName: ${input.name}\n${who}.`,
    `Where it is:\n${input.locations}`,
    `What it shows:\n${input.description}`,
  ];
  if (input.kind === "copyright") parts.push(`The work:\n${input.work}`);
  parts.push(`Statements given (${STATEMENT_VERSION}):\n${given.join("\n")}`);
  parts.push(`Signed: ${input.signature}`);
  return parts.join("\n\n");
}

/** A mailto: link carrying the request whole: the subject, and every word as the body. */
export function requestMailto(input: RemovalInput): string {
  const subject = encodeURIComponent(KIND[input.kind].reason);
  const body = encodeURIComponent(requestText(input).replace(/\n/g, "\r\n"));
  return `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
}

/**
 * The form could not reach the database. The legal channel never goes
 * dark: the same words go by email, in a link that carries them, and on
 * the page to copy, in case a mail app cuts a long link short.
 */
export function takedownUnavailablePage(input: RemovalInput): string {
  const text = requestText(input);
  const body = `  <h1>${TITLE}</h1>
  <p class="lead" role="alert">This form cannot reach us just now. Send the same words by email instead: nothing you typed is lost.</p>
  <p><a href="${escapeHtml(requestMailto(input))}">Write the email to ${SUPPORT_EMAIL}</a></p>
  <p>If your mail app leaves anything out, copy this into an email to ${SUPPORT_EMAIL}:</p>
  <textarea class="copy" readonly aria-label="Your request, to copy into an email">${escapeHtml(text)}</textarea>`;
  return shell("Send it by email", body);
}

/** The form was not sent from this site. Nothing it carried is shown back. */
export function takedownRefusedPage(): string {
  const body = `  <h1>${TITLE}</h1>
  <p class="lead">This request did not come from the form on this site, so it was not sent.</p>
  <p>Open the form at <a href="/takedown">vintagesocial.app/takedown</a>, or write to ${support}.</p>`;
  return shell("Not sent", body);
}

/** More than the form takes. Nothing it carried is read or shown back. */
export function takedownTooLongPage(): string {
  const body = `  <h1>${TITLE}</h1>
  <p class="lead">This is longer than the form takes, so it was not sent.</p>
  <p>Your browser’s Back button returns to what you typed. Shorten it there, or send it to ${support}, where a person reads every message.</p>`;
  return shell("Not sent", body);
}
