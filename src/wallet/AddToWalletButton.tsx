import React from "react";
import { Platform, StyleSheet, useColorScheme, type StyleProp, type ViewStyle } from "react-native";
import { requireNativeViewManager, requireOptionalNativeModule } from "expo-modules-core";
import type { AddPassButtonNativeProps, VintageWalletModule } from "../../modules/vintage-wallet";

export interface AddToWalletButtonProps {
  onPress: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** The native button, once asked for: null where the binary has no Wallet module. */
let cached: React.ComponentType<AddPassButtonNativeProps> | null | undefined;

/**
 * Apple's button, looked up only where the Wallet module is in the binary.
 * Asking for a native view that is not there fails on a binary built
 * before it, so the view manager is never asked for unless the optional
 * module answered first.
 */
function nativeButton(): React.ComponentType<AddPassButtonNativeProps> | null {
  if (cached !== undefined) return cached;
  cached = null;
  if (Platform.OS === "ios" && requireOptionalNativeModule<VintageWalletModule>("VintageWallet")) {
    try {
      cached = requireNativeViewManager<AddPassButtonNativeProps>("VintageWallet");
    } catch {
      cached = null;
    }
  }
  return cached;
}

/**
 * "Add to Apple Wallet", as Apple draws it (PKAddPassButton). Apple asks
 * that its own button be used, unchanged, so the only choice made here is
 * Apple's own: the outlined black style on a dark page, the black one on
 * paper. Full width, 48 points tall.
 *
 * Nothing at all where the binary has no Wallet module: the browser build,
 * Android, and builds before it. The screen decides whether a card is
 * ready to add; this only draws the button and passes the tap on.
 */
export function AddToWalletButton({ onPress, disabled = false, style }: AddToWalletButtonProps): React.ReactElement | null {
  const dark = useColorScheme() === "dark";
  const Native = nativeButton();
  if (!Native) return null;
  return (
    <Native
      dark={dark}
      onAddPass={() => {
        if (!disabled) onPress();
      }}
      style={[styles.button, disabled && styles.disabled, style]}
    />
  );
}

const styles = StyleSheet.create({
  button: { height: 48, alignSelf: "stretch" },
  disabled: { opacity: 0.5 },
});
