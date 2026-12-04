import { describe, expect, it, vi } from "vitest";

/** The native module the next fresh load of src/api/places.ts finds (null: the binary has none). */
const phone = vi.hoisted(() => ({ module: null as null | Record<string, unknown> }));

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: () => phone.module }));

const { canSearchPlaces, placeFields, searchPlaces } = await import("@/api/places");
const { MAX_LOCATION_LENGTH, clampLocation } = await import("@/utils/validation");

/** src/api/places.ts loaded afresh, finding `module` as the binary's VintagePlaces. */
async function withModule(module: null | Record<string, unknown>) {
  phone.module = module;
  vi.resetModules();
  const places = await import("@/api/places");
  phone.module = null;
  return places;
}

const LISBON = { id: "apple:lisbon", name: "Lisbon", subtitle: "Portugal", lat: 38.7223, lng: -9.1393, category: "" };
const CAFE = { id: "apple:cafe", name: "A Brasileira", subtitle: "Rua Garrett, Lisbon, Portugal", lat: 38.7107, lng: -9.1424, category: "MKPOICategoryCafe" };

describe("places without the native provider", () => {
  it("says so, and answers with nothing rather than pretending", async () => {
    expect(canSearchPlaces()).toBe(false);
    expect(await searchPlaces("Bar Pitti")).toEqual([]);
  });

  it("suggests nothing near a point, and reads no photograph's point", async () => {
    const places = await withModule(null);
    expect(places.canSearchNearby()).toBe(false);
    expect(await places.nearbyPlaces({ lat: 38.7223, lng: -9.1393 }, 250)).toEqual([]);
    expect(await places.photoPointFor("ABC/L0/001")).toBeNull();
    expect(await places.photoPointFor(undefined)).toBeNull();
  });

  it("on a binary built before nearby, searches by words and suggests nothing", async () => {
    const places = await withModule({ search: async () => [] });
    expect(places.canSearchPlaces()).toBe(true);
    expect(places.canSearchNearby()).toBe(false);
    expect(await places.nearbyPlaces({ lat: 38.7223, lng: -9.1393 }, 250)).toEqual([]);
    expect(await places.photoPointFor("ABC/L0/001")).toBeNull();
  });

  it("writes a chosen place's own name, id and point onto a post — and nothing without one", () => {
    expect(placeFields({ id: "apple:1", name: "Bar Pitti", subtitle: "New York", lat: 40.73, lng: -74.0, category: null })).toEqual({
      location: "Bar Pitti",
      place_id: "apple:1",
      lat: 40.73,
      lng: -74.0,
    });
    expect(placeFields(null)).toEqual({ location: null, place_id: null, lat: null, lng: null });
  });
});

describe("a place's name, as a post can keep it", () => {
  // posts_location_check (0005): char_length(location) <= 80, in characters.
  const chars = (t: string | null) => Array.from(t ?? "").length;

  it("is held to the database's limit, counted as Postgres counts", () => {
    expect(MAX_LOCATION_LENGTH).toBe(80);
    const long = "Hôtel 🌉 ".repeat(20);
    expect(chars(long)).toBeGreaterThan(80);
    const kept = clampLocation(long);
    expect(chars(kept)).toBeLessThanOrEqual(80);
    expect(long.startsWith(kept!)).toBe(true);
    // No character cut in half: every one of the kept is whole.
    expect(kept).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    // Eighty characters that are more than eighty UTF-16 units are kept whole.
    const emoji = "🌉".repeat(80);
    expect(emoji.length).toBe(160);
    expect(clampLocation(emoji)).toBe(emoji);
    expect(clampLocation(emoji + "🌉")).toBe(emoji);
  });

  it("is trimmed, and nothing at all is no place", () => {
    expect(clampLocation("  Leith  ")).toBe("Leith");
    expect(clampLocation("   ")).toBeNull();
    expect(clampLocation(null)).toBeNull();
    expect(clampLocation(undefined)).toBeNull();
    expect(clampLocation("a".repeat(80))).toBe("a".repeat(80));
    expect(clampLocation(`${"a".repeat(79)} b`)).toBe("a".repeat(79));
  });

  it("is what a place chosen from the map writes, with its id whole", () => {
    const name = "The Grand Old Harbour Hotel by the Water, with Its Gardens, Terrace Bar and Long Pier";
    const id = `apple:${"x".repeat(150)}`;
    const fields = placeFields({ id, name, subtitle: "Leith", lat: 55.97, lng: -3.17, category: null });
    expect(chars(fields.location)).toBe(80);
    expect(name.startsWith(fields.location!)).toBe(true);
    expect(fields.place_id).toBe(id);
  });
});

