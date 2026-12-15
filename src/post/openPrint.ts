import * as Haptics from "expo-haptics";
import { DEMO_PREFIX } from "@/demo/photos";
import { connection, developLocal, discardDeveloped } from "@/darkroom/develop";
import type { Print } from "@/darkroom/types";
import { showAlert } from "@/utils/alert";
import { clipTooLong } from "@/utils/composeDraft";
import { noteClipOpened } from "@/darkroom/postedClips";
import { clipParamsFor, clipSecondsNow, composeParamsFor, discardOpened } from "@/utils/library";
import { forgetPhotoPoint } from "@/utils/photoPoint";
import { pickFromLibrary, sayClipTooLong, type PickedParams } from "@/utils/pickForCompose";
import { isClip } from "./roll";

/**
 * A photograph from the Post tab's roll, opened in the editor.
 *
 * On the phone it goes the way the library picker's do
 * (`composeParamsFor`): Photos renders its current version at the
 * editor's 2048 pixels, upright, bringing it down from iCloud when it
 * must, and not the full original or a Live Photo's video (only if
 * Photos cannot make that rendition does `composeParamsFor` fall back to
 * the photograph's own file, its last resort). The
 * library's identifier goes with it, so a post from the roll is
 * remembered as one from the Memory Room is: it comes off the shelf, and
 * the room's place moves on past it (`markDeveloped`, once the server has
 * the post). The browser demo's photographs are the app's own pictures,
 * opened as the room opens them. Either way the editor slides in as it
 * does from the pickers: nothing here says it came from the room.
 *
 * A clip of the roll goes the way a clip picked in LIBRARY goes
 * (`clipParamsFor`): the editor is handed the same parameters, a file of
 * the app's own with the clip's size, length and date, and opens it as a
 * video, with every rule a picked clip meets there and in the outbox. One
 * over the minute is refused before its file is asked for, in the
 * picker's own words (`sayClipTooLong`); but first Photos is asked how long
 * it is now (`clipSecondsNow`), since the length the roll read can be from
 * before the member trimmed it in Photos. One Photos says is short enough
 * is refused all the same when its file, once it is the app's, plays past
 * the minute (`"long"`: a slow-motion clip is written out at the length it
 * plays, slowed). On the iPhone the refusal offers
 * TRIM, which opens the iPhone's trimmer to choose it again and cut it to
 * the minute (`pickFromLibrary("trim")`), and the trimmed clip goes to the
 * editor instead. Its library identifier does not go with it, so nothing
 * reads where it was made, and the Memory Room, which holds photographs
 * only, is told nothing of it; only the roll, in memory, notes which clip
 * the copy came from, to move on past it once it is posted
 * (`noteClipOpened`).
 *
 * `signal` is the tab's: leaving it, or the app going to the background,
 * stops the work, and the answer is null. Once TRIM is chosen that is no
 * longer so: the trimmer is a picker presented over the app, as LIBRARY's
 * is, and a picker is never stopped. The tab is told so before it opens
 * (`asPicker`), so a trip to Photos while "Too long" was up, or while the
 * trimmer is open, neither keeps the trimmer shut nor throws its clip
 * away. A photograph that could not be
 * opened is said so here, after the fact, in the words the library
 * picker uses, and the answer is null too. A clip Photos refused outright
 * (a slow-motion clip it could not write out, say) is not said to be in
 * iCloud: waiting will not mend it, and LIBRARY's picker may.
 */
export async function openPrint(print: Print, signal?: AbortSignal, asPicker?: () => void): Promise<PickedParams | null> {
  if (isClip(print)) return openClip(print, signal, asPicker);
  if (typeof print.uri === "number" || print.uri.startsWith(DEMO_PREFIX)) {
    const result = await developLocal(print, { signal });
    if (result.status === "ok") {
      const { from: _room, ...params } = result.params;
      return params;
    }
    if (result.status !== "cancelled" && !signal?.aborted) await sayNotOpened();
    return null;
  }
  const params = await composeParamsFor(
    { id: print.id, uri: String(print.uri), width: print.width, height: print.height, creationTime: print.takenAt },
    { signal },
  );
  if (params) return { ...params, assetId: print.id };
  if (!signal?.aborted) await sayNotOpened();
  return null;
}

/** A clip of the roll, opened as a clip; one over the minute is refused, as LIBRARY refuses it. */
async function openClip(print: Print, signal?: AbortSignal, asPicker?: () => void): Promise<PickedParams | null> {
  let seconds = print.duration ?? 0;
  if (clipTooLong(seconds * 1000)) {
    const now = await clipSecondsNow({ id: print.id, creationTime: print.takenAt });
    if (signal?.aborted) return null;
    if (now != null) seconds = now;
  }
  if (clipTooLong(seconds * 1000)) return refuseLong(asPicker);
  const opened = await clipParamsFor(
    { id: print.id, uri: String(print.uri), width: print.width, height: print.height, creationTime: print.takenAt, duration: seconds },
    { signal },
  );
  if (opened.status === "ok") {
    noteClipOpened(opened.params.uri, print.id);
    return opened.params;
  }
  if (opened.status === "long") return refuseLong(asPicker);
  if (opened.status === "cloud") await sayNotOpened();
  else if (opened.status === "unreadable") {
    showAlert("Couldn’t open that one", "It couldn’t be read here. Try again in a moment, or choose it in Library.");
  }
  return null;
}

/**
 * "Too long", and on the iPhone TRIM. Once TRIM is chosen the trimmer is a
 * picker, and the tab is told so (`asPicker`) before it opens: the roll's
 * stop no longer reaches it, whenever that stop came.
 */
async function refuseLong(asPicker?: () => void): Promise<PickedParams | null> {
  if (!(await sayClipTooLong())) return null;
  asPicker?.();
  return pickFromLibrary("trim");
}

async function sayNotOpened(): Promise<void> {
  const offline = (await connection()) === "offline";
  showAlert(
    "Couldn’t open that one",
    offline ? "It may be in iCloud, and this iPhone is offline." : "It may still be in iCloud. Try again in a moment.",
  );
}

/**
 * A copy made to open a photograph that will not be opened after all: only
 * copies made here are ever deleted. Where a picked photograph said it was
 * taken, held for the Where sheet, is let go of with it.
 */
export function discardPrintCopy(uri: string | null | undefined): void {
  forgetPhotoPoint(uri);
  discardOpened(uri);
  discardDeveloped(uri);
}

/** POST, once per attempt, as the room's DEVELOP is: one firm tap. */
export function postHaptic(): void {
  try {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid).catch(() => undefined);
  } catch {
    // No haptics here.
  }
}
