#!/usr/bin/env node
/**
 * Writes src/memories/countryShapes.ts: the world's countries, small
 * enough to come with the app, so an On this day reminder can name the
 * country a photograph was taken in without asking anyone
 * (src/memories/countries.ts reads it, on the phone, with no network).
 *
 * The shapes are Natural Earth's countries at 1:50 million, which are in
 * the public domain ("All versions of Natural Earth raster + vector map
 * data found on this website are in the public domain", naturalearthdata.com).
 * They are not fetched by this script: download the one file, check it,
 * and hand it over, so the build never reaches the network.
 *
 *   curl -o /tmp/ne_50m_admin_0_countries.geojson \
 *     https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_0_countries.geojson
 *   shasum -a 256 /tmp/ne_50m_admin_0_countries.geojson   # SOURCE_SHA256 below
 *   node scripts/build-countries.mjs /tmp/ne_50m_admin_0_countries.geojson
 *
 * Each country's outline is simplified to within a kilometre and a half
 * of Natural Earth's (Douglas–Peucker, never past a fifth of the
 * outline's own size, so the smallest countries keep their shape), its
 * points rounded to a two-hundredth of a degree (a thousandth, for an
 * outline smaller than half a degree), and written as differences from
 * the point before, five bits to a letter (`ALPHABET`): about 180
 * kilobytes for the world. The same kilometre and a half everywhere, the
 * far north included: Norway, Sweden, Finland and Russia meet in the
 * mountains and the forest there, and an outline let stray further named a
 * Swedish village Norway. The reader allows for that: a photograph within
 * three kilometres of another country is not named
 * (src/memories/countries.ts), which is twice what each of the two
 * outlines may be out by.
 *
 * A few places are kept on the map with no name, so that a photograph
 * taken there names nothing, rather than a neighbour or a side in a
 * dispute: Palestine, Western Sahara, the Siachen Glacier, Kosovo,
 * Northern Cyprus, Somaliland, and Crimea (which Natural Earth draws as
 * part of Russia). Natural Earth draws most of Western Sahara, everything
 * west of the berm, inside Morocco's outline, and only the strip east of
 * it as Western Sahara: Morocco's outline is cut along the line between
 * the two, and the part south of it is named nothing too, so Laayoune and
 * Dakhla are not said to be in Morocco.
 *
 * Some places are too small for this scale, and the map leaves them to a
 * neighbour, inside its outline or just off its coast: Gibraltar, said to
 * be in Spain; Ceuta and Melilla, Morocco; Llívia, France; Campione
 * d'Italia, Switzerland; Point Roberts, Canada; Madha, the United Arab
 * Emirates. So it does with islands it leaves out that lie nearer a
 * neighbour's coast than their own country's: Hvaler's eastern islands,
 * said to be in Sweden; part of Alderney, France; Campobello, Deer
 * Island, and the east of Saturna and Tumbo Island off it, the United
 * States; Baengnyeong, Yeonpyeong and part of Gyodong, North Korea; the
 * Hawar Islands, Qatar; Saibai and Boigu, Papua New Guinea; the north of
 * Carriacou, Saint Vincent and the Grenadines; Fauro, in the Shortland
 * Islands, Papua New Guinea; the Dangan Islands, China's, Hong Kong. Each
 * is added as a box drawn around it (`BOXES`), so a photograph taken
 * there is not said to be from the neighbour. An island clear of other
 * countries' is named for its own country, as if the map drew it. The
 * rest are named nothing: a place inside a neighbour's outline names
 * nothing however its box is named, as a point inside two countries does,
 * and an island whose box, named, would name a neighbour's island the map
 * leaves out too (Eastport, Patos, Union Island) is better named nothing.
 * A box is a border like any other, and a place within three kilometres
 * of one names nothing (Fnideq, beside Ceuta; Lubec and Eastport, beside
 * Campobello). A box named nothing is also the nearest land the map has
 * to the islands around it that it leaves out, so those name nothing too:
 * the west of Saturna, and Patos, Waldron and Stuart, near the east of
 * it; Union Island, Mayreau and Petit St Vincent, near Carriacou.
 * Nordkoster, Sweden's, near Hvaler's eastern islands, names nothing for
 * the like reason. And the map draws Borkum, Germany's, as a part of the
 * Netherlands' outline: that part is drawn as Germany's (`BORKUM`), and
 * Rottumeroog and Rottumerplaat, the Netherlands', which would then be
 * nearer it than the Dutch coast, are added as a box named for the
 * Netherlands. The places were found by asking the reader about points
 * spread across every part of every country on Natural Earth's map at
 * 1:10 million, which draws all of them but Campione and Rottumeroog,
 * checked by hand. Left to the neighbour: Spain's rocks off Morocco's
 * coast (the Peñón de Vélez de la Gomera, the Alhucemas and Chafarinas
 * islands, Perejil), Kuwait's Warbah, Chile's Picton, Antigua's Redonda
 * (named Montserrat) and North Korea's Sindo, in the mouth of the Yalu
 * (named China), where no visitor lands, and a box would take the coasts
 * beside them with it.
 *
 * Every other place, contested ones included, is named as Natural Earth's
 * map at 1:50 million draws it, as the owner chose on 15 December 2026. Some of its lines
 * are where a place is held, and some are not. The Golan Heights are
 * inside Israel's outline (Katzrin and Majdal Shams are named Israel);
 * Srinagar and Leh are named India, Gilgit Pakistan, Aksai Chin China,
 * Tawang India, Iturup Russia, Taipei Taiwan, Stanley the Falkland
 * Islands and Hala'ib Egypt, as each is held. Sukhumi and Tskhinvali are
 * named Georgia, Tiraspol Moldova, Kokkina Cyprus, and Donetsk, Luhansk,
 * Mariupol and Melitopol, which Russia holds, Ukraine (Natural Earth
 * moves only Crimea), as each is not. Bir Tawil, which neither Egypt nor
 * Sudan claims, and Abyei, which both Sudans claim, are named Sudan;
 * Azerbaijan's enclave at Yukhari Askipara, inside Armenia, Armenia;
 * Britain's bases on Cyprus, Akrotiri and Dhekelia, Cyprus; and the
 * American base at Guantánamo Bay, Cuba. To name nothing in one, cut it
 * out as Western Sahara is.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Natural Earth v5.1.2, ne_50m_admin_0_countries.geojson. */