describe("the places near a point", () => {
  it("asks the module with the point and the radius, held to 0 to 1000 metres", async () => {
    const asked: number[][] = [];
    const places = await withModule({
      search: async () => [],
      nearby: async (lat: number, lng: number, radius: number) => {
        asked.push([lat, lng, radius]);
        return [CAFE, LISBON];
      },
    });
    expect(places.canSearchNearby()).toBe(true);
    const point = { lat: 38.7107, lng: -9.1424 };
    expect(await places.nearbyPlaces(point, 250)).toEqual([
      { ...CAFE, category: "MKPOICategoryCafe" },
      { ...LISBON, category: null },
    ]);
    await places.nearbyPlaces(point, 5000);
    await places.nearbyPlaces(point, -20);
    await places.nearbyPlaces(point, Number.NaN);
    await places.nearbyPlaces(point, 0);
    expect(asked).toEqual([
      [38.7107, -9.1424, 250],
      [38.7107, -9.1424, 1000],
      [38.7107, -9.1424, 0],
      [38.7107, -9.1424, 0],
      [38.7107, -9.1424, 0],
    ]);
  });

  it("drops an answer with no name or no point, and asks nothing for a point that is not one", async () => {
    let calls = 0;
    const places = await withModule({
      search: async () => [],
      nearby: async () => {
        calls++;
        return [CAFE, { ...LISBON, lat: Number.NaN }, { ...LISBON, name: "" }, null];
      },
    });
    expect(await places.nearbyPlaces({ lat: 38.7107, lng: -9.1424 }, 250)).toEqual([{ ...CAFE }]);
    expect(calls).toBe(1);
    for (const point of [{ lat: 0, lng: 0 }, { lat: 91, lng: 0 }, { lat: 10, lng: 181 }, { lat: Number.NaN, lng: 1 }]) {
      expect(await places.nearbyPlaces(point, 250)).toEqual([]);
    }
    expect(calls).toBe(1);
  });

  it("tells Maps not reached from nothing named: a module that rejects is a failure, not an empty list", async () => {
    const places = await withModule({
      search: async () => [],
      nearby: async () => {
        throw Object.assign(new Error("Apple Maps could not be reached."), { code: "unreachable" });
      },
    });
    await expect(places.nearbyPlaces({ lat: 38.7107, lng: -9.1424 }, 250)).rejects.toMatchObject({ code: "unreachable" });
    const empty = await withModule({ search: async () => [], nearby: async () => [] });
    await expect(empty.nearbyPlaces({ lat: 38.7107, lng: -9.1424 }, 250)).resolves.toEqual([]);
  });

  it("looks 250 metres around the photograph, and around the phone by how sure iOS is", async () => {
    const { PHOTO_RADIUS_M, nearRadiusFor } = await withModule(null);
    expect(PHOTO_RADIUS_M).toBe(250);
    expect(nearRadiusFor(null)).toBe(300);
    expect(nearRadiusFor(Number.NaN)).toBe(300);
    expect(nearRadiusFor(5)).toBe(200);
    expect(nearRadiusFor(50)).toBe(200);
    expect(nearRadiusFor(100)).toBe(200);
    expect(nearRadiusFor(150)).toBe(300);
    expect(nearRadiusFor(400)).toBe(800);
    expect(nearRadiusFor(900)).toBe(1000);
    expect(nearRadiusFor(1000)).toBe(1000);
    // Precise Location off answers to within kilometres: the town alone.
    expect(nearRadiusFor(1500)).toBe(0);
    expect(nearRadiusFor(9000)).toBe(0);
  });
});

describe("a library photograph's own point", () => {
  it("is read by its identifier, and checked", async () => {
    const asked: string[] = [];
    const answers: unknown[] = [
      { lat: 51.5007, lng: -0.1246 },
      { lat: 0, lng: 0 },
      { lat: 95, lng: 0 },
      null,
      { lat: "51.5", lng: 0 },
    ];
    const places = await withModule({
      search: async () => [],
      nearby: async () => [],
      photoPoint: async (id: string) => {
        asked.push(id);
        return answers.shift();
      },
    });
    expect(await places.photoPointFor("A/L0/001")).toEqual({ lat: 51.5007, lng: -0.1246 });
    expect(await places.photoPointFor("A/L0/002")).toBeNull();
    expect(await places.photoPointFor("A/L0/003")).toBeNull();
    expect(await places.photoPointFor("A/L0/004")).toBeNull();
    expect(await places.photoPointFor("A/L0/005")).toBeNull();
    expect(await places.photoPointFor(undefined)).toBeNull();
    expect(await places.photoPointFor("")).toBeNull();
    expect(asked).toEqual(["A/L0/001", "A/L0/002", "A/L0/003", "A/L0/004", "A/L0/005"]);
  });

  it("is nothing when the module throws", async () => {
    const places = await withModule({
      search: async () => [],
      photoPoint: async () => {
        throw new Error("no access");
      },
    });
    expect(await places.photoPointFor("A/L0/001")).toBeNull();
  });
});
