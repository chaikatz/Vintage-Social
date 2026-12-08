/**
 * The removal form's rules: the database's own (`file_removal_request`,
 * migration 0046), checked first here so that a person sees what to fix
 * next to the field, in words, instead of a code.
 *
 * The form is cleaned as the database cleans it: trimmed, control
 * characters taken out (newlines kept in the two long fields), lengths
 * counted in characters as Postgres counts them. What passes here is what
 * the database is sent, so the two never disagree about a request; and
 * where a rule could be read two ways, this side takes the stricter
 * reading, so nothing this side accepts is refused there.
 *
 * Pure: no environment, no network, no HTML.
 */

export type RemovalKind = "intimate" | "copyright" | "other";
export const KINDS: readonly RemovalKind[] = ["intimate", "copyright", "other"];

export type ActingFor = "self" | "authorized";

/** The fields a rule can fail on, named as the database names them in `invalid:<field>`. */
export type RemovalField =
  | "kind"
  | "email"
  | "name"
  | "acting_for"
  | "relationship"
  | "locations"
  | "description"
  | "work"
  | "good_faith"
  | "accurate"
  | "signature";

export type RemovalErrors = Partial<Record<RemovalField, string>>;

/** What the form sent, cleaned, before any rule: what the form is refilled with. */
export interface RemovalDraft {
  kind: string;
  email: string;
  name: string;
  actingFor: string;
  relationship: string;
  locations: string;
  description: string;
  work: string;
  goodFaith: boolean;
  accurate: boolean;
  signature: string;
}

/** A request every rule passed: what the database is sent. */
export interface RemovalInput {
  kind: RemovalKind;
  email: string;
  name: string;
  actingFor: ActingFor;
  /** "" when asking for oneself. */
  relationship: string;
  locations: string;
  description: string;
  /** "" unless it is a copyright notice. */
  work: string;
  goodFaith: true;
  /** Only a copyright notice gives the accuracy statement. */
  accurate: boolean;
  signature: string;
}

export type RemovalCheck = { ok: true; input: RemovalInput } | { ok: false; errors: RemovalErrors };

/** A form as Vercel hands it over (parsed or not), or as the tests write it. */
export type FormFields = URLSearchParams | Record<string, string | string[] | undefined | null>;

export const LIMITS = {
  email: 254,
  name: { min: 2, max: 120 },
  relationship: 120,
  locations: { max: 2000, lines: 10 },
  description: { min: 20, max: 4000 },
  work: 1000,
} as const;

/** The words for each field, where the form shows what to fix. */
export const WORDS: Record<RemovalField, string> = {
  kind: "Choose what you are asking us to remove.",
  email: "Enter an email address we can write to.",
  name: "Enter your full name.",
  acting_for: "Choose whether you are asking for yourself or for someone you act for.",
  relationship: "Say how you are authorized to act for them.",
  locations: "Say where it is: a share link, a /post/ link or a username, one to a line.",
  description: "Say what it shows, in at least 20 characters.",
  work: "Say which work is yours.",
  good_faith: "Tick this statement to send the request.",
  accurate: "Tick this statement to send the notice.",
  signature: "Type your full name exactly as you gave it above.",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Characters as Postgres's char_length counts them, not UTF-16 halves. */
export function characters(value: string): number {
  return [...value].length;
}

/** One line of text: every control character out, newlines included, then trimmed. */
function line(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim();
}

/** A long field: line breaks as one \n, every other control character out, then trimmed. */
function block(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, "")
    .trim();
}

function field(fields: FormFields, name: string): string {
  const raw = fields instanceof URLSearchParams ? fields.get(name) : fields[name];
  const one = Array.isArray(raw) ? raw[0] : raw;
  return typeof one === "string" ? one : "";
}

/** A ticked checkbox sends a value; an unticked one sends nothing. */
function ticked(fields: FormFields, name: string): boolean {
  return field(fields, name).trim() !== "";
}

/** The form's fields, cleaned as the database cleans them. */
export function readDraft(fields: FormFields): RemovalDraft {
  return {
    kind: line(field(fields, "kind")).toLowerCase(),
    email: line(field(fields, "email")),
    name: line(field(fields, "name")),
    actingFor: line(field(fields, "acting_for")).toLowerCase(),
    relationship: line(field(fields, "relationship")),
    // A line of spaces is an empty line, whoever counts.
    locations: block(field(fields, "locations"))
      .split("\n")
      .map((l) => l.trimEnd())
      .join("\n"),
    description: block(field(fields, "description")),
    work: block(field(fields, "work")),
    goodFaith: ticked(fields, "good_faith"),
    accurate: ticked(fields, "accurate"),
    signature: line(field(fields, "signature")),
  };
}

/** A name or signature as compared: case and runs of spaces set aside. */
export function signedAs(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

export function isKind(value: unknown): value is RemovalKind {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

/** Every rule the database applies, for each kind. */
export function validateRemoval(fields: FormFields): RemovalCheck {
  const d = readDraft(fields);
  const errors: RemovalErrors = {};

  if (!isKind(d.kind)) errors.kind = WORDS.kind;

  if (!EMAIL.test(d.email)) errors.email = WORDS.email;
  else if (characters(d.email) > LIMITS.email) errors.email = "An email address can be at most 254 characters.";

  if (characters(d.name) < LIMITS.name.min) errors.name = WORDS.name;
  else if (characters(d.name) > LIMITS.name.max) errors.name = "A name can be at most 120 characters.";

  if (d.actingFor !== "self" && d.actingFor !== "authorized") errors.acting_for = WORDS.acting_for;
  else if (d.actingFor === "authorized") {
    if (!d.relationship) errors.relationship = WORDS.relationship;
    else if (characters(d.relationship) > LIMITS.relationship) errors.relationship = "Keep this to 120 characters.";
  }

  const lines = d.locations.split("\n").filter((l) => l.trim() !== "").length;
  if (!d.locations) errors.locations = WORDS.locations;
  else if (characters(d.locations) > LIMITS.locations.max) errors.locations = "Keep this to 2,000 characters.";
  else if (lines > LIMITS.locations.lines) errors.locations = "List at most 10 places, one to a line.";

  if (characters(d.description) < LIMITS.description.min) errors.description = WORDS.description;
  else if (characters(d.description) > LIMITS.description.max) errors.description = "Keep this to 4,000 characters.";

  // Every kind has its statement, and none is sent without it.
  if (!d.goodFaith) errors.good_faith = d.kind === "copyright" ? "Tick this statement to send the notice." : WORDS.good_faith;

  if (d.kind === "copyright") {
    if (!d.work) errors.work = WORDS.work;
    else if (characters(d.work) > LIMITS.work) errors.work = "Keep this to 1,000 characters.";
    if (!d.accurate) errors.accurate = WORDS.accurate;
  }

  if (characters(d.signature) < LIMITS.name.min || signedAs(d.signature) !== signedAs(d.name)) {
    errors.signature = WORDS.signature;
  } else if (characters(d.signature) > LIMITS.name.max) {
    errors.signature = "A signature can be at most 120 characters.";
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const kind = d.kind as RemovalKind;
  const actingFor = d.actingFor as ActingFor;
  return {
    ok: true,
    input: {
      kind,
      email: d.email,
      name: d.name,
      actingFor,
      relationship: actingFor === "authorized" ? d.relationship : "",
      locations: d.locations,
      description: d.description,
      work: kind === "copyright" ? d.work : "",
      goodFaith: true,
      accurate: kind === "copyright" ? d.accurate : false,
      signature: d.signature,
    },
  };
}
