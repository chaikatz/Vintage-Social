import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import type { VintageWalletModule } from "../../modules/vintage-wallet";

/**
 * A member's key card in Apple Wallet.
 *
 * The card is made and signed on the server (`wallet-pass`), and comes to
 * the phone as a `.pkpass` in base64. Adding it is Apple's own sheet,
 * through the local module in `modules/vintage-wallet`; no entitlement is
 * needed for that, nor for asking whether Wallet already holds the card.
 *
 * The module is loaded optionally, as the places module is: the browser
 * build, Android and every binary built before it have none, and there
 * `canAddToWallet` says no, so the key screen shows no Wallet button and
 * nothing that looks broken.
 */

const native = Platform.OS === "ios" ? requireOptionalNativeModule<VintageWalletModule>("VintageWallet") : null;

/** What `addToWallet` says on a phone that cannot add a card at all. */
export const WALLET_UNAVAILABLE = "Wallet isn’t available on this phone.";

/**
 * Whether this phone can add a card to Wallet: an iPhone binary with the
 * module, whose Wallet is there and allows adding (a managed phone can
 * forbid it). False, never a throw, if the module cannot say.
 */
export function canAddToWallet(): boolean {
  if (!native) return false;
  try {
    return native.isAvailable() === true;
  } catch {
    return false;
  }
}

/**
 * Shows Apple's Add sheet for the card (base64, or a file:// URI), and
 * resolves whether Wallet holds it once the sheet is closed: true when the
 * member added it, or when it was already there; false when they
 * cancelled. Throws WALLET_UNAVAILABLE without the module; the module's
 * own refusals (ERR_PASS, ERR_PRESENT, ERR_BUSY) come through as they are.
 */
export async function addToWallet(pass: string): Promise<boolean> {
  if (!native) throw new Error(WALLET_UNAVAILABLE);
  return (await native.addPass(pass)) === true;
}

/**
 * Whether Wallet already holds this card: the same pass type and serial.
 * False without the module, for an unreadable card, and on any error, so
 * the key screen falls back to offering the button.
 */
export async function isInWallet(pass: string): Promise<boolean> {
  if (!native || typeof native.containsPass !== "function" || !pass) return false;
  try {
    return (await native.containsPass(pass)) === true;
  } catch {
    return false;
  }
}
