import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The places the Where sheet suggests, held to their source: where the
 * photograph's point and the phone's may go (the sheet, and Apple's map
 * search) and where they may not (the post, its draft, the outbox, a file,
 * a log); how the sheet behaves around typing, which works as it did; what
 * the native search answers with; and the files that leave the phone,
 * which carry no location of their own.
 *
 * Nothing here runs on an iPhone. The Swift is read as text, because it
 * cannot be compiled where these tests run.
 */

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

/** Source with its comments taken out, so a doc comment cannot pass or fail a check of the code. */
function code(rel: string): string {
  return read(rel)
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function walk(dir: string): string[] {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) return walk(rel);
    return /\.(tsx?)$/.test(e.name) ? [rel] : [];
  });
}

/** Words as they read, however the source wraps them. */
const flat = (text: string) => text.replace(/\s+/g, " ");

/** The object literal that follows `start`, from its opening brace to the matching one. */
function literal(text: string, start: string): string {
  const from = text.indexOf(start);
  expect(from, start).toBeGreaterThan(-1);
  const open = text.indexOf("{", from);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(open, i + 1);
  }
  return text.slice(open);
}

describe("where a point may go", () => {
  it("never reaches the post's draft, the outbox, the insert or the files the outbox keeps", () => {
    const keepers = [...walk("src/uploads"), "src/utils/composeDraft.ts", "src/api/posts.ts"];
    expect(keepers).toContain("src/uploads/jobFiles.ts");
    expect(keepers).toContain("src/uploads/outbox.ts");
    for (const file of keepers) {
      expect(read(file), file).not.toMatch(/photoPoint|currentPosition|askWhereYouAre|nearbyPlaces|photoPointFor|whereNotice/);
    }
  });

  it("is never put into what the composer shares, or into a route's parameters", () => {
    const compose = code("app/compose.tsx");
    const choices = literal(compose, "const choices: ComposeChoices =");
    expect(choices).toMatch(/place: placeInput/);
    expect(choices).not.toMatch(/photoPoint|lat|lng/);
    const develop = literal(compose, "const develop: DevelopInput =");
    expect(develop).not.toMatch(/photoPoint/);
    // The sheet is the one thing handed the point.
    expect(compose.match(/photoPoint=\{photoPoint\}/g)).toHaveLength(1);
    expect(compose).not.toMatch(/router\.(push|replace|navigate)\([^)]*photoPoint/);
    for (const file of ["app/(tabs)/create.tsx", "app/darkroom.tsx", "app/memories.tsx", "app/library-picker.tsx", "src/post/openPrint.ts"]) {
      expect(code(file), file).not.toMatch(/handOverPhotoPoint|pointFromExif|photoPointHandedOver/);
    }
  });

  it("is never logged, timed or written down by the files that hold it", () => {
    for (const file of ["src/utils/currentPosition.ts", "src/utils/photoPoint.ts", "src/components/PlacePicker.tsx", "src/api/places.ts"]) {
      expect(read(file), file).not.toMatch(/perfLog|perfStart|\bconsole\.|AsyncStorage|expo-file-system|FileSystem|diskCache|localStorage|SecureStore/);
    }
    // The point's helpers load nothing that could keep it: a type, and nothing else.
    expect(read("src/utils/photoPoint.ts").match(/^import .*$/gm)).toEqual(['import type { Point } from "@/utils/geocode";']);
  });

  it("keeps only that the note was shown, on this phone", () => {
    const notice = code("src/utils/whereNotice.ts");
    expect(notice).toMatch(/writeDiskCache\(FILE, KEY, true\);/);
    expect(notice.match(/writeDiskCache\(/g)).toHaveLength(1);
    expect(notice).not.toMatch(/supabase|fetch\(/);
  });
});

describe("the composer", () => {
  const compose = code("app/compose.tsx");

  it("finds the photograph's point only where the phone can suggest places, and lets it go with the screen", () => {
    expect(compose).toMatch(/const nearbyOn = canSearchNearby\(\);/);
    expect(compose).toMatch(/useState<Point \| null>\(\(\) => \(nearbyOn \? photoPointHandedOver\(uri\) : null\)\)/);
    expect(compose).toMatch(/const libraryPhoto = params\.assetId \|\| params\.libraryId \|\| null;/);
    expect(compose).toMatch(/if \(!nearbyOn \|\| photoPoint \|\| !libraryPhoto\) return;/);
    expect(compose).toMatch(/useEffect\(\(\) => \(\) => forgetPhotoPoint\(uri\), \[uri\]\);/);
    // libraryId is never what marks a photograph posted: only assetId goes to the outbox.
    expect(compose).toMatch(/assetId: params\.assetId \?\? null,/);
    expect(compose).not.toMatch(/assetId: params\.libraryId/);
  });

  it("says the photograph records where it was taken, and attaches nothing", () => {
    expect(compose).toContain("Optional — this photograph records where it was taken. Tap to choose a place there.");
    expect(compose).toContain("Optional — a restaurant, a beach, a town. It pins the photograph on your map.");
    expect(compose).toMatch(/const \[place, setPlace\] = useState<PlaceChoice>\(null\);/);
    expect(compose).not.toMatch(/setPlace\(\{[^}]*photoPoint/);
  });

  it("is opened from On this day and That night with the photograph's identifier as libraryId, never assetId", () => {
    for (const file of ["app/memories.tsx", "app/library-picker.tsx"]) {
      const src = code(file);
      expect(src, file).toContain('router.push({ pathname: "/compose", params: { ...params, libraryId: photo.id } });');
      expect(src, file).not.toMatch(/assetId/);
    }
  });

  it("lets a picked photograph's point go wherever the photograph is let go without the editor", () => {
    expect(code("src/post/openPrint.ts")).toMatch(/export function discardPrintCopy\(uri: string \| null \| undefined\): void \{\s*forgetPhotoPoint\(uri\);/);
    const tab = code("app/(tabs)/create.tsx");
    expect(tab).toMatch(/if \(params && \(stop\?\.signal\.aborted \|\| !front\.current\)\) \{\s*discardPrintCopy\(params\.uri\);/);
    const room = code("app/darkroom.tsx");
    const pick = room.slice(room.indexOf("const pick = async () => {"), room.indexOf("const choose = ("));
    expect(pick).toMatch(/else \{\s*forgetPhotoPoint\(picked\?\.uri\);\s*develop\.unclaim\(\);\s*\}/);
  });
});

describe("the Where sheet", () => {
  const picker = code("src/components/PlacePicker.tsx");

  it("keeps typing as it was: the field takes the keyboard on every opening, and Return keeps the words", () => {
    expect(picker).toMatch(/autoCorrect=\{false\}\s*autoFocus\s*returnKeyType="done"\s*onSubmitEditing=\{useTyped\}/);
    expect(picker).toMatch(/keyboardShouldPersistTaps="handled"/);
    expect(picker).toMatch(/keyboardDismissMode="on-drag"/);
    expect(picker).toMatch(/data=\{results\}\s*keyExtractor=\{\(p\) => p\.id\}/);
    expect(picker).toMatch(/const choose = \(place: Place\) => \{\s*onChange\(\{ kind: "place", place \}\);\s*onClose\(\);\s*\};/);
    expect(picker).toMatch(
      /const useTyped = \(\) => \{\s*const text = q\.trim\(\)\.slice\(0, MAX_LOCATION_LENGTH\);\s*if \(!text && value\?\.kind === "place"\) \{\s*onClose\(\);\s*return;\s*\}\s*onChange\(text \? \{ kind: "text", text \} : null\);\s*onClose\(\);\s*\};/,
    );
  });

  it("keeps a place from the map when Return is pressed on the empty field it reopens with", () => {
    const useTyped = picker.slice(picker.indexOf("const useTyped = () => {"), picker.indexOf("const clear = () => {"));
    // The early way out comes first, and changes nothing.
    const keep = useTyped.indexOf('if (!text && value?.kind === "place") {');
    expect(keep).toBeGreaterThan(0);
    const early = useTyped.slice(keep, useTyped.indexOf("return;", keep));
    expect(early).not.toMatch(/onChange\(/);
    expect(useTyped.indexOf("onChange(")).toBeGreaterThan(keep);
    // A place from the map is removed with "Remove the place", which clears it.
    expect(picker).toMatch(/const clear = \(\) => \{\s*setQ\(""\);\s*onChange\(null\);\s*onClose\(\);\s*\};/);
    expect(picker).toMatch(/<Pressable style=\{styles\.remove\} onPress=\{clear\}/);
  });

  it("follows the choice when it changes: the words of a typed place, an empty field for a place from the map", () => {
    expect(picker).toMatch(/function startingQuery\(value: PlaceChoice\): string \{\s*return value\?\.kind === "text" \? value\.text : "";\s*\}/);
    expect(picker).toMatch(/useEffect\(\(\) => \{\s*if \(!visible\) setQ\(startingQuery\(value\)\);\s*\}, \[value\]\);/);
    // Words typed and left with Done stay for the next opening: no opening resets the field.
    expect(picker.match(/setQ\(startingQuery\(/g)).toHaveLength(1);
    const opening = picker.slice(picker.indexOf("if (!visible) {\n      setNotice(false);"));
    expect(opening.slice(0, opening.indexOf("}, [visible, nearbyOn]);"))).not.toMatch(/setQ\(/);
  });

  it("suggests only on a phone that can, only while nothing much is typed, and with keys of their own", () => {
    expect(picker).toMatch(/const nearbyOn = canSearchNearby\(\);/);
    expect(picker).toMatch(/const suggesting = nearbyOn && typed\.length < 2;/);
    expect(picker).toMatch(/\{suggesting && photoPoint && !notice \? \(/);
    expect(picker).toMatch(/\{suggesting \? \(/);
    expect(picker).toMatch(/key=\{`photo:\$\{p\.id\}`\}/);
    expect(picker).toMatch(/key=\{`near:\$\{p\.id\}`\}/);
    // A suggestion is chosen as a searched place is, and nothing is chosen for the member.
    expect(picker.match(/onChoose=\{choose\}/g)).toHaveLength(3);
    expect(picker).not.toMatch(/onChange\(\{ kind: "place", place: (fromPhoto|nearYou)/);
  });

  it("asks Maps about the photograph once a point, and again after a failure", () => {
    expect(picker).toMatch(/if \(!visible \|\| !nearbyOn \|\| !photoPoint \|\| noticeUp\.current\) return;/);
    expect(picker).toMatch(/if \(photoAsked\.current === key\) return;\s*photoAsked\.current = key;/);
    expect(picker).toMatch(/nearbyPlaces\(photoPoint, PHOTO_RADIUS_M\)/);
    // A failed lookup forgets that it asked, so the next opening asks again.
    expect(picker).toMatch(/\(\) => \{\s*if \(photoAsked\.current !== key\) return;\s*photoAsked\.current = null;\s*setFromPhoto\(\{ state: "failed", places: \[\] \}\);/);
  });

  it("says nothing named apart from not reached, near the photograph and near the phone", () => {
    expect(picker).toContain("Nothing named near where this was taken. You can still write the name.");
    expect(picker).toContain("Nothing named near here. You can still write the name.");
    expect(picker.match(/Places couldn’t be found just now\. You can still write the name\./g)).toHaveLength(2);
    expect(picker).toMatch(/fromPhoto\.state === "failed"/);
    expect(picker).toMatch(/case "failed":\s*return "Places couldn’t be found just now\. You can still write the name\.";/);
    expect(picker).toMatch(/catch \{\s*settleNear\(\{ state: "failed"/);
  });

  it("offers the approximate note only with the town there, and says each answer aloud for VoiceOver", () => {
    const note = picker.slice(picker.indexOf("function nearYouNote("), picker.indexOf("function nearYouSpoken("));
    expect(note).toMatch(
      /case "found":\s*if \(near\.places\.length === 0\) return "Nothing named near here\. You can still write the name\.";[\s\S]*?return near\.approximate \? "Your location is approximate, so only the town is offered\." : null;/,
    );
    // Every answer after the tap goes through settleNear, which shows it and has VoiceOver say it.
    expect(picker).toMatch(/const settleNear = \(next: NearYou\) => \{\s*setNearYou\(next\);\s*const said = nearYouSpoken\(next\);\s*if \(said\) AccessibilityInfo\.announceForAccessibility\(said\);\s*\};/);
    const handler = picker.slice(picker.indexOf("const findNearMe = async () => {"), picker.indexOf("const choose = ("));
    expect(handler.match(/setNearYou\(/g)).toHaveLength(1);
    expect(handler).toMatch(/setNearYou\(\{ state: "finding"/);
    expect(handler.match(/settleNear\(/g)).toHaveLength(3);
    // While it looks, the row says so to VoiceOver too.
    expect(picker).toMatch(/accessibilityLabel=\{findingYou \? "Use my current location\. Finding where you are…" : "Use my current location"\}/);
    expect(picker).toMatch(/accessibilityState=\{\{ busy: findingYou \}\}/);
  });

  it("finds the phone only from the row's tap, keeps its point to that tap, and says each refusal plainly", () => {
    expect(picker).toMatch(/onPress=\{findNearMe\}/);
    expect(picker).toContain("Use my current location");
    expect(picker).toContain("Places near you now. Only when you tap.");
    expect(picker).toContain("Finding where you are…");
    expect(picker).toContain("Location is off for VINTAGE. You can type the place, or allow it in");
    expect(picker).toMatch(/onPress=\{\(\) => void Linking\.openSettings\(\)\}/);
    expect(picker).toContain("Location Services are off on this iPhone. You can type the place.");
    expect(picker).toContain("Couldn’t find where you are just now. You can type the place.");
    expect(picker).toContain("Your location is approximate, so only the town is offered.");
    expect(picker).toMatch(/const radius = nearRadiusFor\(where\.accuracy\);/);
    // The phone's point is never put into state: only the places found near it are.
    expect(picker).not.toMatch(/set\w+\([^)]*where\.point/);
    expect(picker).not.toMatch(/useState<[^>]*Point/);
  });

  it("says once on this phone that Where can now suggest places, with the way to the Privacy Policy", () => {
    expect(picker).toMatch(/if \(nearbyOn && !whereNoticeSeen\(\)\) \{\s*showNotice\(true\);\s*markWhereNoticeSeen\(\);\s*\}/);
    expect(picker).toContain("New in Where");
    // It says that the point goes to Apple Maps, since iOS will not show 1.0's members the new photo-library sentence.
    const said = flat(picker.slice(picker.indexOf("<Text style={styles.noticeBody}>"), picker.indexOf("</Text>", picker.indexOf("<Text style={styles.noticeBody}>"))));
    expect(said).toContain(
      "Where can now suggest places: near where your photograph was taken, when it records that, and near you, when you tap “Use my current location”. To find them, your phone sends that point to Apple Maps. Nothing is added to the post until you choose a place, and only that place is kept.",
    );
    expect(picker).toContain("The Privacy Policy says more");
    expect(picker).toMatch(/router\.push\("\/legal\/privacy"\)/);
    expect(picker).toMatch(/onDismiss=\{onDismiss\}/);
  });

  it("asks Maps nothing about the photograph while that note is up, the first time", () => {
    // The ref is set in the same effect cycle as the note, so the lookup in that cycle already waits.
    expect(picker).toMatch(/const showNotice = \(up: boolean\) => \{\s*noticeUp\.current = up;\s*setNotice\(up\);\s*\};/);
    expect(picker.indexOf("showNotice(true);")).toBeLessThan(picker.indexOf("nearbyPlaces(photoPoint, PHOTO_RADIUS_M)"));
    // Put away with OK, it asks then.
    expect(picker).toMatch(/\}, \[visible, nearbyOn, photoPoint, notice\]\);/);
    expect(picker).toMatch(/onPress=\{\(\) => showNotice\(false\)\}/);
    expect(picker).not.toMatch(/setNotice\((true|false)\)/);
  });
});

describe("the native search near a point", () => {
  const swift = read("modules/vintage-places/ios/VintagePlacesModule.swift");

  it("names points of interest within the radius, never more than a kilometre or Maps' own limit", () => {
    expect(swift).toMatch(/AsyncFunction\("nearby"\) \{ \(lat: Double, lng: Double, radius: Double, promise: Promise\) in/);
    expect(swift).toMatch(/max\(0, min\(radius, NearbyFinder\.farthest, MKLocalPointsOfInterestRequest\.maxRadius\)\)/);
    expect(swift).toMatch(/static let farthest: CLLocationDistance = 1000/);
    expect(swift).toMatch(/self\.placesPart = radius > 0 \? \.waiting : \.skipped/);
    expect(swift).toMatch(/MKLocalPointsOfInterestRequest\(center: center, radius: radius\)/);
    // The points-of-interest request goes to MKLocalSearch(request:): Swift's name for
    // initWithPointsOfInterestRequest:. The longer label failed Xcode in build 63.
    expect(swift).toMatch(/let search = MKLocalSearch\(request: request\)\n    placesSearch = search/);
    expect(swift).not.toMatch(/MKLocalSearch\(pointsOfInterestRequest:/);
    expect(swift).toMatch(/MKPointOfInterestFilter\(excluding: \[\.atm, \.evCharger, \.parking, \.restroom\]\)/);
  });

  it("adds the town as a town, never a street, from a geocoder it holds until done", () => {
    expect(swift).toMatch(/private let geocoder = CLGeocoder\(\)/);
    expect(swift).toMatch(/geocoder\.reverseGeocodeLocation\(location\)/);
    expect(swift).not.toMatch(/CLGeocoder\(\)\.reverseGeocodeLocation/);
    expect(swift).toMatch(/request\.resultTypes = \.address/);
    expect(swift).toMatch(/item\.placemark\.thoroughfare == nil && item\.placemark\.subThoroughfare == nil/);
  });

  it("answers with each place's own point through describe, and says when Maps was not reached", () => {
    const finder = swift.slice(swift.indexOf("private final class NearbyFinder"));
    expect(finder).toMatch(/VintagePlacesModule\.describe\(item\)/);
    expect(finder).not.toMatch(/"lat": center|"lng": center/);
    expect(swift).toMatch(/promise\.reject\("unreachable", /);
    // Nothing, with any part failed or timed out, is "not now"; only every part answering with nothing is "nothing here".
    expect(finder).toMatch(/let unsure = \[placesPart, townPart\]\.contains \{ \$0 == \.failed \|\| \$0 == \.waiting \}/);
    expect(finder).toMatch(/done\?\(out\.isEmpty && unsure \? nil : out\)/);
    expect(finder).not.toMatch(/contains\(\.answered\)/);
    expect(finder).toMatch(/DispatchQueue\.main\.asyncAfter\(deadline: \.now\(\) \+ 3\.0\)/);
    // "Nothing here" is an answer, not a failure.
    expect(finder).toMatch(/mapError\.code == \.placemarkNotFound/);
    expect(finder).toMatch(/geocodeError\.code == \.geocodeFoundNoResult/);
  });

  it("reads a photograph's point only with the access the library already has, and asks no one where the phone is", () => {
    expect(swift).toMatch(/AsyncFunction\("photoPoint"\) \{ \(id: String, promise: Promise\) in/);
    expect(swift).toMatch(/guard status == \.authorized \|\| status == \.limited, !id\.isEmpty else/);
    expect(swift).toMatch(/PHAsset\.fetchAssets\(withLocalIdentifiers: \[id\], options: nil\)\.firstObject/);
    expect(swift).not.toMatch(/requestAuthorization|PHImageManager|requestContentEditingInput/);
    expect(swift).not.toMatch(/CLLocationManager/);
    // Typing is untouched: the worldwide search is as it was.
    expect(swift).toMatch(/request\.resultTypes = \[\.pointOfInterest, \.address\]/);
    expect(swift).toMatch(/completer\.resultTypes = \[\.pointOfInterest, \.address, \.query\]/);
  });

  it("is optional on the JS side, so a binary without it offers typing alone", () => {
    const index = read("modules/vintage-places/index.ts");
    expect(index).toMatch(/nearby\?\(lat: number, lng: number, radius: number\): Promise<NativePlace\[\]>;/);
    expect(index).toMatch(/photoPoint\?\(id: string\): Promise<NativePoint \| null>;/);
    const places = code("src/api/places.ts");
    expect(places).toMatch(/return native != null && typeof native\.nearby === "function";/);
    expect(places).toMatch(/typeof native\.photoPoint !== "function"/);
  });

  it("leaves the Memory Room's library module reading no location", () => {
    const library = read("modules/vintage-library/ios/VintageLibraryModule.swift");
    expect(library).toContain("Nothing here reads\n/// a location");
    expect(library).not.toMatch(/\.location\b/);
  });
});

describe("the files that leave the phone", () => {
  it("are photographs written fresh, with nothing of the original's metadata", () => {
    const library = read("modules/vintage-library/ios/VintageLibraryModule.swift");
    expect(library).toMatch(/CGImageDestinationAddImage\(destination, image, \[kCGImageDestinationLossyCompressionQuality: quality\] as CFDictionary\)/);
    expect(library.match(/CGImageDestinationAddImage\(/g)).toHaveLength(1);
    expect(library).not.toMatch(/CGImageDestinationAddImageFromSource|CGImageDestinationCopyImageSource|kCGImagePropertyGPSDictionary/);
  });

  it("are library photographs drawn into a new bitmap, the only way the Memory Room and On this day write one", () => {
    const library = read("modules/vintage-library/ios/VintageLibraryModule.swift");
    const upright = library.slice(library.indexOf("private static func writeUpright("), library.indexOf("private static func developedFolder("));
    expect(upright).toMatch(
      /UIGraphicsImageRenderer\(size: size, format: format\)\.jpegData\(withCompressionQuality: [\d.]+\) \{ _ in\s*image\.draw\(in: CGRect\(origin: \.zero, size: size\)\)/,
    );
    expect(upright).not.toMatch(/CGImageDestination|requestImageData|copyItem/);
    // Photos hands over pixels, a UIImage, not the original file, and that is all developImage writes.
    expect(library).toMatch(/PHImageManager\.default\(\)\.requestImage\(/);
    expect(library).not.toMatch(/requestImageDataAndOrientation|requestImageData\(|\bcopyItem\(|\bmoveItem\(/);
    expect(library.match(/Self\.writeUpright\(/g)).toHaveLength(1);
    // Where the module is not there, the library's original is decoded and written fresh, as a picked photograph is.
    const opened = code("src/utils/library.ts");
    const params = opened.slice(opened.indexOf("export async function composeParamsFor("));
    expect(params).toMatch(/const ready = await prepareImage\(original, \{ maxSide: PICKED_MAX_SIDE, quality: PICKED_QUALITY \}\);/);
    expect(params).not.toMatch(/uri: original/);
  });

  it("are picked photographs decoded afresh before the editor ever sees them, so None can post the editor's copy as it is", () => {
    const pick = code("src/utils/pickForCompose.ts");
    expect(pick).toMatch(/if \(mediaType === "photo"\) \{\s*const ready = await prepareForEditor\(uri\);\s*if \(!ready\) \{[\s\S]*?return null;\s*\}\s*\(\{ uri, width, height \} = ready\);\s*\}/);
    // No falling back to the original: a failure is tried once more and then said.
    const prepare = pick.slice(pick.indexOf("async function prepareForEditor("), pick.indexOf("export async function paramsForPicked("));
    expect(prepare).toMatch(/return \{ uri: ready\.uri, width: ready\.width, height: ready\.height \};/);
    expect(prepare).not.toMatch(/return \{ uri(,| \})/);
    // The camera's photograph and the system picker's both come through it.
    expect(pick).toMatch(/return paramsForPicked\(withDatesOnly\(result\.assets\[0\]\), "photo"\);/);
    // LIBRARY's picker hands photographs and videos alike: whatever is not a clip is a photograph, and decoded.
    expect(pick).toMatch(/const params = await paramsForPicked\(asset, isVideo \? "video" : "photo"\);/);
    // The outbox posts a None photograph as it is only when it is already a JPEG small enough: the editor's copy.
    expect(code("src/uploads/outbox.ts")).toMatch(/const final = d\.filterBaked && sourceLong <= FEED_MAX && \/\\\.jpe\?g\$\/i\.test\(source\.split\("\?"\)\[0\]\);/);
  });

  it("are clips baked with no metadata from the source, and prints made with none either", () => {
    const video = read("modules/vintage-video/ios/VintageVideoModule.swift");
    expect(video).toContain("export.metadata = []");
    expect(video).not.toMatch(/writer\.metadata\s*=/);
    expect(video).not.toMatch(/\.metadata\s*=\s*(asset|source)/);
    // Every export session, the bake's fallback and the share print's, writes an empty list: nil would copy the source's.
    const sessions = video.match(/guard let export = AVAssetExportSession\(/g) ?? [];
    expect(sessions.length).toBeGreaterThanOrEqual(2);
    expect(video.match(/export\.metadata = \[\]/g)).toHaveLength(sessions.length);
    expect(video.match(/AVAssetExportSession\(/g)).toHaveLength(sessions.length);
    const print = video.slice(video.indexOf('.appendingPathComponent("vintage-print-'));
    expect(print.slice(0, print.indexOf("export.exportAsynchronously"))).toContain("export.metadata = []");
  });
});
