import { readDiskCache, writeDiskCache } from "@/utils/diskCache";

/**
 * Whether this phone has shown the note that Where can now suggest places.
 *
 * The Privacy Policy promises that a change that matters is said in the
 * app, and suggesting the places near a photograph, or near the phone, is
 * one. So the first time the Where sheet opens on an iPhone that can
 * suggest them, it says so once, with the way to the policy. All that is
 * kept is that it was shown: one flag in a small file on this phone (a
 * localStorage key in the browser), never sent anywhere.
 */

const FILE = "where-suggestions-notice.json";
const KEY = "vintage.where-suggestions-notice";

let seen: boolean | null = null;

export function whereNoticeSeen(): boolean {
  if (seen == null) seen = readDiskCache(FILE, KEY, (raw) => (raw === true ? true : null)) === true;
  return seen;
}

export function markWhereNoticeSeen(): void {
  seen = true;
  writeDiskCache(FILE, KEY, true);
}
