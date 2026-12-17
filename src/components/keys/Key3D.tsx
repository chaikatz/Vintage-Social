import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Platform, StyleSheet, View, useColorScheme, type DimensionValue, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { KEY3D_HTML } from "./key3dHtml.generated";

/** The gold key's still: shown where the turning key cannot be drawn. */
const STILL = require("../../../assets/brand/key.png");

/** How long to give the page to draw the key before settling for the still. */
const GIVE_UP_MS = 6000;

/**
 * The box the key reads best in, width to height. The page frames the key
 * to any box, at its full length as it turns and with its shadow under it;
 * in a box this shape it fills the width, as in the owner's design.
 */
export const KEY3D_ASPECT = 1.7;

/** The key's edges, left and right, top and bottom, as fractions of what it is drawn in. */
interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Where the key stands in the page's first frame, as fractions of its box:
 * the page frames it alike in any box of this shape (4.9 by 2.9 at the
 * key, turned -0.3 to start; assets/key3d/key.html), measured from its
 * render with and without the shadow.
 */
export const KEY_IN_FRAME: Bounds = { left: 0.155, right: 0.884, top: 0.243, bottom: 0.658 };

/** Where the key stands in the still (assets/brand/key.png, 1320 by 400), as fractions of the picture: its ink. */
export const KEY_IN_STILL: Bounds = { left: 0.1333, right: 0.9091, top: 0.1275, bottom: 0.985 };

/**
 * The still's place in the box, as fractions of it: scaled and set so the
 * key in it lies on the key in the page's first frame. So the still waits
 * exactly where the turning key will appear, and the one dissolves into
 * the other in place rather than as two keys, one over the other.
 */
export function stillFrame(frame: Bounds = KEY_IN_FRAME, still: Bounds = KEY_IN_STILL) {
  const width = (frame.right - frame.left) / (still.right - still.left);
  const height = (frame.bottom - frame.top) / (still.bottom - still.top);
  return { left: frame.left - still.left * width, top: frame.top - still.top * height, width, height };
}

const percent = (fraction: number) => `${Math.round(fraction * 10000) / 100}%` as DimensionValue;
const STILL_FRAME = stillFrame();

/**
 * The only page the web view may show: the inline page itself, which iOS
 * loads as about:blank. It has no links and loads nothing, so nothing ever
 * asks to go elsewhere; if anything did, it would be refused here.
 */
const ONLY_THIS_PAGE = ["about:blank"];
const staysOnThisPage = (request: { url: string }) => request.url === "about:blank";

/** The Nº the page is cut for: a whole number from 1, or null for anything else. */
function pageNumber(keyNo: number): number | null {
  return Number.isSafeInteger(keyNo) && keyNo >= 1 ? keyNo : null;
}

/**
 * The member's own gold key, turning slowly, as the owner designed it
 * (assets/key3d/key.html, bundled as KEY3D_HTML by scripts/key3d-html.mjs):
 * the gold bezel and its black ceramic window with the gold V, the bit
 * cut from their number, and the number itself engraved on the caseback,
 * seen when the key is turned. A finger turns it; it carries on a little
 * and settles back into its slow turn. With Reduce Motion on, it is still
 * until it is turned.
 *
 * It is drawn in a transparent web view, so the app's own page shows
 * round it: the soft shadow under the key is drawn on paper and left out
 * on the black page, where it would only be a smudge. The page fetches
 * nothing and cannot be navigated away from. While the page draws the key,
 * the still of the key holds its place, exactly where the turning key will
 * stand, so there is never an empty space where the key will be; once the
 * page says the key is drawn, the turning key fades in over it, and the
 * still goes as the key is fully there. Where WebGL is unavailable or
 * lost, or the page has not drawn within a few seconds, the still stays.
 * A number that is not a whole number from 1 shows the still, never
 * another member's Nº.
 */
