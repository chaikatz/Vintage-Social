import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { colors, radii, spacing, type } from "@/theme";
import { useReducedMotion } from "@/utils/useReducedMotion";
import { yearCardWords, type YearCard, type YearInFilm as YearData } from "@/utils/yearInFilm";
import { PhotoTile } from "../PhotoGrid";
import { StoryChrome } from "./StoryChrome";
import type { PostRow } from "@/types/db";

/** Below this much room, the card keeps its words and leaves the picture out. */
const PICTURE_MIN = 96;
/** The picture's mount: paper this wide round it, and a hairline. */
const MOUNT = 10;

/**
 * Year in Film: a few cards about what you posted in a year, on your own
 * Movie in December and January. Tapped through at your own pace, as the
 * prototype has it: the right for the next (the last closes), the left
 * for the one before; swipe down or the close control to leave. Worked
 * out from the photographs the profile already holds (src/utils/yearInFilm.ts);
 * nothing about it is kept.
 *
 * Each card is a sheet of paper in the dark room: a kicker, a headline,
 * a line or a short list, and a photograph of the year at the foot. At
 * the largest text sizes the words scroll, and the picture gives way
 * before a word is cut.
 */
export function YearInFilm({ data, visible, onClose }: { data: YearData<PostRow> | null; visible: boolean; onClose: () => void }) {
  const open = visible && data != null && data.cards.length > 0;
  // Gone from under it (the season ended, the photographs changed): the profile is told, so it does not open again by itself.
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !open) onClose();
    was.current = open;
  }, [open, onClose]);
  if (!open) return null;
  return (
    <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose}>
      <Cards data={data} onClose={onClose} />
    </Modal>
  );
}

function Cards({ data, onClose }: { data: YearData<PostRow>; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const now = useMemo(() => new Date(), []);
  const [at, setAt] = useState(0);
  const i = Math.min(at, data.cards.length - 1);
  const card = data.cards[i];
  const words = yearCardWords(card, data.year, now);
  const last = i >= data.cards.length - 1;
  const next = () => (last ? onClose() : setAt(i + 1));
  const back = () => setAt(Math.max(0, i - 1));
  const bars = { count: data.cards.length, fills: data.cards.map((_, j) => (j <= i ? 1 : 0)), current: null };

  return (
    <View style={styles.dark}>
      <StatusBar hidden />
      <StoryChrome
        bars={bars}
        closeLabel="Close Year in Film"
        onClose={onClose}
        zones={[
          { flex: 1, label: "Previous card", onPress: back },
          { flex: 1, label: last ? "Close Year in Film" : "Next card", onPress: next },
        ]}
        stage={{
          label: "Year in Film",
          value: words.spoken,
          hint: "Swipe up or down to move through the cards.",
          onIncrement: () => setAt(Math.min(data.cards.length - 1, i + 1)),
          onDecrement: back,
        }}
        keys={{ next, back }}
      >
        <FadeIn key={i} ms={still ? 300 : 600}>
          <View style={[styles.sheet, { marginBottom: insets.bottom + spacing.xxl }]}>
            <ScrollView style={styles.words} contentContainerStyle={styles.wordsInner} scrollEnabled showsVerticalScrollIndicator={false}>
              <Text style={styles.kicker} maxFontSizeMultiplier={2}>
                {words.kicker}
              </Text>
              <Text style={styles.headline} maxFontSizeMultiplier={1.5}>
                {words.headline}
              </Text>
              {words.body ? (
                <Text style={styles.body} maxFontSizeMultiplier={2}>
                  {words.body}
                </Text>
              ) : null}
              {words.list.length > 0 ? (
                <View style={styles.list}>
                  {words.list.map((row, j) => (
                    <View key={j} style={styles.row}>
                      <Text style={styles.left} maxFontSizeMultiplier={2}>
                        {row.left}
                      </Text>
                      {row.right ? (
                        <Text style={styles.right} maxFontSizeMultiplier={2}>
                          {row.right}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : null}
            </ScrollView>
            <Picture post={pictureOf(card)} />
          </View>
        </FadeIn>
      </StoryChrome>
    </View>
  );
}

function pictureOf(card: YearCard<PostRow>): PostRow {
  return card.kind === "oldest" ? card.post : card.picture;
}

/** The card's photograph, in whatever room the words leave; none when that is too little. */
function Picture({ post }: { post: PostRow }) {
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const inner = { width: room.width - (MOUNT + 1) * 2, height: room.height - (MOUNT + 1) * 2 };
  return (
    <View
      style={styles.picture}
      onLayout={(e) => setRoom({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {room.height >= PICTURE_MIN && inner.width > 0 ? (
        <View style={styles.mount} pointerEvents="none">
          <PhotoTile post={post} size={inner.width} height={inner.height} full onPress={() => undefined} />
        </View>
      ) : null}
    </View>
  );
}

function FadeIn({ ms, children }: { ms: number; children: React.ReactNode }) {
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const fade = Animated.timing(opacity, { toValue: 1, duration: ms, useNativeDriver: true });
    fade.start();
    return () => fade.stop();
  }, [opacity, ms]);
  return <Animated.View style={[styles.fill, { opacity }]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  dark: { flex: 1, backgroundColor: colors.camera },
  fill: { flex: 1 },
  sheet: {
    flex: 1,
    marginHorizontal: 22,
    marginTop: spacing.lg,
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 22,
    borderRadius: radii.sm,
    backgroundColor: colors.paperRaised,
  },
  words: { flexGrow: 0, flexShrink: 1 },
  wordsInner: { paddingBottom: spacing.sm },
  kicker: {
    fontFamily: type.mono,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 2.6,
    textTransform: "uppercase",
    color: colors.accent,
  },
  headline: { fontFamily: type.serif, fontSize: 30, lineHeight: 34, color: colors.ink, marginTop: 14 },
  body: { fontSize: 16, lineHeight: 22, color: colors.inkSoft, marginTop: spacing.md },
  list: { marginTop: spacing.lg },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    flexWrap: "wrap",
    gap: spacing.sm,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  left: { flexShrink: 1, fontFamily: type.serif, fontSize: 17, lineHeight: 22, color: colors.ink },
  right: { fontFamily: type.mono, fontSize: 12, lineHeight: 17, color: colors.inkSoft },
  picture: { flex: 1, flexShrink: 1, minHeight: 0, marginTop: spacing.lg },
  mount: {
    flex: 1,
    padding: MOUNT,
    backgroundColor: colors.paperRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
