import React, { useCallback, useRef } from "react";
import { Linking, Platform, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { useIsFocused } from "@react-navigation/native";
import { Button } from "@/components/Button";
import { colors, hairline, radii, spacing, type } from "@/theme";
import { isRepeat, type LastScan } from "./scanRepeat";

export interface CardScannerProps {
  /** Each QR text the camera reads, at most once per SCAN_REPEAT_MS for the same text. */
  onCode: (text: string) => void;
  /** While false the camera reads nothing. */
  active: boolean;
  style?: StyleProp<ViewStyle>;
}

/** What the scanner says when it cannot show the camera. */
const WORDS = {
  notHere: "Cards are read on the iPhone. Find the member by name.",
  ask: "Reception reads a member’s card with the camera.",
  off: "The camera is off for VINTAGE. Turn it on in Settings, or find the member by name.",
} as const;

/**
 * The camera at Reception, reading the QR code on a member's Wallet card.
 *
 * It reads QR codes and nothing else, from the back camera, and only
 * while `active`: while a result is on screen, or a check is on its way,
 * it reads nothing, so one card held up is one guest. The same text is
 * passed on once per SCAN_REPEAT_MS however long the card stays in the
 * frame. While another screen covers it (a member's page, opened from
 * Reception's By name), the camera is stopped and reads nothing. It never
 * records: no video mode, no microphone, nothing saved. What a code means
 * is the screen's business: this hands on the text.
 *
 * The camera is asked for here, from a tap on "Allow the camera", never on
 * its own. Off the iPhone (the browser build) there is no camera at all:
 * a host finds the member by name.
 */
export function CardScanner(props: CardScannerProps): React.ReactElement {
  if (Platform.OS !== "ios") {
    return (
      <View style={[styles.words, props.style]}>
        <Text style={styles.text}>{WORDS.notHere}</Text>
      </View>
    );
  }
  return <CameraOnIPhone {...props} />;
}

function CameraOnIPhone({ onCode, active, style }: CardScannerProps): React.ReactElement {
  const [permission, requestPermission] = useCameraPermissions();
  // Another screen over this one: the Stack keeps it, so the camera is stopped by hand.
  const focused = useIsFocused();
  // The last text passed on, and when: the camera calls back many times a second.
  const lastScan = useRef<LastScan | null>(null);

  const handle = useCallback(
    (result: BarcodeScanningResult) => {
      const text = result.data;
      if (typeof text !== "string" || text.length === 0) return;
      const now = Date.now();
      if (isRepeat(lastScan.current, text, now)) return;
      lastScan.current = { text, at: now };
      onCode(text);
    },
    [onCode],
  );

  // Still asking iOS what it allows: hold the camera's place, say nothing yet.
  if (!permission) return <View style={[styles.box, style]} />;

  if (!permission.granted) {
    if (permission.canAskAgain) {
      return (
        <View style={[styles.words, style]}>
          <Text style={styles.text}>{WORDS.ask}</Text>
          <Button
            title="Allow the camera"
            variant="secondary"
            small
            style={styles.action}
            onPress={() => void requestPermission().catch(() => undefined)}
          />
        </View>
      );
    }
    return (
      <View style={[styles.words, style]}>
        <Text style={styles.text}>{WORDS.off}</Text>
        <Button
          title="Open Settings"
          variant="secondary"
          small
          style={styles.action}
          onPress={() => void Linking.openSettings().catch(() => undefined)}
        />
      </View>
    );
  }

  return (
    <View style={[styles.box, styles.camera, style]}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        active={focused}
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={active && focused ? handle : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { height: 240, borderRadius: radii.md, overflow: "hidden" },
  camera: { backgroundColor: colors.camera },
  // The words in the camera's place: as tall as the camera at least, taller for large type.
  words: {
    ...hairline,
    minHeight: 240,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
    backgroundColor: colors.paperRaised,
  },
  text: { ...type.body, textAlign: "center" },
  action: { marginTop: spacing.md },
});
