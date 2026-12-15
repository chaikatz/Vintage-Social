import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LibrarySource, PageRequest, Print } from "@/darkroom/types";

/**
 * On this day's reminders, naming where the member was: "7 years ago
 * today, you were in Japan." Worked out on the phone, from the member's
 * own posts and the points Photos keeps for a few photographs, with a map
 * of the world's countries that comes with the app; never where the
 * member usually is; and never by asking anyone anything.
 */

const h = vi.hoisted(() => ({
  locale: "en_US" as string | undefined,
  native: {
    photoPoint: null as null | ((id: string) => Promise<{ lat: number; lng: number } | null>),
    search: null as null | ((q: string) => Promise<unknown[]>),
    nearby: null as null | ((lat: number, lng: number, r: number) => Promise<unknown[]>),
  },
}));

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  Settings: { get: (key: string) => (key === "AppleLocale" ? h.locale : undefined) },
}));
// The places module as an iPhone binary has it: the real src/api/places.ts, over a native module of our own.
vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: () => h.native }));
// The counts' file, which these tests never write.
vi.mock("@/utils/diskCache", () => ({ readDiskCache: () => null, writeDiskCache: () => undefined, deleteDiskCache: () => undefined }));

const { dayNoticeBody, dayPlaceBody } = await import("@/memories/dayNoticeWords");
const { countryAt, decodeShapes, BORDER_DEGREES, LETTERS } = await import("@/memories/countries");
const { COUNTRY_SHAPES } = await import("@/memories/countryShapes");
const place = await import("@/memories/dayPlace");
const { parseTallies } = await import("@/memories/dayCounts");
const { photoPointFor, canReadPhotoPoints } = await import("@/api/places");
const { MAX_LOCATION_LENGTH } = await import("@/utils/validation");
const script = await import("../scripts/build-countries.mjs");

const TOKYO = { lat: 35.68, lng: 139.76 };
const KYOTO = { lat: 35.01, lng: 135.77 };
const NEW_YORK = { lat: 40.73, lng: -73.99 };
const LISBON = { lat: 38.72, lng: -9.14 };
const PARIS = { lat: 48.857, lng: 2.352 };
const day2026 = new Date(2026, 2, 1, 10);

beforeEach(() => {
  h.locale = "en_US";
  h.native.photoPoint = null;
  h.native.search = null;
  h.native.nearby = null;
});

describe("what the notice says", () => {
  it("names the place, how long ago from the notice's own day, and how many photographs, in the server memory's words", () => {
    expect(dayPlaceBody({ year: 2019, name: "Japan" }, 14, day2026)).toBe("7 years ago today, you were in Japan. 14 photographs from this day.");
    expect(dayPlaceBody({ year: 2025, name: "the United States" }, 3, day2026)).toBe(
      "1 year ago today, you were in the United States. 3 photographs from this day.",
    );
    expect(dayPlaceBody({ year: 2016, name: "Lisbon" }, 1, day2026)).toBe("10 years ago today, you were in Lisbon. 1 photograph from this day.");
    // Short enough for the lock screen, under "On this day".
    expect(dayPlaceBody({ year: 2019, name: "the Democratic Republic of the Congo" }, 128, day2026).length).toBeLessThanOrEqual(100);
  });

  it("says the count and the years, as before, when there is no place", () => {
    expect(dayNoticeBody(14, [2016, 2019, 2023])).toBe("14 photographs from this day in 2016, 2019 and 2023.");
    expect(dayNoticeBody(1, [2019])).toBe("1 photograph from this day in 2019.");
    expect(dayNoticeBody(3, [])).toBe("3 photographs from this day in other years.");
  });
});