export function Key3D({ keyNo, style }: { keyNo: number; style?: StyleProp<ViewStyle> }) {
  const scheme = useColorScheme();
  const onBlack = Platform.OS === "ios" && scheme === "dark";
  const n = pageNumber(keyNo);
  // Which page is showing: a new number or a change of appearance loads it afresh.
  const page = n === null ? null : `${n}:${onBlack ? "black" : "paper"}`;
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const ready = page !== null && readyFor === page;
  // The still alone, with no page drawing behind it: no number to cut, or a page that could not draw.
  const onlyStill = page === null || failed;
  // The turning key's opacity. The still under it stays whole while the key comes up over it, in the same place, so
  // the key never dims on the way (two halves over each other would), and goes once the key is fully up: before it
  // turns away from the still's pose.
  const opacity = useRef(new Animated.Value(0)).current;
  const stillOpacity = useMemo(() => opacity.interpolate({ inputRange: [0, 0.99, 1], outputRange: [1, 1, 0] }), [opacity]);

  useEffect(() => {
    if (!ready) {
      opacity.setValue(0);
      return;
    }
    Animated.timing(opacity, { toValue: 1, duration: 400, useNativeDriver: true }).start();
  }, [ready, opacity]);

  useEffect(() => {
    if (onlyStill || ready) return;
    const t = setTimeout(() => setFailed(true), GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [onlyStill, ready, page]);

  const onMessage = (e: WebViewMessageEvent) => {
    const said = e.nativeEvent.data;
    if (said === "ready") setReadyFor(page);
    else if (said === "nogl") setFailed(true);
  };

  return (
    <View
      style={[styles.box, style]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={n === null ? "Your key" : `Your key, number ${n}`}
    >
      {/* The still: alone where the page cannot draw, and under the page until it has drawn the key. Always the same
          picture in the same place, the turning key's own (stillFrame), so a page that fails leaves it where it was,
          with no blink. */}
      <Animated.View
        style={[StyleSheet.absoluteFill, { opacity: onlyStill ? 1 : stillOpacity }]}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Image source={STILL} style={styles.still} contentFit="contain" transition={200} />
      </Animated.View>
      {onlyStill ? null : (
        <Animated.View
          style={[StyleSheet.absoluteFill, { opacity }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <WebView
            key={page}
            source={{ html: KEY3D_HTML }}
            // Set before the page's own scripts run; n is a checked whole number, so this is only ever digits.
            injectedJavaScriptBeforeContentLoaded={`window.KEY_NO = ${n}; window.KEY_SHADOW = ${!onBlack}; true;`}
            originWhitelist={ONLY_THIS_PAGE}
            onShouldStartLoadWithRequest={staysOnThisPage}
            javaScriptEnabled
            javaScriptCanOpenWindowsAutomatically={false}
            setSupportMultipleWindows={false}
            allowsBackForwardNavigationGestures={false}
            allowsLinkPreview={false}
            allowFileAccess={false}
            dataDetectorTypes="none"
            textInteractionEnabled={false}
            // Transparent: on iOS a clear background also makes the view non-opaque.
            style={styles.web}
            containerStyle={styles.web}
            scrollEnabled={false}
            bounces={false}
            overScrollMode="never"
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            automaticallyAdjustContentInsets={false}
            contentInsetAdjustmentBehavior="never"
            // No zoom: the page's viewport forbids it, and Android's controls are off.
            scalesPageToFit={false}
            setBuiltInZoomControls={false}
            setDisplayZoomControls={false}
            textZoom={100}
            androidLayerType="hardware"
            onMessage={onMessage}
            onError={() => setFailed(true)}
            onContentProcessDidTerminate={() => setFailed(true)}
            onRenderProcessGone={() => setFailed(true)}
          />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: "100%", aspectRatio: KEY3D_ASPECT, overflow: "hidden" },
  still: {
    position: "absolute",
    left: percent(STILL_FRAME.left),
    top: percent(STILL_FRAME.top),
    width: percent(STILL_FRAME.width),
    height: percent(STILL_FRAME.height),
  },
  web: { flex: 1, backgroundColor: "transparent" },
});
