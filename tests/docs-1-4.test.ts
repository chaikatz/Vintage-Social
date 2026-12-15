import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Release 1.4's words: Movie in the README, the phone checks and the App
 * Privacy label in the launch guide, and app.json at 1.4.0. Text only:
 * Movie itself is held by movie-reel, year-in-film, movie-screens,
 * movie-drawn and documentary.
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
    expect(movie).toContain("in a chapter of their own under the year alone (an Interlude, one per year, in the code)");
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

  it("says exactly what the player draws, the cover's white word in the plain type, build 68's strips and editorial player, and the words win at the largest text sizes", () => {
    // What is drawn, not "nothing": no fuzz; on a photograph its own stamp; over the stage Paused; above it the bars and the ×.
    expect(movie).toContain("No grain, haze, noise or shade is laid over anything.");
    expect(movie).toContain("On a photograph there is only the post's own amber date stamp, where the post has one");
    expect(movie).toContain('over the stage, only the word "Paused" on a small solid tag while the film waits');
    expect(movie).toContain("above the stage, the story bars (one a chapter, chapters sharing one past 24) and the close control (×)");
    expect(movie).not.toContain("nothing laid over the photographs");
    // The cover: the white word on the photograph, at its foot on the left, and no bar behind it.
    expect(movie).toContain(
      'with one word written on it in white at its foot on the left, "Documentary", in the app\'s plain type, the face of the profile\'s name and buttons',
    );
    expect(movie).toContain("no shade, grey bar or gradient over the photograph, only a soft shadow under the word's letters; no line of years or counts under it");
    expect(movie).toContain("not the grid's own small mark for a film beside it");
    expect(movie).toContain('The toggle still calls the view Movie: "Documentary" is eleven letters to Movie\'s five');
    // The chapters and the player as build 68 drew them.
    expect(movie).toContain("the chapters by the year as build 68 drew them: strips of film");
    expect(movie).toContain("its frames between two rows of sprocket holes, this week's frames edged in amber");
    expect(movie).toContain('its place and date above in the typewriter\'s tracked capitals ("LISBON · JUNE 2019"), its caption below in the serif\'s italic');
    expect(movie).toContain('"Documentary, 2019 – 2026" in the serif\'s italic');
    // The line under the poster about the re-cut is gone; the last card says it.
    expect(movie).toContain('is said on its last card ("Re-cut every time you post.")');
    // The 1.3.1 name, spelled so that a search of the tree for it finds none; and the 1.4 design's line is gone.
    expect(movie).not.toMatch(/R[e]wind|Re-cut with every post|one thin line|small soft type|plain type, every word/i);
    expect(movie).not.toMatch(/life in photographs|film grain|grain's flicker/);
    expect(movie).toContain("a scene's photograph gets smaller so its words stay on the stage");
    expect(movie).toContain("Year in Film's words scroll (its tap zones lie under them)");
  });

  it("says why the page came back short after the film in build 68, and what holds it now", () => {
    expect(movie).toContain(
      'The player, Year in Film and the photo inspector come up over the page (`presentationStyle="overFullScreen"`, a fade), not full screen.',
    );
    expect(movie).toContain("the tab pager (a `UIPageViewController` whose frames React Native does not own) kept the displaced frame");
    expect(movie).toContain("(`tests/modal-presentation.test.ts` fails on any modal presented full screen)");
    expect(movie).toContain("leave the status bar showing, its words light over the dark");
    expect(movie).toContain("on the Profile tab Movie's list leaves only its own margin at its foot (`pageFoot`");
    expect(movie).not.toContain("STORY_MODAL");
  });

  it("names the tests", () => {
    for (const t of ["tests/movie-reel.test.ts", "tests/year-in-film.test.ts", "tests/movie-screens.test.ts", "tests/movie-drawn.test.ts", "tests/documentary.test.ts"]) {
      expect(movie).toContain(t);
    }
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

  it("checks Movie on the phone, 46 to 56, Share your year, 57 to 63, and a comment's notice, 64, in the app's words", () => {
    expect(phone).toMatch(/^\*\*Release 1\.4 \(1\.4 only\)\*\* 46\. /);
    for (let n = 46; n <= 64; n++) expect(phone, String(n)).toContain(` ${n}. `);
    expect(phone).not.toContain(" 65. ");
    for (const words of [
      "Posted · Timeline · Eras · Map · Places · Movie, and Taken is gone",
      'one word written on it in white at its foot on the left, "Documentary", in plain type (no italic, no capitals)',
      "it still has the one play mark, not a second small one",
      "no grey bar or shade behind the word, which still reads on a light photograph",
      'under it the months and the count in typewriter capitals ("JUN 2019 · 3 SCENES"), a thin rule over each, the photographs between two rows of sprocket holes, the ones posted this week edged in amber',
      '"VINTAGE presents", your name and "Documentary, " and the years in italic, "Chapter 1"',
      'its place and date above in spaced typewriter capitals ("LISBON · JUNE 2019") and its caption below in italic',
      "the story bars across the top, one a chapter, filling as it plays",
      "the profile is as it was, the tab bar at the foot of the screen, with no band of empty page above or below it",
      'Search: on Explore there is no arrow at the top left, only "Search"',
      '"Paused"',
      '"To be continued." and Watch again. No sound at any point.',
      "tap Watch again: the countdown runs at once, with no tap to start it.",
      '"Close the movie"',
      '"Your 2026 in film"',
      '"Scene 3 of 12. Photograph, …"',
    ]) {
      expect(phone, words).toContain(words);
    }
  });

  it("checks the poster and the screen are clean", () => {
    expect(phone).toContain("your newest photograph with one word written on it in white");
    expect(phone).not.toContain("nothing over it but a small play mark");
    expect(phone).toContain("on a clean dark screen: no grain or haze over anything; the time and the battery still show at the top.");
    expect(phone).not.toContain("life in photographs");
  });

  it("asks only what a working build does", () => {
    // An era is a place and a year (or a season and a year), by the date taken: a post shares both to join one.
    expect(phone).toContain("Post a photograph taken in the same place and the same year as one of your eras");
    expect(phone).toContain("is under that year's own heading instead");
    expect(phone).toContain('"Chapter 1" (or "Interlude" and the year alone, when your oldest photographs are in no era)');
    // What is gone since build 68 is asked to be gone, not looked for; what came back is looked for.
    expect(phone).toContain('No name but "Documentary" anywhere, no line of years and counts under the cover, no "Re-cut with every post".');
    expect(phone).toContain('photographs in no era under their year\'s own heading, marked "INTERLUDE"');
    expect(phone).not.toMatch(/Re-cut with every post ·|No sprocket holes|one thin line/);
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
    expect(label).toContain(
      "Release 1.4 changes nothing on this label either: Movie and Year in Film are worked out on the phone from the photographs and eras already read, and keep nothing. Sharing your year makes the pictures on the phone for the share sheet and notes nothing.",
    );
  });

  it("claims no phone test of Movie or of Share your year", () => {
    expect(guide).not.toMatch(/Movie[^.\n]*(tested|checked) on (an|a physical|the) iPhone/i);
    expect(read("README.md")).not.toMatch(/Movie[^.\n]*(tested|checked) on (an|a physical|the) iPhone/i);
    for (const doc of [guide, read("README.md")]) {
      expect(doc).not.toMatch(/(Share your year|shareFiles|year's pictures)[^.\n]*(tested|checked|confirmed) on (an|a physical|the) (iPhone|phone)/i);
    }
  });

  it("checks Share your year on the phone where only a phone can say: the size, the sheet, Instagram, VoiceOver, the time", () => {
    for (const words of [
      'a bordered "SHARE YOUR YEAR"',
      "With Places off, no place on any picture or print label",
      "Save 7 Images: iOS asks once to add to Photos",
      "each 1080 × 1920 (Info), with no place in their details. Do it on a 3× and a 2× phone.",
      "write down what Instagram offers each time (Story, Feed, or only the first picture); the line under the buttons is settled from it.",
      "Cancel inside Instagram: you come back, and Share works again at once.",
      '"Share your year, button"',
      "Time Share all for the most pictures your year makes",
      // The pager's two ends, and the screen held still while it prints.
      'pull the pictures far to the right, past the first, and let go: it springs back to "1 of 7", the pictures still there (never a spinner)',
      "While it prints, Paper, Places, Date stamps, Leave out and Change are dimmed and do nothing, and a swipe down does not close the screen",
    ]) {
      expect(phone, words).toContain(words);
    }
  });

  it("drafts 1.4's What's New, in the owner's words and none of the words 1.4 never uses", () => {
    const news = flat(between(guide, "**What's New in 1.4.0 (draft, for 1.4's submission):**", "\nNever in 1.4's words"));
    expect(news).toContain(
      "Movie: your photographs as a film, chapter by chapter. In December and January, Year in Film: a few cards about your year, which you can share outside VINTAGE as pictures of your own photographs, each as a print. Places stay off unless you add them.",
    );
    expect(news).not.toMatch(/Wrapped|by invitation only|exclusive|!/i);
  });

  it("says LEGAL_UPDATED is 1.3's date standing in for 1.4's, and what to do on the day", () => {
    const legal = flat(between(guide, "**Release 1.4: the text for Share your year.**", "\n### Step 4"));
    expect(legal).toContain("`LEGAL_UPDATED` still holds 1.3's date, December 15, 2026, as a placeholder.");
    expect(legal).toContain("The card's 1.3 news keeps 1.3's own date, December 15, 2026 (`UPDATED_1_3` in `src/components/PolicyNews.tsx`)");
    expect(legal).toContain("If 1.3's date moves, merge release-1.3 into the 1.4 branch and move `UPDATED_1_3` with it");
    expect(legal).toContain("set `LEGAL_UPDATED` to the day 1.4's text goes live, change the two dates this file holds to it");
    expect(legal).toContain("run `npm run build:legal`");
    expect(read("src/legal/documents.ts")).toMatch(/RELEASE 1\.4: still 1\.3's date, standing in for 1\.4's\./);
  });
});

describe("the safety doc for 1.4", () => {
  const copies = flat(between(read("SAFETY_OPERATIONS.md"), "**Copies outside VINTAGE.**", "**Suspect requests.**"));

  it("says VINTAGE keeps no copy of what was sent, but a Share outside link is VINTAGE's own page, gone with the photograph", () => {
    expect(copies).toContain("VINTAGE keeps no copy of a print or picture that was sent");
    expect(copies).toContain("A Share outside link is different: its page (`https://vintagesocial.app/s/…`) is VINTAGE's own");
    expect(copies).toContain("Share your year makes no link.");
    expect(copies).toContain("That also takes down every Share outside link page for them, at once");
    expect(copies).toContain("the service's own reporting can take it down there");
    // The page's own words for a removed photograph.
    expect(copies).toContain('"This photograph is no longer shared."');
    expect(read("src/share/publicPage.ts")).toContain("This photograph is no longer shared.");
    // Never that VINTAGE keeps nothing of a share: the policy says it notes them, and keeps the links.
    expect(copies).not.toMatch(/nothing of either is kept/);
  });
});

describe("app.json", () => {
  it("is 1.4.0, with no associated domains and no non-exempt encryption", () => {
    const expo = JSON.parse(read("app.json")).expo;
    expect(expo.version).toBe("1.4.0");
    expect(expo.ios.associatedDomains).toBeUndefined();
    expect(expo.ios.infoPlist.ITSAppUsesNonExemptEncryption).toBe(false);
  });
});
