import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * What iOS says on the app's behalf when it asks a member for something.
 *
 * Every string here is read from the Info.plist that the build would
 * write — app.json with every config plugin applied, the same
 * introspection `npx expo config --type introspect` does — not from
 * app.json alone, because a plugin listed without options writes its own
 * template words ("Allow $(PRODUCT_NAME) to …") over nothing.
 *
 * Apple reads the purpose strings at review (Guideline 5.1.1) and a member
 * reads one whenever iOS asks on the app's behalf. So each one has to be
 * the app's own sentence, and true of what the code does. Where the code
 * decides whether a sentence is true, the code is read here too: if the
 * camera starts recording films, the test says which sentence has to
 * change with it. Location is asked for in one place only, from the tap
 * on "Use my current location" in the Where sheet, while the app is in
 * use; the test holds the code to that, and the sentences to saying so.
 */

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : walk(p);
    return /\.(tsx?|swift)$/.test(e.name) ? [p] : [];
  });
}

/** Every source file the app is built from: the screens, the code, the local native modules. */
const sources = () =>
  [...walk(path.join(root, "app")), ...walk(path.join(root, "src")), ...walk(path.join(root, "modules"))].map((f) => ({
    file: path.relative(root, f),
    text: readFileSync(f, "utf8"),
  }));

/** Source with its comments taken out, so a doc comment cannot pass or fail a check of the code. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** Every call that starts with `open` (e.g. "useEffect("), from it to its closing parenthesis. */
function calls(text: string, open: string): string[] {
  const found: string[] = [];
  let at = text.indexOf(open);
  while (at >= 0) {
    let depth = 0;
    let end = at + open.length - 1;
    for (; end < text.length; end++) {
      if (text[end] === "(") depth++;
      else if (text[end] === ")" && --depth === 0) break;
    }
    found.push(text.slice(at, end + 1));
    at = text.indexOf(open, end);
  }
  return found;
}

let plist: Record<string, unknown>;

beforeAll(async () => {
  const require = createRequire(path.join(root, "package.json"));
  const { getPrebuildConfigAsync } = require("@expo/prebuild-config");
  const { compileModsAsync } = require("@expo/config-plugins/build/plugins/mod-compiler.js");
  const { exp } = await getPrebuildConfigAsync(root, { platforms: ["ios"] });
  await compileModsAsync(exp, { projectRoot: root, introspect: true, platforms: ["ios"], assertMissingModProviders: false });
  plist = exp.ios.infoPlist;
}, 60_000);

const usage = () =>
  Object.entries(plist).filter(([k]) => /UsageDescription$/.test(k)) as [string, string][];