export const SOURCE_SHA256 = "3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb";

/** Points per degree: a two-hundredth of a degree is about 550 metres, so a point is never more than 400 metres out. */
export const SCALE = 200;
/** Points per degree for an outline smaller than `SMALL` degrees: Monaco, Vatican City, an island. */
export const FINE_SCALE = 1000;
export const SMALL = 0.5;
/** How far, in degrees, a simplified outline may stray from Natural Earth's: about a kilometre and a half. */
export const TOLERANCE = 0.015;

/** Places drawn with no name, by Natural Earth's own three-letter code. */
const QUIET = new Set(["PSX", "SAH", "KAS", "KOS", "CYN", "SOL"]);
/** A point inside Crimea: the part of Russia's outline holding it is drawn with no name. */
const CRIMEA = { lat: 44.95, lng: 34.1 };
/** A point on Borkum, a German island the 1:50 million map draws as part of the Netherlands' outline: that part is drawn as Germany's. */
const BORKUM = { lat: 53.59, lng: 6.72 };
/**
 * The line Natural Earth draws between Morocco and Western Sahara, at
 * about 27°39′ north (its outlines put the border's points at 27.6557 and
 * 27.6564): Morocco's outline south of it, Western Sahara west of the
 * berm, is drawn with no name.
 */
export const WESTERN_SAHARA_NORTH = 27.657;
/**
 * Natural Earth's "Indian Ocean Territories" are two places, 900
 * kilometres apart: Christmas Island, and the Cocos (Keeling) Islands
 * west of this longitude.
 */
const COCOS_EAST = 100;
/** A box from its west, south, east and north edges, in degrees. */
const box = (w, s, e, n) => [
  [w, s],
  [e, s],
  [e, n],
  [w, n],
];
/**
 * The places the 1:50 million map leaves to a neighbour (see the head of
 * this file), each a box drawn by hand around it, a few hundred metres
 * clear of its edge (or over part of it, where its note says), and checked
 * against its outline on Natural Earth's map at 1:10 million (Campione's,
 * against its town's boundary). An
 * island clear of other countries' is named for its own country (`of`,
 * its three-letter code on Natural Earth's map), as if the map drew it;
 * every other box is named nothing. Written as drawn, never simplified.
 */
