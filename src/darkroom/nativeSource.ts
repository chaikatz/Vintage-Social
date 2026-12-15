import * as MediaLibrary from "expo-media-library";
import { EARLIEST_PLAUSIBLE, INSTANT_MAX, MAX_PAGE } from "./eligibility";
import type { LibrarySource, Page, PageRequest, Print, TimeRange } from "./types";

/**
 * The phone's own library, through expo-media-library.
 *
 * Each call is one Photos fetch with a date predicate, which Photos
 * answers from its own index without loading a single image; a count
 * (`first: 0`) reads no assets at all. Pages are ordered by capture time
 * and short, at most `MAX_PAGE` (150), but a page of a one-millisecond
 * range, which may hold up to `INSTANT_MAX` (6,000) frames that share
 * that instant; and there is no cursor: a cursor is found by a linear
 * scan of the whole fetch, and it fails when its photograph has been
 * deleted, where a time range does neither. The fetch already leaves out
 * hidden photographs and the extra frames of a burst, and keeps to the
 * member's own library. Images themselves are never loaded here — the
 * image view asks Photos for each one, at the size it is drawn, only when
 * it is on screen.
 *
 * What the fetch leaves out is left out by choice, not for want of a way:
 * the app's own Photos modules (modules/vintage-library,
 * modules/vintage-places) could fetch with other options. It keeps to
 * what Photos' own Library shows. A hidden photograph is one the member
 * hid, and Photos keeps it out of its Library and its Memories; a burst is
 * shown there as the one frame chosen for it, the rest a tap away inside
 * it; photographs synced from a computer and Shared Albums live in albums
 * of their own, not in the Library.
 */

function toPrint(a: MediaLibrary.Asset): Print {
  const print: Print = {
    id: a.id,
    uri: a.uri,
    width: a.width,
    height: a.height,
    takenAt: a.creationTime,
    subtypes: a.mediaSubtypes ?? [],
    filename: a.filename,
  };
  // Only the roll asks for clips; a photograph carries neither field.
  if (a.mediaType === "video") {
    print.mediaType = "video";
    print.duration = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : 0;
  }
  return print;
}

/**
 * Photos' predicates are strict at both ends; the range's start is
 * inclusive. Negative times — photographs dated before 1970 — pass
 * through as they are.
 */
function bounds(range: TimeRange) {
  return { createdAfter: range.from - 1, createdBefore: range.to };
}

/**
 * The three questions, asked of Photos for `media`: photographs alone for
 * the Memory Room, or photographs and clips together for the Post tab's
 * roll. Each kind is asked by its own word, so a source made for one never
 * reads the other.
 */
function librarySource(media: MediaLibrary.MediaTypeValue[]): LibrarySource {
  const mediaType = media.length === 1 ? media[0] : media;
  return {
    async count(range, subtype) {
      const page = await MediaLibrary.getAssetsAsync({
        mediaType,
        ...bounds(range),
        first: 0,
        ...(subtype ? { mediaSubtypes: [subtype] } : {}),
      });
      return page.totalCount;
    },

    async page({ range, first, order }: PageRequest): Promise<Page> {
      // One instant's frames are read in one page of up to `INSTANT_MAX`, not `MAX_PAGE`: they cannot be read on from by time.
      const most = range.to - range.from <= 1 ? INSTANT_MAX : MAX_PAGE;
      const page = await MediaLibrary.getAssetsAsync({
        mediaType,
        ...bounds(range),
        first: Math.max(0, Math.min(most, Math.floor(first))),
        sortBy: [["creationTime", order === "asc"]],
      });
      return { prints: page.assets.map(toPrint), hasNextPage: page.hasNextPage };
    },

    /**
     * Asked from 1900, as `oldestPhotoTime` in src/utils/library.ts asks
     * it. A photograph with no date at all sorts first going up, and its
     * missing date read as an empty library: On this day then looked in no
     * year at all, and the room said there was nothing in it. One dated
     * before 1900 says nothing about where the library begins either.
     */
    async oldest() {
      const page = await MediaLibrary.getAssetsAsync({
        mediaType,
        createdAfter: EARLIEST_PLAUSIBLE - 1,
        first: 1,
        sortBy: [["creationTime", true]],
      });
      const taken = page.assets[0]?.creationTime;
      return typeof taken === "number" && Number.isFinite(taken) ? taken : null;
    },
  };
}

/** The Memory Room's library: photographs, and nothing else. */
export const nativeSource: LibrarySource = librarySource(["photo"]);

/**
 * The Post tab's roll: photographs and clips together, newest first, as
 * the iPhone's own camera roll shows them. One question a page, both kinds
 * in it, so a clip stands among the photographs taken around it. Each clip
 * comes with its length (`duration`), read from the same answer; nothing
 * more is read of it until the member opens it to post.
 */
export const nativeRollSource: LibrarySource = librarySource(["photo", "video"]);
