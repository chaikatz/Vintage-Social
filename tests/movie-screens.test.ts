import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { code, root } from "./helpers/screenSource";

/**
 * Movie on the screens, read from the source (nothing here can render a
 * screen): both profiles cut the film from the rows their grid and Eras
 * already read, and only from a member's own photographs; a locked page
 * shows none; nothing in Movie reads the server, keeps anything, shares
 * or sounds (from 1.4, Year in Film's last card hands out one action the
 * own profile gives it, Share your year, with its words, and Movie itself
 * still shares nothing); every movement is on the native driver and minds Reduce
 * Motion; a film is silent and cannot hold the film up; the scene draws
 * the sizes the app already asks for; the player and Year in Film are
 * labelled for VoiceOver; and the screens are clean: no grain or any
 * other fuzz over the photographs, and a poster that says one word,
 * "Documentary", in white on its photograph with no shade, band or
 * gradient behind it. The reel's own logic is in movie-reel.test.ts, the
 * year's in year-in-film.test.ts; the screens drawn, their words, type
 * and the gap at the page's foot, in documentary.test.ts.
 */

const own = code("app/(tabs)/profile.tsx");
const member = code("app/user/[username].tsx");
const dir = "src/components/movie";
const parts = readdirSync(path.join(root, dir)).map((f) => `${dir}/${f}`);
const movie = Object.fromEntries(parts.map((f) => [path.basename(f).replace(/\.tsx?$/, ""), code(f)]));
const utils = ["src/utils/movie.ts", "src/utils/yearInFilm.ts"];

/** A branch of the screen's view switch, from its condition to the end of the element it draws. */
const branch = (src: string, condition: string, tag: string) =>
  src.match(new RegExp(`${condition.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\? \\(\\s*(?://[^\\n]*\\s*)*<${tag}[\\s\\S]*?\\/>`))?.[0] ?? "";

