import { COUNTRY_CODES, COUNTRY_FINE_SCALE, COUNTRY_NAMES, COUNTRY_SCALE, COUNTRY_SHAPES } from "./countryShapes";

/**
 * The country a point is in, worked out on the phone with nothing but a
 * map of the world's countries that comes with the app (./countryShapes.ts,
 * from Natural Earth, written by scripts/build-countries.mjs). No service
 * is asked and nothing leaves the phone: this file only reads that map.
 *
 * For On this day's reminders (./dayPlace.ts), which may name the country
 * the day's photographs were taken in. A wrong country is worse than none,
 * so it answers only when it is sure:
 *
 *   inside one country, and more than three kilometres from any other:
 *     that country;
 *   outside every country (a beach, a harbour, a boat, an island too small
 *     for the map), within 25 kilometres of one and at least three
 *     kilometres nearer it than any other: that country;
 *   anything else (a border, a strait between two countries, the open
 *     sea, a place the map names nothing): no answer.
 *
 * The three kilometres are twice what each simplified outline may be out
 * by (a kilometre and a half, at every latitude: TOLERANCE in the
 * script), so that a border both outlines miss by the most is still
 * three kilometres off. A few places are on the map with no name
 * (Palestine, all of Western Sahara, the Siachen Glacier, Kosovo,
 * Northern Cyprus, Somaliland, Crimea), so a photograph taken there names
 * nothing rather than a side in a dispute. So are places too small for
 * Natural Earth's map at 1:50 million, which it leaves to a neighbour
 * (Gibraltar, Ceuta, Melilla, Llívia, Campione d'Italia, Point Roberts,
 * Madha), so a photograph taken there names nothing rather than the
 * neighbour; and islands it leaves out that lie nearer a neighbour's
 * coast than their own country's are added as boxes, named for their own
 * country or for none (Baengnyeong, Saibai, Alderney, Carriacou and a few
 * more); and Borkum, which it draws as the Netherlands', is drawn as
 * Germany's. Every other place, contested ones included, is named as that
 * map draws it, as the owner chose on 15 December 2026: Srinagar is India, Taipei
 * Taiwan, Stanley the Falkland Islands, the Golan Heights inside Israel's
 * outline, and Donetsk and Mariupol, which Russia holds, Ukraine. The
 * script lists them all (scripts/build-countries.mjs).
 */

export interface Country {
  /** Two letters, as ISO 3166 has it: "JP". */
  code: string;
  /** As a sentence carries it: "Japan", "the United States". */
  name: string;
}

export interface Point {
  lat: number;
  lng: number;
}

/** No nearer than this to another country, in degrees on the ground: about three kilometres, twice the script's TOLERANCE. */
export const BORDER_DEGREES = 0.03;
/** How far off a coast a point is still that country's, in degrees on the ground: about 25 kilometres. */
export const OFFSHORE_DEGREES = 0.22;

interface Ring {
  country: number;
  /** Longitude, latitude, longitude, latitude, … in degrees. */
  points: Float64Array;
  west: number;
  east: number;
  south: number;
  north: number;
}

let rings: Ring[] | null = null;

/** The letters the map is written in, as scripts/build-countries.mjs writes them (its ALPHABET). */
export const LETTERS = "BCDFHJKLMNPQRSTVWXYZbcdfhjklmnpqrstvwxyz0123456789-_~!@#$%^&+=:;";