export const BOXES = [
  // Gibraltar: the Rock.
  { ring: box(-5.375, 36.105, -5.335, 36.16) },
  // Ceuta, its west side along the border from Benzú to El Tarajal.
  {
    ring: [
      [-5.387, 35.921],
      [-5.274, 35.921],
      [-5.274, 35.88],
      [-5.343, 35.866],
      [-5.36, 35.868],
      [-5.378, 35.88],
      [-5.383, 35.896],
      [-5.387, 35.905],
    ],
  },
  // Melilla.
  { ring: box(-2.974, 35.262, -2.919, 35.324) },
  // Llívia, along its border, so that Font-Romeu, to its north-east, is still France.
  {
    ring: [
      [1.952, 42.458],
      [1.957, 42.45],
      [1.982, 42.443],
      [2.017, 42.445],
      [2.014, 42.459],
      [1.995, 42.466],
      [1.991, 42.4745],
      [1.995, 42.48],
      [2.004, 42.484],
      [1.992, 42.498],
      [1.976, 42.499],
      [1.974, 42.488],
      [1.96, 42.482],
    ],
  },
  // Campione d'Italia: a box at its middle, not around it. All of the
  // town, and its water in the lake, is within the reader's three
  // kilometres of the box, so names nothing; the middle of Lugano, across
  // the lake, is not, so is still Switzerland, as a box around the town
  // would not leave it.
  { ring: box(8.966, 45.966, 8.976, 45.974) },
  // Point Roberts, south of the 49th parallel.
  { ring: box(-123.094, 48.968, -123.028, 49.002) },
  // Madha, Oman's, and Nahwa inside it, the Emirates' again.
  {
    ring: [
      [56.26, 25.336],
      [56.294, 25.332],
      [56.312, 25.305],
      [56.353, 25.297],
      [56.348, 25.263],
      [56.295, 25.241],
      [56.254, 25.213],
      [56.236, 25.207],
      [56.203, 25.219],
      [56.204, 25.258],
      [56.239, 25.271],
      [56.23, 25.297],
      [56.229, 25.314],
    ],
  },
  // Alderney, of the Bailiwick of Guernsey: named nothing, rather than Guernsey.
  { ring: box(-2.233, 49.697, -2.164, 49.738) },
  // Rottumerplaat and Rottumeroog, the Netherlands', which with Borkum
  // drawn as Germany's would be nearer it than the Dutch coast.
  { of: "NLD", ring: box(6.435, 53.515, 6.6, 53.565) },
  // Hvaler's eastern islands.
  { of: "NOR", ring: box(10.985, 59.013, 11.089, 59.097) },
  // Campobello and Deer Island, Canada's: named nothing, since a box
  // named Canada would name Eastport, on Moose Island between them, which
  // the map leaves out too.
  { ring: box(-66.988, 44.831, -66.886, 44.962) },
  { ring: box(-67.023, 44.92, -66.933, 45.033) },
  // The east of Saturna, Canada's, and Tumbo Island off it: named nothing,
  // since the map draws few of the islands between Vancouver Island and
  // the mainland, and a box named Canada would name Patos Island and the
  // north of Waldron, the United States'.
  { ring: box(-123.14, 48.76, -123.036, 48.81) },
  // Baengnyeong, Yeonpyeong and Gyodong.
  { of: "KOR", ring: box(124.607, 37.914, 124.75, 37.995) },
  { of: "KOR", ring: box(125.673, 37.646, 125.713, 37.686) },
  { of: "KOR", ring: box(126.214, 37.754, 126.349, 37.821) },
  // The Hawar Islands, Bahrain's: named nothing, since a box named
  // Bahrain would name the coast of Qatar beside them, where the map's
  // outline of Qatar falls short of it.
  { ring: box(50.732, 25.574, 50.826, 25.762) },
  // Saibai and Boigu.
  { of: "AUS", ring: box(142.595, -9.435, 142.789, -9.363) },
  { of: "AUS", ring: box(142.145, -9.297, 142.291, -9.234) },
  // Carriacou, Grenada's: named nothing, since a box named Grenada would
  // name Union Island, Saint Vincent's, which the map leaves out too.
  { ring: box(-61.503, 12.434, -61.415, 12.536) },
  // Fauro, in the Shortland Islands.
  { of: "SLB", ring: box(156.036, -6.993, 156.159, -6.809) },
  // The Dangan Islands, China's, south of Hong Kong: named nothing, so
  // that no island of Hong Kong's the map leaves out is named China.
  { ring: box(114.201, 22.016, 114.316, 22.075) },
];

