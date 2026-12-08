import { describe, expect, it } from "vitest";
import { WORDS, readDraft, signedAs, validateRemoval, type RemovalKind } from "@/takedown/validate";

/**
 * The removal form's rules are the database's (migration 0046), checked
 * here first so a person sees what to fix beside the field. Every kind has
 * a required statement; a copyright notice also names the work and gives
 * the accuracy statement; the signature is the name.
 */

const base = {
  email: "jane@example.com",
  name: "Jane Doe",
  acting_for: "self",
  relationship: "",
  locations: "https://vintagesocial.app/s/0123456789abcdef0123456789abcdef",
  description: "A photograph of me, taken in private, posted without my consent.",
  work: "",
  good_faith: "yes",
  signature: "Jane Doe",
};

function form(kind: RemovalKind | string, over: Record<string, string | undefined> = {}) {
  const fields: Record<string, string | undefined> = { kind, ...base, ...over };
  if (kind === "copyright") {
    fields.work = over.work ?? "My photograph of the harbour at dusk, published on my own site in 2024.";
    fields.accurate = "accurate" in over ? over.accurate : "yes";
  }
  return fields;
}

function errorsOf(fields: Record<string, string | undefined>) {
  const check = validateRemoval(fields);
  return check.ok ? {} : check.errors;
}

