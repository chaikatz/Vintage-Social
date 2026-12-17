import { DynamicColorIOS, Platform, type ColorValue } from "react-native";

/**
 * The quiet amber of Reception's attention lines: "Already in since
 * 21:14", "Reported lost on …", a card we don't know. Never red, and
 * never a word like "denied": the host reads it, says "Let me just
 * check", and goes to the list. A deep amber on paper (5.5:1 on the
 * raised paper Reception's card is drawn on), the date stamp's own amber
 * on black (9.3:1 on the raised black).
 */
export const KEY_AMBER: ColorValue =
  Platform.OS === "ios" ? DynamicColorIOS({ light: "#8A5A14", dark: "#FFB03A" }) : "#8A5A14";
