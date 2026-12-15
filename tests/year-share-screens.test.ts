import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { code, root } from "./helpers/screenSource";
import { YEAR_SHARE_DEFAULTS } from "@/utils/yearShare";

/**
 * Share your year on the screens, read from the source (nothing here can
 * render a screen, capture a picture or open a share sheet): the share
 * checks every photograph is the member's own before it does anything,
 * reads only the profile's own read of their posts, records and copies
 * nothing, deletes its pictures, draws a photograph only as its print,
 * and is opened from one place. The plan and the geometry are in
 * year-share.test.ts.
 */

const screen = code("app/year-share.tsx");
const frame = code("src/components/share/YearStoryFrame.tsx");
const plan = code("src/utils/yearShare.ts");
const bridge = code("src/utils/exportPost.ts");
const profile = code("app/(tabs)/profile.tsx");
const year = code("src/components/movie/YearInFilm.tsx");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(path.join(root, dir))) {
    const rel = path.join(dir, name);
    if (statSync(path.join(root, rel)).isDirectory()) out.push(...sourceFiles(rel));
    else if (/\.(ts|tsx)$/.test(name)) out.push(rel.split(path.sep).join("/"));
  }
  return out;
}

/** The body of `const share = async (…) => { … };` in the screen. */
function shareBody(): string {
  const start = screen.indexOf("const share = async");
  expect(start).toBeGreaterThan(0);
  return screen.slice(start, screen.indexOf("\n  };", start));
}

