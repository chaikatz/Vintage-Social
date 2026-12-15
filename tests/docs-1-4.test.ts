import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Release 1.4's words so far: Movie in the README, the phone checks and
 * the App Privacy label in the launch guide, and app.json still at 1.3.0
 * (the 1.4 bump happens at release). Text only: Movie itself is held by
 * movie-reel, year-in-film and movie-screens.
 */

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const flat = (s: string) => s.replace(/^> ?/gm, "").replace(/\s+/g, " ");
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  expect(from, `"${start}"`).toBeGreaterThanOrEqual(0);
  const to = text.indexOf(end, from + start.length);
  return text.slice(from, to < 0 ? undefined : to);
};

describe("the README for 1.4", () => {
  const movie = flat(between(read("README.md"), "## Movie (1.4)", "\n## "));

  it("says Taken left the toggle, and where its order lives on", () => {
    expect(movie).toContain("Posted · Timeline · Eras · Map · Places · Movie");
    expect(movie).toContain("Taken left the toggle in 1.4");
    expect(movie).toContain("`sort=taken`");
  });

  it("says how the film is cut, and that it keeps nothing and asks for nothing", () => {
    expect(movie).toContain("`composeReel`");
    expect(movie).toContain("`editEras`");
    expect(movie).toContain("Interlude, one per year");
    expect(movie).toContain("Nothing is stored and there is no query of its own");
    expect(movie).toContain("Silent, on purpose.");
    expect(movie).toContain("A film plays muted");
  });

  it("names Year in Film's five cards and the two that are not built", () => {
    for (const card of ["how many you posted", "the chapters you added to", "your places", "the oldest photograph you posted that year", "the day you posted most from"]) {
      expect(movie, card).toContain(card);
    }
    // What the rows cannot say is never claimed: the day photographed most would need the photographs never posted.
    expect(movie).toContain("so it is not called the day you photographed most");
    expect(movie).toContain("Photographs and films are counted apart on every card.");
    expect(movie).toContain('"Who you photographed most" is not there');
    expect(movie).toContain('"the day you went back to most"');
  });

  it("says the screen is clean and the poster says Rewind, and the words win at the largest text sizes", () => {
    expect(movie).toContain("a clean screen with nothing laid over the photographs (no grain, no haze)");
    expect(movie).toContain('one word, "Rewind", with the years and the counts in small type; no shade over the photograph');
    expect(movie).not.toMatch(/life in photographs|film grain|grain's flicker/);
    expect(movie).toContain("a scene's photograph gets smaller so its words stay on the stage");
    expect(movie).toContain("Year in Film's words scroll (its tap zones lie under them)");
  });

  it("names the tests", () => {
    for (const t of ["tests/movie-reel.test.ts", "tests/year-in-film.test.ts", "tests/movie-screens.test.ts"]) expect(movie).toContain(t);
  });

  it("sits before the credentials section, and leaves the old notes as they were", () => {
    const readme = read("README.md");
    expect(readme.indexOf("## Movie (1.4)")).toBeLessThan(readme.indexOf("## Requires credentials / external configuration"));
    expect(readme).toContain("- **Places** is the fifth way a profile reads (Posted · Taken · Timeline · Map · Places).");
  });
});

describe("the launch guide for 1.4", () => {
  const guide = read("APP_STORE_LAUNCH.md");
  const phone = flat(between(guide, "**Release 1.4 (1.4 only)**", "\n---\n"));

  it("checks Movie on the phone, 46 to 56, in the app's words", () => {
    expect(phone).toMatch(/^\*\*Release 1\.4 \(1\.4 only\)\*\* 46\. /);
    for (let n = 46; n <= 56; n++) expect(phone, String(n)).toContain(` ${n}. `);
    expect(phone).not.toContain(" 57. ");
    for (const words of [
      "Posted · Timeline · Eras · Map · Places · Movie, and Taken is gone",
      '"Rewind", the years and the counts',
      '"Re-cut with every post · newest …"',
      '"Interlude"',
      '"VINTAGE presents", "Chapter 1"',
      '"Paused"',
      '"To be continued." and Watch again. No sound at any point.',
      "tap Watch again: the countdown runs at once, with no tap to start it.",
      '"Close the movie"',
      '"Your 2026, in film"',
      '"Scene 3 of 12. Photograph, …"',
    ]) {
      expect(phone, words).toContain(words);
    }
  });

  it("checks the poster and the screen are clean", () => {
    expect(phone).toContain("your newest photograph with nothing over it but the play mark");
    expect(phone).toContain("on a clean dark screen: no grain or haze over anything.");
    expect(phone).not.toContain("life in photographs");
  });

  it("asks only what a working build does", () => {
    // An era is a place and a year (or a season and a year), by the date taken: a post shares both to join one.
    expect(phone).toContain("Post a photograph taken in the same place and the same year as one of your eras");
    expect(phone).toContain('plays in that year\'s "Interlude" instead');
    expect(phone).toContain('"Chapter 1" (or "Interlude", when your oldest photographs are in no era)');
    // Year in Film is about the year the banner names, and needs three posts in it.
    expect(phone).toContain("with three or more posts in that year");
    expect(phone).toContain("Check the counts against your own posts in the year the banner names");
    expect(phone).not.toContain("your own posts this year");
    // The movie's cards fit; Year in Film's words scroll.
    expect(phone).not.toContain("still read whole (they scroll)");
    expect(phone).toContain("drag them to scroll; a tap on them still goes on (right) or back (left).");
  });

  it("comes after 1.3's checks, in section 6", () => {
    const six = between(guide, "## 6. On your iPhone", "## 7.");
    expect(six.indexOf("**Release 1.3 (1.3 only")).toBeLessThan(six.indexOf("**Release 1.4 (1.4 only)**"));
    expect(flat(six)).toContain("Places all open (from 1.4: Posted, Timeline, Eras, Map, Places, Movie; check 46).");
  });

  it("says the App Privacy label does not change for 1.4", () => {
    const label = flat(between(guide, "## 3. App Privacy label", "## 4."));
    expect(label).toContain("Release 1.3 changes nothing on this label.");
    expect(label).toContain("Release 1.4 changes nothing on this label either: Movie and Year in Film are worked out on the phone from the photographs and eras already read, and keep nothing.");
  });

  it("claims no phone test of Movie", () => {
    expect(guide).not.toMatch(/Movie[^.\n]*(tested|checked) on (an|a physical|the) iPhone/i);
    expect(read("README.md")).not.toMatch(/Movie[^.\n]*(tested|checked) on (an|a physical|the) iPhone/i);
  });
});

describe("app.json", () => {
  it("is still 1.3, at 1.3.1: the 1.4 bump happens at release", () => {
    expect(JSON.parse(read("app.json")).expo.version).toBe("1.3.1");
  });
});
