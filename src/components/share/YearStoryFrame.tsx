import React, { useCallback, useMemo, useRef } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { type } from "@/theme";
import { ExportCard, exportPalette } from "@/components/ExportCard";
import { mediaUrl } from "@/api/media";
import { exportLabelText, printRatio, type ExportPaper } from "@/utils/exportLayout";
import { frameLayout, printPlace, type Box, type TextBox } from "@/utils/yearShareLayout";
import type { PrintPost, YearFrameKind, YearShareWords } from "@/utils/yearShare";

/** The carved V's still, for each paper: espresso on the light, white on the dark. */
const MARK = require("../../../assets/brand/mark-v.png");
const MARK_ON_DARK = require("../../../assets/brand/mark-v-dark.png");

interface Props {
  kind: YearFrameKind;
  words: YearShareWords;
  /** The photograph, as printPost gives it; null on a picture of words alone. */
  post: PrintPost | null;
  paper: ExportPaper;
  /** The picture's width in points; its height is 16:9 of it. */
  width: number;
  /** The member's number, and whether they show it: the print's label follows their choice. */
  memberNo: number | null | undefined;
  showMemberNo: boolean;
  /** Everything on it has drawn (its print's photograph and the V): a capture will not be blank. Called once. */
  onReady?: () => void;
}

/**
 * One Share your year picture, 9:16, as it is shared: the same component
 * is the preview on screen and, drawn alone off screen at 1080 pixels
 * wide, the picture captured, so what is shared is what was seen.
 *
 * A photograph is drawn here only as its print: through ExportCard, the
 * 1.2 print, never by an image of its own. The only other image is the
 * carved V on the end picture. Every word keeps the picture's own size,
 * whatever text size the phone is set to (allowFontScaling={false}), as a
 * print's label does: it is a picture of the output, measured by
 * yearShareLayout. No grain and nothing moves.
 */
export function YearStoryFrame({ kind, words, post, paper, width, memberNo, showMemberNo, onReady }: Props) {
  const L = useMemo(() => frameLayout(kind, words, width), [kind, words, width]);
  const c = exportPalette(paper);

  // The print's photograph, or a film's poster, as Share outside prints it.
  const source = useMemo(() => {
    if (!post) return null;
    if (post.media_type === "video") return mediaUrl("thumbnails", post.thumb_path);
    return mediaUrl("media", post.media_path) ?? mediaUrl("thumbnails", post.thumb_path);
  }, [post]);
  const print = useMemo(() => {
    if (!post || !L.band) return null;
    const ratio = printRatio(post.width, post.height);
    const { placeLines } = exportLabelText(post, memberNo, showMemberNo);
    return printPlace(ratio, L.band, placeLines);
  }, [post, L.band, memberNo, showMemberNo]);

  // Ready once each image it waits for has drawn: the print's (unless it has nothing to draw) and
  // the V's; a picture of words alone, once it is laid out. A capture mounts each picture afresh.
  const waiting = useRef({ print: Boolean(print && source), mark: Boolean(L.mark) });
  const told = useRef(false);
  const ready = useRef(onReady);
  ready.current = onReady;
  const settle = useCallback((part?: "print" | "mark") => {
    if (part) waiting.current[part] = false;
    if (told.current || waiting.current.print || waiting.current.mark) return;
    told.current = true;
    ready.current?.();
  }, []);

  return (
    <View
      style={{ width: L.width, height: L.height, backgroundColor: c.well, overflow: "hidden" }}
      collapsable={false}
      onLayout={() => settle()}
    >
      {L.rules.map((r, i) => (
        <View key={`rule-${i}`} style={[styles.abs, rect(r), { backgroundColor: c.rule }]} />
      ))}
      {L.texts.map((t, i) => (
        <Text
          key={`text-${i}`}
          allowFontScaling={false}
          numberOfLines={t.lines}
          ellipsizeMode="tail"
          style={[styles.abs, rect(t), textStyle(t), { color: tone(t, c) }]}
        >
          {t.text}
        </Text>
      ))}
      {post && print ? (
        <View style={[styles.abs, rect(print)]} collapsable={false}>
          <ExportCard
            post={post}
            source={source}
            format="print"
            paper={paper}
            width={print.width}
            memberNo={memberNo}
            showMemberNo={showMemberNo}
            onReady={() => settle("print")}
          />
        </View>
      ) : null}
      {L.mark ? (
        <Image
          source={paper === "darkroom" ? MARK_ON_DARK : MARK}
          style={[styles.abs, rect(L.mark)]}
          contentFit="contain"
          cachePolicy="memory-disk"
          onLoad={() => settle("mark")}
        />
      ) : null}
    </View>
  );
}

function rect(r: Box) {
  return { left: r.x, top: r.y, width: r.width, height: r.height };
}

function textStyle(t: TextBox) {
  return {
    fontFamily: t.face === "mono" ? type.mono : type.serif,
    fontStyle: t.face === "italic" ? ("italic" as const) : ("normal" as const),
    fontSize: t.size,
    lineHeight: t.lineHeight,
    letterSpacing: t.spacing,
    textAlign: t.align,
  };
}

function tone(t: TextBox, c: ReturnType<typeof exportPalette>): string {
  if (t.tone === "accent") return c.accent;
  if (t.tone === "soft") return c.inkSoft;
  if (t.tone === "faint") return c.inkFaint;
  return c.ink;
}

const styles = StyleSheet.create({
  abs: { position: "absolute" },
});
