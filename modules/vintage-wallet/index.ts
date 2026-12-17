import type { StyleProp, ViewStyle } from "react-native";

/**
 * The native side of a member's key card in Apple Wallet — see
 * `src/wallet/wallet.ts` and `src/wallet/AddToWalletButton.tsx` for the JS
 * entry points, which load this module optionally so the browser build,
 * Android and a binary built before it (build 75 and earlier) show no
 * Wallet button and call nothing.
 *
 * The card itself (a signed `.pkpass`) is made on the server by the
 * `wallet-pass` function; this module only hands it to Apple's own Add
 * sheet and asks Wallet whether it holds it. None of it needs an
 * entitlement: adding a card, and asking about one the app holds a copy
 * of, are open to every app. Reading or opening the cards in Wallet would
 * need the Wallet capability, and nothing here does either.
 */
export interface VintageWalletModule {
  /** PKPassLibrary.isPassLibraryAvailable() && PKAddPassesViewController.canAddPasses(). */
  isAvailable(): boolean;
  /** Presents Apple's Add sheet for a .pkpass (base64, or a file:// URI). Resolves whether the card is in Wallet afterwards (true also when it already was). Rejects ERR_PASS (unreadable), ERR_PRESENT (no sheet), ERR_BUSY (a sheet already up). */
  addPass(pass: string): Promise<boolean>;
  /** Whether Wallet holds this card (same type id and serial). No entitlement needed. */
  containsPass(pass: string): Promise<boolean>;
}

/**
 * The props of Apple's Add to Apple Wallet button (PKAddPassButton), as the
 * native view takes them. `dark` picks Apple's outlined black style for a
 * dark page; the button's look is otherwise Apple's, unchanged.
 */
export interface AddPassButtonNativeProps {
  dark: boolean;
  onAddPass: () => void;
  style?: StyleProp<ViewStyle>;
}
