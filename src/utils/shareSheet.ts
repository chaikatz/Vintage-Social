/**
 * Waiting on the phone's share sheet, without being able to wait forever.
 *
 * expo-sharing 14 settles `shareAsync` in two of the four ways the sheet
 * can end (node_modules/expo-sharing/ios/SharingModule.swift, the
 * `completionWithItemsHandler`): something shared (an app and done), or
 * the sheet put away untouched (no app, not done). Choose an app and then
 * back out of it (Expo's own example: Print, then Cancel) and iOS reports
 * an app that did not finish, once, as the sheet goes. Neither branch
 * answers that, so the promise never settles. Expo fixed it in
 * expo-sharing 56.0.7, which resolves on every outcome; SDK 54 cannot
 * take that version.
 *
 * Nothing behind the sheet can be touched while the sheet is up, so once
 * it has had time to cover the screen there is nothing left to guard: the
 * wait ends then, settled or not. A refusal still comes back as an error,
 * which is when expo-sharing gives one, before the sheet is shown: a file
 * it cannot read, or no screen to show it on.
 */

/**
 * How long a share is waited on before the screen behind the sheet is given
 * back. Well past the sheet's own rise (a third of a second), and well short
 * of choosing an app and backing out of it.
 */
export const SHEET_UP_MS = 2000;

/**
 * Ends when the sheet's promise settles, or `ms` after it was asked for,
 * whichever is first. Rejects only if the sheet refuses first; a refusal
 * that comes after is let go, never left unhandled.
 *
 * May return while the sheet is still up: never delete or overwrite what was
 * shared after this returns. A share that clears its files afterwards must
 * wait on a sheet that settles on every outcome, never on this.
 */
export function waitForSheet(sheet: Promise<unknown>, ms: number = SHEET_UP_MS): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let over = false;
    const timer = setTimeout(() => {
      over = true;
      resolve();
    }, ms);
    sheet.then(
      () => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        resolve();
      },
      (err: unknown) => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
