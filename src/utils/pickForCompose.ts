import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { File, Paths } from "expo-file-system";
import { showAlert } from "@/utils/alert";
import { prepareImage } from "@/media/nativeMedia";
import { captureDateForAsset } from "@/utils/captureDate";
import { clipSeconds, clipTooLong } from "@/utils/composeDraft";
import { handOverPhotoPoint, pointFromExif } from "@/utils/photoPoint";
import { MAX_VIDEO_SECONDS } from "@/utils/validation";

/**
 * The ordinary ways to a new post — the system picker and the camera —
 * ending in the parameters the editor opens on. Shared by the Post tab and
 * the Darkroom's "Choose from your library", so there is one way a picked
 * photograph reaches the editor, not two.
 *
 * Neither asks for the photo library. The system picker needs no
 * permission: the member hands over one photograph, and its capture date
 * is read from that file's own EXIF. iOS passes the file's metadata over
 * in one dictionary, GPS block and all — copied in as GPSLatitude,
 * GPSLongitude and the rest. On an iPhone, before anything else happens
 * to it, the point a picked photograph records is read from it once
 * (`pointFromExif`) and kept in memory only, for the Where sheet to
 * suggest the places near it (`handOverPhotoPoint`). Then the dictionary
 * is cut down to the few fields a capture date is read from, and nothing
 * else of it is kept or passed on: the parameters, the date's input and
 * everything after them carry no location. Of the camera's photograph
 * only the date is read. A video carries no EXIF, and the picker hands
 * none over for one; its date comes from the library, and only when access
 * has already been given (`captureDateForAsset`), and no point is read
 * from it at all.
 */

export interface PickedParams {
  [key: string]: string;
  uri: string;
  mediaType: "photo" | "video";
  width: string;
  height: string;
  duration: string;
  takenAt: string;
}

/**
 * The EXIF fields a capture date is read from (`captureDateFrom` in
 * utils/exif), and the only ones kept. Named one by one rather than by
 * pattern, so a field that only looks like a date can never come along.
 */
const DATE_FIELDS = ["DateTimeOriginal", "DateTimeDigitized", "{Exif}DateTimeOriginal", "DateTime"] as const;

function dateFields(from: Record<string, unknown>): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const key of DATE_FIELDS) {
    const value = from[key];
    if (typeof value === "string") kept[key] = value;
  }
  return kept;
}

/**
 * A picked file's EXIF with everything but its dates taken out — no GPS,
 * no camera, no lens, nothing else. Some iOS payloads nest the EXIF block
 * rather than flattening it, so the nested block is cut down the same
 * way. Null when no date is left. (The point the Where sheet suggests
 * places near is read before this, by `pointFromExif`, and goes nowhere
 * else.)
 */
export function datesOnly(exif: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!exif || typeof exif !== "object") return null;
  const kept: Record<string, unknown> = dateFields(exif);
  const nested = exif["{Exif}"];
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    const inner = dateFields(nested as Record<string, unknown>);
    if (Object.keys(inner).length > 0) kept["{Exif}"] = inner;
  }
  return Object.keys(kept).length > 0 ? kept : null;
}

/** The picked asset as the rest of the app sees it: the same file, with only its dates left of the metadata. */
function withDatesOnly(asset: ImagePicker.ImagePickerAsset): ImagePicker.ImagePickerAsset {
  return { ...asset, exif: datesOnly(asset.exif) };
}

/**
 * The editor's working copy of a photograph: long enough on its long side
 * for the 1440 px bake to have room for the member's crop, and one JPEG
 * generation at a quality that leaves the renderer's grain as grain.
 */
export const PICKED_MAX_SIDE = 2048;
export const PICKED_QUALITY = 0.92;
/** A second try comes after a breath, so a file still being written, or a moment of memory pressure, has passed. */
const PREPARE_RETRY_PAUSE_MS = 250;

/**
 * A picked photograph decoded properly, or null when it could not be.
 *
 * It arrives as the picker found it, HEIC or JPEG, perhaps stored on its
 * side, so it is decoded straight to the editor's size with its
 * orientation applied, in sRGB, and saved as a JPEG with no metadata at
 * all. The size that comes back is the upright one the editor frames by.
 *
 * There is no falling back to the original. The renderer reads JPEG and
 * PNG only: handed a HEIC it draws a black frame and reports nothing, and
 * that black frame was baked and posted. So a failure is tried once more,
 * and then the member is told.
 */
