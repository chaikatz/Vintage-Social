import { supabase } from "@/lib/supabase";
import { isDemoMode } from "@/lib/env";

/**
 * A forgotten password (1.3).
 *
 * Sign in → Forgot your password? asks Supabase Auth to email a link to
 * choose a new one. The email is the owner's template (APP_STORE_LAUNCH.md
 * step 4, "Release 1.3", item 2), whose link is RESET_REDIRECT with the
 * token's hash and `type=recovery`, never Supabase's own confirmation
 * address: opening the link spends nothing, so a mail scanner that opens
 * every link in an email cannot use it up. On an iPhone with 1.3 the link
 * opens the app (the association file names /new-password, api/aasa.ts);
 * anywhere else it opens the website's copy of the app. Either way the page
 * is app/(gate)/new-password.tsx, and the token is checked only when the
 * person saves the new password.
 *
 * "Confirm email" stays off (LAUNCH_READINESS.md B4), so an address was
 * never checked at sign-up: the email goes to the address the account was
 * made with, and whoever holds that address can choose the password.
 */

/** Where the email's link leads: the page that chooses the new password. */
export const RESET_REDIRECT = "https://vintagesocial.app/new-password";

/** What the page says when the link's token is refused: used already, or past its hour. */
export const LINK_SPENT =
  "That link has expired or has already been used. Ask for a new one: Sign in, then Forgot your password?";

/** Whether what was thrown is the link refused (LINK_SPENT), for the page to say in place of the form. */
export function linkSpent(err: unknown): boolean {
  return err instanceof Error && err.message === LINK_SPENT;
}

/** Supabase writes the token's hash in hex; anything outside this is not a link it made. */
const TOKEN_HASH = /^[A-Za-z0-9_-]{8,200}$/;

function one(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return null;
}

/**
 * The token's hash from the link's query, when the link is a whole one:
 * `token_hash` of the right shape, and `type=recovery`. Null otherwise.
 */
export function resetLinkParams(params: Record<string, unknown>): string | null {
  const hash = one(params.token_hash);
  if (one(params.type) !== "recovery" || !hash || !TOKEN_HASH.test(hash)) return null;
  return hash;
}

/** The same link, for the app: the page on the web offers it as "Open it there." */
export function resetAppLink(tokenHash: string): string {
  return `vintage://new-password?token_hash=${encodeURIComponent(tokenHash)}&type=recovery`;
}

/**
 * Whether the browser is on an iPhone (or an iPad, or an iPod touch), where
 * VINTAGE may be installed: the only place "Have VINTAGE on this phone?"
 * is true, and where vintage:// has anything to open. A reset email is
 * often read on a computer.
 */
export function onAnIPhone(userAgent: string | undefined | null): boolean {
  return /iPhone|iPad|iPod/.test(userAgent ?? "");
}

/**
 * Ask for the email. Supabase answers the same whether or not an account
 * uses the address, so the page says only that a link is on its way if one
 * does.
 */
export async function sendPasswordReset(email: string): Promise<void> {
  if (isDemoMode()) return;
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: RESET_REDIRECT });
  if (error) throw error;
}

/** The server said no (a 4xx that is not a timeout or too many tries), rather than not answering. */
function refused(error: { status?: unknown }): boolean {
  const status = Number(error.status);
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/**
 * The link whose token this run of the app has already exchanged for a
 * session. A new password Auth refused (the same as the old one, say) is
 * tried again with the session the link opened: the token is spent by then.
 */
let opened: string | null = null;

/**
 * Choose the new password with the link's token: only now is the token
 * checked (verifyOtp), which signs in to the account it was sent for, and
 * the password is changed as that account (updateUser).
 *
 * Another account signed in on this device is signed out of here first
 * (locally: its other devices stay signed in). The session provider hears
 * it and forgets that account's things, as at any sign-out; never the
 * session's own Sign out, which leaves for the landing page.
 *
 * A token refused throws LINK_SPENT; a password refused throws Auth's own
 * words (errorMessage lets them through); no answer throws as it came.
 */
export async function setNewPassword(tokenHash: string, password: string): Promise<void> {
  if (isDemoMode()) return;
  const { data: here } = await supabase.auth.getSession();
  if (opened !== tokenHash || !here.session) {
    opened = null;
    if (here.session) await supabase.auth.signOut({ scope: "local" });
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
    if (error) {
      if (refused(error)) throw new Error(LINK_SPENT);
      throw error;
    }
    if (!data.session) throw new Error(LINK_SPENT);
    opened = tokenHash;
  }
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
  opened = null;
}

/**
 * On the website the new password is all the page is for: the session the
 * link opened is ended here, and the person signs in with it in the app.
 */
export async function leaveAfterNewPassword(): Promise<void> {
  if (isDemoMode()) return;
  await supabase.auth.signOut({ scope: "local" });
}