/**
 * The names a sentence can carry: "you were in the United States", not
 * "in United States of America"; Natural Earth's short names, where they
 * are abbreviated ("Dem. Rep. Congo"), written out.
 */
const NAMES = {
  US: "the United States",
  GB: "the United Kingdom",
  NL: "the Netherlands",
  PH: "the Philippines",
  BS: "the Bahamas",
  MV: "the Maldives",
  AE: "the United Arab Emirates",
  DO: "the Dominican Republic",
  CF: "the Central African Republic",
  CD: "the Democratic Republic of the Congo",
  CG: "the Republic of the Congo",
  GM: "the Gambia",
  SB: "the Solomon Islands",
  MH: "the Marshall Islands",
  KY: "the Cayman Islands",
  VG: "the British Virgin Islands",
  VI: "the U.S. Virgin Islands",
  TC: "the Turks and Caicos Islands",
  FO: "the Faroe Islands",
  FK: "the Falkland Islands",
  CK: "the Cook Islands",
  MP: "the Northern Mariana Islands",
  PN: "the Pitcairn Islands",
  AX: "the Åland Islands",
  GS: "South Georgia",
  HM: "the Heard and McDonald Islands",
  TF: "the French Southern and Antarctic Lands",
  IO: "the British Indian Ocean Territory",
  CZ: "Czechia",
  SZ: "Eswatini",
  FM: "Micronesia",
  CI: "Côte d’Ivoire",
  BL: "Saint Barthélemy",
  MF: "Saint Martin",
  PM: "Saint Pierre and Miquelon",
  VC: "Saint Vincent and the Grenadines",
  KN: "Saint Kitts and Nevis",
  AG: "Antigua and Barbuda",
  BA: "Bosnia and Herzegovina",
  GQ: "Equatorial Guinea",
  SS: "South Sudan",
  PF: "French Polynesia",
  WF: "Wallis and Futuna",
  ST: "São Tomé and Príncipe",
  VA: "Vatican City",
  KM: "the Comoros",
  SC: "the Seychelles",
  IM: "the Isle of Man",
};
/** Australia's outlying islands, which share its two-letter code (the Cocos Islands' outlines are named in encodeCountries). */
const NAMES_BY_A3 = { ATC: "the Ashmore and Cartier Islands", IOA: "Christmas Island" };
const COCOS = "the Cocos (Keeling) Islands";

const toZigzag = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
/**
 * The 64 letters the numbers are written in: no vowels and no g, so the
 * map's text never spells a word a search through the source would find,
 * and nothing a JavaScript string has to escape.
 */
export const ALPHABET = "BCDFHJKLMNPQRSTVWXYZbcdfhjklmnpqrstvwxyz0123456789-_~!@#$%^&+=:;";

/** A whole number as letters: five bits to a letter, the sixth saying another follows. */
export function writeNumber(n) {
  let v = n;
  let out = "";
  while (v >= 32) {
    out += ALPHABET[32 | (v % 32)];
    v = Math.floor(v / 32);
  }
  return out + ALPHABET[v];
}

/**
 * Douglas–Peucker on one closed ring of [lng, lat], keeping its first
 * point. Distances are on the ground, near enough: a degree of longitude
 * counted as the cosine of the latitude of a degree of latitude. No point
 * strays further than `tolerance` from the outline, at any latitude: the
 * reader's three kilometres from a border count on it.
 */
export function simplify(ring, tolerance) {
  const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring.slice();
  if (pts.length <= 4) return pts;
  const keep = new Uint8Array(pts.length);
  // A closed ring: split at the point farthest from the first, and simplify each half.
  let far = 0;
  let farD = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2;
    if (d > farD) {
      farD = d;
      far = i;
    }
  }
  keep[0] = 1;
  keep[far] = 1;
  const stack = [
    [0, far],
    [far, pts.length],
  ];
  while (stack.length) {
    const [a, b] = stack.pop();
    const A = pts[a];
    const B = pts[b % pts.length];
    let best = -1;
    let bestD = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segmentDistance(pts[i], A, B);
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best > 0 && bestD > tolerance) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