describe("the purpose strings iOS shows for VINTAGE", () => {
  it("are all the app's own sentences, never a plugin's template", () => {
    expect(usage().length).toBeGreaterThanOrEqual(6);
    for (const [key, text] of usage()) {
      expect(text, key).not.toContain("$(PRODUCT_NAME)");
      expect(text, key).not.toMatch(/^Allow /);
      expect(text.startsWith("VINTAGE") || text.startsWith("When you"), key).toBe(true);
    }
  });

  it("say a print can be saved, because the share sheet offers Save Image and Save Video", () => {
    // A print leaves through the system share sheet. Its Save Image / Save
    // Video writes to the library in the app's name, and iOS asks first
    // with this sentence (and stops the app without it).
    expect(read("src/utils/exportPost.ts")).toMatch(/Sharing\.shareAsync\(/);
    const add = plist.NSPhotoLibraryAddUsageDescription as string;
    expect(add).toBeTruthy();
    expect(add).not.toMatch(/does not save|never saves|nothing to your library/i);
    expect(add).toMatch(/share sheet/i);
    expect(add).toMatch(/nothing else/i);
  });

  it("do not promise to record sound while the camera only takes photographs", () => {
    const camera = read("src/utils/pickForCompose.ts").match(/launchCameraAsync\(\{[\s\S]*?\}\)/);
    expect(camera, "the camera call").toBeTruthy();
    const takesFilms = /mediaTypes:\s*\[[^\]]*videos/.test(camera![0]);
    const recorders = sources().filter(({ text }) =>
      /useAudioRecorder|RecordingPresets|requestRecordingPermissionsAsync|AVAudioRecorder|requestRecordPermission/.test(text),
    );
    const mic = plist.NSMicrophoneUsageDescription as string;
    if (takesFilms || recorders.length > 0) {
      // Once something records, say what: this sentence is what the member reads.
      expect(mic, `recording now happens in ${recorders.map((r) => r.file).join(", ") || "the camera"}`).toMatch(/record/i);
      expect(mic).not.toMatch(/does not record/i);
    } else {
      expect(mic).toMatch(/does not record/i);
    }
  });

  it("say the camera takes photographs and, for a host, reads a member's card at Reception", () => {
    // One sentence, in one place: the expo-camera plugin's cameraPermission
    // (app.json's infoPlist no longer carries its own). Reception's scanner
    // reads a card and keeps nothing, so the sentence promises no recording.
    const camera = plist.NSCameraUsageDescription as string;
    expect(camera).toBe(
      "VINTAGE needs camera access so you can take photographs to share and, if you host an evening, scan a member’s card at Reception.",
    );
    expect(camera.startsWith("VINTAGE")).toBe(true);
    expect(camera).toContain("Reception");
    expect(camera).not.toMatch(/record/i);
  });

  it("ask for location in one place, only while in use, from a tap, and never track", () => {
    // Nothing anywhere asks for more than While Using, watches, or reads where the phone was last;
    // nor does the browser's own position, or a map that would show or follow the phone's.
    const NEVER =
      /requestBackgroundPermissionsAsync|useBackgroundPermissions|\buseForegroundPermissions\b|Location\.requestPermissionsAsync|getLastKnownPositionAsync|watchPositionAsync|watchHeadingAsync|startLocationUpdatesAsync|startGeofencingAsync|requestWhenInUseAuthorization|requestAlwaysAuthorization|startUpdatingLocation|startMonitoringSignificantLocationChanges|CLLocationManager|showsUserLocation=\{true\}|showsUserLocation\s*[/>]|navigator\.geolocation|followsUserLocation|showsMyLocationButton/;
    expect(sources().filter(({ text }) => NEVER.test(text)).map((s) => s.file)).toEqual([]);
    // The old combined request (it asks for Always while the Always keys are present) is not imported by name either.
    for (const { file, text } of sources()) {
      if (/from "expo-location"/.test(text)) expect(text, file).not.toMatch(/\brequestPermissionsAsync\b/);
    }

    // One file asks, and reads the position: src/utils/currentPosition.ts.
    const ASKS = /requestForegroundPermissionsAsync|getForegroundPermissionsAsync|getCurrentPositionAsync|hasServicesEnabledAsync/;
    expect(sources().filter(({ text }) => ASKS.test(text)).map((s) => s.file)).toEqual(["src/utils/currentPosition.ts"]);
    const asker = read("src/utils/currentPosition.ts");
    expect(asker).toMatch(/export async function askWhereYouAre\(\)/);
    expect(asker.match(/getCurrentPositionAsync\(/g)).toHaveLength(1);
    expect(asker).toMatch(/getCurrentPositionAsync\(\{ accuracy: Location\.Accuracy\.Balanced \}\)/);
    expect(asker).toMatch(/if \(Platform\.OS !== "ios"\) return \{ kind: "unavailable" \};/);

    // It is reached from the Where sheet only, from the row's tap, never from an effect.
    const callers = sources()
      .filter(({ file, text }) => file !== "src/utils/currentPosition.ts" && /\baskWhereYouAre\b/.test(text))
      .map((s) => s.file);
    expect(callers).toEqual(["src/components/PlacePicker.tsx"]);
    const picker = code(read("src/components/PlacePicker.tsx"));
    expect(picker).toMatch(/onPress=\{findNearMe\}/);
    const handler = picker.slice(picker.indexOf("const findNearMe = async () => {"));
    expect(handler.indexOf("await askWhereYouAre()")).toBeGreaterThan(0);
    expect(picker.match(/askWhereYouAre\(\)/g)).toHaveLength(1);
    const effects = calls(picker, "useEffect(");
    expect(effects.length).toBeGreaterThan(0);
    for (const effect of effects) expect(effect).not.toMatch(/askWhereYouAre|findNearMe/);

    // The sentence iOS shows says so, under all three keys (the two Always keys stay for Apple's upload check).
    for (const key of [
      "NSLocationWhenInUseUsageDescription",
      "NSLocationAlwaysAndWhenInUseUsageDescription",
      "NSLocationAlwaysUsageDescription",
    ]) {
      expect(plist[key], key).toMatch(/only when you tap/);
      expect(plist[key], key).toMatch(/does not track where you are/);
      expect(plist[key], key).toMatch(/^VINTAGE /);
    }
    expect(plist.NSLocationAlwaysUsageDescription).toBe(plist.NSLocationWhenInUseUsageDescription);
    expect(plist.NSLocationAlwaysAndWhenInUseUsageDescription).toBe(plist.NSLocationWhenInUseUsageDescription);
    expect((plist.UIBackgroundModes as string[] | undefined) ?? []).not.toContain("location");
    const location = (JSON.parse(read("app.json")).expo.plugins as unknown[]).find(
      (p) => Array.isArray(p) && p[0] === "expo-location",
    ) as [string, Record<string, unknown>];
    expect(location[1].isIosBackgroundLocationEnabled).toBe(false);
    expect(location[1].isAndroidBackgroundLocationEnabled).toBe(false);
  });

  it("say Face ID is not used, and nothing uses it", () => {
    const users = sources().filter(({ text }) => /requireAuthentication|authenticateAsync|LAContext|evaluatePolicy/.test(text));
    expect(users.map((u) => u.file)).toEqual([]);
    expect(plist.NSFaceIDUsageDescription).toBe("VINTAGE does not use Face ID.");
  });

  it("keep export compliance, the iPhone-only portrait app and the limited-library prompt as they are", () => {
    const app = JSON.parse(read("app.json")).expo;
    expect(plist.ITSAppUsesNonExemptEncryption).toBe(false);
    expect(plist.PHPhotoLibraryPreventAutomaticLimitedAccessAlert).toBe(true);
    expect(app.ios.supportsTablet).toBe(false);
    expect(app.orientation).toBe("portrait");
  });
});
