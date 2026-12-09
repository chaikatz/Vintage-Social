import { validateUsername } from "./validation";

/**
 * "Who do you know inside?" (the application, from 1.3), read for the
 * admins' Applications card: the usernames the applicant wrote, so the
 * card can say which of them are members ("Known to @a and @b").
 *
 * Read in the admin's app and kept nowhere. A person decides; being known
 * never moves an application up the list (the list keeps its order).
 * Only usernames are matched: a full name, as an applicant writes one,
 * is shown in their own words and never matched to anyone.
 */

/** The most names read from one application. */
export const MOST_NAMES = 5;

/** Between names: spaces, commas, semicolons, slashes, "&" and "+". The word "and" is dropped as well. */
const BETWEEN = /[\s,;/&+]+/;
/** Before a name: an opening bracket or quote, then its "@". */
const BEFORE = /^[("'‘“]+/;
/** After a name: what ends a sentence or a bracket or a quote. */
const AFTER = /[.,;:!?)"'’”]+$/;
/**
 * A word of a full name as people write one: letters only, with a capital
 * ("Elena", "Marchetti"). A word with letters a username cannot hold
 * (accents, apostrophes) fails the username check below in any case.
 */
const NAME_WORD = /^(?=.*[A-Z])[A-Za-z]+$/;

/** What a username has and an ordinary word never does: a dot, an underscore or a digit. */
const USERNAME_MARK = /[._0-9]/;

/**
 * The usernames in what an applicant wrote: unique, at most five, those
 * written with "@" first, then those with a dot, an underscore or a digit,
 * then the rest, each in the order written. A leading "@" is dropped and
 * the rest lowercased; a word written without "@" that reads as part of a
 * full name (a capital, and nothing but letters) is left out; and only
 * what could be a username is kept. Every word is read before the five
 * are chosen, so a username at the end of a sentence ("I know Elena from
 * the darkroom class, and @june.nakamura") is never crowded out by the
 * ordinary words before it.
 */
export function namesIn(text: string | null | undefined): string[] {
  const withAt: string[] = [];
  const marked: string[] = [];
  const plain: string[] = [];
  for (const raw of (text ?? "").split(BETWEEN)) {
    let word = raw.replace(BEFORE, "").replace(AFTER, "");
    const at = word.startsWith("@");
    if (at) word = word.slice(1).replace(AFTER, "");
    if (!word || word.toLowerCase() === "and") continue;
    if (!at && NAME_WORD.test(word)) continue;
    const username = word.toLowerCase();
    if (validateUsername(username) !== null) continue;
    const list = at ? withAt : USERNAME_MARK.test(username) ? marked : plain;
    if (!list.includes(username)) list.push(username);
  }
  return [...new Set([...withAt, ...marked, ...plain])].slice(0, MOST_NAMES);
}

/** "Known to @a", "Known to @a and @b", "Known to @a, @b and @c"; null for none. */
export function knownToLine(names: string[]): string | null {
  if (names.length === 0) return null;
  const at = names.map((n) => `@${n}`);
  if (at.length === 1) return `Known to ${at[0]}`;
  return `Known to ${at.slice(0, -1).join(", ")} and ${at[at.length - 1]}`;
}
