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
 * the point before, five bits to a letter (`ALPHABET`): about 160
 * kilobytes for the world. The reader allows for that: a photograph within three
 * kilometres of another country is not named (src/memories/countries.ts).
 *
 * A few places are kept on the map with no name, so that a photograph
 * taken there names nothing, rather than a neighbour or a side in a
 * dispute: Palestine, Western Sahara, the Siachen Glacier, Kosovo,
 * Northern Cyprus, Somaliland, and Crimea (which Natural Earth draws as
 * part of Russia). Gibraltar, too small for this scale, is added the same
 * way, so a photograph taken there is not said to be from Spain.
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
/** Gibraltar, which the 1:50 million map leaves to Spain: a box around the Rock, named nothing. */
const GIBRALTAR = [
  [-5.375, 36.105],
  [-5.335, 36.105],
  [-5.335, 36.16],
  [-5.375, 36.16],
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
};
/** Australia's outlying islands, which share its two-letter code. */
const NAMES_BY_A3 = { ATC: "the Ashmore and Cartier Islands", IOA: "Christmas Island" };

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
 * counted as the cosine of the latitude of a degree of latitude. North and
 * south of 60°, where few photographs are taken and no two countries sit
 * close across the water but at the Bering Strait, an outline may stray
 * four times as far.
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
    if (best > 0 && bestD > (Math.abs(pts[best][1]) > 60 ? 4 * tolerance : tolerance)) {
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
  const features = [
    ...[...geojson.features].sort((a, b) => a.properties.ADM0_A3.localeCompare(b.properties.ADM0_A3)),
    { properties: { ADM0_A3: "GIB", QUIET: true }, geometry: { type: "Polygon", coordinates: [GIBRALTAR] } },
  ];
  for (const f of features) {
    const g = f.geometry;
    const polygons = g.type === "MultiPolygon" ? g.coordinates : [g.coordinates];
    const own = add(nameOf(f.properties), codeOf(f.properties));
    for (const polygon of polygons) {
      const crimea = f.properties.ADM0_A3 === "RUS" && inside(CRIMEA.lng, CRIMEA.lat, polygon[0]);
      const index = crimea ? add("", "") : own;
      for (const ring of polygon) {
        // Never simplified past a fifth of the outline's own size: Vatican City keeps its shape.
        const lngs = ring.map((p) => p[0]);
        const lats = ring.map((p) => p[1]);
        const size = Math.max(Math.max(...lngs) - Math.min(...lngs), Math.max(...lats) - Math.min(...lats));
        const pts = simplify(ring, Math.min(tolerance, size / 5));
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
