/**
 * The native side of the place picker — see `src/api/places.ts` for the JS
 * entry point, which loads this module optionally so the browser build
 * and a binary without it fall back to typing a place by hand. `search`
 * finds places by the words typed; `nearby` and `photoPoint` came later,
 * so a binary built before them lacks them, and the picker then offers
 * typing alone.
 */
export interface NativePlace {
  /** Provider identifier: Apple's where the OS offers one, else a stable derived key. */
  id: string;
  name: string;
  /** Enough address to tell two places of the same name apart. */
  subtitle: string;
  lat: number;
  lng: number;
  /** Apple's category, e.g. "MKPOICategoryRestaurant", when known. */
  category: string | null;
}

export interface NativePoint {
  lat: number;
  lng: number;
}

export interface VintagePlacesModule {
  search(query: string): Promise<NativePlace[]>;
  /**
   * Named places within `radius` metres of a point, nearest first, at most
   * twelve, then the town the point is in. A radius of 0 asks for the town
   * alone. Points of interest and towns only, never a street address, each
   * with its own point, never the one asked about. Empty when nothing is
   * named there; rejects with "unreachable" when nothing arrived and Maps
   * could not be reached, or did not answer in time.
   */
  nearby?(lat: number, lng: number, radius: number): Promise<NativePlace[]>;
  /**
   * Where the library's photograph with this identifier records it was
   * taken, or null: no access, no such photograph, or no point.
   */
  photoPoint?(id: string): Promise<NativePoint | null>;
}
