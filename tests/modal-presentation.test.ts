import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * "There's a gap at the bottom of the page" (1.4, TestFlight 68): after the
 * movie closed, the Profile tab came back with its top under the header and
 * its grid cut off by a straight edge, paper showing above the tab bar.
 *
 * The movie, Year in Film and the photo inspector open from inside a page of
 * the tab pager (a UIPageViewController whose inner frames React Native does
 * not own). A full-screen modal makes UIKit take the presenter's views out of
 * the window and put them back on dismiss; nothing in JavaScript changes, so
 * the pager is never laid out again and keeps the displaced frame. Over full
 * screen leaves the views under it where they are. Every one of these screens
 * is opaque, so it looks the same.
 *
 * Read from the raw file: the comment-stripping helper reads from
 * PhotoInspector's "interface Props {" + doc comment to a later JSX comment
 * and drops its <Modal>, so a guard built on it would pass by not looking.
 */

const root = path.resolve(import.meta.dirname, "..");

const walk = (dir: string): string[] =>
  readdirSync(path.join(root, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (statSync(path.join(root, rel)).isDirectory()) return walk(rel);
    return name.endsWith(".tsx") ? [rel] : [];
  });

/** Each `<Modal ...>` opening tag, read by brace depth so an arrow inside a prop does not end it. */
const modalTags = (src: string): string[] => {
  const out: string[] = [];
  let i = 0;
  while ((i = src.indexOf("<Modal", i)) >= 0) {
    if (/\w/.test(src[i + 6] ?? "")) {
      i += 6;
      continue;
    }
    let depth = 0;
    let j = i;
    for (; j < src.length; j++) {
      const c = src[j];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    out.push(src.slice(i, j + 1));
    i = j;
  }
  return out;
};

/** What iOS presents it as: the style it names, else over full screen when transparent, else React Native's default, full screen. */
const presentedAs = (tag: string): string => {
  if (/\bpresentationStyle=\{/.test(tag)) return "unknown (an expression)";
  const named = tag.match(/\bpresentationStyle="(\w+)"/)?.[1];
  if (named) return named;
  return /\btransparent\b/.test(tag) ? "overFullScreen" : "fullScreen";
};

const modals = [...walk("app"), ...walk("src")].flatMap((file) =>
  modalTags(readFileSync(path.join(root, file), "utf8")).map((tag) => ({ file, tag, style: presentedAs(tag) })),
);

describe("modals and the tab pager", () => {
  it("finds every modal in the app, so the guard cannot pass by finding none", () => {
    expect(modals.length).toBeGreaterThanOrEqual(8);
    const files = new Set(modals.map((m) => m.file));
    for (const file of [
      "src/components/movie/MoviePlayer.tsx",
      "src/components/movie/YearInFilm.tsx",
      "src/components/PhotoInspector.tsx",
      "src/components/darkroom/Contents.tsx",
      "src/components/EraMoveSheet.tsx",
      "src/components/TagPicker.tsx",
      "src/components/PlacePicker.tsx",
      "src/components/admin/RemovalCard.tsx",
    ]) {
      expect(files, file).toContain(file);
    }
  });

  it("presents none full screen, which takes the page behind out of the window and puts it back displaced", () => {
    const fullScreen = modals.filter((m) => m.style !== "pageSheet" && m.style !== "formSheet" && m.style !== "overFullScreen");
    expect(fullScreen.map((m) => `${m.file}: ${m.style}`)).toEqual([]);
  });

  it("plays the movie, Year in Film and the photo inspector over full screen, faded in, closed as before", () => {
    const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
    expect(read("src/components/movie/MoviePlayer.tsx")).toMatch(
      /<Modal visible animationType="fade" presentationStyle="overFullScreen" onRequestClose=\{onClose\}>/,
    );
    expect(read("src/components/movie/YearInFilm.tsx")).toMatch(
      /<Modal visible=\{open\} animationType="fade" presentationStyle="overFullScreen" onRequestClose=\{onClose\} onDismiss=\{onDismiss\}>/,
    );
    expect(read("src/components/PhotoInspector.tsx")).toMatch(
      /<Modal visible animationType="fade" presentationStyle="overFullScreen" onRequestClose=\{close\}>/,
    );
  });

  it("keeps each of the three opaque, so nothing under it shows through", () => {
    const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
    expect(read("src/components/movie/MoviePlayer.tsx")).toMatch(/dark: \{ flex: 1, backgroundColor: colors\.camera \}/);
    expect(read("src/components/movie/MoviePlayer.tsx")).toMatch(/if \(!item \|\| !words\) return <View style=\{styles\.dark\} \/>;/);
    expect(read("src/components/movie/YearInFilm.tsx")).toMatch(/dark: \{ flex: 1, backgroundColor: colors\.camera \}/);
    expect(read("src/components/PhotoInspector.tsx")).toMatch(/root: \{ flex: 1, backgroundColor: colors\.paper \}/);
    expect(read("src/components/PhotoInspector.tsx")).toMatch(/<Modal [^\n]*>\s*<View style=\{styles\.root\}>/);
  });
});