async function prepareForEditor(uri: string): Promise<{ uri: string; width: number; height: number } | null> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const ready = await prepareImage(uri, { maxSide: PICKED_MAX_SIDE, quality: PICKED_QUALITY });
      if (ready.uri && ready.width > 0 && ready.height > 0) {
        return { uri: ready.uri, width: ready.width, height: ready.height };
      }
    } catch {
      // Tried again below, then reported.
    }
    if (attempt === 1) await new Promise((resolve) => setTimeout(resolve, PREPARE_RETRY_PAUSE_MS));
  }
  return null;
}

/**
 * The editor's parameters for a picked asset. Null when a photograph could
 * not be made readable; the member has been told, and stays where they were.
 */
export async function paramsForPicked(
  asset: ImagePicker.ImagePickerAsset,
  mediaType: "photo" | "video",
): Promise<PickedParams | null> {
  // EXIF first, then the photo library — video carries no EXIF at all, so
  // the library is the only place its real date exists. Only the dates and
  // the library's identifier go to the date's lookup, whoever picked the
  // asset; the parameters that come back carry neither the identifier nor
  // any of the metadata.
  const takenAt = await captureDateForAsset({ exif: datesOnly(asset.exif), assetId: asset.assetId });
  let { uri, width, height } = asset;
  if (mediaType === "photo") {
    const ready = await prepareForEditor(uri);
    if (!ready) {
      showAlert("Couldn’t open that photograph", "It couldn’t be read here. Try again in a moment, or choose another.");
      return null;
    }
    ({ uri, width, height } = ready);
  }
  return {
    uri,
    mediaType,
    width: String(width ?? 0),
    height: String(height ?? 0),
    // Whole seconds, held to the 1 to 60 the posts table accepts; 0 when
    // the picker did not say.
    duration: String(clipSeconds(asset.duration)),
    // When the shutter actually fired, for the date stamp. Empty when
    // neither the file nor the library knew.
    takenAt: takenAt ?? "",
  };
}

/**
 * What the system picker shows: photographs alone (the Memory Room's
 * "Choose from your library", which is a room of photographs), or
 * photographs and videos together, as the iPhone's own Photos shows them
 * (the Post tab's LIBRARY). There is no way in for videos alone on the
 * page: a clip is chosen where the photographs are, so no one has to know
 * where else to look for it. The third, `"trim"`, is the iPhone's
 * trimmer, and is opened only from the TRIM of a clip refused for its
 * length (`sayClipTooLong`), never from a word on the page.
 */
export type PickKind = "photo" | "any" | "trim";

/**
 * The picker's options for `kind`.
 *
 * Photographs, and photographs and videos together, are chosen in the
 * iPhone's own photo picker (PHPicker), which needs no permission and
 * hands over one file. Neither is put through the system editor. On iOS
 * that editor crops a photograph to a square whatever aspect is asked
 * for, which is what squeezed every portrait into a box: the editor
 * frames the picture itself, at its own shape between 4:5 and 1.91:1, as
 * a photo feed does. A clip over the minute chosen there is refused as it
 * is picked (`clipTooLong`), before any of it is developed or uploaded, in
 * the words VIDEO used (`sayClipTooLong`).
 *
 * `"trim"` is the picker VIDEO used to open, kept for the clip that is too
 * long: videos only, in the older picker (UIImagePickerController) with
 * `allowsEditing`, whose trimmer holds the clip to the minute
 * (`videoMaxDuration`) before it is handed over. The member chooses the
 * clip again there and cuts it to length, without going to Photos. The
 * trimmed movie the system editor exports is the one handed over (the
 * patch to expo-image-picker's MediaHandler.swift, in patches/, keeps its
 * fast path from swapping in the untrimmed original).
 */