describe("the removal form's rules", () => {
  it("passes a complete request of each kind, as the database will be sent it", () => {
    for (const kind of ["intimate", "copyright", "other"] as const) {
      const check = validateRemoval(form(kind));
      expect(check.ok, kind).toBe(true);
      if (!check.ok) continue;
      expect(check.input.kind).toBe(kind);
      expect(check.input.goodFaith).toBe(true);
      expect(check.input.accurate).toBe(kind === "copyright");
      expect(check.input.work === "").toBe(kind !== "copyright");
      expect(check.input.relationship).toBe("");
    }
  });

  it("knows only the three kinds", () => {
    expect(errorsOf(form("dmca")).kind).toBe(WORDS.kind);
    expect(errorsOf(form("")).kind).toBe(WORDS.kind);
    expect(errorsOf(form("COPYRIGHT")).kind).toBeUndefined();
  });

  it("wants an email address it can write to, at most 254 characters", () => {
    for (const email of ["", "jane", "jane@example", "jane @example.com", "@example.com", "jane@.com x"]) {
      expect(errorsOf(form("intimate", { email })).email, email).toBe(WORDS.email);
    }
    expect(errorsOf(form("intimate", { email: `${"a".repeat(242)}@example.com` })).email).toBeUndefined();
    expect(errorsOf(form("intimate", { email: `${"a".repeat(243)}@example.com` })).email).toMatch(/at most 254/);
    expect(errorsOf(form("other", { email: "  jane@example.com  " })).email).toBeUndefined();
  });

  it("wants a name of 2 to 120 characters, counted as the database counts them", () => {
    expect(errorsOf(form("intimate", { name: "J", signature: "J" })).name).toBe(WORDS.name);
    expect(errorsOf(form("intimate", { name: "Jo", signature: "Jo" })).name).toBeUndefined();
    const long = "J".repeat(120);
    expect(errorsOf(form("intimate", { name: long, signature: long })).name).toBeUndefined();
    expect(errorsOf(form("intimate", { name: `${long}J`, signature: `${long}J` })).name).toMatch(/at most 120/);
    // One character outside the basic plane is one character, not two.
    expect(errorsOf(form("intimate", { name: "𝒥", signature: "𝒥" })).name).toBe(WORDS.name);
  });

  it("asks who is asking, and how someone acting for another is authorized", () => {
    for (const kind of ["intimate", "copyright", "other"] as const) {
      expect(errorsOf(form(kind, { acting_for: "" })).acting_for, kind).toBe(WORDS.acting_for);
      expect(errorsOf(form(kind, { acting_for: "someone" })).acting_for, kind).toBe(WORDS.acting_for);
      expect(errorsOf(form(kind, { acting_for: "authorized" })).relationship, kind).toBe(WORDS.relationship);
      expect(errorsOf(form(kind, { acting_for: "authorized", relationship: "Her mother" })).relationship, kind).toBeUndefined();
      expect(errorsOf(form(kind, { acting_for: "authorized", relationship: "x".repeat(121) })).relationship, kind).toMatch(/120/);
    }
    const authorized = validateRemoval(form("intimate", { acting_for: "authorized", relationship: "Her mother" }));
    expect(authorized.ok && authorized.input.relationship).toBe("Her mother");
    // Someone asking for themselves sends no relationship, whatever was typed there.
    const self = validateRemoval(form("intimate", { relationship: "typed, then changed my mind" }));
    expect(self.ok && self.input.relationship).toBe("");
  });

  it("wants where it is: 1 to 2000 characters, at most 10 lines with something on them", () => {
    expect(errorsOf(form("intimate", { locations: "" })).locations).toBe(WORDS.locations);
    expect(errorsOf(form("intimate", { locations: " \n \r\n " })).locations).toBe(WORDS.locations);
    const ten = Array.from({ length: 10 }, (_, i) => `@member${i}`).join("\r\n");
    expect(errorsOf(form("intimate", { locations: ten })).locations).toBeUndefined();
    // Blank lines, and lines of spaces, are not places.
    expect(errorsOf(form("intimate", { locations: `${ten}\n\n   \n` })).locations).toBeUndefined();
    expect(errorsOf(form("intimate", { locations: `${ten}\n@one-more` })).locations).toMatch(/at most 10/);
    expect(errorsOf(form("intimate", { locations: "x".repeat(2000) })).locations).toBeUndefined();
    expect(errorsOf(form("intimate", { locations: "x".repeat(2001) })).locations).toMatch(/2,000/);
  });

  it("wants what it shows in 20 to 4000 characters", () => {
    expect(errorsOf(form("other", { description: "Too short." })).description).toBe(WORDS.description);
    expect(errorsOf(form("other", { description: "x".repeat(20) })).description).toBeUndefined();
    expect(errorsOf(form("other", { description: `   ${"x".repeat(19)}   ` })).description).toBe(WORDS.description);
    expect(errorsOf(form("other", { description: "x".repeat(4000) })).description).toBeUndefined();
    expect(errorsOf(form("other", { description: "x".repeat(4001) })).description).toMatch(/4,000/);
  });

  it("sends nothing of any kind without its statement ticked, the other kind's included", () => {
    for (const kind of ["intimate", "copyright", "other"] as const) {
      const errors = errorsOf(form(kind, { good_faith: undefined }));
      expect(errors.good_faith, kind).toBeTruthy();
      expect(errorsOf(form(kind, { good_faith: "" })).good_faith, kind).toBeTruthy();
    }
    expect(errorsOf(form("other", { good_faith: "yes" })).good_faith).toBeUndefined();
  });

  it("wants the work and the accuracy statement in a copyright notice, and only there", () => {
    expect(errorsOf(form("copyright", { work: "" })).work).toBe(WORDS.work);
    expect(errorsOf(form("copyright", { work: "x".repeat(1001) })).work).toMatch(/1,000/);
    expect(errorsOf(form("copyright", { accurate: undefined })).accurate).toBe(WORDS.accurate);
    expect(errorsOf(form("copyright", { accurate: "" })).accurate).toBe(WORDS.accurate);
    // Not asked of the other kinds, and not sent for them.
    const intimate = validateRemoval({ ...form("intimate"), work: "something", accurate: "yes" });
    expect(intimate.ok && intimate.input.work).toBe("");
    expect(intimate.ok && intimate.input.accurate).toBe(false);
  });

  it("takes the signature as the name, setting aside case and runs of spaces, and nothing else", () => {
    expect(errorsOf(form("intimate", { signature: "jane   DOE" })).signature).toBeUndefined();
    expect(errorsOf(form("intimate", { signature: " Jane Doe " })).signature).toBeUndefined();
    expect(errorsOf(form("intimate", { signature: "Jane" })).signature).toBe(WORDS.signature);
    expect(errorsOf(form("intimate", { signature: "" })).signature).toBe(WORDS.signature);
    expect(errorsOf(form("intimate", { signature: "Jane Doe." })).signature).toBe(WORDS.signature);
    expect(signedAs("  Jane \t  Doe ")).toBe("jane doe");
    const long = `${"J".repeat(60)} ${"D".repeat(59)}`;
    expect(errorsOf(form("intimate", { name: long, signature: long.replace(" ", "      ") })).signature).toMatch(/at most 120/);
  });

  it("cleans as the database cleans: trimmed, one kind of line break, no control characters", () => {
    const draft = readDraft({
      kind: " Copyright ",
      name: "  Jane\u0000 Doe\n",
      locations: "  @one  \r\n@two\u0007\r\n",
      description: "Line one\r\nline\ttwo\u0000",
      good_faith: "on",
    });
    expect(draft.kind).toBe("copyright");
    expect(draft.name).toBe("Jane Doe");
    expect(draft.locations).toBe("@one\n@two");
    expect(draft.description).toBe("Line one\nlinetwo");
    expect(draft.goodFaith).toBe(true);
    expect(draft.accurate).toBe(false);
    // A form parsed into arrays, as Vercel parses a repeated field, reads its first value.
    expect(readDraft({ email: ["a@b.co", "c@d.co"] }).email).toBe("a@b.co");
    expect(readDraft(new URLSearchParams("email=a%40b.co&name=Jane+Doe")).name).toBe("Jane Doe");
  });

  it("names every failing field at once, so one answer shows everything to fix", () => {
    const check = validateRemoval({ kind: "copyright" });
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(Object.keys(check.errors).sort()).toEqual(
      ["accurate", "acting_for", "description", "email", "good_faith", "locations", "name", "signature", "work"].sort(),
    );
  });

  it("says what to fix plainly: no exclamation, no code", () => {
    for (const words of Object.values(WORDS)) {
      expect(words).not.toContain("!");
      expect(words).not.toMatch(/invalid|error|\b22023\b/i);
      expect(words).toMatch(/\.$/);
    }
  });
});
