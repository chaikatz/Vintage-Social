import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import type { NativePlace, VintagePlacesModule } from "../../modules/vintage-places";
import type { Point } from "@/utils/geocode";
import { isPoint } from "@/utils/photoPoint";
import { clampLocation } from "@/utils/validation";

/**
 * Named places for a post.
 *
 * The provider is Apple Maps, through the local module in
 * `modules/vintage-places`: real restaurants, hotels, landmarks and towns,
 * each with enough address to tell it from another of the same name, and
 * the place's own point. It needs no key or account. Where the module is
 * absent — the browser build, Android for now — `canSearchPlaces` says so
 * and the composer falls back to a typed place with no point.
 *
 * Two ways in. Words a member types are searched for worldwide
 * (`searchPlaces`). And on an iPhone whose module has it, the places near
 * a point are suggested (`nearbyPlaces`): near where the photograph being
 * posted was taken, when it records that, or near the phone once the
 * member taps "Use my current location". Either way what comes back is
 * named places with their own points, never the point the search started
 * from, and only the one the member chooses is kept with the post.
 */

export type Place = NativePlace;

const native = Platform.OS === "ios" ? requireOptionalNativeModule<VintagePlacesModule>("VintagePlaces") : null;

export function canSearchPlaces(): boolean {
  return native != null;
}

/** Whether the places near a point can be suggested: an iPhone binary whose module has `nearby`. */
export function canSearchNearby(): boolean {
  return native != null && typeof native.nearby === "function";
}

/**
 * Whether this phone can read where a library photograph was taken: an
 * iPhone binary whose module has `photoPoint`. On this day's reminders
 * name no country of the library's without it (src/memories/dayPlace.ts).
 */
export function canReadPhotoPoints(): boolean {
  return native != null && typeof native.photoPoint === "function";
}

/** What the module answered, as the picker can show it: named, on the map, with a category or none. */
function clean(results: readonly NativePlace[]): Place[] {
  return results
    .filter((p) => p && p.name && Number.isFinite(p.lat) && Number.isFinite(p.lng))
    .map((p) => ({ ...p, category: p.category || null }));
}

/** Places matching what was typed, best first. Empty for a short or blank query. */
export async function searchPlaces(query: string): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  if (!native) return [];
  const results = await native.search(q);
  return clean(results);
}

/** How far around the photograph's own point its places are looked for, in metres. */
export const PHOTO_RADIUS_M = 250;
/** The farthest any nearby search looks, in metres. */
export const NEARBY_MAX_RADIUS_M = 1000;

/**
 * How far around the phone to look, from how sure iOS is of where it is.
 * Unknown: 300 m. Sure to 100 m: 200 m. Sure to a kilometre: twice that,
 * from 200 m to a kilometre. Less sure than that — Precise Location off,
 * which answers to within several kilometres — and only the town is
 * offered (0).
 */
export function nearRadiusFor(accuracy: number | null): number {
  if (accuracy == null || !Number.isFinite(accuracy) || accuracy < 0) return 300;
  if (accuracy <= 100) return 200;
  if (accuracy <= 1000) return Math.min(Math.max(2 * accuracy, 200), NEARBY_MAX_RADIUS_M);
  return 0;
}

/**
 * Named places near a point, nearest first, and the town last. A radius
 * of 0 asks for the town alone. Empty when there is nothing named there,
 * and when this phone cannot search; it rejects when nothing came back
 * and Maps could not be reached, or did not answer in time, so "nothing
 * here" and "not now" are not the same answer.
 */
export async function nearbyPlaces(point: Point, radius: number): Promise<Place[]> {
  if (!native || typeof native.nearby !== "function") return [];
  if (!isPoint(point)) return [];
  const within = Number.isFinite(radius) ? Math.min(Math.max(radius, 0), NEARBY_MAX_RADIUS_M) : 0;
  const results = await native.nearby(point.lat, point.lng, within);
  return clean(results ?? []);
}

/**
 * Where a photograph in the library records it was taken, read on the
 * phone by its library identifier. Null when there is no identifier, no
 * module, no access, or no point.
 */
export async function photoPointFor(id?: string | null): Promise<Point | null> {
  if (!id || !native || typeof native.photoPoint !== "function") return null;
  try {
    const point = await native.photoPoint(id);
    return isPoint(point) ? { lat: point.lat, lng: point.lng } : null;
  } catch {
    return null;
  }
}

/**
 * What a chosen place writes onto the post: its name, its id, its point.
 * The name as the post can keep it (clampLocation); the id is the
 * place's own, whole.
 */
export function placeFields(place: Place | null): { location: string | null; place_id: string | null; lat: number | null; lng: number | null } {
  if (!place) return { location: null, place_id: null, lat: null, lng: null };
  return { location: clampLocation(place.name), place_id: place.id, lat: place.lat, lng: place.lng };
}
