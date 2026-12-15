import { SHEET_UP_MS, waitForSheet } from "./shareSheet";

/**
 * Handing an invitation to the phone's share sheet, without being able to
 * wait on it forever.
 *
 * React Native 0.81's Share.share answers in two of the ways the sheet
 * can end (node_modules/react-native/React/CoreModules/RCTActionSheetManager.mm,
 * the completionWithItemsHandler: `completed || activityType == nil`):
 * something shared, or the sheet put away untouched. Choose an app
 * (Messages, Print, WhatsApp) and back out of it, and iOS reports an app
 * that did not finish, which it answers neither way, so the promise never
 * settles. A screen that waited on it kept its button dead, its one-tap
 * guard set, until it was closed. On Android the sheet always answers
 * shared, at once.
 *
 * So the screen waits as Share outside does (waitForSheet,
 * src/utils/shareSheet.ts): until the sheet settles, or SHEET_UP_MS, once
 * the sheet is up and nothing behind it can be touched. What the sheet
 * says when it does settle is acted on then, however late: `shared` for
 * an invitation that went out, `dismissed` for a sheet put away
 * untouched, which is where the invitation is cancelled. An app chosen
 * and backed out of says nothing, so its invitation is not cancelled: it
 * waits under Not used yet.
 *
 * Rejects only when the sheet refuses before it is up (it could not
 * open), as waitForSheet does; a refusal after that is let go. Nothing
 * either answer does is ever left unhandled.
 */

/** What React Native's Share.share resolves with (node_modules/react-native/Libraries/Share/Share.js). */
export interface ShareSheetResult {
  action: string;
}

/** Share.sharedAction and Share.dismissedAction, as React Native spells them. */
export const SHARED_ACTION = "sharedAction";
export const DISMISSED_ACTION = "dismissedAction";

export interface InviteSheetAnswers {
  /** The sheet says it went out (iOS: an app finished; Android: always). */
  shared?: () => unknown;
  /** The sheet was put away untouched (iOS only). */
  dismissed: () => unknown;
}

export function waitOnInviteSheet(
  sheet: Promise<ShareSheetResult | null | undefined>,
  answers: InviteSheetAnswers,
  ms: number = SHEET_UP_MS,
): Promise<void> {
  sheet
    .then(
      (r) => {
        if (r?.action === DISMISSED_ACTION) return answers.dismissed();
        if (r?.action === SHARED_ACTION) return answers.shared?.();
        return undefined;
      },
      () => undefined,
    )
    .catch(() => undefined);
  return waitForSheet(sheet, ms);
}