/** The outlines, read from their letters the first time a point is asked about, and kept. */
export function decodeShapes(text: string = COUNTRY_SHAPES): Ring[] {
  const value = new Int8Array(128).fill(-1);
  for (let i = 0; i < LETTERS.length; i++) value[LETTERS.charCodeAt(i)] = i;
  let at = 0;
  const next = (): number => {
    let n = 0;
    let shift = 1;
    for (;;) {
      const v = value[text.charCodeAt(at++)];
      if (v < 0) throw new Error("countryShapes: not a letter of the map");
      n += (v & 31) * shift;
      if (v < 32) return n;
      shift *= 32;
    }
  };
  const signed = (z: number) => (z % 2 === 1 ? -(z + 1) / 2 : z / 2);
  const out: Ring[] = [];
  while (at < text.length) {
    const head = next();
    const country = Math.floor(head / 2);
    const scale = head % 2 === 1 ? COUNTRY_FINE_SCALE : COUNTRY_SCALE;
    const count = next();
    const points = new Float64Array(count * 2);
    let x = signed(next());
    let y = signed(next());
    let west = Infinity;
    let east = -Infinity;
    let south = Infinity;
    let north = -Infinity;
    for (let i = 0; i < count; i++) {
      if (i > 0) {
        x += signed(next());
        y += signed(next());
      }
      const lng = x / scale;
      const lat = y / scale;
      points[2 * i] = lng;
      points[2 * i + 1] = lat;
      if (lng < west) west = lng;
      if (lng > east) east = lng;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
    }
    out.push({ country, points, west, east, south, north });
  }
  return out;
}

function allRings(): Ring[] {
  rings ??= decodeShapes();
  return rings;
}

/** Whether a point is inside one outline: a ray to the east, counting the edges it crosses. */
function insideRing(lng: number, lat: number, p: Float64Array): boolean {
  let c = false;
  const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = p[2 * i];
    const yi = p[2 * i + 1];
    const xj = p[2 * j];
    const yj = p[2 * j + 1];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** How far a point is from an outline's edge, in degrees on the ground (a degree of longitude shrunk by the latitude's cosine). */
function distanceToRing(lng: number, lat: number, p: Float64Array, k: number): number {
  let best = Infinity;
  const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = (p[2 * j] - lng) * k;
    const ay = p[2 * j + 1] - lat;
    const bx = (p[2 * i] - lng) * k;
    const by = p[2 * i + 1] - lat;
    const dx = bx - ax;
    const dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len));
    const ex = ax + t * dx;
    const ey = ay + t * dy;
    const d = ex * ex + ey * ey;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/** A real point: finite, on the globe, and not the 0,0 a broken file says. */
function real(p: Point | null | undefined): p is Point {
  if (!p) return false;
  const { lat, lng } = p;
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return false;
  return !(lat === 0 && lng === 0);
}

/**
 * The country a point is in, when the map is sure of it; otherwise null
 * (see the rules above). Never asks anything of anyone.
 */
export function countryAt(point: Point | null | undefined): Country | null {
  if (!real(point)) return null;
  const { lat, lng } = point;
  const k = Math.max(Math.cos((lat * Math.PI) / 180), 0.01);
  const reachLat = OFFSHORE_DEGREES;
  const reachLng = OFFSHORE_DEGREES / k;
  const crossings = new Map<number, boolean>();
  const nearest = new Map<number, number>();
  for (const ring of allRings()) {
    if (lat < ring.south - reachLat || lat > ring.north + reachLat) continue;
    if (lng < ring.west - reachLng || lng > ring.east + reachLng) continue;
    if (lat >= ring.south && lat <= ring.north && lng >= ring.west && lng <= ring.east && insideRing(lng, lat, ring.points)) {
      crossings.set(ring.country, !(crossings.get(ring.country) ?? false));
    }
    const d = distanceToRing(lng, lat, ring.points, k);
    if (d < (nearest.get(ring.country) ?? Infinity)) nearest.set(ring.country, d);
  }
  const inside = [...crossings].filter(([, odd]) => odd).map(([c]) => c);
  let found: number;
  if (inside.length > 1) return null;
  if (inside.length === 1) {
    found = inside[0];
    for (const [c, d] of nearest) if (c !== found && d < BORDER_DEGREES) return null;
  } else {
    const byDistance = [...nearest].sort((a, b) => a[1] - b[1]);
    if (byDistance.length === 0 || byDistance[0][1] > OFFSHORE_DEGREES) return null;
    if (byDistance.length > 1 && byDistance[1][1] - byDistance[0][1] < BORDER_DEGREES) return null;
    found = byDistance[0][0];
  }
  const name = COUNTRY_NAMES[found] ?? "";
  const code = COUNTRY_CODES[found] ?? "";
  return name && code ? { code, name } : null;
}
