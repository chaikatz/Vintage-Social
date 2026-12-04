import { beforeEach, describe, expect, it } from "vitest";
import { forgetPhotoPoint, handOverPhotoPoint, isPoint, photoPointHandedOver, pointFromExif } from "@/utils/photoPoint";

/**
 * Where a picked photograph says it was taken, read for the Where sheet's
 * suggestions only: the four GPS fields and their sides, checked, and held
 * in one slot in memory between the picker and the composer.
 */

/** What iOS hands over for a photograph taken by Westminster Bridge, as the picker flattens it. */
const SHOT_EXIF: Record<string, unknown> = {
  DateTimeOriginal: "2019:07:04 18:32:10",
  Make: "Apple",
  Model: "iPhone 11",
  GPSLatitude: 51.5007,
  GPSLatitudeRef: "N",
  GPSLongitude: 0.1246,
  GPSLongitudeRef: "W",
  GPSAltitude: 11,
  GPSDateStamp: "2019:07:04",
  GPSTimeStamp: "17:32:10",
  "{GPS}": { Latitude: 51.5007, Longitude: 0.1246 },
};

describe("the point a photograph's metadata gives", () => {
  it("reads the flattened fields, the sides giving the sign", () => {
    expect(pointFromExif(SHOT_EXIF)).toEqual({ lat: 51.5007, lng: -0.1246 });
    expect(pointFromExif({ GPSLatitude: 40.7359, GPSLatitudeRef: "N", GPSLongitude: 74.0036, GPSLongitudeRef: "W" })).toEqual({
      lat: 40.7359,
      lng: -74.0036,
    });
    expect(pointFromExif({ GPSLatitude: 33.8688, GPSLatitudeRef: "S", GPSLongitude: 151.2093, GPSLongitudeRef: "E" })).toEqual({
      lat: -33.8688,
      lng: 151.2093,
    });
    // A side in lower case is the same side.
    expect(pointFromExif({ GPSLatitude: 33.8688, GPSLatitudeRef: "s", GPSLongitude: 151.2093, GPSLongitudeRef: "e" })).toEqual({
      lat: -33.8688,
      lng: 151.2093,
    });
  });

  it("reads a nested {GPS} block the same way, and numbers written as strings", () => {
    expect(pointFromExif({ "{GPS}": { Latitude: 38.7223, LatitudeRef: "N", Longitude: 9.1393, LongitudeRef: "W" } })).toEqual({
      lat: 38.7223,
      lng: -9.1393,
    });
    expect(pointFromExif({ GPSLatitude: "48.8584", GPSLatitudeRef: "N", GPSLongitude: "2.2945", GPSLongitudeRef: "E" })).toEqual({
      lat: 48.8584,
      lng: 2.2945,
    });
    // No side given: the sign is kept as written.
    expect(pointFromExif({ GPSLatitude: -12.5, GPSLongitude: 130.8 })).toEqual({ lat: -12.5, lng: 130.8 });
  });

  it("is nothing for 0,0, a point off the globe, or a value that is not a number", () => {
    expect(pointFromExif({ GPSLatitude: 0, GPSLatitudeRef: "N", GPSLongitude: 0, GPSLongitudeRef: "E" })).toBeNull();
    expect(pointFromExif({ GPSLatitude: 91, GPSLatitudeRef: "N", GPSLongitude: 10, GPSLongitudeRef: "E" })).toBeNull();
    expect(pointFromExif({ GPSLatitude: 10, GPSLatitudeRef: "N", GPSLongitude: 181, GPSLongitudeRef: "E" })).toBeNull();
    expect(pointFromExif({ GPSLatitude: Number.NaN, GPSLongitude: 10 })).toBeNull();
    expect(pointFromExif({ GPSLatitude: "north", GPSLongitude: 10 })).toBeNull();
    expect(pointFromExif({ GPSLatitude: "", GPSLongitude: 10 })).toBeNull();
    expect(pointFromExif({ GPSLatitude: 10 })).toBeNull();
  });

  it("is nothing without metadata, or without a GPS block in it", () => {
    expect(pointFromExif(null)).toBeNull();
    expect(pointFromExif(undefined)).toBeNull();
    expect(pointFromExif("GPS")).toBeNull();
    expect(pointFromExif([51.5, -0.12])).toBeNull();
    expect(pointFromExif({ DateTimeOriginal: "2019:07:04 18:32:10", Make: "Apple" })).toBeNull();
    expect(pointFromExif({ "{GPS}": "51.5,-0.12" })).toBeNull();
  });

  it("reads nothing but the four fields: altitude, time and direction are never part of it", () => {
    const point = pointFromExif({ ...SHOT_EXIF, GPSImgDirection: 120, GPSSpeed: 3 });
    expect(Object.keys(point!).sort()).toEqual(["lat", "lng"]);
  });

  it("checks a point as the native side does", () => {
    expect(isPoint({ lat: 51.5, lng: -0.12 })).toBe(true);
    expect(isPoint({ lat: 0, lng: 0 })).toBe(false);
    expect(isPoint({ lat: 0, lng: 12 })).toBe(true);
    expect(isPoint({ lat: -90, lng: 180 })).toBe(true);
    expect(isPoint({ lat: -90.1, lng: 0 })).toBe(false);
    expect(isPoint({ lat: Number.POSITIVE_INFINITY, lng: 0 })).toBe(false);
    expect(isPoint({ lat: "51.5", lng: 0 })).toBe(false);
    expect(isPoint(null)).toBe(false);
  });
});