describe("the map of the world's countries", () => {
  it("knows the country of a point inside one, and of a coast its outline cuts off", () => {
    const named = (p: { lat: number; lng: number }) => countryAt(p)?.name ?? null;
    expect(countryAt(TOKYO)).toEqual({ code: "JP", name: "Japan" });
    expect(countryAt(NEW_YORK)).toEqual({ code: "US", name: "the United States" });
    expect(named(LISBON)).toBe("Portugal");
    expect(named(PARIS)).toBe("France");
    expect(named({ lat: 51.507, lng: -0.128 })).toBe("the United Kingdom");
    expect(named({ lat: 22.28, lng: 114.16 })).toBe("Hong Kong");
    expect(named({ lat: 1.29, lng: 103.85 })).toBe("Singapore");
    expect(named({ lat: 36.39, lng: 25.46 })).toBe("Greece"); // Santorini
    expect(named({ lat: -22.97, lng: -43.18 })).toBe("Brazil"); // Copacabana, on the beach
    expect(named({ lat: 17.9, lng: -62.85 })).toBe("Saint Barthélemy");
    expect(named({ lat: 35.5, lng: 139.8 })).toBe("Japan"); // out on Tokyo Bay
  });

  it("names nothing it is not sure of: a border, a strait between two countries, the open sea", () => {
    expect(countryAt({ lat: 47.56, lng: 7.59 })).toBeNull(); // Basel, on France and Germany
    expect(countryAt({ lat: 42.33, lng: -83.05 })).toBeNull(); // Detroit, across the river from Canada
    expect(countryAt({ lat: 35, lng: -40 })).toBeNull(); // the middle of the Atlantic
    expect(countryAt({ lat: 0, lng: 0 })).toBeNull();
    expect(countryAt({ lat: Number.NaN, lng: 10 })).toBeNull();
    expect(countryAt(null)).toBeNull();
    expect(BORDER_DEGREES).toBeGreaterThanOrEqual(script.TOLERANCE * 2);
  });

  it("keeps to the border rule in the far north too: never the neighbour, near the borders of Norway, Sweden, Finland and Russia", () => {
    // Riksgränsen, Sweden, a kilometre from Norway; Treriksröset, where Sweden, Finland and Norway meet.
    expect(countryAt({ lat: 68.4285, lng: 18.1245 })).toBeNull();
    expect(countryAt({ lat: 69.06, lng: 20.55 })).toBeNull();
    // Storlien, Sweden, three and a half kilometres from Norway: Sweden; a kilometre nearer the border, nothing.
    expect(countryAt({ lat: 63.316, lng: 12.102 })?.name).toBe("Sweden");
    expect(countryAt({ lat: 63.316, lng: 12.08 })).toBeNull();
    // Points Natural Earth puts in one country, within two and a half kilometres of another: that country, or nothing.
    const near: [number, number, string][] = [
      [67.8629, 23.524, "FI"],
      [66.1491, 23.901, "SE"],
      [62.5753, 12.1332, "SE"],
      [67.559, 16.4442, "NO"],
      [68.5283, 18.1669, "SE"],
      [66.3767, 23.6804, "FI"],
      [61.5744, 29.729, "FI"],
      [69.097, 29.2098, "NO"],
      [69.0708, 20.8617, "FI"],
    ];
    for (const [lat, lng, code] of near) expect([code, null], `${lat}, ${lng}`).toContain(countryAt({ lat, lng })?.code ?? null);
    // Well inside, still named.
    expect(countryAt({ lat: 69.65, lng: 18.96 })?.name).toBe("Norway"); // Tromsø
    expect(countryAt({ lat: 67.85, lng: 20.23 })?.name).toBe("Sweden"); // Kiruna
    expect(countryAt({ lat: 66.5, lng: 25.73 })?.name).toBe("Finland"); // Rovaniemi
  });

  it("never lets an outline stray past the script's tolerance, at any latitude", () => {
    // A border running north at 68°, with a bend twice the tolerance deep: kept, as it would be at 40°.
    const bend = (lat: number) => [
      [18, lat],
      [18 + 2 * script.TOLERANCE / Math.cos((lat * Math.PI) / 180), lat + 0.5],
      [18, lat + 1],
      [17, lat + 1],
      [17, lat],
      [18, lat],
    ];
    for (const lat of [40, 68]) expect(script.simplify(bend(lat), script.TOLERANCE), String(lat)).toHaveLength(5);
    // A bend within the tolerance goes, north or south.
    const slight = [
      [18, 68],
      [18 + script.TOLERANCE / 2, 68.5],
      [18, 69],
      [17, 69],
      [17, 68],
      [18, 68],
    ];
    expect(script.simplify(slight, script.TOLERANCE)).toHaveLength(4);
  });

  it("names nothing anywhere in Western Sahara, though Natural Earth draws most of it inside Morocco", () => {
    expect(countryAt({ lat: 27.15, lng: -13.2 })).toBeNull(); // Laayoune
    expect(countryAt({ lat: 26.74, lng: -11.67 })).toBeNull(); // Smara
    expect(countryAt({ lat: 26.13, lng: -14.48 })).toBeNull(); // Boujdour
    expect(countryAt({ lat: 23.71, lng: -15.94 })).toBeNull(); // Dakhla
    expect(countryAt({ lat: 23.6, lng: -16.3 })).toBeNull(); // off Dakhla, at sea
    // Morocco, north of the line, and Western Sahara's neighbours, still named.
    expect(countryAt({ lat: 27.94, lng: -12.92 })?.name).toBe("Morocco"); // Tarfaya
    expect(countryAt({ lat: 30.42, lng: -9.6 })?.name).toBe("Morocco"); // Agadir
    expect(countryAt({ lat: 18.09, lng: -15.98 })?.name).toBe("Mauritania"); // Nouakchott
    expect(countryAt({ lat: 27.67, lng: -8.15 })?.name).toBe("Algeria"); // Tindouf
  });

  it("never names the neighbour a place too small for the map is left to, nor an island it leaves out nearer a neighbour's coast", () => {
    const code = (lat: number, lng: number) => countryAt({ lat, lng })?.code ?? null;
    // Inside a neighbour's outline, or just off its coast: nothing.
    expect(code(35.8894, -5.3213)).toBeNull(); // Ceuta, not Morocco
    expect(code(35.897, -5.292)).toBeNull(); // Monte Hacho, Ceuta
    expect(code(35.2923, -2.9381)).toBeNull(); // Melilla, not Morocco
    expect(code(42.4637, 1.9817)).toBeNull(); // Llívia, not France
    expect(code(45.968, 8.972)).toBeNull(); // Campione d'Italia, not Switzerland
    expect(code(48.976, -123.064)).toBeNull(); // Point Roberts, not Canada
    expect(code(25.2846, 56.3302)).toBeNull(); // Madha, not the United Arab Emirates
    // Their neighbours, more than three kilometres off, still named; Lugano too, across the lake from Campione.
    expect(code(35.578, -5.368)).toBe("MA"); // Tetouan
    expect(code(35.168, -2.933)).toBe("MA"); // Nador
    expect(code(42.5047, 2.0397)).toBe("FR"); // Font-Romeu
    expect(code(46.0049, 8.9517)).toBe("CH"); // Lugano
    expect(code(49.089, -123.08)).toBe("CA"); // Ladner
    expect(code(25.339, 56.356)).toBe("AE"); // Khor Fakkan
    // Islands named for their own country, not the neighbour whose coast is nearer.
    expect(code(53.59, 6.72)).toBe("DE"); // Borkum, which Natural Earth draws as the Netherlands'
    expect(code(53.677, 6.998)).toBe("DE"); // Juist
    expect(code(53.54, 6.57)).toBe("NL"); // Rottumeroog, nearer Borkum than the Dutch coast
    expect(code(59.024, 11.04)).toBe("NO"); // Skjærhalden, Hvaler, not Sweden
    expect(code(37.96, 124.67)).toBe("KR"); // Baengnyeong, not North Korea
    expect(code(37.665, 125.69)).toBe("KR"); // Yeonpyeong
    expect(code(-9.38, 142.62)).toBe("AU"); // Saibai, not Papua New Guinea
    expect(code(-6.9, 156.1)).toBe("SB"); // Fauro, not Papua New Guinea
    // Islands where a box named for their own country would name a neighbour's: nothing.
    expect(code(49.714, -2.205)).toBeNull(); // Alderney, not France
    expect(code(44.885, -66.95)).toBeNull(); // Campobello, not the United States
    expect(code(44.906, -66.99)).toBeNull(); // Eastport, not Canada
    expect(code(48.783, -123.047)).toBeNull(); // East Point, Saturna, not the United States
    expect(code(48.785, -122.965)).toBeNull(); // Patos Island, not Canada
    expect(code(12.48, -61.455)).toBeNull(); // Carriacou
    expect(code(12.6, -61.43)).toBeNull(); // Union Island, not Grenada
    expect(code(25.65, 50.77)).toBeNull(); // the Hawar Islands, not Qatar
    expect(code(22.04, 114.29)).toBeNull(); // the Dangan Islands, not Hong Kong
  });

  it("cuts an outline along a line of latitude, each side closed along it", () => {
    const square = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
      [0, 0],
    ];
    expect(script.cutRing(square, 1, true)).toEqual([
      [0, 1],
      [4, 1],
      [4, 4],
      [0, 4],
      [0, 1],
    ]);
    expect(script.cutRing(square, 1, false)).toEqual([
      [0, 1],
      [0, 0],
      [4, 0],
      [4, 1],
      [0, 1],
    ]);
    expect(script.cutRing(square, 5, false)).toEqual(square);
    expect(script.cutRing(square, 5, true)).toEqual([]);
    expect(script.WESTERN_SAHARA_NORTH).toBeGreaterThan(27.6564);
    expect(script.WESTERN_SAHARA_NORTH).toBeLessThan(27.67);
  });

  it("says each place as a sentence carries it", () => {
    const named = (lat: number, lng: number) => countryAt({ lat, lng })?.name ?? null;
    expect(named(-12.16, 96.87)).toBe("the Cocos (Keeling) Islands");
    expect(named(-10.49, 105.62)).toBe("Christmas Island");
    expect(named(-11.7, 43.26)).toBe("the Comoros"); // Moroni
    expect(named(-4.62, 55.45)).toBe("the Seychelles"); // Victoria
    expect(named(54.15, -4.48)).toBe("the Isle of Man"); // Douglas
  });

  it("names nothing in a place in dispute, nor in one too small for the map", () => {
    expect(countryAt({ lat: 44.95, lng: 34.1 })).toBeNull(); // Simferopol, Crimea
    expect(countryAt({ lat: 31.777, lng: 35.234 })).toBeNull(); // Jerusalem's Old City
    expect(countryAt({ lat: 42.66, lng: 21.17 })).toBeNull(); // Pristina
    expect(countryAt({ lat: 36.14, lng: -5.35 })).toBeNull(); // Gibraltar, not Spain
    expect(countryAt({ lat: 32.08, lng: 34.78 })?.name).toBe("Israel"); // Tel Aviv
  });

  it("is read from the letters the script writes, outline for outline", () => {
    // Two squares side by side, and an island off the second.
    const square = (w: number, s: number, size: number) => [
      [
        [w, s],
        [w + size, s],
        [w + size, s + size],
        [w, s + size],
        [w, s],
      ],
    ];
    const feature = (a3: string, iso: string, name: string, coordinates: number[][][][]) => ({
      properties: { ADM0_A3: a3, ISO_A2_EH: iso, NAME: name, NAME_LONG: name },
      geometry: { type: "MultiPolygon", coordinates },
    });
    const encoded = script.encodeCountries({
      features: [
        feature("AAA", "AA", "Aland Major", [square(10, 10, 5)]),
        feature("USA", "US", "United States of America", [square(15, 10, 5), square(21.1, 11.2, 0.3)]),
        feature("PSX", "PS", "Palestine", [square(30, 30, 1)]),
      ],
    });
    expect(encoded.countries).toEqual([
      { name: "Aland Major", code: "AA" },
      { name: "", code: "" },
      { name: "the United States", code: "US" },
    ]);
    const rings = decodeShapes(encoded.shapes);
    // The boxes named nothing come last on every map the script writes, as drawn; one named for a country only
    // with that country.
    const unnamed = script.BOXES.filter((b: { of?: string }) => !b.of);
    expect(rings.map((r) => r.country)).toEqual([0, 1, 2, 2, ...unnamed.map(() => 1)]);
    expect(Array.from(rings[4].points)).toEqual(script.BOXES[0].ring.flat());
    const withNorway = script.encodeCountries({ features: [feature("NOR", "NO", "Norway", [square(10, 59, 1)])] });
    expect(withNorway.countries).toEqual([
      { name: "Norway", code: "NO" },
      { name: "", code: "" },
    ]);
    expect(decodeShapes(withNorway.shapes).map((r) => r.country)).toEqual([
      0,
      ...script.BOXES.flatMap((b: { of?: string }) => (b.of === "NOR" ? [0] : b.of ? [] : [1])),
    ]);
    // The large outlines in two-hundredths of a degree, the island in thousandths.
    expect(Array.from(rings[0].points)).toEqual([10, 10, 15, 10, 15, 15, 10, 15]);
    expect(Array.from(rings[3].points)).toEqual([21.1, 11.2, 21.4, 11.2, 21.4, 11.5, 21.1, 11.5]);
    expect(script.nameOf({ ADM0_A3: "COD", ISO_A2_EH: "CD", NAME: "Dem. Rep. Congo", NAME_LONG: "Democratic Republic of the Congo" })).toBe(
      "the Democratic Republic of the Congo",
    );
    expect(script.nameOf({ ADM0_A3: "BIH", ISO_A2_EH: "BA", NAME: "Bosnia and Herz.", NAME_LONG: "Bosnia and Herzegovina" })).toBe(
      "Bosnia and Herzegovina",
    );
    expect(script.writeNumber(0) + script.writeNumber(31) + script.writeNumber(32)).toBe("BqrC");
    // The app reads the letters the script writes; the map spells no word, and needs no escaping.
    expect(LETTERS).toBe(script.ALPHABET);
    expect(COUNTRY_SHAPES).toMatch(/^[^aeiouAEIOUgG"\\\/*]+$/);
  });
});

describe("where the member usually is", () => {
  it("is the region the phone is set to", () => {
    expect(place.regionOf("en_US")).toBe("US");
    expect(place.regionOf("en-GB")).toBe("GB");
    expect(place.regionOf("zh-Hant-TW")).toBe("TW");
    expect(place.regionOf("ja_JP@calendar=japanese")).toBe("JP");
    expect(place.regionOf("en")).toBeNull();
    expect(place.regionOf(undefined)).toBeNull();
    h.locale = "fr_FR";
    expect(place.phoneRegion()).toBe("FR");
  });

  it("is the country most of their own posts' places are in, from two", () => {
    expect(place.postsHome([{ taken_at: null, lat: NEW_YORK.lat, lng: NEW_YORK.lng }])).toBeNull();
    expect(
      place.postsHome([
        { taken_at: null, lat: NEW_YORK.lat, lng: NEW_YORK.lng },
        { taken_at: null, lat: 34.05, lng: -118.24 },
        { taken_at: null, lat: TOKYO.lat, lng: TOKYO.lng },
      ]),
    ).toBe("US");
  });

  it("looks up only their newest fifty posts with a place, and only when the phone's region does not settle it", async () => {
    // Years of posts from New York, then a move to Paris: the newest fifty say France.
    const posted = (i: number, p: { lat: number; lng: number }) => ({
      taken_at: null,
      created_at: new Date(Date.UTC(2020, 0, 1) + i * 86_400_000).toISOString(),
      lat: p.lat,
      lng: p.lng,
    });
    const posts = [...Array.from({ length: 200 }, (_, i) => posted(i, NEW_YORK)), ...Array.from({ length: place.HOME_POSTS }, (_, i) => posted(300 + i, PARIS))];
    expect(place.HOME_POSTS).toBe(50);
    // As the server sends them, the newest first, or in any order.
    expect(place.postsHome([...posts].reverse())).toBe("FR");
    expect(place.postsHome(posts)).toBe("FR");
    // Each post whose point is read, counted.
    let read = 0;
    const counted = posts.map((p) => ({
      taken_at: p.taken_at,
      created_at: p.created_at,
      lng: p.lng,
      get lat() {
        read += 1;
        return p.lat;
      },
    }));
    const isHome = place.homeTeller({ region: "US", posts: counted, sample: null });
    expect(await isHome("US")).toBe(true);
    expect(read).toBe(0);
    expect(await isHome("FR")).toBe(true);
    const once = read;
    expect(await isHome("JP")).toBe(false);
    expect(read).toBe(once);
  });

  it("asks the library only when the phone and the posts do not settle it, once, and with nothing to go on calls every country home", async () => {
    const sample = vi.fn(async () => new Set(["JP"]));
    const isHome = place.homeTeller({ region: "US", posts: [], sample });
    expect(await isHome("US")).toBe(true);
    expect(sample).not.toHaveBeenCalled();
    expect(await isHome("JP")).toBe(true);
    expect(await isHome("FR")).toBe(false);
    expect(sample).toHaveBeenCalledTimes(1);
    // A library too sparse to say: the phone's region decides.
    expect(await place.homeTeller({ region: "US", posts: [], sample: async () => null })("JP")).toBe(false);
    // Nothing at all: no country is named.
    expect(await place.homeTeller({ region: null, posts: [], sample: async () => null })("JP")).toBe(true);
    expect(await place.homeTeller({ region: null, posts: [], sample: null })("JP")).toBe(true);
  });

  it("is, in the library, the countries at least a quarter of a few photographs from across the last four years were taken in", async () => {
    // A photograph every month for five years: Paris most of the time, Tokyo every third month.
    const prints = Array.from({ length: 60 }, (_, i) => print(`m${i}`, new Date(2021, 3 + i, 15, 12)));
    const points = new Map(prints.map((p, i) => [p.id, i % 3 === 0 ? TOKYO : PARIS]));
    const lib = source(prints);
    const read: string[] = [];
    const home = await place.libraryHome(lib, day2026, async (id) => {
      read.push(id);
      return points.get(id) ?? null;
    });
    expect(home).toEqual(new Set(["FR", "JP"]));
    expect(lib.asked.length).toBe(place.HOME_SLICES);
    expect(read.length).toBeLessThanOrEqual(place.HOME_SLICES * 2);
    // Only the last four years were asked about.
    expect(Math.min(...lib.asked.map((r) => r.range.from))).toBeGreaterThanOrEqual(new Date(2022, 2, 1).getTime());
    // Too few with a place to say.
    expect(await place.libraryHome(source(prints.slice(0, 3)), day2026, async () => TOKYO)).toBeNull();
  });
});

describe("choosing the place", () => {
  const tally = (years: number[], counts?: number[]) => ({ total: (counts ?? years.map(() => 1)).reduce((a, b) => a + b, 0), years, counts });
  const at = (points: Record<number, { lat: number; lng: number }[]>) => {
    const asked: number[] = [];
    return { asked, readYear: async (year: number) => (asked.push(year), points[year] ?? []) };
  };
  const usHome = place.homeTeller({ region: "US", posts: [], sample: null });

  it("takes the most photographed year that has a place, the newer of two the same", async () => {
    const { readYear, asked } = at({ 2016: [PARIS, PARIS], 2019: [TOKYO, TOKYO], 2023: [LISBON, LISBON] });
    const chosen = await place.chooseDayPlace({ day: day2026, tally: tally([2016, 2018, 2019, 2023], [2, 9, 5, 5]), posts: [], usual: null, isHome: usHome, readYear });
    // 2018 holds most but has no place; 2019 and 2023 hold five each, 2023 the newer.
    expect(chosen).toEqual({ year: 2023, name: "Portugal" });
    expect(asked).toEqual([2018, 2023]);
    expect(place.yearsByCount(tally([2016, 2018, 2019, 2023], [2, 9, 5, 5]), [2014, 2019], day2026)).toEqual([2018, 2023, 2019, 2016, 2014]);
    // Counts kept before there were counts by year: the newest first.
    expect(place.yearsByCount({ total: 3, years: [2016, 2019, 2023] }, [], day2026)).toEqual([2023, 2019, 2016]);
  });

  it("never names where the member usually is, and with no place says none", async () => {
    const home = await place.chooseDayPlace({
      day: day2026,
      tally: tally([2019, 2023], [4, 2]),
      posts: [],
      usual: null,
      isHome: usHome,
      readYear: at({ 2019: [NEW_YORK, NEW_YORK], 2023: [NEW_YORK, NEW_YORK] }).readYear,
    });
    expect(home).toBeNull();
    const nowhere = await place.chooseDayPlace({ day: day2026, tally: tally([2019], [4]), posts: [], usual: null, isHome: usHome, readYear: at({}).readYear });
    expect(nowhere).toBeNull();
    // No way to read a point: the library names nothing.
    expect(await place.chooseDayPlace({ day: day2026, tally: tally([2019], [4]), posts: [], usual: null, isHome: usHome, readYear: null })).toBeNull();
  });

  it("names a country only when at least two points, and more than half the points read, say it", async () => {
    expect(place.countryOfMost([TOKYO, TOKYO, NEW_YORK])?.name).toBe("Japan");
    expect(place.countryOfMost([TOKYO, KYOTO])?.name).toBe("Japan");
    // One point alone names nothing, however few the others.
    expect(place.countryOfMost([TOKYO])).toBeNull();
    // Two of five: not more than half.
    expect(place.countryOfMost([TOKYO, TOKYO, NEW_YORK, PARIS, LISBON])).toBeNull();
    expect(place.countryOfMost([TOKYO, NEW_YORK])).toBeNull();
    // A point the map is not sure of counts against every country.
    const atSea = { lat: 35, lng: -40 };
    expect(place.countryOfMost([TOKYO, TOKYO, atSea])?.name).toBe("Japan");
    expect(place.countryOfMost([TOKYO, TOKYO, atSea, atSea])).toBeNull();
    expect(place.countryOfMost([])).toBeNull();
  });

  it("does not name a friend's trip: one photograph of the day with a point, the rest with none", async () => {
    // Camera's location off: four years of the member's own photographs, and the day's, with no point; and a
    // friend's photograph from Tokyo, AirDropped with the friend's date and point.
    const day = Array.from({ length: 6 }, (_, i) => print(`d${i}`, new Date(2019, 2, 1, 9 + i)));
    const life = Array.from({ length: 48 }, (_, i) => print(`m${i}`, new Date(2022, 3 + i, 15, 12)));
    const lib = source([...day, ...life]);
    const friends = async (id: string) => (id === "d3" ? TOKYO : null);
    const isHome = place.homeTeller({ region: "US", posts: [], sample: () => place.libraryHome(lib, day2026, friends) });
    const choose = (pointOf: (id: string) => Promise<{ lat: number; lng: number } | null>) =>
      place.chooseDayPlace({
        day: day2026,
        tally: { total: 6, years: [2019], counts: [6] },
        posts: [],
        usual: null,
        isHome,
        readYear: (year) => place.dayPoints(lib, year, day2026, pointOf),
      });
    // Too few of the library's photographs have a point to say where home is, so only the count stops it.
    expect(await place.libraryHome(lib, day2026, friends)).toBeNull();
    expect(await choose(friends)).toBeNull();
    // Two of the day's own with their points: Japan.
    expect(await choose(async (id) => (id === "d1" || id === "d4" ? TOKYO : null))).toEqual({ year: 2019, name: "Japan" });
  });

  it("reads at most three years of the day", async () => {
    // Two points, enough to name Japan, in the fourth year.
    const { readYear, asked } = at({ 2015: [TOKYO, TOKYO] });
    const chosen = await place.chooseDayPlace({
      day: day2026,
      tally: tally([2015, 2017, 2019, 2021, 2023], [1, 2, 3, 4, 5]),
      posts: [],
      usual: null,
      isHome: usHome,
      readYear,
    });
    expect(chosen).toBeNull();
    expect(asked).toEqual([2023, 2021, 2019]);
  });

  it("names the place the member chose for their own post of that day first, in their words", async () => {
    // The library's photographs of the day, enough to name Japan, never read.
    const { readYear, asked } = at({ 2019: [TOKYO, TOKYO] });
    const posts = [
      { taken_at: new Date(2019, 2, 1, 18).toISOString(), location: "  Kyoto ", lat: KYOTO.lat, lng: KYOTO.lng },
      // The day before, and this year: neither is the day.
      { taken_at: new Date(2019, 1, 28, 18).toISOString(), location: "Osaka" },
      { taken_at: new Date(2026, 2, 1, 8).toISOString(), location: "Here" },
    ];
    const chosen = await place.chooseDayPlace({ day: day2026, tally: tally([2019], [3]), posts, usual: null, isHome: usHome, readYear });
    expect(chosen).toEqual({ year: 2019, name: "Kyoto" });
    expect(asked).toEqual([]);
  });

  it("takes the words most of the year's posts carry, and not the words most of all their posts carry", async () => {
    const on = (hour: number, location: string) => ({ taken_at: new Date(2018, 2, 1, hour).toISOString(), location });
    const posts = [on(9, "Brooklyn"), on(10, "Bar Pitti"), on(11, "Bar Pitti"), on(12, "brooklyn"), on(13, "Brooklyn")];
    const all = [...posts, { taken_at: "2020-05-01T12:00:00Z", location: "Brooklyn" }, { taken_at: "2021-05-01T12:00:00Z", location: "Lisbon" }];
    expect(place.usualWords(all)).toBe("brooklyn");
    const chosen = await place.chooseDayPlace({ day: day2026, tally: tally([2018], [5]), posts, usual: place.usualWords(all), isHome: usHome, readYear: null });
    expect(chosen).toEqual({ year: 2018, name: "Bar Pitti" });
    // Not usual: fewer than three, or under a third of their places.
    expect(place.usualWords([on(9, "Brooklyn"), on(10, "Brooklyn")])).toBeNull();
    expect(place.usualWords([on(9, "A"), on(9, "A"), on(9, "A"), ...["B", "C", "D", "E", "F", "G", "H"].map((w) => on(9, w))])).toBeNull();
  });

  it("does not name the country they usually are in, even in their own words", async () => {
    const posts = [{ taken_at: new Date(2019, 2, 1, 12).toISOString(), location: "United States", lat: 39.8, lng: -98.6 }];
    expect(await place.chooseDayPlace({ day: day2026, tally: tally([2019], [3]), posts, usual: null, isHome: usHome, readYear: null })).toBeNull();
  });

  it("reads the 29th of February as On this day does: the 28th in a common year", () => {
    const posts = [
      { taken_at: new Date(2024, 1, 29, 12).toISOString(), location: "Leap" },
      { taken_at: new Date(2025, 1, 28, 12).toISOString(), location: "Common" },
    ];
    expect([...place.postsOnTheDay(posts, new Date(2028, 1, 29, 10)).keys()].sort()).toEqual([2024, 2025]);
    expect([...place.postsOnTheDay(posts, new Date(2026, 1, 28, 10)).keys()]).toEqual([2025]);
    expect([...place.postsOnTheDay(posts, new Date(2026, 2, 1, 10)).keys()]).toEqual([]);
  });

  it("keeps the place with the counts, as long as a post's place may be, and nothing it cannot trust", () => {
    expect(
      parseTallies({
        "2027-03-01": { total: 10, years: [2018, 2019], counts: [7, 3], place: { year: 2019, name: "Japan" } },
        "2027-03-02": { total: 3, years: [2019], counts: [3], place: null },
        "2027-03-03": { total: 3, years: [2019], counts: [2, 1], place: { year: "2019", name: "Japan" } },
        "2027-03-04": { total: 3, years: [2019], place: { year: 2019, name: "x".repeat(81) } },
      }),
    ).toEqual({
      "2027-03-01": { total: 10, years: [2018, 2019], counts: [7, 3], place: { year: 2019, name: "Japan" } },
      "2027-03-02": { total: 3, years: [2019], counts: [3], place: null },
      "2027-03-03": { total: 3, years: [2019] },
      "2027-03-04": { total: 3, years: [2019] },
    });
    expect(place.placeWords("x".repeat(MAX_LOCATION_LENGTH))).toHaveLength(MAX_LOCATION_LENGTH);
  });
});

describe("reading the day's photographs", () => {
  it("reads a few from each end of the day, screenshots left out, one point at a time", async () => {
    const day = Array.from({ length: 30 }, (_, i) => print(`d${i}`, new Date(2019, 2, 1, 8, i * 10), i === 0 ? ["screenshot"] : []));
    const lib = source([...day, print("next", new Date(2019, 2, 2, 9))]);
    const read: string[] = [];
    const points = await place.dayPoints(lib, 2019, day2026, async (id) => {
      read.push(id);
      return id === "d29" ? null : TOKYO;
    });
    expect(lib.asked.map((r) => [r.first, r.order])).toEqual([
      [12, "asc"],
      [12, "desc"],
    ]);
    expect(read).toHaveLength(place.POINTS_PER_YEAR);
    expect(read).not.toContain("d0");
    expect(read).not.toContain("next");
    expect(read[0]).toBe("d1");
    expect(read[read.length - 1]).toBe("d29");
    expect(points).toHaveLength(place.POINTS_PER_YEAR - 1);
  });
});

describe("no network", () => {
  it("reads points through the module's photoPoint alone: no map search, no fetch", async () => {
    const photoPoint = vi.fn(async (id: string) => (id.startsWith("d") ? TOKYO : PARIS));
    const search = vi.fn(async () => []);
    const nearby = vi.fn(async () => []);
    h.native.photoPoint = photoPoint;
    h.native.search = search;
    h.native.nearby = nearby;
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no network here"));
    const xhr = vi.fn();
    vi.stubGlobal("XMLHttpRequest", xhr);
    try {
      expect(canReadPhotoPoints()).toBe(true);
      const day = Array.from({ length: 4 }, (_, i) => print(`d${i}`, new Date(2019, 2, 1, 9 + i)));
      const life = Array.from({ length: 48 }, (_, i) => print(`m${i}`, new Date(2022, 3 + i, 15, 12)));
      const lib = source([...day, ...life]);
      const isHome = place.homeTeller({ region: "US", posts: [], sample: () => place.libraryHome(lib, day2026, photoPointFor) });
      const chosen = await place.chooseDayPlace({
        day: day2026,
        tally: { total: 4, years: [2019], counts: [4] },
        posts: [],
        usual: null,
        isHome,
        readYear: (year) => place.dayPoints(lib, year, day2026, photoPointFor),
      });
      expect(chosen).toEqual({ year: 2019, name: "Japan" });
      expect(photoPoint).toHaveBeenCalled();
      expect(search).not.toHaveBeenCalled();
      expect(nearby).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
      expect(xhr).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe("the Privacy Policy (a draft for the owner)", () => {
  it("says a reminder may name the place, in the very words a reminder uses, worked out on the phone with nothing sent", async () => {
    const { PRIVACY_POLICY } = await import("@/legal/documents");
    const paragraph = PRIVACY_POLICY.split(/\n\n+/).find((p) => p.startsWith("On this day reminders.")) ?? "";
    const example = dayPlaceBody({ year: 2019, name: "Japan" }, 14, day2026);
    expect(paragraph).toContain(`From version 1.4, a reminder may instead say where you were on that day in one of those years, and how many photographs there are, as in “${example}”`);
    expect(paragraph).toContain("The place is the one you chose for one of your own posts from that day, or the country your library records the day’s photographs were taken in.");
    expect(paragraph).toContain("in a map of the world’s countries that comes with the app.");
    expect(paragraph).toContain("It does not name the country you are usually in");
    expect(paragraph).toContain("Nothing about your library, and no place or point, is sent to us or to anyone else to make it.");
    expect(paragraph).toContain("The counts, their years and the place a reminder names are kept on this iPhone");
    // Marked as the owner's approved words where they are kept, no longer a draft.
    const source = readFileSync(path.join(import.meta.dirname, "..", "src/legal/documents.ts"), "utf8");
    expect(source).toContain("Release 1.4's words, approved by the owner on 15 December 2026: On this");
    expect(source).not.toContain("DRAFT for release 1.4");
  });
});

// ---------------------------------------------------------------------------

function print(id: string, at: Date, subtypes: string[] = []): Print {
  return { id, uri: `ph://${id}`, width: 4032, height: 3024, takenAt: at.getTime(), subtypes };
}

/** A library of these photographs, answering pages by time, noting each page asked for. */
function source(prints: Print[]): LibrarySource & { asked: PageRequest[] } {
  const asked: PageRequest[] = [];
  return {
    asked,
    count: async ({ from, to }) => prints.filter((p) => p.takenAt >= from && p.takenAt < to).length,
    page: async (request) => {
      asked.push(request);
      const inRange = prints
        .filter((p) => p.takenAt >= request.range.from && p.takenAt < request.range.to)
        .sort((a, b) => (request.order === "asc" ? a.takenAt - b.takenAt : b.takenAt - a.takenAt));
      return { prints: inRange.slice(0, request.first), hasNextPage: inRange.length > request.first };
    },
    oldest: async () => (prints.length ? Math.min(...prints.map((p) => p.takenAt)) : null),
  };
}