function segmentDistance(p, a, b) {
  const k = Math.cos((p[1] * Math.PI) / 180);
  const dx = (b[0] - a[0]) * k;
  const dy = b[1] - a[1];
  const px = (p[0] - a[0]) * k;
  const py = p[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / len));
  return Math.hypot(px - t * dx, py - t * dy);
}

/**
 * One closed ring of [lng, lat] cut along a line of latitude: the part
 * north of it (`north` true) or south of it, closed along the line. An
 * outline that crosses the line more than twice gives a ring whose pieces
 * are joined along the line, which a point-in-outline count reads the
 * same as the pieces apart.
 */
export function cutRing(ring, lat, north) {
  const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
  const keep = (p) => (north ? p[1] >= lat : p[1] < lat);
  const across = (a, b) => [a[0] + ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]), lat];
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i + pts.length - 1) % pts.length];
    const cur = pts[i];
    if (keep(cur) !== keep(prev)) out.push(across(prev, cur));
    if (keep(cur)) out.push(cur);
  }
  return out.length >= 3 ? [...out, out[0]] : [];
}

function inside(lng, lat, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** The name a sentence carries for one of Natural Earth's countries, or "" for a place named nothing. */
export function nameOf(props) {
  if (props.QUIET || QUIET.has(props.ADM0_A3)) return "";
  if (NAMES_BY_A3[props.ADM0_A3]) return NAMES_BY_A3[props.ADM0_A3];
  const code = props.ISO_A2_EH;
  if (NAMES[code]) return NAMES[code];
  return props.NAME.includes(".") ? props.NAME_LONG : props.NAME;
}

/** Its two-letter code; a place named nothing has none. */
export function codeOf(props) {
  if (props.QUIET || QUIET.has(props.ADM0_A3)) return "";
  return /^[A-Z]{2}$/.test(props.ISO_A2_EH) ? props.ISO_A2_EH : "";
}

/**
 * The countries, as the module holds them: a list of names, their codes,
 * and every outline in one string. Each outline is the country's place in
 * the list (doubled, and one more when its points are in thousandths of a
 * degree), its number of points, its first point, and then the step to
 * each point after it, longitude before latitude, in two-hundredths or
 * thousandths of a degree.
 */
export function encodeCountries(geojson, { scale = SCALE, fineScale = FINE_SCALE, tolerance = TOLERANCE } = {}) {
  const countries = [];
  const shapes = [];
  let points = 0;
  const add = (name, code) => {
    let i = countries.findIndex((c) => c.name === name && c.code === code);
    if (i < 0) {
      countries.push({ name, code });
      i = countries.length - 1;
    }
    return i;
  };
  const germany = geojson.features.find((f) => f.properties.ADM0_A3 === "DEU")?.properties;
  const features = [
    ...[...geojson.features].sort((a, b) => a.properties.ADM0_A3.localeCompare(b.properties.ADM0_A3)),
    // An island's box goes with its country, when the map has it; a box named nothing, always.
    ...BOXES.flatMap(({ of, ring }) => {
      const country = of ? geojson.features.find((f) => f.properties.ADM0_A3 === of) : null;
      if (of && !country) return [];
      const properties = country ? { ...country.properties, DRAWN: true } : { ADM0_A3: "BOX", QUIET: true, DRAWN: true };
      return [{ properties, geometry: { type: "Polygon", coordinates: [ring] } }];
    }),
  ];
  for (const f of features) {
    const g = f.geometry;
    const a3 = f.properties.ADM0_A3;
    const own = add(nameOf(f.properties), codeOf(f.properties));
    // Each part of the country's outline, and the name it is drawn with.
    const parts = [];
    for (const polygon of g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]) {
      if (f.properties.DRAWN) parts.push({ polygon, index: own });
      else if (a3 === "RUS" && inside(CRIMEA.lng, CRIMEA.lat, polygon[0])) parts.push({ polygon, index: add("", "") });
      else if (a3 === "NLD" && inside(BORKUM.lng, BORKUM.lat, polygon[0])) parts.push({ polygon, index: germany ? add(nameOf(germany), codeOf(germany)) : add("", "") });
      else if (a3 === "MAR") {
        // Western Sahara west of the berm, which Natural Earth draws as Morocco's: named nothing.
        parts.push({ polygon: polygon.map((r) => cutRing(r, WESTERN_SAHARA_NORTH, true)).filter((r) => r.length), index: own });
        parts.push({ polygon: polygon.map((r) => cutRing(r, WESTERN_SAHARA_NORTH, false)).filter((r) => r.length), index: add("", "") });
      } else if (a3 === "IOA" && polygon[0][0][0] < COCOS_EAST) parts.push({ polygon, index: add(COCOS, codeOf(f.properties)) });
      else parts.push({ polygon, index: own });
    }
    for (const { polygon, index } of parts) {
      for (const ring of polygon) {
        // Never simplified past a fifth of the outline's own size: Vatican City keeps its shape. A box, never.
        const lngs = ring.map((p) => p[0]);
        const lats = ring.map((p) => p[1]);
        const size = Math.max(Math.max(...lngs) - Math.min(...lngs), Math.max(...lats) - Math.min(...lats));
        const pts = f.properties.DRAWN ? ring : simplify(ring, Math.min(tolerance, size / 5));
        const fine = size < SMALL;
        const k = fine ? fineScale : scale;
        const q = pts.map(([lng, lat]) => [Math.round(lng * k), Math.round(lat * k)]);
        // Points that round to the same place are one.
        const kept = q.filter((p, i) => i === 0 || p[0] !== q[i - 1][0] || p[1] !== q[i - 1][1]);
        if (kept.length < 3) continue;
        let s = writeNumber(index * 2 + (fine ? 1 : 0)) + writeNumber(kept.length) + writeNumber(toZigzag(kept[0][0])) + writeNumber(toZigzag(kept[0][1]));
        for (let i = 1; i < kept.length; i++) {
          s += writeNumber(toZigzag(kept[i][0] - kept[i - 1][0])) + writeNumber(toZigzag(kept[i][1] - kept[i - 1][1]));
        }
        shapes.push(s);
        points += kept.length;
      }
    }
  }
  return { countries, shapes: shapes.join(""), points, scale, fineScale };
}