describe("Movie on your own profile", () => {
  it("is cut from your own photographs as your Eras arrange them, only while it is the view, before the page's first return", () => {
    expect(own).toMatch(
      /const reel = useMemo\(\s*\(\) => \(view === "movie" \? composeReel\(posts\.data \?\? \[\], eraEdits\.data\?\.edits\) : NO_REEL\),\s*\[view, posts\.data, eraEdits\.data\],\s*\);/,
    );
    expect(own).toMatch(/return y == null \|\| view !== "movie" \? null : yearInFilm\(posts\.data \?\? \[\], eraEdits\.data\?\.edits, y\);/);
    const firstReturn = own.indexOf("if (!profile) {");
    expect(firstReturn).toBeGreaterThan(0);
    for (const hook of ["const reel = useMemo(", "const year = useMemo(", "const [playing, setPlaying] = useState<", "const [yearOpen, setYearOpen] = useState("]) {
      expect(own.indexOf(hook), hook).toBeGreaterThan(0);
      expect(own.indexOf(hook), hook).toBeLessThan(firstReturn);
    }
  });

  it("comes after the Eras view, says a failed read, and never draws the photographs you were tagged in", () => {
    const view = branch(own, 'view === "movie"', "MovieView");
    expect(view).toMatch(/reel=\{reel\}/);
    expect(view).toMatch(/loading=\{eraRead === "waiting"\}/);
    expect(view).not.toMatch(/\brows\b|tagged/);
    expect(own.indexOf('view === "movie" && eraRead === "failed"')).toBeGreaterThan(own.indexOf("<EraList"));
    expect(member.indexOf('view === "movie" && !locked && eraRead === "failed"')).toBeGreaterThan(member.indexOf("<EraList"));
    expect(own).toMatch(
      /view === "movie" && eraRead === "failed" \? \(\s*<PhotoGrid\s+posts=\{\[\]\}\s+onOpenPost=\{openPost\}\s+header=\{header\}\s+empty=\{\s*<LoadFailed\s+what="your movie"/,
    );
    expect(own).toMatch(/visible=\{playing != null && view === "movie" && reel\.items\.length > 0\}/);
    // From 1.4 the own profile hands Year in Film one action, Share your year, and opens it once the cards have gone.
    expect(own).toMatch(
      /<YearInFilm\s+data=\{year\}\s+visible=\{yearOpen && year != null\}\s+onClose=\{\(\) => setYearOpen\(false\)\}\s+(?:\/\/[^\n]*\s+)?action=\{year != null && canShareYear\(\) \? \{ \.\.\.YEAR_SHARE_ACTION, onPress: openYearShare \} : undefined\}\s+onDismiss=\{goShareYear\}\s+\/>/,
    );
  });
});

describe("Movie on a member's profile", () => {
  it("is cut from their own photographs, and from nothing while the page is locked", () => {
    expect(member).toMatch(
      /const reel = useMemo\(\s*\(\) => \(view === "movie" && !locked \? composeReel\(postsQ\.data \?\? \[\], eraEdits\.data\?\.edits\) : NO_REEL\),\s*\[view, locked, postsQ\.data, eraEdits\.data\],\s*\);/,
    );
    const firstReturn = member.indexOf("if (!profile) {");
    expect(member.indexOf("const reel = useMemo(")).toBeLessThan(firstReturn);
    expect(member.indexOf("const [playing, setPlaying] = useState<")).toBeLessThan(firstReturn);
  });

  it("is drawn only while the page is not locked, never with the photographs they were tagged in", () => {
    const view = branch(member, 'view === "movie" && !locked', "MovieView");
    expect(view).toMatch(/reel=\{reel\}/);
    expect(view).toMatch(/member=\{profile\.username\}/);
    expect(view).not.toMatch(/\bshown\b|taggedQ|\brows\b/);
    expect(member).toMatch(/view === "movie" && !locked && eraRead === "failed" \? \(\s*<PhotoGrid[\s\S]*?what="their movie"/);
    expect(member).toMatch(/visible=\{playing != null && view === "movie" && !locked && reel\.items\.length > 0\}/);
    // Year in Film is yours alone.
    expect(member).not.toMatch(/YearInFilm|yearInFilm/);
  });

  it("asks the server for nothing more on either page", () => {
    // Your photographs and the ones you were tagged in: neither of them Movie's. (Your key is on Invitations since
    // build 78, and your page reads nothing of it.)
    expect(own.match(/useQuery\(\{/g)).toHaveLength(2);
    expect(own).not.toMatch(/fetchMyKey|"my-key"/);
    // Five, and the two a name its member has left asks (0056), each only when the name opens nobody or is
    // someone else's now (tests/change-username.test.ts): none of them Movie's.
    expect(member.match(/useQuery\(\{/g)).toHaveLength(7);
  });
});

describe("what Movie reads and keeps", () => {
  it("reads nothing from the server and keeps nothing anywhere", () => {
    for (const [name, src] of [...Object.entries(movie), ...utils.map((f) => [f, code(f)])]) {
      expect(src, name).not.toMatch(/supabase|useQuery|useMutation|\bfetch\(/i);
      // The one thing from @/api is how a picture's address is written (mediaUrl), which reads nothing.
      for (const m of src.matchAll(/from "@\/api\/([^"]+)"/g)) expect(m[1], name).toBe("media");
      expect(src, name).not.toMatch(/AsyncStorage|SecureStore|diskCache|localStorage|sessionStorage|expo-file-system/);
      expect(src, name).not.toMatch(/react-native-reanimated|expo-audio|expo-sharing|Sharing|trailer|\bShare\b|captureRef|react-native-view-shot/);
    }
  });

  it("works its film and its year out without react-native, from the rows given", () => {
    for (const f of utils) {
      const src = code(f);
      expect(src, f).not.toMatch(/from "react-native"|from "react"|from "expo/);
      expect(src, f).toMatch(/editEras\(/);
    }
  });
});

describe("movement", () => {
  it("is on the native driver, every time", () => {
    let animations = 0;
    for (const [name, src] of Object.entries(movie)) {
      for (const m of src.matchAll(/Animated\.(timing|spring|decay)\(/g)) {
        animations += 1;
        // The call's own options: up to the next animation, if any.
        const rest = src.slice(m.index! + m[0].length);
        const next = rest.search(/Animated\.(timing|spring|decay)\(/);
        const call = (next < 0 ? rest : rest.slice(0, next)).slice(0, 400);
        expect(call, `${name}: ${rest.slice(0, 60)}`).toMatch(/useNativeDriver: true/);
      }
      expect(src, name).not.toMatch(/useNativeDriver: false/);
    }
    // The two fades, each item's clock, and the swipe's spring back (twice).
    expect(animations).toBeGreaterThanOrEqual(5);
  });

  it("minds Reduce Motion wherever something moves", () => {
    for (const name of ["MoviePlayer", "MovieScene", "MovieCards", "StoryChrome", "YearInFilm"]) {
      expect(movie[name], name).toMatch(/useReducedMotion\(\)/);
    }
    // No pan or zoom at all, no hand on the leader, no drag.
    expect(movie.MovieScene).toMatch(/still \|\| isFilm\s*\? null/);
    expect(movie.MovieCards).toMatch(/\{still \? null : \(/);
    expect(movie.StoryChrome).toMatch(/if \(!stillRef\.current\) drag\.setValue/);
    expect(movie.MoviePlayer).toMatch(/ms=\{still \? 300 : 600\}/);
  });

  it("runs each item on the clock's own animation, which the bar and the slow move both read", () => {
    expect(movie.useReelClock).toMatch(/Animated\.timing\(progress, \{\s*toValue: 1,[\s\S]*?easing: Easing\.linear,\s*useNativeDriver: true,/);
    expect(movie.useReelClock).not.toMatch(/setInterval|setTimeout|requestAnimationFrame/);
    expect(movie.MoviePlayer).toMatch(/const progress = useReelClock\(/);
    expect(movie.MoviePlayer).toMatch(/<StoryChrome\s+bars=\{bars\}\s+progress=\{progress\}/);
    expect(movie.MoviePlayer).toMatch(/<MovieScene post=\{item\.post\} progress=\{progress\}/);
    // The bars are moved in, never scaled about an origin the browser draws differently.
    expect(movie.StoryChrome).not.toMatch(/transformOrigin|scaleX/);
  });

  it("gives each item a value of its own, at 0 from its first drawing, so a bar never shows the last item's end", () => {
    const clock = movie.useReelClock;
    expect(clock).toMatch(
      /if \(place\.current == null \|\| place\.current\.key !== itemKey\) \{\s*place\.current = \{ key: itemKey, at: 0, run: \(place\.current\?\.run \?\? 0\) \+ 1, progress: new Animated\.Value\(0\) \};/,
    );
    expect(clock).toMatch(/const \{ progress \} = place\.current;/);
    expect(clock).not.toMatch(/useState/);
    // The item left behind is let go where it stands.
    expect(clock).toMatch(/if \(place\.current !== here\) \{\s*progress\.stopAnimation\(\);\s*return;/);
  });
});

describe("a film in the movie", () => {
  it("is silent, and stays silent", () => {
    expect(movie.SceneFilm).toMatch(/p\.muted = true;/);
    expect(movie.SceneFilm).not.toMatch(/muted = false|\.muted = !|volume|toggleVideoMuted|useVideoMuted/);
    expect(movie.SceneFilm).toMatch(/p\.audioMixingMode = "mixWithOthers";/);
  });

  it("never holds the film up: the scene ends on the clock, not on the clip", () => {
    expect(movie.SceneFilm).not.toMatch(/onDone|playToEnd|stepIndex|setIndex/);
    expect(movie.MoviePlayer).toMatch(/useReelClock\(item\?\.key \?\? "none", item\?\.ms \?\? 0, running, \(\) => setIndex\(\(i\) => stepIndex\(reel, i, 1\)\)\)/);
    // Its poster is drawn under it, so a clip that has not loaded shows its first frame.
    expect(movie.SceneFilm.indexOf('mediaUrl("thumbnails"')).toBeGreaterThan(0);
    expect(movie.SceneFilm.indexOf("<Image")).toBeLessThan(movie.SceneFilm.indexOf("<VideoView"));
    // Only the current item is mounted: one decoder at a time.
    expect(movie.MoviePlayer).toMatch(/<FadeIn key=\{item\.key\}/);
  });
});

describe("the pictures", () => {
  it("are the sizes the app already asks for, kept on disk, the stamp the post's own choice", () => {
    const scene = movie.MovieScene;
    const asked = [...scene.matchAll(/mediaUrl\("(\w+)"/g)].map((m) => m[1]);
    expect(asked.sort()).toEqual(["media", "thumbnails"]);
    expect(scene).toMatch(/cachePolicy="disk"/);
    expect(scene).not.toMatch(/cachePolicy="memory/);
    expect(scene).toMatch(/\{post\.show_date_stamp \? <DateStamp iso=\{post\.taken_at \?\? post\.created_at\} \/> : null\}/);
    // The strips are the grid's small copies; the poster and the year's pictures the feed's copy over them.
    expect(movie.ChapterStrip).toMatch(/<PhotoTile\s+post=\{post\}\s+size=\{FRAME\}/);
    expect(movie.ChapterStrip).not.toMatch(/\bfull\b/);
    expect(movie.Poster).toMatch(/<PhotoTile post=\{reel\.newest\}[^>]*\bfull\b/);
  });

  it("are fetched ahead as the film plays", () => {
    expect(movie.MoviePlayer).toMatch(/prefetchAhead\(reel\.scenes, item\.scene\);/);
    expect(movie.MoviePlayer).toMatch(/prefetchAhead\(reel\.scenes, ahead\.scene - 1\);/);
  });

  it("are listed lazily: chapters and frames drawn only near the screen", () => {
    expect(movie.MovieView).toMatch(/<FlatList[\s\S]*?initialNumToRender=\{4\}\s+windowSize=\{5\}/);
    expect(movie.ChapterStrip).toMatch(/getItemLayout=/);
    expect(movie.ChapterStrip).toMatch(/initialNumToRender=\{6\}\s+windowSize=\{3\}/);
    expect(movie.ChapterStrip).toMatch(/onScrollBeginDrag=\{hold\.take\}/);
    expect(movie.ChapterStrip).toMatch(/useEffect\(\(\) => \(\) => hold\.release\(\), \[hold\]\);/);
  });
});

describe("the screen while it plays", () => {
  it("is kept on only while the film runs, under the film's own tag", () => {
    expect(movie.MoviePlayer).toMatch(/const KEEP_AWAKE_TAG = "vintage-movie";/);
    expect(movie.MoviePlayer).toMatch(/import \{ activateKeepAwakeAsync, deactivateKeepAwake \} from "expo-keep-awake";/);
    expect(movie.MoviePlayer).toMatch(/if \(!running\) \{\s*deactivateKeepAwake\(KEEP_AWAKE_TAG\)/);
    expect(movie.MoviePlayer).toMatch(/useEffect\(\(\) => \(\) => void deactivateKeepAwake\(KEEP_AWAKE_TAG\)/);
    expect(movie.MoviePlayer).toMatch(/const running = Boolean\(item\) && playing && !held && !away && !ending;/);
    expect(movie.MoviePlayer).toMatch(/AppState\.addEventListener\("change"/);
  });

  it("never hides the status bar: the story's frame sets its words light over the dark, and leaves it showing", () => {
    expect(movie.StoryChrome).toMatch(/<StatusBar style="light" \/>/);
    for (const [name, src] of Object.entries(movie)) expect(src, name).not.toMatch(/<StatusBar[^>]*\bhidden\b|setStatusBarHidden/);
  });
});

describe("for VoiceOver", () => {
  it("labels every control of the player", () => {
    const player = movie.MoviePlayer;
    expect(player).toMatch(/closeLabel="Close the movie"/);
    expect(player).toMatch(/label: "Previous"/);
    expect(player).toMatch(/label: playing \? "Pause" : "Play"/);
    expect(player).toMatch(/label: "Next"/);
    expect(player).toMatch(/accessibilityLabel="Watch again from the start"/);
    expect(movie.StoryChrome).toMatch(/accessibilityLabel=\{closeLabel\}/);
    expect(movie.StoryChrome).toMatch(/accessibilityRole="button"\s+accessibilityLabel=\{z\.label\}/);
  });

  it("moves through the scenes with a swipe up or down, and never moves on by itself", () => {
    const chrome = movie.StoryChrome;
    expect(chrome).toMatch(/accessibilityRole="adjustable"/);
    expect(chrome).toMatch(/\{ name: "increment" \}, \{ name: "decrement" \}/);
    expect(chrome).toMatch(/accessibilityValue=\{\{ text: stage\.value \}\}/);
    expect(movie.MoviePlayer).toMatch(/const screenReader = useScreenReader\(\);/);
    expect(movie.MoviePlayer).toMatch(/const playing = screenReader \? listening : !paused;/);
    expect(movie.MoviePlayer).toMatch(/hint: "Swipe up or down to move through the movie\."/);
    expect(movie.YearInFilm).toMatch(/hint: "Swipe up or down to move through the cards\."/);
    expect(movie.YearInFilm).toMatch(/closeLabel="Close Year in Film"/);
    expect(movie.YearInFilm).toMatch(/label: last \? "Close Year in Film" : "Next card"/);
    expect(movie.YearInFilm).toMatch(/label: "Previous card"/);
    // Year in Film never moves on by itself.
    expect(movie.YearInFilm).not.toMatch(/useReelClock|setTimeout|setInterval/);
  });

  it("names the view's own controls", () => {
    // The button's name starts with the one word the poster shows: the words it shows are in its name (WCAG 2.5.3, Label in Name).
    expect(movie.Poster).toMatch(/own \? "Documentary\. Play your documentary" : `Documentary\. Play \$\{member \?\? name\}’s documentary`/);
    expect(movie.ChapterStrip).toMatch(/accessibilityRole="header" accessibilityLabel=\{chapterSpoken\(chapter\)\}/);
    expect(movie.ChapterStrip).toMatch(/accessibilityHint="Plays the movie from here\."/);
    // The years and the counts heard in words ("2019 to 2026, 5 chapters, 15 scenes"); the poster shows only its word.
    expect(movie.Poster).toMatch(/const said = posterSpoken\(reel\);/);
    // The hint says the rest, the name and the line, without the word again.
    expect(movie.Poster).toMatch(/accessibilityHint=\{\[`\$\{name\}\.`, said \? `\$\{said\}\.` : ""\]/);
    expect(movie.Poster).not.toMatch(/accessibilityHint=\{[^}]*posterMeta/);
    expect(movie.MovieView).toMatch(/accessibilityLabel=\{banner\.title\}\s+accessibilityHint=\{banner\.hint\}/);
  });

  it("lets the words grow with Dynamic Type, within bounds", () => {
    expect(movie.MovieCards).toMatch(/maxFontSizeMultiplier=\{1\.3\} adjustsFontSizeToFit numberOfLines=\{3\}/);
    expect(movie.MovieScene).toMatch(/numberOfLines=\{CAPTION\.lines\} maxFontSizeMultiplier=\{CAPTION\.most\}/);
    expect(movie.MovieScene).toMatch(/maxFontSizeMultiplier=\{DATELINE\.most\} numberOfLines=\{DATELINE\.lines\}/);
    // The frame gives way to the words at the reader's text size (the sizes themselves: movie-reel).
    expect(movie.MovieScene).toMatch(/const \{ fontScale \} = useWindowDimensions\(\);/);
    expect(movie.MovieScene).toMatch(
      /const words = sceneWordsRoom\(fontScale, \{ dateline: Boolean\(dateline\), caption: Boolean\(caption\) \}\);\s*const frame = sceneFrame\(aspectRatio\(post\.width, post\.height\), stage, INSET, words\);/,
    );
    expect(movie.MovieScene).toMatch(/lineHeight: DATELINE\.line,[\s\S]*?marginBottom: DATELINE\.gap,/);
    expect(movie.MovieScene).toMatch(/lineHeight: CAPTION\.line,[\s\S]*?marginTop: CAPTION\.gap,/);
    expect(movie.MovieScene).not.toMatch(/MAX_FRAME|<Text style=\{styles\.caption\}> <\/Text>/);
    expect(movie.YearInFilm).toMatch(/<ScrollView\s+style=\{styles\.words\}/);
    expect(movie.YearInFilm).toMatch(/room\.height >= PICTURE_MIN/);
    // The poster's photograph keeps its height; the word on it grows a little and stays one line, clear of the play mark.
    expect(movie.Poster).toMatch(/photo: \{ height: TALL,/);
    expect(movie.Poster).toMatch(/<Text style=\{styles\.word\} maxFontSizeMultiplier=\{1\.3\} numberOfLines=\{1\}>/);
    expect(movie.Poster).toMatch(/right: PLAY_INSET \+ PLAY \+ spacing\.md,/);
    expect(movie.Poster).not.toMatch(/adjustsFontSizeToFit|onLayout/);
  });
});

describe("the tap zones", () => {
  it("let go of a press when they are taken away, so Watch again never starts held", () => {
    // A quick tap's press-out is held back, and never comes if its zone goes first (Next on the last scene).
    expect(movie.StoryChrome).toMatch(
      /useEffect\(\(\) => \{\s*if \(showZones \|\| !touch\.current\.pressing\) return;\s*touch\.current\.pressing = false;\s*hold\.current\?\.\(touch\.current\.dragging\);\s*\}, \[showZones\]\);/,
    );
    expect(movie.MoviePlayer).toMatch(/showZones=\{!ending\}/);
    expect(movie.MoviePlayer).toMatch(/onHold=\{setHeld\}/);
  });

  it("lie over the film, and under Year in Film's words, which scroll", () => {
    const chrome = movie.StoryChrome;
    expect(chrome).toMatch(/\{zonesUnder \? zoneRow : null\}\s*<View\s+style=\{styles\.stage\}\s+pointerEvents=\{zonesUnder \? "box-none" : "auto"\}/);
    expect(chrome).toMatch(/\{overlay\}\s*\{zonesUnder \? null : zoneRow\}/);
    expect(chrome).toMatch(/g\.dy > 10 && Math\.abs\(g\.dy\) > 1\.5 \* Math\.abs\(g\.dx\) && \(mayClose\.current\?\.\(\) \?\? true\)/);
    expect(movie.MoviePlayer).not.toMatch(/zonesUnder|swipeCloses/);
    const year = movie.YearInFilm;
    expect(year).toMatch(/zonesUnder\s+swipeCloses=\{\(\) => !scrolled\.current\}/);
    expect(year).toMatch(/scrolled\.current = e\.nativeEvent\.contentOffset\.y > 0\.5;/);
    expect(year).toMatch(/bounces=\{false\}/);
    // Everything on the card but the words lets a touch through to the zones; the words take a tap by its side.
    expect(year).toMatch(/<Animated\.View style=\{\[styles\.fill, \{ opacity \}\]\} pointerEvents="box-none">/);
    // The last card's sheet gives up room at its foot for the action under it, when it has one (1.4).
    expect(year).toMatch(/<View style=\{\[styles\.sheet, \{ marginBottom: insets\.bottom \+ spacing\.xxl \+ \(acting \? ACTION_ROOM : 0\) \}\]\} pointerEvents="box-none">/);
    expect(year).toMatch(/style=\{styles\.picture\}[\s\S]{0,200}pointerEvents="none"/);
    expect(year).toMatch(/const tapWords = \(e: GestureResponderEvent\) => \(e\.nativeEvent\.pageX < width \/ 2 \? back\(\) : next\(\)\);/);
    expect(year).toMatch(/<ScrollView[\s\S]*?<Pressable onPress=\{tapWords\} accessible=\{false\} focusable=\{false\}[\s\S]*?<\/Pressable>\s*<\/ScrollView>/);
  });
});

describe("a clean screen", () => {
  it("has no grain: the layer, its tile and the script that drew it are gone", () => {
    expect(existsSync(path.join(root, "src/components/movie/Grain.tsx"))).toBe(false);
    expect(existsSync(path.join(root, "assets/movie/grain.png"))).toBe(false);
    expect(existsSync(path.join(root, "scripts/build-grain.mjs"))).toBe(false);
    expect(JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).scripts).not.toHaveProperty("build:grain");
  });

  it("lays no fuzz over Movie or Year in Film: no grain, noise, flicker, blur, haze, scanlines, light leaks or vignette", () => {
    // Every part of both, the view, the player, the cards and the chrome round them, read without its comments.
    expect(Object.keys(movie)).toEqual(expect.arrayContaining(["MovieView", "Poster", "MoviePlayer", "MovieScene", "MovieCards", "StoryChrome", "YearInFilm"]));
    for (const [name, src] of Object.entries(movie)) {
      expect(src, name).not.toMatch(/grain|noise|flicker|scanline|blur|haze|light ?leak|vignette/i);
      // No texture tiled across a screen, no picture of the app's own laid over one, no gradient or frosted glass.
      expect(src, name).not.toMatch(/resizeMode="repeat"|require\("[^"]*assets\//);
      expect(src, name).not.toMatch(/Gradient|BlurView|expo-blur|expo-linear-gradient|react-native-svg/);
    }
    // A scene is the photograph as the feed shows it: its own filter where it is not baked in, and nothing more.
    expect(movie.MovieScene).toMatch(/\{live \? <FilterOverlay filter=\{filter\} \/> : null\}/);
  });

  it("lays only the word Paused over the film's stage, on a small solid tag of the room's own dark, not a see-through shade", () => {
    const overlay = movie.MoviePlayer.match(/overlay=\{([\s\S]*?)\}\s*foreground=/)?.[1] ?? "";
    expect(overlay).toMatch(/!playing && !ending \?/);
    expect(overlay).toMatch(/>\s*Paused\s*<\/Text>/);
    expect(overlay.match(/<\w+/g)).toEqual(["<View", "<Text"]);
    // The tag is opaque and from the theme: the room's dark behind the gold, nothing translucent, no hard-coded colour.
    // Its word is the editorial page's: the typewriter's tracked capitals (centred in the tag: movie-drawn.test.ts).
    const paused = movie.MoviePlayer.match(/\bpaused: \{[^}]*\}/)?.[0] ?? "";
    expect(paused).toMatch(/fontFamily: type\.mono,/);
    expect(paused).toMatch(/letterSpacing: PAUSED_TRACKING,/);
    expect(paused).toMatch(/textTransform: "uppercase",/);
    expect(paused).toMatch(/color: colors\.gold,/);
    expect(paused).toMatch(/backgroundColor: colors\.camera,/);
    expect(paused).not.toMatch(/rgba\(|"#[0-9A-Fa-f]{3,8}"|opacity/);
    expect(movie.MoviePlayer.match(/pausedRow: \{[^}]*\}/)?.[0]).not.toMatch(/backgroundColor|opacity/);
    expect(movie.MoviePlayer).not.toMatch(/rgba\(/);
    expect(movie.MoviePlayer).toMatch(/dark: \{ flex: 1, backgroundColor: colors\.camera \}/);
    expect(movie.StoryChrome).toMatch(/root: \{ flex: 1, backgroundColor: colors\.camera \}/);
    expect(movie.YearInFilm).toMatch(/dark: \{ flex: 1, backgroundColor: colors\.camera \}/);
    expect(movie.YearInFilm).not.toMatch(/overlay=/);
  });

  it("writes one word on the poster's photograph, Documentary, in white at its foot on the left: no scrim, no band, no gradient, nothing under it", () => {
    const poster = movie.Poster;
    expect(poster).toMatch(/>\s*Documentary\s*<\/Text>/);
    for (const [name, src] of [...Object.entries(movie), ...utils.map((f) => [f, code(f)])]) {
      // 1.3.1's name for the film, spelled so that a search of the tree for it finds none.
      expect(src, name).not.toMatch(/life in photographs|R[e]wind/i);
    }
    // On the photograph: the picture, the word, and the play mark; nothing else, and nothing after its frame.
    const photo = poster.match(/<View style=\{styles\.photo\}[\s\S]*?\n {6}<\/View>/)?.[0] ?? "";
    expect(photo).toMatch(/<PhotoTile post=\{reel\.newest\}[^>]*\bmarks=\{false\}/);
    expect(photo).toMatch(/<Text style=\{styles\.word\}[^>]*>\s*Documentary\s*<\/Text>/);
    expect(photo).toMatch(/<View style=\{styles\.play\}>/);
    expect(photo.match(/<\w+/g)).toEqual(["<View", "<PhotoTile", "<Text", "<View", "<Feather"]);
    expect(poster.match(/<Text\b/g)).toHaveLength(1);
    expect(poster.slice(poster.indexOf(photo) + photo.length)).not.toMatch(/<Text|<View/);
    expect(poster).not.toMatch(/posterMeta|updatedLine/);
    // No shade anywhere: no translucent black, no gradient, no colour but the theme's.
    expect(poster).not.toMatch(/rgba\(|Gradient|"#[0-9A-Fa-f]{3,8}"/);
    // The word: the plain type (no family named, no italic, no tracking), white, at the foot on the left, inside the
    // photograph, with a soft shadow under its letters and nothing behind it.
    const word = poster.match(/\bword: \{[^}]*\{[^}]*\}[^}]*\}/)?.[0] ?? "";
    expect(word).toMatch(/^word: \{\s*\.\.\.type\.body,/);
    expect(word).toMatch(/position: "absolute",/);
    expect(word).toMatch(/left: WORD_INSET,/);
    expect(word).toMatch(/bottom: /);
    expect(word).not.toMatch(/\btop:/);
    expect(word).toMatch(/color: colors\.onPhotoWord,/);
    expect(word).toMatch(/textShadowColor: colors\.onPhotoWordShadow,/);
    expect(word).not.toMatch(/backgroundColor|opacity|fontFamily|fontStyle|letterSpacing|textTransform/);
    expect(poster).toMatch(/const WORD_INSET = spacing\.lg;/);
    // The play mark stays small, and the whole poster is still the one button.
    expect(poster).toMatch(/<Feather name="play" size=\{14\}/);
    expect(poster.match(/<Pressable\b/g)).toHaveLength(1);
  });
});