export function pickerOptions(kind: PickKind): ImagePicker.ImagePickerOptions {
  if (kind === "trim") {
    return {
      mediaTypes: ["videos"],
      allowsEditing: true,
      quality: 1,
      // Only honoured alongside allowsEditing; it caps the trimmer.
      videoMaxDuration: MAX_VIDEO_SECONDS,
      exif: false,
    };
  }
  return {
    mediaTypes: kind === "any" ? ["images", "videos"] : ["images"],
    allowsEditing: false,
    quality: 1,
    // For a photograph's capture date only, and cut down to it below. A clip comes with none.
    exif: true,
  };
}

/**
 * The words for a clip over the minute, wherever one is refused for its
 * length: picked in LIBRARY, or tapped in the Post tab's roll
 * (`openPrint`). VIDEO's own, kept as they were.
 *
 * On the iPhone they come with TRIM beside CANCEL, and the answer is
 * whether the member chose it: the caller then opens the trimmer
 * (`pickFromLibrary("trim")`), so a long clip can still be cut to length
 * inside VINTAGE, as VIDEO's picker cut it, with no second word on the
 * page. Where there is no trimmer (the browser, Android), and once a clip
 * has been through the trimmer already (`offerTrim` false), the words come
 * alone and the answer is no.
 */
export function sayClipTooLong(offerTrim = true): Promise<boolean> {
  const title = "Too long";
  const words = `Videos on VINTAGE are at most ${MAX_VIDEO_SECONDS} seconds. Trim this one and try again.`;
  if (!offerTrim || Platform.OS !== "ios") {
    showAlert(title, words);
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    showAlert(title, words, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: "Trim", onPress: () => resolve(true) },
    ]);
  });
}

/**
 * A file the picker wrote into the app's caches and nobody will read,
 * deleted now, quietly. The picker hands a clip over as a whole copy of it
 * in the caches (its ImagePicker folder): a long film, brought down from
 * iCloud perhaps, and gigabytes of it, which iOS would only clear in its
 * own time. Only a file in the app's own caches is ever deleted; one that
 * cannot go now is left there.
 */
function letGoOfPicked(uri: string | null | undefined): void {
  if (Platform.OS === "web" || typeof uri !== "string" || !uri.startsWith("file:")) return;
  try {
    const caches = Paths.cache.uri.replace(/\/+$/, "");
    if (!uri.startsWith(`${caches}/`)) return;
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Left in the caches.
  }
}

/**
 * The system picker. Null when cancelled or refused.
 *
 * A clip over the minute is refused here, before any of it is developed or
 * uploaded, and the picker's copy of it is deleted (`letGoOfPicked`); on
 * the iPhone the refusal offers TRIM, and the trimmer's clip is the answer
 * instead.
 */
export async function pickFromLibrary(kind: PickKind): Promise<PickedParams | null> {
  const result = await ImagePicker.launchImageLibraryAsync(pickerOptions(kind));
  if (result.canceled || !result.assets[0]) return null;
  const picked = result.assets[0];
  // What was picked says what it is; only LIBRARY and the trimmer offer clips.
  const isVideo = kind !== "photo" && picked.type === "video";
  // Where the photograph was taken, if it says, read before its metadata is
  // cut down; held in memory for the Where sheet only. Only what the picker
  // handed over: if the member turned location off in its options, there is
  // none, and nothing reads it from the library instead.
  const point = !isVideo && Platform.OS === "ios" ? pointFromExif(picked.exif) : null;
  const asset = withDatesOnly(picked);
  if (isVideo && clipTooLong(asset.duration)) {
    letGoOfPicked(picked.uri);
    return (await sayClipTooLong(kind !== "trim")) ? pickFromLibrary("trim") : null;
  }
  const params = await paramsForPicked(asset, isVideo ? "video" : "photo");
  if (params && point) handOverPhotoPoint(params.uri, point);
  return params;
}

/** The camera. Null when cancelled or refused. */
export async function takeForCompose(): Promise<PickedParams | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    showAlert("Camera is off", "VINTAGE can only take a photograph if it may use the camera. You can allow this in Settings.");
    return null;
  }
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ["images"],
    allowsEditing: false, // the editor frames it; the system editor would crop it square
    quality: 1,
    // For the capture date only, and cut down to it below.
    exif: true,
  });
  if (result.canceled || !result.assets[0]) return null;
  return paramsForPicked(withDatesOnly(result.assets[0]), "photo");
}
