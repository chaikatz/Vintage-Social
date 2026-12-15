import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Directory, File, Paths } from "expo-file-system";
import { captureRef } from "react-native-view-shot";
import * as Sharing from "expo-sharing";
import { Asset } from "expo-asset";
import { TAGLINE, EXPORT_ICON, exportPalette } from "@/components/ExportCard";
import { isDemoMode } from "@/lib/env";
import { dateStampText } from "@/utils/time";
import { SHARE_QUALITY } from "@/utils/yearShareLayout";
import { exportLabelText, exportLayout, printRatio, type ExportFormat, type ExportPaper } from "@/utils/exportLayout";
import { waitForSheet } from "@/utils/shareSheet";
import type { BrandOptions, VintageVideoModule } from "../../modules/vintage-video";
import type { PostWithAuthor } from "@/types/db";

/**
 * Sending a post out of VINTAGE — to Instagram, WhatsApp, Messages, a
 * camera roll — as a print rather than a bare file, so wherever it lands
 * it is plainly ours.
 *
 * A photograph is the `ExportCard` on screen, captured at the phone's
 * scale. A film goes to the native side, which paints the same paper and
 * label around the moving picture and keeps its sound. Either way the
 * result is handed to the system share sheet, which is where the apps
 * live; nothing is posted anywhere by us.
 */

const native = Platform.OS === "ios" ? requireOptionalNativeModule<VintageVideoModule>("VintageVideo") : null;

export function canExport(): boolean {
  return Platform.OS !== "web";
}

/** Whether a film can leave as a film (branded) rather than as its poster. */
export function canBrandVideo(): boolean {
  return native != null && typeof native.brand === "function";
}

/** The card, as a JPEG file the share sheet can take. */
export async function capturePrint(view: React.Component | React.RefObject<unknown> | number): Promise<string> {
  const uri = await captureRef(view as never, { format: "jpg", quality: 0.95, result: "tmpfile" });
  return uri.startsWith("file://") ? uri : `file://${uri}`;
}

/** Pixel width of a branded film: a story is 1080 wide; a print, 1620. */
const VIDEO_WIDTH: Record<ExportFormat, number> = { print: 1620, story: 1080 };

/**
 * Paint the print around the film. Downloads the clip once into the
 * cache, then asks the native side for the branded copy.
 */
export async function brandVideo(
  post: PostWithAuthor,
  remoteUrl: string,
  format: ExportFormat,
  paper: ExportPaper,
  memberNo: number | null | undefined,
  /** Whether the author chose to show their number, as on the print's own card. */
  showMemberNo: boolean,
  onStage?: (stage: string) => void,
): Promise<string> {
  if (!native?.brand) throw new Error("Branding a film is not available in this build");
  onStage?.("Fetching the film…");
  const cache = new Directory(Paths.cache, "vintage-export");
  if (!cache.exists) cache.create({ intermediates: true, idempotent: true });
  const local = new File(cache, `${post.id}.mp4`);
  if (!local.exists) {
    await File.downloadFileAsync(remoteUrl, local);
  }

  onStage?.("Printing…");
  const iconUri = await iconFile();
  const width = VIDEO_WIDTH[format];
  const words = exportLabelText(post, memberNo, showMemberNo);
  const L = exportLayout(printRatio(post.width, post.height), format, width, { placeLines: words.placeLines });
  const c = exportPalette(paper);
  const date = post.taken_at ?? post.created_at;
  const options: BrandOptions = {
    width: L.width,
    height: L.height,
    photo: L.photo,
    rule: L.rule,
    wordmark: L.wordmark,
    tagline: L.tagline,
    place: L.place,
    byline: L.byline,
    credit: L.credit,
    stamp: L.stamp,
    icon: L.icon,
    iconUri,
    paper: c.paper,
    well: c.well,
    ink: c.ink,
    inkSoft: c.inkSoft,
    inkFaint: c.inkFaint,
    ruleColor: c.rule,
    wordmarkText: "VINTAGE",
    taglineText: TAGLINE,
    placeText: words.place ?? "",
    bylineText: words.date,
    creditText: words.credit,
    stampText: post.show_date_stamp ? dateStampText(date) : "",
  };
  const result = await native.brand(local.uri, options);
  return result.uri;
}

/** The app icon as a file on disk for the native side; "" when it cannot be had, and the film goes without. */
async function iconFile(): Promise<string> {
  try {
    const asset = Asset.fromModule(EXPORT_ICON);
    if (!asset.localUri) await asset.downloadAsync();
    return asset.localUri ?? "";
  } catch {
    return "";
  }
}

/**
 * Hand a file to the phone's share sheet. Resolves when the sheet closes, or
 * once it has had time to cover the screen, whichever is first: choosing an
 * app and backing out of it never settles expo-sharing 14's promise
 * (src/utils/shareSheet.ts), and the screen's Share button waits on this.
 * May return while the sheet is still up: never delete or overwrite the file
 * after this returns.
 */
export async function shareFile(uri: string, kind: "image" | "video"): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is not available on this device");
  await waitForSheet(
    Sharing.shareAsync(uri, {
      mimeType: kind === "video" ? "video/mp4" : "image/jpeg",
      UTI: kind === "video" ? "public.mpeg-4" : "public.jpeg",
      dialogTitle: "Share from VINTAGE",
    }),
  );
}

// ---------------------------------------------------------------------------
// Share your year (app/year-share.tsx)
// ---------------------------------------------------------------------------

/** Where a set of pictures waits for the share sheet: in the app's caches, emptied when the sheet closes and when the screen opens. */
const YEAR_FOLDER = "vintage-year";

/**
 * Whether this build can share a year's pictures: the iPhone app with the
 * native share sheet for several files, and never the demo, whose
 * photographs are fixtures rather than the member's own. The web and the
 * demo show the preview alone.
 */
export function canShareYear(): boolean {
  return Platform.OS === "ios" && typeof native?.shareFiles === "function" && !isDemoMode();
}

/**
 * One picture, captured as a JPEG of exactly `width` × `height` points at
 * the phone's scale (1080 × 1920 pixels: src/utils/yearShareLayout.ts),
 * then moved into the year's folder as `name` and checked: there, and not
 * empty. Returns its file URL.
 */
export async function captureFrame(
  view: React.Component | React.RefObject<unknown> | number,
  size: { width: number; height: number },
  name: string,
): Promise<string> {
  const taken = await captureRef(view as never, { format: "jpg", quality: SHARE_QUALITY, result: "tmpfile", width: size.width, height: size.height });
  const folder = new Directory(Paths.cache, YEAR_FOLDER);
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  const file = new File(folder, name);
  if (file.exists) file.delete();
  new File(taken.startsWith("file://") ? taken : `file://${taken}`).move(file);
  if (!file.exists || file.size <= 0) throw new Error("The picture came out empty");
  return file.uri;
}

/** Hand the pictures to the phone's share sheet. Resolves once the sheet has gone, however it was closed. */
export async function shareFiles(uris: string[]): Promise<{ completed: boolean }> {
  if (!native?.shareFiles) throw new Error("Sharing pictures is not available in this build");
  return native.shareFiles(uris);
}

/** Delete the year's pictures from the phone, whatever is there; never throws. */
export function clearYearFiles(): void {
  try {
    const folder = new Directory(Paths.cache, YEAR_FOLDER);
    if (folder.exists) folder.delete();
  } catch {
    // Nothing to do: the folder is in the caches, which iOS empties itself when it needs the room.
  }
}
