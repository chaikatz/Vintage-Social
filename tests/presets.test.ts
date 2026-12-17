import { describe, expect, it } from "vitest";
import { FILTERS, NO_FILTER_ID, dateStampStartsOn, getFilter, isNoFilter } from "@/filters/presets";
import { applyMatrix, buildColorMatrix } from "@/filters/colorMatrix";

describe("VINTAGE filter presets", () => {
  it("ships no film and twenty films, no film first", () => {
    expect(FILTERS).toHaveLength(21);
    expect(FILTERS[0].id).toBe(NO_FILTER_ID);
    expect(isNoFilter(FILTERS[0].id)).toBe(true);
    expect(isNoFilter("seventy")).toBe(false);
  });

  it("leaves a photograph untouched under no film", () => {
    const none = getFilter(NO_FILTER_ID);
    const m = buildColorMatrix(none.adjustments, none.monochrome);
    for (const px of [[0.8, 0.2, 0.4, 1], [0, 0, 0, 1], [1, 1, 1, 1]] as const) {
      const out = applyMatrix(m, [...px]);
      px.forEach((c, i) => expect(Math.abs(out[i] - c)).toBeLessThan(1e-6));
    }
    expect(none.artifacts.fade).toBe(0);
    expect(none.artifacts.vignette).toBe(0);
    expect(none.artifacts.grain).toBe(0);
  });

  it("has unique, stable ids", () => {
    const ids = FILTERS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Ids are stored on posts — renaming any of these is a breaking change.
    expect(ids).toEqual([
      "none",
      "camcorder",
      "digicam",
      "super-eight",
      "cross",
      "drive-in",
      "plastic",
      "archive-bw",
      "seventy",
      "alpine",
      "riviera",
      "ninety-eight",
      "instant",
      "chrome-64",
      "neutral-aged",
      "ember",
      "bleach",
      "cassette",
      "peach",
      "midnight",
      "postcard",
    ]);
  });

  it("keeps every parameter inside its documented range", () => {
    for (const f of FILTERS) {
      expect(f.adjustments.brightness).toBeGreaterThanOrEqual(-1);
      expect(f.adjustments.brightness).toBeLessThanOrEqual(1);
      expect(f.adjustments.contrast).toBeGreaterThanOrEqual(0);
      expect(f.adjustments.contrast).toBeLessThanOrEqual(2);
      expect(f.adjustments.saturation).toBeGreaterThanOrEqual(0);
      expect(f.adjustments.saturation).toBeLessThanOrEqual(2);
      expect(Math.abs(f.adjustments.temperature)).toBeLessThanOrEqual(1);
      expect(Math.abs(f.adjustments.tint)).toBeLessThanOrEqual(1);
      expect(f.artifacts.fade).toBeGreaterThanOrEqual(0);
      expect(f.artifacts.fade).toBeLessThanOrEqual(1);
      expect(f.artifacts.vignette).toBeGreaterThanOrEqual(0);
      expect(f.artifacts.vignette).toBeLessThanOrEqual(1);
      expect(f.artifacts.grain).toBeGreaterThanOrEqual(0);
      expect(f.artifacts.grain).toBeLessThanOrEqual(1);
      f.artifacts.fadeColor.forEach((c) => {
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(1);
      });
    }
  });

  it("archive-bw fully desaturates", () => {
    const spec = getFilter("archive-bw");
    const m = buildColorMatrix(spec.adjustments, spec.monochrome);
    const [r, g, b] = applyMatrix(m, [0.8, 0.2, 0.4, 1]);
    // Channels may be toned slightly, but must be near-equal (monochrome).
    expect(Math.abs(r - g)).toBeLessThan(0.03);
    expect(Math.abs(g - b)).toBeLessThan(0.03);
  });

  it("warm filters actually warm the image", () => {
    for (const id of ["seventy", "riviera"]) {
      const spec = getFilter(id);
      const m = buildColorMatrix(spec.adjustments, spec.monochrome);
      const [r, , b] = applyMatrix(m, [0.5, 0.5, 0.5, 1]);
      expect(r).toBeGreaterThan(b);
    }
  });

  it("alpine cools the image", () => {
    const spec = getFilter("alpine");
    const m = buildColorMatrix(spec.adjustments, spec.monochrome);
    const [r, , b] = applyMatrix(m, [0.5, 0.5, 0.5, 1]);
    expect(b).toBeGreaterThan(r);
  });

  it("only the declared filters start with the date stamp on", () => {
    expect(dateStampStartsOn("riviera")).toBe(true);
    expect(dateStampStartsOn("ninety-eight")).toBe(true);
    expect(dateStampStartsOn("cassette")).toBe(true);
    expect(dateStampStartsOn("midnight")).toBe(true);
    expect(dateStampStartsOn("camcorder")).toBe(true);
    expect(dateStampStartsOn("digicam")).toBe(true);
    expect(dateStampStartsOn("super-eight")).toBe(false);
    expect(dateStampStartsOn("cross")).toBe(false);
    expect(dateStampStartsOn("drive-in")).toBe(false);
    expect(dateStampStartsOn("plastic")).toBe(false);
    expect(dateStampStartsOn("instant")).toBe(false);
    expect(dateStampStartsOn("alpine")).toBe(false);
  });

  it("gives every filter a name and a description", () => {
    for (const f of FILTERS) {
      expect(f.name.length).toBeGreaterThan(0);
      expect(f.description.length).toBeGreaterThan(0);
    }
    const names = FILTERS.map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
    // The description under the tray is one line on a 375 pt iPhone, so the
    // controls below it never jump when the film changes.
    for (const f of FILTERS) expect(f.description.length).toBeLessThanOrEqual(48);
  });

  it("keeps every film that shipped before the newer ones, unchanged in order", () => {
    const ids = FILTERS.map((f) => f.id);
    const before = ["none", "archive-bw", "seventy", "alpine", "riviera", "ninety-eight", "instant", "chrome-64", "neutral-aged", "ember", "bleach", "cassette", "peach", "midnight", "postcard"];
    expect(ids.filter((id) => before.includes(id))).toEqual(before);
  });

  it("camcorder turns white sun cream-yellow and leans green", () => {
    const spec = getFilter("camcorder");
    const m = buildColorMatrix(spec.adjustments, spec.monochrome);
    const [r, g, b] = applyMatrix(m, [1, 1, 1, 1]).map((c) => Math.min(1, Math.max(0, c)));
    // Blue is pulled out of the whites; red and green stay up.
    expect(r - b).toBeGreaterThan(0.1);
    expect(g - b).toBeGreaterThan(0.1);
    // A mid-grey, after the matrix and the shader's fade step (the lift
    // towards the paper colour, as in FRAGMENT_SHADER), comes out greener
    // than it is red: yellow-green, not orange.
    const lift = spec.artifacts.fade * 0.38;
    const [mr, mg] = applyMatrix(m, [0.5, 0.5, 0.5, 1])
      .slice(0, 3)
      .map((c, i) => {
        const v = Math.min(1, Math.max(0, c));
        return v + (spec.artifacts.fadeColor[i] - v) * lift * (1 - v);
      });
    expect(mg).toBeGreaterThan(mr);
    // Shadows lift towards an olive paper, greener than it is red or blue.
    const [fr, fg, fb] = spec.artifacts.fadeColor;
    expect(fg).toBeGreaterThan(fr);
    expect(fg).toBeGreaterThan(fb);
  });

  it("digicam cools the image and drive-in lifts its shadows teal", () => {
    const cam = getFilter("digicam");
    const [r, , b] = applyMatrix(buildColorMatrix(cam.adjustments, cam.monochrome), [0.5, 0.5, 0.5, 1]);
    expect(b).toBeGreaterThan(r);
    const [tr, tg, tb] = getFilter("drive-in").artifacts.fadeColor;
    expect(tg).toBeGreaterThan(tr);
    expect(tb).toBeGreaterThan(tr);
  });

  it("falls back to the neutral filter for unknown ids", () => {
    expect(getFilter("does-not-exist").id).toBe("neutral-aged");
  });
});