describe("the one slot between the picker and the composer", () => {
  beforeEach(() => {
    forgetPhotoPoint("file:///a.jpg");
    forgetPhotoPoint("file:///b.jpg");
  });

  it("gives the point back for the same file, and nothing for another", () => {
    handOverPhotoPoint("file:///a.jpg", { lat: 51.5007, lng: -0.1246 });
    expect(photoPointHandedOver("file:///a.jpg")).toEqual({ lat: 51.5007, lng: -0.1246 });
    // Reading leaves it there: the composer can be drawn again.
    expect(photoPointHandedOver("file:///a.jpg")).toEqual({ lat: 51.5007, lng: -0.1246 });
    expect(photoPointHandedOver("file:///b.jpg")).toBeNull();
    expect(photoPointHandedOver(null)).toBeNull();
    expect(photoPointHandedOver("")).toBeNull();
  });

  it("holds one point: a second photograph picked replaces the first", () => {
    handOverPhotoPoint("file:///a.jpg", { lat: 51.5007, lng: -0.1246 });
    handOverPhotoPoint("file:///b.jpg", { lat: 38.7223, lng: -9.1393 });
    expect(photoPointHandedOver("file:///a.jpg")).toBeNull();
    expect(photoPointHandedOver("file:///b.jpg")).toEqual({ lat: 38.7223, lng: -9.1393 });
  });

  it("is let go of for its own file only", () => {
    handOverPhotoPoint("file:///a.jpg", { lat: 51.5007, lng: -0.1246 });
    forgetPhotoPoint("file:///b.jpg");
    expect(photoPointHandedOver("file:///a.jpg")).not.toBeNull();
    forgetPhotoPoint("file:///a.jpg");
    expect(photoPointHandedOver("file:///a.jpg")).toBeNull();
  });

  it("never holds a point that is not one, and hands back a copy", () => {
    handOverPhotoPoint("file:///a.jpg", { lat: 0, lng: 0 });
    expect(photoPointHandedOver("file:///a.jpg")).toBeNull();
    const given = { lat: 51.5007, lng: -0.1246 };
    handOverPhotoPoint("file:///a.jpg", given);
    given.lat = 1;
    const back = photoPointHandedOver("file:///a.jpg")!;
    back.lng = 2;
    expect(photoPointHandedOver("file:///a.jpg")).toEqual({ lat: 51.5007, lng: -0.1246 });
  });
});