describe("the share", () => {
  it("opens by checking every photograph on the pictures is the member's own, before anything is read, made or shared", () => {
    const body = shareBody();
    expect(body).toMatch(
      /^const share = async \(only\?: YearFrameKind\) => \{\s*if \(!userId \|\| !frames\.every\(\(f\) => !f\.post \|\| sharesOutside\(f\.post, userId\)\)\) return;/,
    );
    const guard = body.indexOf("sharesOutside(f.post, userId)");
    for (const step of ["sharing.current", "posts.refetch()", "captureOne(", "shareFiles(", "clearYearFiles()", "await "]) {
      expect(body.indexOf(step), step).toBeGreaterThan(guard);
    }
    expect(screen).toMatch(/import \{ sharesOutside \} from "@\/utils\/shareOutside";/);
  });

  it("takes a tap once, as Share outside does", () => {
    const body = shareBody();
    expect(body).toMatch(/if \(sharing\.current\) return;\s*sharing\.current = true;/);
    expect(body).toMatch(/finally \{[\s\S]*sharing\.current = false;/);
    expect(body.indexOf("if (sharing.current) return;")).toBeLessThan(body.indexOf("posts.refetch()"));
  });

  it("reads the posts again first, and drops a picture whose photograph has gone or is no longer the member's", () => {
    const body = shareBody();
    expect(body).toMatch(/const fresh = await posts\.refetch\(\);\s*const still = stillOwnIds\(fresh, userId\);/);
    expect(body).toMatch(/\.filter\(\(f\) => !f\.post \|\| still\.has\(f\.post\.id\)\)/);
    expect(body.indexOf("posts.refetch()")).toBeLessThan(body.indexOf("captureOne("));
  });

  it("stops, and says it failed, when that read fails: never a share from the rows the read before left", () => {
    const body = shareBody();
    // stillOwnIds is null for a read that failed (tests/year-share.test.ts); the share throws into the failure alert.
    expect(body).toMatch(/const still = stillOwnIds\(fresh, userId\);\s*if \(!still\) throw new Error\("[^"]+"\);/);
    const stop = body.indexOf("if (!still) throw");
    for (const step of ["still.has(", "clearYearFiles()", "captureOne(", "shareFiles("]) expect(body.indexOf(step), step).toBeGreaterThan(stop);
    expect(body.slice(stop)).toMatch(/\} catch \{[\s\S]*?if \(mounted\.current\) showAlert\(YEAR_SHARE_LINES\.failedTitle, YEAR_SHARE_LINES\.failedBody\);/);
    // Nothing else in the share reads the rows a failed read keeps.
    expect(body).not.toMatch(/fresh\.data|posts\.data/);
  });

  it("makes each picture alone and hands them to the share sheet together, then deletes them whatever happened", () => {
    const body = shareBody();
    expect(body).toMatch(/for \(let n = 0; n < set\.length; n\+\+\) \{[\s\S]*?uris\.push\(await captureOne\(set\[n\], n, from\)\);/);
    expect(body).toMatch(/const sheet = shareFiles\(uris\)\.finally\(\(\) => \{\s*settled = true;\s*\}\);\s*await waitForSheet\(sheet\);/);
    expect(body.indexOf("captureOne(")).toBeLessThan(body.indexOf("shareFiles(uris)"));
    expect(body).toMatch(/finally \{[^}]*?if \(!keepFiles\) clearYearFiles\(\);/);
    // A sheet still up when the screen is given back keeps its pictures until it answers; a later share's are not its to delete.
    expect(body).toMatch(/if \(!settled\) \{[^]*?keepFiles = true;[^]*?if \(lastShare\.current === run\) clearYearFiles\(\);[^]*?sheet\.then\(clearMine, clearMine\);/);
    expect(body).toMatch(/let keepFiles = false;\s*try \{/);
    expect(body).toMatch(/sharing\.current = true;\s*const run = \+\+lastShare\.current;/);
    expect(screen).toMatch(/import \{ waitForSheet \} from "@\/utils\/shareSheet";/);
    // On opening and on leaving, too.
    expect(screen).toMatch(/useEffect\(\(\) => \{\s*clearYearFiles\(\);\s*return \(\) => clearYearFiles\(\);\s*\}, \[\]\);/);
    // Said calmly when it fails, as Share outside says it.
    expect(body).toMatch(/showAlert\(YEAR_SHARE_LINES\.failedTitle, YEAR_SHARE_LINES\.failedBody\)/);
  });

  it("captures at the size that comes out 1080 × 1920, once the picture has drawn and two frames more, with one more try", () => {
    expect(screen).toMatch(/const size = captureSize\(PixelRatio\.get\(\)\);/);
    expect(screen).toMatch(/return await captureFrame\(captureView, size, yearShareFileName\(from\.data\.year, index\)\);/);
    expect(screen).toMatch(/await ready;\s*await nextFrame\(\);\s*await nextFrame\(\);/);
    expect(screen).toMatch(/const READY_MS = 10_000;/);
    // One more try, unless the screen has closed.
    expect(screen).toMatch(/if \(attempt >= 1 \|\| !mounted\.current\) throw err;/);
    // Off screen, alone, the same component as the preview, outside the scrolling page.
    expect(screen).toMatch(/offscreen: \{ position: "absolute", left: -4000, top: 0 \}/);
    expect(screen).toMatch(/<View ref=\{captureView\} collapsable=\{false\} key=\{capturing\.key\}>\s*<YearStoryFrame[\s\S]*?width=\{size\.width\}[\s\S]*?onReady=\{\(\) => whenReady\.current\?\.\(\)\}/);
    expect(screen.indexOf("</Screen>\n")).toBeLessThan(screen.indexOf("<View ref={captureView}"));
    // The capture: a JPEG at 0.92, its size given, moved into the caches' own folder under its ordered name, and checked.
    expect(bridge).toMatch(/captureRef\(view as never, \{ format: "jpg", quality: SHARE_QUALITY, result: "tmpfile", width: size\.width, height: size\.height \}\)/);
    expect(bridge).toMatch(/const YEAR_FOLDER = "vintage-year";/);
    expect(bridge).toMatch(/if \(!file\.exists \|\| file\.size <= 0\) throw new Error/);
  });

  it("is offered only where it can be: the iPhone app with the native share sheet, never the demo", () => {
    expect(bridge).toMatch(/export function canShareYear\(\): boolean \{\s*return Platform\.OS === "ios" && typeof native\?\.shareFiles === "function" && !isDemoMode\(\);\s*\}/);
    expect(screen).toMatch(/const able = canShareYear\(\);/);
    expect(shareBody()).toMatch(/if \(!able \|\| !data\) return;/);
    // The buttons only where it can; the web and the demo show the preview, and say so.
    expect(screen).toMatch(/\{able \? \(\s*<>\s*<Button/);
    expect(screen).toMatch(/Platform\.OS === "ios" && isDemoMode\(\) \? YEAR_SHARE_LINES\.demo : YEAR_SHARE_LINES\.web/);
  });

  it("is about the year Year in Film is about, and says when a year can be shared", () => {
    expect(screen).toMatch(/const year = useMemo\(\(\) => yearInFilmYear\(new Date\(today\)\), \[today\]\);/);
    expect(screen).toMatch(/year == null \? null : yearInFilm\(ownRows\(posts\.data, userId\), eraEdits\.data\?\.edits, year\)/);
    // Out of season says so; in season, a year with too few posts says that instead.
    expect(screen).toMatch(/<EmptyState title="Share your year" body=\{year == null \? YEAR_SHARE_LINES\.outOfSeason : YEAR_SHARE_LINES\.tooFew\} \/>/);
  });
});

describe("while the pictures are made", () => {
  /** The off-screen picture that is captured, from its view to the end of its frame. */
  function captureBlock(): string {
    const start = screen.indexOf("<View ref={captureView}");
    expect(start).toBeGreaterThan(0);
    return screen.slice(start, screen.indexOf("/>", start));
  }

  it("draws every picture of the set from the screen as the tap found it: its switches, its paper, its member and its year", () => {
    const body = shareBody();
    expect(body).toMatch(/const from: Drawn = \{ options, paper, member, data \};/);
    expect(body.indexOf("const from: Drawn")).toBeLessThan(body.indexOf("posts.refetch()"));
    expect(screen).toMatch(/setCapturing\(\{ frame, key: `\$\{frame\.kind\}-\$\{index\}-\$\{attempt\}`, from \}\);/);
    const block = captureBlock();
    expect(block).toMatch(/words=\{yearShareWords\(capturing\.frame\.kind, capturing\.from\.data, capturing\.from\.options, capturing\.from\.member\)\}/);
    expect(block).toMatch(/paper=\{capturing\.from\.paper\}/);
    expect(block).toMatch(/memberNo=\{capturing\.from\.member\.memberNo\}/);
    expect(block).toMatch(/showMemberNo=\{capturing\.from\.member\.showMemberNo\}/);
    // Nothing live: a switch turned while the set is made reaches none of its pictures.
    expect(block.replace(/capturing\.from\.(options|member|data|paper)\b/g, "")).not.toMatch(/\b(options|data|places|stamps)\b|\bmember\.|\{paper\}/);
  });

  it("holds the screen still: no switch, paper, Leave out or Change, and no swipe to close, from the tap until it is over", () => {
    const body = shareBody();
    expect(body).toMatch(/sharing\.current = true;[\s\S]*?setBusy\(true\);\s*setChanging\(null\);/);
    expect(body.indexOf("setBusy(true)")).toBeLessThan(body.indexOf("posts.refetch()"));
    expect(body).toMatch(/finally \{[\s\S]*?setBusy\(false\);\s*sharing\.current = false;/);
    expect(screen).toMatch(/<Switch\s+value=\{places\}\s+onValueChange=\{setPlaces\}\s+disabled=\{busy\}/);
    expect(screen).toMatch(/<Switch\s+value=\{stamps\}\s+onValueChange=\{setStamps\}\s+disabled=\{busy\}/);
    expect(screen).toMatch(/<Choice<ExportPaper>\s+label="Paper"\s+value=\{paper\}\s+onChange=\{setPaper\}\s+disabled=\{busy\}/);
    expect(screen).toMatch(/onPress=\{\(\) => leaveOut\(frame\.kind, !frame\.left\)\}\s+disabled=\{busy\}/);
    expect(screen).toMatch(/onPress=\{\(\) => setChanging\(changing === frame\.kind \? null : frame\.kind\)\}\s+disabled=\{busy\}/);
    expect(screen).toMatch(/\{changing && changing === frame\.kind && !busy \? \(/);
    expect(screen).toMatch(/accessibilityActions=\{n === i && !busy \? actions : \[\]\}/);
    // Whatever calls them, between renders too.
    expect(screen).toMatch(/const leaveOut = \(kind: YearFrameKind, out: boolean\) => \{\s*if \(FIXED_FRAMES\.has\(kind\) \|\| sharing\.current\) return;/);
    expect(screen).toMatch(/const change = \(kind: YearFrameKind, id: string\) => \{\s*if \(sharing\.current\) return;/);
    expect(screen).toMatch(/title="Share this one"[\s\S]*?disabled=\{busy \|\| frame\.left\}/);
    // The modal's swipe, set whichever of the screen's states is drawn, so it always comes back.
    expect(screen).toMatch(/useEffect\(\(\) => \{\s*navigation\.setOptions\(\{ gestureEnabled: !busy \}\);\s*\}, \[navigation, busy\]\);/);
    expect(screen.indexOf("navigation.setOptions(")).toBeLessThan(screen.indexOf("if (year == null ||"));
    // The paper's choices, dimmed for VoiceOver too.
    const choice = code("src/components/Choice.tsx");
    expect(choice).toMatch(/disabled=\{disabled\}\s+accessibilityRole="radio"\s+accessibilityState=\{\{ selected: on, disabled \}\}/);
  });

  it("says nothing, makes nothing more and opens no sheet once the screen has closed", () => {
    const body = shareBody();
    expect(screen).toMatch(/useEffect\(\(\) => \{\s*mounted\.current = true;\s*return \(\) => \{\s*mounted\.current = false;\s*\};\s*\}, \[\]\);/);
    expect(body).toMatch(/for \(let n = 0; n < set\.length; n\+\+\) \{\s*if \(!mounted\.current\) return;/);
    expect(body).toMatch(/if \(!mounted\.current\) return;\s*(\/\/[^\n]*\n\s*)*let settled = false;\s*const sheet = shareFiles\(uris\)/);
    expect(body).toMatch(/catch \{\s*if \(mounted\.current\) showAlert\(YEAR_SHARE_LINES\.failedTitle, YEAR_SHARE_LINES\.failedBody\);\s*\}/);
  });

  it("never leaves the pager before the first picture or past the last, so an overscroll is not a spinner for good", () => {
    expect(screen).toMatch(/const i = Math\.max\(0, Math\.min\(at, drawn\.length - 1\)\);/);
    expect(screen).toMatch(/const next = Math\.max\(0, Math\.min\(Math\.round\(e\.nativeEvent\.contentOffset\.x \/ step\), drawn\.length - 1\)\);/);
  });
});

describe("what it reads, records and keeps", () => {
  it("reads only the profile's own read of the member's posts, and their eras", () => {
    expect(screen).toMatch(/queryKey: \["user-posts", userId\],\s*queryFn: \(\) => fetchUserPosts\(userId\),\s*enabled: Boolean\(userId\),/);
    expect(screen.match(/useQuery\(\{/g)).toHaveLength(1);
    expect(screen).toMatch(/const eraEdits = useEraEdits\(userId\);/);
    for (const m of screen.matchAll(/from "@\/api\/([^"]+)"/g)) expect(m[1]).toBe("posts");
    for (const src of [screen, frame, plan]) {
      expect(src).not.toMatch(/@\/api\/(tags|likes|comments|shares|profiles)|fetchTaggedPosts|fetchPost\(|supabase/);
    }
  });

  it("notes, copies and saves nothing, and takes no route parameters", () => {
    for (const src of [screen, frame, plan]) {
      expect(src).not.toMatch(/recordShareEvent|ensureShareLink|Clipboard|expo-clipboard|saveToLibraryAsync|createAssetAsync|MediaLibrary/);
      expect(src).not.toMatch(/useLocalSearchParams|useGlobalSearchParams|AsyncStorage|SecureStore|writeDiskCache|localStorage/);
    }
  });

  it("never draws a caption, a full name, a tag, a like or a comment", () => {
    for (const src of [frame, screen]) {
      // The theme's caption style is type, not a post's caption.
      expect(src.replace(/type\.caption\b/g, "")).not.toMatch(/\.caption\b|full_name|like_count|comment_count|\btags?\b/);
    }
    expect(plan).not.toMatch(/\.caption\b|full_name|like_count|comment_count/);
  });

  it("starts with places off, each photograph's own stamp, the dark paper, and nothing left out", () => {
    expect(YEAR_SHARE_DEFAULTS).toEqual({ places: false, stamps: true, left: [], swaps: {} });
    expect(screen).toMatch(/const \[places, setPlaces\] = useState\(YEAR_SHARE_DEFAULTS\.places\);/);
    expect(screen).toMatch(/const \[stamps, setStamps\] = useState\(YEAR_SHARE_DEFAULTS\.stamps\);/);
    expect(screen).toMatch(/const \[paper, setPaper\] = useState<ExportPaper>\("darkroom"\);/);
    // The member's number as Settings has it.
    expect(screen).toMatch(/showMemberNo: showsMemberNumber\(profile\)/);
  });
});

describe("a photograph, only as its print", () => {
  it("is drawn on a picture by ExportCard alone; the only other image is the bundled V", () => {
    expect(frame.match(/<ExportCard\b/g)).toHaveLength(1);
    expect(frame).toMatch(/<ExportCard\s+post=\{post\}\s+source=\{source\}\s+format="print"/);
    expect(frame.match(/<Image\b/g)).toHaveLength(1);
    expect(frame).toMatch(/<Image\s+source=\{paper === "darkroom" \? MARK_ON_DARK : MARK\}/);
    expect(frame).toMatch(/const MARK = require\("\.\.\/\.\.\/\.\.\/assets\/brand\/mark-v\.png"\);/);
    expect(frame).toMatch(/const MARK_ON_DARK = require\("\.\.\/\.\.\/\.\.\/assets\/brand\/mark-v-dark\.png"\);/);
    expect(frame).not.toMatch(/PhotoTile|PostMedia|VideoView|DateStamp|WebView|MarkStage|from "react-native-svg"/);
    // The photograph itself, or a film's poster, as Share outside prints it.
    expect(frame).toMatch(/if \(post\.media_type === "video"\) return mediaUrl\("thumbnails", post\.thumb_path\);/);
  });

  it("is handed only the fields the print reads, through printPost", () => {
    expect(screen).toMatch(/print: f\.post \? printPost\(f\.post, options, member\.username\) : null,/);
    expect(screen).toMatch(/post=\{capturing\.frame\.post \? printPost\(capturing\.frame\.post, capturing\.from\.options, capturing\.from\.member\.username\) : null\}/);
    expect(code("src/components/ExportCard.tsx")).toMatch(
      /export type ExportCardPost = Pick<PostRow, "width" \| "height" \| "location" \| "taken_at" \| "created_at" \| "show_date_stamp"> & \{\s*author: \{ username: string \};\s*\};/,
    );
  });

  it("keeps the picture's own sizes whatever the phone's text size", () => {
    const texts = frame.match(/<Text\b[^>]*?(?:\/>|>)/gs) ?? [];
    expect(texts.length).toBeGreaterThan(0);
    for (const t of texts) expect(t).toMatch(/allowFontScaling=\{false\}/);
    expect(frame).not.toMatch(/Animated|grain/i);
  });
});

describe("the way in", () => {
  it("is the own profile alone, from Year in Film's last card", () => {
    const files = [...sourceFiles("app"), ...sourceFiles("src")];
    const opens = files.filter((f) => /["'`]\/year-share\b/.test(code(f)));
    expect(opens).toEqual(["app/(tabs)/profile.tsx"]);
    expect(profile).toMatch(/router\.push\("\/year-share"\);/);
    expect(code("app/user/[username].tsx")).not.toMatch(/year-share|YEAR_SHARE|yearShare/);
    expect(code("app/_layout.tsx")).toMatch(/<Stack\.Screen name="year-share" options=\{\{ presentation: "modal", title: "Share your year" \}\} \/>/);
    expect(screen).toMatch(/^export \{ RecoverPageWithBack as ErrorBoundary \} from "@\/navigation\/Recover";$/m);
  });

  it("is handed to Year in Film only on the iPhone app outside the demo, while there is a year, with its words", () => {
    expect(profile).toMatch(/action=\{year != null && canShareYear\(\) \? \{ \.\.\.YEAR_SHARE_ACTION, onPress: openYearShare \} : undefined\}/);
    expect(profile).toMatch(/onDismiss=\{goShareYear\}/);
    // The cards close first; the share opens once their fade is done, or after a moment if that is never said.
    expect(profile).toMatch(/shareYearNext\.current = setTimeout\(goShareYear, YEAR_SHARE_FALLBACK_MS\);\s*setYearOpen\(false\);/);
    expect(profile).toMatch(/if \(shareYearNext\.current == null\) return;/);
  });

  it("sits on the last card only, in the chrome's foreground, a button VoiceOver reaches, named by what it was handed", () => {
    expect(year).toMatch(/const acting = last && action != null;/);
    expect(year).toMatch(/foreground=\{\s*acting \? \(/);
    expect(year).toMatch(/accessibilityRole="button"\s+accessibilityLabel=\{action\.label\}\s+accessibilityHint=\{action\.hint\}/);
    // Over the page, as the film is (tests/modal-presentation.test.ts); its fade's end is still said, for the share to open after it.
    expect(year).toMatch(/<Modal visible=\{open\} animationType="fade" presentationStyle="overFullScreen" onRequestClose=\{onClose\} onDismiss=\{onDismiss\}>/);
    // The words are the profile's: none of Share in Movie's own files.
    expect(year).not.toMatch(/\bShare\b|Sharing|yearShare|exportPost/);
  });
});

describe("for VoiceOver and large text", () => {
  it("reads each picture as one image, its words and its place in the set, with Leave out, Put back and Change as actions", () => {
    expect(screen).toMatch(/accessible\s+accessibilityRole="image"\s+accessibilityLabel=\{d\.spoken\}/);
    expect(screen).toMatch(/\{ name: "putBack", label: "Put back" \} : \{ name: "leaveOut", label: "Leave out" \}/);
    expect(screen).toMatch(/\{ name: "change", label: "Change" \}/);
    expect(screen).toMatch(/if \(name === "leaveOut"\) leaveOut\(d\.frame\.kind, true\);/);
  });

  it("has switches for Places and Date stamps and a radio group for Paper, and lets the words grow to twice their size", () => {
    expect(screen).toMatch(/<Switch\s+value=\{places\}[\s\S]*?accessibilityLabel="Places"/);
    expect(screen).toMatch(/<Switch\s+value=\{stamps\}[\s\S]*?accessibilityLabel="Date stamps"/);
    expect(screen).toMatch(/<Choice<ExportPaper>\s+label="Paper"/);
    expect(code("src/components/Choice.tsx")).toMatch(/accessibilityRole="radiogroup"/);
    const texts = screen.match(/<Text\b[^>]*?>/gs) ?? [];
    for (const t of texts) expect(t, t).toMatch(/maxFontSizeMultiplier=\{2\}|allowFontScaling=\{false\}/);
  });

  it("says the picture being made as it is made", () => {
    expect(shareBody()).toMatch(/setStage\(label\);\s*AccessibilityInfo\.announceForAccessibility\(label\);/);
    expect(screen).toMatch(/title=\{stage \?\? shareAllLabel\(toShare\.length\)\}/);
  });
});

describe("the share sheet's native side", () => {
  it("takes the set at once, on the main thread, and never the photo library", () => {
    const swift = read("modules/vintage-video/ios/VintageVideoModule.swift");
    expect(swift).toContain('AsyncFunction("shareFiles")');
    expect(swift).toContain("activityItems: urls");
    expect(swift).toMatch(/AsyncFunction\("shareFiles"\)[\s\S]*?\.runOnQueue\(\.main\)/);
    expect(swift).not.toMatch(/PHPhotoLibrary/);
    // Still the only file that reaches expo-sharing, and none writes to the library itself.
    expect(bridge).toMatch(/export async function shareFiles\(uris: string\[\]\): Promise<\{ completed: boolean \}> \{/);
  });
});