function moduleText({ countries, shapes, points, scale, fineScale }) {
  return `/* eslint-disable */
/**
 * The world's countries, as src/memories/countries.ts reads them. Written by
 * scripts/build-countries.mjs from Natural Earth's countries at 1:50 million
 * (v5.1.2), which are in the public domain. Do not edit by hand: run the
 * script again.
 *
 * ${countries.length} names, ${points} points.
 */

/** Each country's name as a sentence carries it; "" for a place named nothing. */
export const COUNTRY_NAMES: readonly string[] = ${JSON.stringify(countries.map((c) => c.name))};

/** Each country's two-letter code, in the same order; "" where it has none. */
export const COUNTRY_CODES: readonly string[] = ${JSON.stringify(countries.map((c) => c.code))};

/** Points per degree, for most outlines, and for those marked fine. */
export const COUNTRY_SCALE = ${scale};
export const COUNTRY_FINE_SCALE = ${fineScale};

/** Every outline, one after another (see encodeCountries in the script). */
export const COUNTRY_SHAPES =
  ${JSON.stringify(shapes)};
`;
}

const here = path.dirname(fileURLToPath(import.meta.url));

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const file = process.argv[2];
  if (!file) {
    console.error("usage: node scripts/build-countries.mjs <ne_50m_admin_0_countries.geojson>");
    process.exit(1);
  }
  const raw = readFileSync(file);
  const sha = createHash("sha256").update(raw).digest("hex");
  if (sha !== SOURCE_SHA256) {
    console.error(`not the file this was made from (sha256 ${sha}); expected ${SOURCE_SHA256}`);
    process.exit(1);
  }
  const encoded = encodeCountries(JSON.parse(raw.toString("utf8")));
  const out = path.join(here, "..", "src", "memories", "countryShapes.ts");
  writeFileSync(out, moduleText(encoded));
  console.log(`${encoded.countries.length} names, ${encoded.points} points, ${encoded.shapes.length} letters → ${path.relative(process.cwd(), out)}`);
}
