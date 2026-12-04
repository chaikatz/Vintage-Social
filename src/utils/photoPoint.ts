import type { Point } from "@/utils/geocode";

/**
 * Where a photograph says it was taken, for the Where sheet and nothing else.
 *
 * A photograph picked with the system picker arrives with its metadata,
 * the GPS block among it. Before the rest of that metadata is cut away
 * (`datesOnly` in pickForCompose), the four fields that say where it was
 * taken are read here, and only those: latitude and longitude with their
 * north, south, east and west. Altitude, the time stamps, the direction,
 * the camera and the lens are never read.
 *
 * The point is kept in memory, in the one slot below, until the composer
 * that was opened on that photograph has gone. It exists only so the
 * Where sheet can suggest the places near it. It never goes into the
 * route's parameters, the draft, the outbox or any file, and the post
 * keeps only the place the member chooses, with that place's own point.
 */

/** A real point: finite, on the globe, and not the 0,0 a broken file says. */
export function isPoint(p: unknown): p is Point {
  if (!p || typeof p !== "object") return false;
  const { lat, lng } = p as Record<string, unknown>;
  if (typeof lat !== "number" || typeof lng !== "number") return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return false;
  return !(lat === 0 && lng === 0);
}

/** A number, or a string that is one. */
function numberFrom(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** EXIF keeps the value unsigned and says the side in a letter: south and west are below zero. */
function signed(value: unknown, ref: unknown, below: "S" | "W", above: "N" | "E"): number | null {
  const n = numberFrom(value);
  if (n == null) return null;
  const side = typeof ref === "string" ? ref.trim().toUpperCase() : "";
  if (side === below) return -Math.abs(n);
  if (side === above) return Math.abs(n);
  return n;
}

function pointIn(block: Record<string, unknown>, prefix: string): Point | null {
  const lat = signed(block[`${prefix}Latitude`], block[`${prefix}LatitudeRef`], "S", "N");
  const lng = signed(block[`${prefix}Longitude`], block[`${prefix}LongitudeRef`], "W", "E");
  if (lat == null || lng == null) return null;
  const point = { lat, lng };
  return isPoint(point) ? point : null;
}

/**
 * The point a picked photograph's metadata gives, or null. iOS flattens
 * the GPS block into GPSLatitude, GPSLatitudeRef and the rest; some
 * payloads keep it nested as "{GPS}", which is read the same way.
 */
export function pointFromExif(exif: unknown): Point | null {
  if (!exif || typeof exif !== "object" || Array.isArray(exif)) return null;
  const all = exif as Record<string, unknown>;
  const flat = pointIn(all, "GPS");
  if (flat) return flat;
  const nested = all["{GPS}"];
  if (nested && typeof nested === "object" && !Array.isArray(nested)) return pointIn(nested as Record<string, unknown>, "");
  return null;
}

/**
 * The one slot between the picker and the composer, keyed by the file the
 * composer opens on. A second photograph picked replaces the first; the
 * composer forgets it when it goes, and so does a screen that lets a
 * picked photograph go without opening it.
 */
let handed: { uri: string; point: Point } | null = null;

export function handOverPhotoPoint(uri: string, point: Point): void {
  handed = uri && isPoint(point) ? { uri, point: { lat: point.lat, lng: point.lng } } : null;
}

/** The point handed over for this file, left in the slot. */
export function photoPointHandedOver(uri: string | null | undefined): Point | null {
  return uri && handed && handed.uri === uri ? { ...handed.point } : null;
}

/** Let go of the point for this file, if it is the one held. */
export function forgetPhotoPoint(uri: string | null | undefined): void {
  if (uri && handed && handed.uri === uri) handed = null;
}
