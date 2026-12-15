import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  PixelRatio,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import Feather from "@expo/vector-icons/Feather";
import { Screen } from "@/components/Screen";
import { Button } from "@/components/Button";
import { Choice } from "@/components/Choice";
import { EmptyState } from "@/components/EmptyState";
import { LoadFailed } from "@/components/LoadFailed";
import { PhotoTile } from "@/components/PhotoGrid";
import { readState } from "@/components/readState";
import { YearStoryFrame } from "@/components/share/YearStoryFrame";
import { colors, radii, spacing, type } from "@/theme";
import { fetchUserPosts } from "@/api/posts";
import { useEraEdits } from "@/hooks/useEraEdits";
import { useSession } from "@/providers/SessionProvider";
import { showAlert } from "@/utils/alert";
import { isDemoMode } from "@/lib/env";
import { canShareYear, captureFrame, clearYearFiles, shareFiles } from "@/utils/exportPost";
import { waitForSheet } from "@/utils/shareSheet";
import { showsMemberNumber } from "@/utils/membership";
import { sharesOutside } from "@/utils/shareOutside";
import { shortDate } from "@/utils/time";
import { yearInFilm, yearInFilmYear, type YearInFilm } from "@/utils/yearInFilm";
import {
  FIXED_FRAMES,
  YEAR_SHARE_DEFAULTS,
  YEAR_SHARE_LINES,
  framesToShare,
  ownRows,
  printPost,
  printingLabel,
  shareAllLabel,
  sheetLine,
  stillOwnIds,
  yearShareFileName,
  yearShareFrames,
  yearShareSpoken,
  yearShareWords,
  type YearFrame,
  type YearFrameKind,
  type YearShareMember,
  type YearShareOptions,
} from "@/utils/yearShare";
import { captureSize } from "@/utils/yearShareLayout";
import type { ExportPaper } from "@/utils/exportLayout";
import type { PostRow } from "@/types/db";

// A row that breaks this sheet breaks only the sheet, with the way back on its page,
// as a sheet's header has none (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/** How long a picture may take to draw before it is drawn again, once. */
const READY_MS = 10_000;
/** Between two pictures in the preview. */
const GAP = 14;

/**
 * What the pictures of one share are drawn from: the screen as it was at
 * the tap. The set is fixed then, and so is its drawing: the screen holds
 * still while they are made, and even a change that got through would
 * reach none of them.
 */
type Drawn = {
  options: YearShareOptions;
  paper: ExportPaper;
  member: YearShareMember;
  data: YearInFilm<PostRow>;
};

/**
 * Share your year: Year in Film as a few still pictures, made on the phone
 * from your own photographs, each as a print, and handed to the phone's
 * share sheet in one go. Opened only from the last card of Year in Film
 * on your own profile (app/(tabs)/profile.tsx), in December and January.
 *
 * Only your own. The photographs are the profile's own read of your posts
 * (fetchUserPosts, under the same key), checked again in src/utils/yearShare.ts,
 * read once more just before the pictures are made, and checked a last
 * time as the share begins. A photograph appears only as its print
 * (YearStoryFrame, through ExportCard). No tags, likes, comments or
 * captions are read for it, and nothing about the share is noted, copied
 * or kept: the pictures are deleted from the phone when the share sheet
 * closes, and again when this screen next opens.
 *
 * The preview is the pictures themselves, smaller; each is captured alone,
 * off screen, at 1080 × 1920 pixels, so what is shared is what was seen.
 * While they are made, the screen holds still: the switches, the paper,
 * Leave out and Change are off, and the sheet cannot be swiped away.
 * On the web and in the demo the preview works and nothing is shared.
 */
