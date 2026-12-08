import { describe, expect, it } from "vitest";
import { LEGAL_TITLES, PRIVACY_POLICY, TERMS_OF_USE, legalText } from "@/legal/documents";

describe("the documents the store asks for", () => {
  it("exist, say what the app does, and are what the screens show", () => {
    expect(legalText("privacy")).toBe(PRIVACY_POLICY);
    expect(legalText("terms")).toBe(TERMS_OF_USE);
    expect(LEGAL_TITLES.privacy).toBe("Privacy Policy");
    // The parts Apple reads for: photo library, deletion, blocking, reporting, age.
    for (const phrase of ["photo", "delete your account", "block", "aged 18 and over", "from version 1.2", "vintagesocial.app/takedown"]) {
      expect(PRIVACY_POLICY.toLowerCase()).toContain(phrase);
    }
    for (const phrase of ["report", "block", "24 hours", "delete your account", "18 or over", "48 hours", "vintagesocial.app/takedown"]) {
      expect(TERMS_OF_USE.toLowerCase()).toContain(phrase);
    }
  });

  it("keep headings and paragraphs apart for rendering", () => {
    const headings = PRIVACY_POLICY.split(/\n\n+/).filter((p) => p.startsWith("## "));
    expect(headings.length).toBeGreaterThan(4);
    expect(headings.every((h) => !h.includes("\n"))).toBe(true);
    expect(headings).toContain("## If you are not a member");
    const terms = TERMS_OF_USE.split(/\n\n+/).filter((p) => p.startsWith("## "));
    expect(terms).toEqual(expect.arrayContaining(["## Intimate images shared without consent", "## Copyright"]));
    expect(terms.every((h) => !h.includes("\n"))).toBe(true);
  });
});
