import { USERNAME_RE } from "./validation";

/**
 * The member a removal request seems to point at, from where it says the
 * photograph is (its "Where:"), to start the admin's search with. Only a
 * suggestion: the database matches nothing but a share link or a post's
 * own link (0046), and the admin reads the request and chooses.
 *
 * A name is an @name at the start of a word (`@elena.marchetti`, not the
 * `@example.com` of an address), or the name in a member's page link
 * (`vintagesocial.app/user/elena.marchetti`), whichever comes first that
 * could be a username (src/utils/validation.ts) once lowercased. A dot
 * that ends the sentence is not part of the name. Ordinary words never
 * match, so a request that names nobody suggests nobody: null.
 */

/** An @ that starts a word, or a member's page link, and the name after it. */
const POINTERS = /(?:^|[^A-Za-z0-9_.@])@([A-Za-z0-9_.]+)|\/user\/([A-Za-z0-9_.]+)/g;

export function firstUsername(locations: string | null | undefined): string | null {
  if (!locations) return null;
  for (const m of locations.matchAll(POINTERS)) {
    const name = (m[1] ?? m[2] ?? "").toLowerCase().replace(/\.+$/, "");
    if (USERNAME_RE.test(name)) return name;
  }
  return null;
}
