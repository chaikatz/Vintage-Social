import { describe, expect, it } from "vitest";
import { FILTERS, getFilter } from "@/filters/presets";
import { darkPaper } from "@/filters/overlayPaper";

describe("the live overlay's fade layer", () => {
  it("is unchanged for every film that shipped before Drive-In", () => {
    const before = ["archive-bw", "seventy", "alpine", "riviera", "ninety-eight", "instant", "chrome-64", "neutral-aged", "ember", "bleach", "cassette", "peach", "midnight", "postcard"];
    for (const id of before) expect(darkPaper(getFilter(id).artifacts.fadeColor)).toBe(1);
  });

  it("gives a dark paper only its share, so Drive-In's teal lifts shadows rather than washing the clip", () => {
    const share = darkPaper(getFilter("drive-in").artifacts.fadeColor);
    expect(share).toBeGreaterThan(0.5);
    expect(share).toBeLessThan(0.8);
  });

  it("never exceeds the full layer for any film", () => {
    for (const f of FILTERS) {
      const share = darkPaper(f.artifacts.fadeColor);
      expect(share).toBeGreaterThan(0);
      expect(share).toBeLessThanOrEqual(1);
    }
  });
});