export default function YearShare() {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const { session, profile } = useSession();
  const userId = session?.user?.id ?? "";
  const today = new Date().toDateString();
  const year = useMemo(() => yearInFilmYear(new Date(today)), [today]);

  // The profile's own read of your photographs, and your eras as you arranged them.
  const posts = useQuery({
    queryKey: ["user-posts", userId],
    queryFn: () => fetchUserPosts(userId),
    enabled: Boolean(userId),
  });
  const eraEdits = useEraEdits(userId);
  const read = readState(posts, eraEdits);

  const [paper, setPaper] = useState<ExportPaper>("darkroom");
  const [places, setPlaces] = useState(YEAR_SHARE_DEFAULTS.places);
  const [stamps, setStamps] = useState(YEAR_SHARE_DEFAULTS.stamps);
  const [left, setLeft] = useState<YearFrameKind[]>([]);
  const [swaps, setSwaps] = useState<YearShareOptions["swaps"]>({});
  const [at, setAt] = useState(0);
  const [changing, setChanging] = useState<YearFrameKind | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  // From the tap until the share is over: the screen holds still.
  const [busy, setBusy] = useState(false);
  // The one picture drawn off screen for its capture, mounted afresh for each try, drawn as the tap found the screen.
  const [capturing, setCapturing] = useState<{ frame: YearFrame<PostRow>; key: string; from: Drawn } | null>(null);
  const captureView = useRef<View>(null);
  const whenReady = useRef<(() => void) | null>(null);
  // Checked and set in the tap itself, as Share outside does: a second tap makes nothing.
  const sharing = useRef(false);
  // The latest share: a sheet that answers late deletes the pictures only if no later share has made its own.
  const lastShare = useRef(0);
  // Closed while the pictures were made: no more of them, no share sheet, and no alert over the profile.
  const mounted = useRef(true);
  const navigation = useNavigation();

  // Whatever an earlier visit left behind goes when the screen opens, and what this one makes when it closes.
  useEffect(() => {
    clearYearFiles();
    return () => clearYearFiles();
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // The sheet is not swiped away while its pictures are made. Set here, whichever of the screen's states is drawn.
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !busy });
  }, [navigation, busy]);

  const options: YearShareOptions = useMemo(() => ({ places, stamps, left, swaps }), [places, stamps, left, swaps]);
  const data = useMemo(
    () => (year == null ? null : yearInFilm(ownRows(posts.data, userId), eraEdits.data?.edits, year)),
    [year, posts.data, userId, eraEdits.data],
  );
  const frames = useMemo(() => yearShareFrames(data, posts.data, userId, options), [data, posts.data, userId, options]);
  const member: YearShareMember = useMemo(
    () => ({ username: profile?.username ?? "", memberNo: profile?.member_no, showMemberNo: showsMemberNumber(profile) }),
    [profile],
  );
  const drawn = useMemo(
    () =>
      data
        ? frames.map((f, i) => {
            const words = yearShareWords(f.kind, data, options, member);
            return {
              frame: f,
              words,
              print: f.post ? printPost(f.post, options, member.username) : null,
              spoken: yearShareSpoken(words, f.kind, i + 1, frames.length, Boolean(f.post), f.left),
            };
          })
        : [],
    [data, frames, options, member],
  );

  // Both ends: an overscroll past the first picture is not a picture before it.
  const i = Math.max(0, Math.min(at, drawn.length - 1));
  const current = drawn[i];
  const toShare = framesToShare(frames);
  const able = canShareYear();
  const size = captureSize(PixelRatio.get());
  // The preview: about 70% of the width, never so tall that the controls are out of reach.
  const previewWidth = Math.round(Math.min(screenWidth * 0.7, screenHeight * 0.56 * (9 / 16)));
  const step = previewWidth + GAP;

  const leaveOut = (kind: YearFrameKind, out: boolean) => {
    if (FIXED_FRAMES.has(kind) || sharing.current) return;
    setLeft((was) => (out ? [...was.filter((k) => k !== kind), kind] : was.filter((k) => k !== kind)));
  };
  const change = (kind: YearFrameKind, id: string) => {
    if (sharing.current) return;
    setSwaps((was) => ({ ...was, [kind]: id }));
    setChanging(null);
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.max(0, Math.min(Math.round(e.nativeEvent.contentOffset.x / step), drawn.length - 1));
    if (next !== at) {
      setAt(next);
      setChanging(null);
    }
  };

  /** Mount one picture alone, off screen; wait for it to draw and two frames more; capture it. One more try if it does not draw. */
  const captureOne = async (frame: YearFrame<PostRow>, index: number, from: Drawn): Promise<string> => {
    for (let attempt = 0; ; attempt++) {
      const ready = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          whenReady.current = null;
          reject(new Error("The picture did not draw"));
        }, READY_MS);
        whenReady.current = () => {
          clearTimeout(timer);
          whenReady.current = null;
          resolve();
        };
      });
      setCapturing({ frame, key: `${frame.kind}-${index}-${attempt}`, from });
      try {
        await ready;
        await nextFrame();
        await nextFrame();
        return await captureFrame(captureView, size, yearShareFileName(from.data.year, index));
      } catch (err) {
        if (attempt >= 1 || !mounted.current) throw err;
      }
    }
  };

  const share = async (only?: YearFrameKind) => {
    // Never anyone else's photograph, whatever drew the button (src/utils/shareOutside.ts).
    if (!userId || !frames.every((f) => !f.post || sharesOutside(f.post, userId))) return;
    if (!able || !data) return;
    if (sharing.current) return;
    sharing.current = true;
    const run = ++lastShare.current;
    // The set is the pictures as they are at this tap, and each is drawn from the same moment.
    const from: Drawn = { options, paper, member, data };
    setBusy(true);
    setChanging(null);
    let keepFiles = false;
    try {
      // Read again: a photograph deleted, or removed, since the preview was drawn drops out.
      // A read that failed keeps the rows it had: nothing is shared from those, and the failure is said.
      const fresh = await posts.refetch();
      const still = stillOwnIds(fresh, userId);
      if (!still) throw new Error("The posts could not be read again");
      const set = toShare.filter((f) => (only ? f.kind === only : true)).filter((f) => !f.post || still.has(f.post.id));
      if (set.length === 0) throw new Error("Nothing left to share");
      clearYearFiles();
      const uris: string[] = [];
      for (let n = 0; n < set.length; n++) {
        if (!mounted.current) return;
        const label = printingLabel(n + 1, set.length);
        setStage(label);
        AccessibilityInfo.announceForAccessibility(label);
        uris.push(await captureOne(set[n], n, from));
      }
      setCapturing(null);
      setStage(null);
      if (!mounted.current) return;
      // Held only until the sheet is up, as the app's other sheets are (src/utils/shareSheet.ts): a sheet
      // that never answers must not keep the screen, and its swipe, for good.
      let settled = false;
      const sheet = shareFiles(uris).finally(() => {
        settled = true;
      });
      await waitForSheet(sheet);
      if (!settled) {
        // The screen is given back; the pictures go only when the sheet answers, never from under it.
        keepFiles = true;
        const clearMine = () => {
          if (lastShare.current === run) clearYearFiles();
        };
        sheet.then(clearMine, clearMine);
      }
    } catch {
      // Said only while the screen is there: closed, it has nothing to say over the profile.
      if (mounted.current) showAlert(YEAR_SHARE_LINES.failedTitle, YEAR_SHARE_LINES.failedBody);
    } finally {
      // Whatever was chosen in the sheet, or if it never opened: the pictures go (once it has answered).
      if (!keepFiles) clearYearFiles();
      setCapturing(null);
      setStage(null);
      setBusy(false);
      sharing.current = false;
    }
  };

  // Out of season, before the year has three posts, or with no year at all.
  if (year == null || (read !== "waiting" && read !== "failed" && !data)) {
    return (
      <Screen>
        <EmptyState title="Share your year" body={year == null ? YEAR_SHARE_LINES.outOfSeason : YEAR_SHARE_LINES.tooFew} />
      </Screen>
    );
  }
  if (read === "failed") {
    return (
      <Screen>
        <LoadFailed
          what="your year"
          onRetry={() => {
            posts.refetch();
            eraEdits.refetch();
          }}
        />
      </Screen>
    );
  }
  if (!data || !current || !profile) {
    return (
      <Screen>
        <View style={styles.waiting}>
          <ActivityIndicator color={colors.inkFaint} />
        </View>
      </Screen>
    );
  }

  const frame = current.frame;
  const fixed = FIXED_FRAMES.has(frame.kind);
  const actions = [
    ...(fixed ? [] : [frame.left ? { name: "putBack", label: "Put back" } : { name: "leaveOut", label: "Leave out" }]),
    ...(frame.choices.length > 1 && !frame.left ? [{ name: "change", label: "Change" }] : []),
  ];

  return (
    <View style={styles.root}>
      <Screen scroll padded={false}>
      <View style={styles.previewBox}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={step}
          decelerationRate="fast"
          disableIntervalMomentum
          scrollEventThrottle={32}
          onScroll={onScroll}
          contentContainerStyle={{ paddingHorizontal: (screenWidth - previewWidth) / 2, gap: GAP }}
        >
          {drawn.map((d, n) => (
            <View
              key={d.frame.kind}
              style={[styles.previewShadow, d.frame.left && styles.leftOut]}
              accessible
              accessibilityRole="image"
              accessibilityLabel={d.spoken}
              accessibilityActions={n === i && !busy ? actions : []}
              onAccessibilityAction={(e) => {
                const name = e.nativeEvent.actionName;
                if (name === "leaveOut") leaveOut(d.frame.kind, true);
                else if (name === "putBack") leaveOut(d.frame.kind, false);
                else if (name === "change") setChanging(d.frame.kind);
              }}
            >
              <YearStoryFrame
                kind={d.frame.kind}
                words={d.words}
                post={d.print}
                paper={paper}
                width={previewWidth}
                memberNo={member.memberNo}
                showMemberNo={member.showMemberNo}
              />
              {d.frame.left ? (
                <View style={styles.leftMark} pointerEvents="none">
                  <Text style={styles.leftText} allowFontScaling={false}>
                    Left out
                  </Text>
                </View>
              ) : null}
            </View>
          ))}
        </ScrollView>
        <Text style={styles.count} maxFontSizeMultiplier={2} accessibilityElementsHidden importantForAccessibility="no">
          {`${i + 1} of ${drawn.length}`}
        </Text>
        <View style={styles.frameActions}>
          {fixed ? null : (
            <Pressable
              onPress={() => leaveOut(frame.kind, !frame.left)}
              disabled={busy}
              hitSlop={8}
              accessibilityRole="button"
              style={[styles.frameAction, busy && styles.held]}
            >
              <Text style={styles.frameActionText} maxFontSizeMultiplier={2}>
                {frame.left ? "Put back" : "Leave out"}
              </Text>
            </Pressable>
          )}
          {frame.choices.length > 1 && !frame.left ? (
            <Pressable
              onPress={() => setChanging(changing === frame.kind ? null : frame.kind)}
              disabled={busy}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityState={{ expanded: changing === frame.kind, disabled: busy }}
              style={[styles.frameAction, busy && styles.held]}
            >
              <Text style={styles.frameActionText} maxFontSizeMultiplier={2}>
                Change
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {changing && changing === frame.kind && !busy ? (
        <ChangeGrid frame={frame} onPick={(id) => change(frame.kind, id)} width={screenWidth - spacing.lg * 2} />
      ) : null}

      <View style={styles.controls}>
        <Choice<ExportPaper>
          label="Paper"
          value={paper}
          onChange={setPaper}
          disabled={busy}
          options={[
            ["darkroom", "Dark"],
            ["paper", "Light"],
          ]}
        />
        <View style={styles.setting}>
          <View style={styles.settingText}>
            <Text style={styles.settingLabel} maxFontSizeMultiplier={2}>
              Places
            </Text>
            <Text style={styles.settingHint} maxFontSizeMultiplier={2}>
              {places ? YEAR_SHARE_LINES.placesOnHint : YEAR_SHARE_LINES.placesHint}
            </Text>
          </View>
          <Switch
            value={places}
            onValueChange={setPlaces}
            disabled={busy}
            accessibilityLabel="Places"
            accessibilityHint={YEAR_SHARE_LINES.placesHint}
            trackColor={{ true: colors.accent, false: colors.borderStrong }}
            thumbColor={places ? colors.paperRaised : colors.knob}
          />
        </View>
        <View style={styles.setting}>
          <View style={styles.settingText}>
            <Text style={styles.settingLabel} maxFontSizeMultiplier={2}>
              Date stamps
            </Text>
            <Text style={styles.settingHint} maxFontSizeMultiplier={2}>
              {stamps ? YEAR_SHARE_LINES.stampsHint : YEAR_SHARE_LINES.stampsOffHint}
            </Text>
          </View>
          <Switch
            value={stamps}
            onValueChange={setStamps}
            disabled={busy}
            accessibilityLabel="Date stamps"
            accessibilityHint={YEAR_SHARE_LINES.stampsHint}
            trackColor={{ true: colors.accent, false: colors.borderStrong }}
            thumbColor={stamps ? colors.paperRaised : colors.knob}
          />
        </View>

        <Text style={styles.line} maxFontSizeMultiplier={2}>
          {YEAR_SHARE_LINES.what}
        </Text>
        <Text style={styles.line} maxFontSizeMultiplier={2}>
          {YEAR_SHARE_LINES.who}
        </Text>

        {able ? (
          <>
            <Button
              title={stage ?? shareAllLabel(toShare.length)}
              onPress={() => share()}
              disabled={busy || toShare.length === 0}
            />
            <Button
              title="Share this one"
              variant="secondary"
              onPress={() => share(frame.kind)}
              disabled={busy || frame.left}
            />
            <Text style={styles.note} maxFontSizeMultiplier={2}>
              {sheetLine(toShare.length)}
            </Text>
          </>
        ) : (
          // The web, and the demo, whose photographs are not a member's own: the preview alone.
          <Text style={styles.note} maxFontSizeMultiplier={2}>
            {Platform.OS === "ios" && isDemoMode() ? YEAR_SHARE_LINES.demo : YEAR_SHARE_LINES.web}
          </Text>
        )}
        <View style={styles.hintRow}>
          <Feather name="lock" size={11} color={colors.inkFaint} />
          <Text style={styles.hint} maxFontSizeMultiplier={2}>
            {YEAR_SHARE_LINES.lock}
          </Text>
        </View>
      </View>
      </Screen>

      {/* The one being captured: full size, alone, out of sight, outside the scrolling page as Share outside's is, drawn from the tap's moment alone. */}
      {capturing ? (
        <View style={styles.offscreen} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View ref={captureView} collapsable={false} key={capturing.key}>
            <YearStoryFrame
              kind={capturing.frame.kind}
              words={yearShareWords(capturing.frame.kind, capturing.from.data, capturing.from.options, capturing.from.member)}
              post={capturing.frame.post ? printPost(capturing.frame.post, capturing.from.options, capturing.from.member.username) : null}
              paper={capturing.from.paper}
              width={size.width}
              memberNo={capturing.from.member.memberNo}
              showMemberNo={capturing.from.member.showMemberNo}
              onReady={() => whenReady.current?.()}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** The photographs a picture may change to: its own, photographs before films, none that another picture holds. */
function ChangeGrid({ frame, onPick, width }: { frame: YearFrame<PostRow>; onPick: (id: string) => void; width: number }) {
  const columns = 4;
  const tile = Math.floor((width - spacing.xs * (columns - 1)) / columns);
  return (
    <View style={styles.change}>
      <Text style={styles.changeTitle} maxFontSizeMultiplier={2}>
        A photograph for this picture
      </Text>
      <View style={styles.changeGrid}>
        {frame.choices.map((p) => {
          const on = p.id === frame.post?.id;
          const said = `${p.media_type === "video" ? "Film" : "Photograph"} posted ${shortDate(p.created_at)}`;
          return (
            <View key={p.id} style={[styles.changeTile, on && styles.changeTileOn]}>
              <PhotoTile
                post={p}
                size={tile}
                onPress={() => onPick(p.id)}
                accessibilityLabel={on ? `${said}, chosen` : said}
                accessibilityHint="Puts it on this picture."
              />
            </View>
          );
        })}
      </View>
    </View>
  );
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper },
  waiting: { flex: 1, alignItems: "center", justifyContent: "center" },
  // The page's paper, not the sunken well: each picture is drawn on its paper's well (exportPalette(paper).well),
  // and a well behind them lost their edges. The same two shades as Share outside's card on its box, the other way round.
  previewBox: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    backgroundColor: colors.paper,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    alignItems: "stretch",
  },
  previewShadow: {
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  leftOut: { opacity: 0.35 },
  leftMark: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
  leftText: {
    fontFamily: type.mono,
    fontSize: 11,
    letterSpacing: 2.4,
    textTransform: "uppercase",
    color: colors.ink,
    backgroundColor: colors.paperRaised,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  count: {
    alignSelf: "center",
    marginTop: spacing.md,
    fontFamily: type.mono,
    fontSize: 11,
    letterSpacing: 1.6,
    color: colors.inkSoft,
  },
  frameActions: { flexDirection: "row", justifyContent: "center", gap: spacing.xl, marginTop: spacing.sm, minHeight: 28 },
  frameAction: { paddingVertical: spacing.xs, paddingHorizontal: spacing.sm },
  held: { opacity: 0.4 },
  frameActionText: {
    fontFamily: type.mono,
    fontSize: 11,
    letterSpacing: 2.4,
    textTransform: "uppercase",
    color: colors.accent,
  },
  change: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.sm },
  changeTitle: { ...type.label },
  changeGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  changeTile: { borderWidth: 2, borderColor: "transparent", borderRadius: radii.sm, overflow: "hidden" },
  changeTileOn: { borderColor: colors.accent },
  controls: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, gap: spacing.md },
  setting: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  settingText: { flex: 1, gap: 2 },
  settingLabel: { fontSize: 15, color: colors.ink },
  settingHint: { ...type.caption, fontSize: 12 },
  line: { ...type.caption },
  note: { ...type.caption, fontSize: 12, textAlign: "center" },
  hintRow: { flexDirection: "row", alignItems: "center", gap: 6, justifyContent: "center" },
  hint: { ...type.caption, fontSize: 12 },
  offscreen: { position: "absolute", left: -4000, top: 0 },
});
