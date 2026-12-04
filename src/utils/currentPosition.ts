import { Platform } from "react-native";
import * as Location from "expo-location";
import type { Point } from "@/utils/geocode";
import { isPoint } from "@/utils/photoPoint";

/**
 * Where the phone is, once, when the member asks.
 *
 * This is the one place in VINTAGE that asks iOS for the phone's location,
 * and it is called only from the tap on "Use my current location" in the
 * Where sheet: never at launch, never when a screen or the sheet opens,
 * never in the background. iOS asks the member first, for while the app is
 * in use only. One reading is taken, at the system's balanced accuracy, and
 * handed back; nothing here keeps it, logs it or writes it down. The sheet
 * uses it to suggest the places near it, and the post keeps only the place
 * the member chooses.
 *
 * Allow Once works as it should: iOS forgets the answer later, and the
 * next tap asks again.
 */

export type WhereYouAre =
  | { kind: "here"; point: Point; accuracy: number | null }
  /** The member said no, now or before: Settings is the way back. */
  | { kind: "off" }
  /** Location Services are off for the whole phone. */
  | { kind: "servicesOff" }
  /** No reading in time, an error, or a phone that cannot ask. */
  | { kind: "unavailable" };

/** As long as the sheet waits for a reading before it says it could not find one. */
const READING_TIMEOUT_MS = 10_000;

export async function askWhereYouAre(): Promise<WhereYouAre> {
  if (Platform.OS !== "ios") return { kind: "unavailable" };
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    if (!(await Location.hasServicesEnabledAsync())) return { kind: "servicesOff" };
    let permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) {
      // While the app is in use only: the foreground request never asks for more.
      permission = await Location.requestForegroundPermissionsAsync();
    }
    if (!permission.granted) return { kind: "off" };
    const reading = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), READING_TIMEOUT_MS);
      }),
    ]);
    if (!reading) return { kind: "unavailable" };
    const point = { lat: reading.coords.latitude, lng: reading.coords.longitude };
    if (!isPoint(point)) return { kind: "unavailable" };
    const accuracy = reading.coords.accuracy;
    return { kind: "here", point, accuracy: typeof accuracy === "number" && Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null };
  } catch {
    return { kind: "unavailable" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
