import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import { useNavigationContainerRef, useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import { registerPushToken, unregisterAllPushTokens, unregisterPushToken } from "@/api/notifications";
import { isDemoMode } from "@/lib/env";
import { openNoticeRoute, tapFollower, tokenFiler, type NavState } from "./pushRoute";
import { onReturnFromBackground } from "./appReturn";
import { noteToken, pushSupported, stopReceiving, takeToken, tokenRemoved } from "./pushKept";
import { fromThreadOnScreen } from "./threadOnScreen";
import { noticesAsked } from "./noticeAsk";

/**
 * The phone's side of notifications.
 *
 * Two jobs. First, once an approved member is signed in and the phone
 * already lets the app send notices, file its push token under the
 * member. The phone is asked only when the member has chosen to hear
 * (askForNotices: an offer's Continue, Settings' link), never on arrival.
 * Second, when a notice is tapped, go where it points. While the app is
 * open in front, a notice is shown quietly — a banner, no sound — since
 * the thing it describes is usually already on screen in Activity.
 *
 * Everything degrades to nothing on the web, in the simulator, in demo
 * mode, or when the member says no. Nothing is asked twice: the phone
 * remembers its answer and `getPermissionsAsync` reads it back.
 */

// The token kept on the phone, and what a session ended elsewhere does
// with it, live in pushKept.ts, which the auth client's own listener uses.
export { parseKeptToken, pushAfterSignedOut, pushSupported } from "./pushKept";

// A notice arriving while the app is open: show it, softly. A message
// from the member whose thread is in front is not shown at all: the
// thread brings it (threadOnScreen.ts).
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const show = !fromThreadOnScreen(notification.request.content.data);
    return {
      shouldShowBanner: show,
      shouldShowList: show,
      shouldPlaySound: false,
      shouldSetBadge: false,
    };
  },
});

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? (Constants.easConfig as { projectId?: string } | undefined)?.projectId;
}

/**
 * File the token, when the phone already lets the app send notices. It
 * asks nothing: a member who has not said yes is not asked here, on
 * arrival or ever (askForNotices asks, from the member's own tap).
 * Returns the token, or null when the phone cannot be reached: no
 * permission yet, no device, no project.
 */
export async function registerForPush(userId: string): Promise<string | null> {
  if (!pushSupported()) return null;
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") return null;

    const id = projectId();
    const { data: token } = await Notifications.getExpoPushTokenAsync(id ? { projectId: id } : undefined);
    if (!token) return null;
    const platform = Platform.OS === "ios" ? "ios" : "android";
    const device = [Device.manufacturer, Device.modelName].filter(Boolean).join(" ") || null;
    // Known before it is filed: a filing that fails (no signal, a token
    // that had run out) leaves the row an earlier launch filed, and
    // signing out must still be able to take it away.
    noteToken(token);
    await registerPushToken(userId, token, platform, device);
    return token;
  } catch (err) {
    // A push that cannot be set up is a push that will not arrive; the
    // rest of the app is unaffected.
    console.warn("push registration failed", err);
    return null;
  }
}

/**
 * Whether the phone lets the app send notices, as the phone says it; or
 * "unsupported" where none can be sent at all (the web, the simulator,
 * demo mode).
 */
export type NoticeStatus = "granted" | "denied" | "undetermined" | "unsupported";

function noticeStatus(status: string): NoticeStatus {
  if (status === "granted") return "granted";
  if (status === "denied") return "denied";
  return "undetermined";
}

/**
 * What the phone says of notices now, without asking, and whether it may
 * still be asked. A phone that cannot answer reads as unsupported: nothing
 * is offered on it.
 */
export async function noticePermission(): Promise<{ status: NoticeStatus; canAskAgain: boolean }> {
  if (!pushSupported()) return { status: "unsupported", canAskAgain: false };
  try {
    const { status, canAskAgain } = await Notifications.getPermissionsAsync();
    return { status: noticeStatus(status), canAskAgain };
  } catch {
    return { status: "unsupported", canAskAgain: false };
  }
}

/**
 * Ask the phone, once the member has chosen to hear (an offer's Continue,
 * Settings' "Turn on notifications", the waiting room's button), and give
 * back its answer. The one place the app asks. On yes, the token is filed
 * as registerForPush files it. A request that fails gives back what the
 * phone says now. Either way every offer on screen looks again
 * (src/components/NoticeOffer.tsx), and goes once there is an answer.
 */
export async function askForNotices(userId: string): Promise<NoticeStatus> {
  if (!pushSupported()) return "unsupported";
  let status: NoticeStatus;
  try {
    status = noticeStatus((await Notifications.requestPermissionsAsync()).status);
  } catch {
    status = (await noticePermission()).status;
    noticesAsked();
    return status;
  }
  if (status === "granted") await registerForPush(userId);
  noticesAsked();
  return status;
}

/**
 * On sign out, while still signed in: this phone stops speaking for the
 * member who is leaving. Its token's row is removed, the token this
 * launch filed or, failing that, the one an earlier launch kept.
 *
 * When the row cannot be removed (no signal, the server refusing, or a
 * removal that took nothing: the row another member's, which row-level
 * security neither removes nor reports), or no token is known while the
 * phone may receive notifications, the phone itself stops receiving them:
 * it unregisters from Apple's push service, so a phone left signed out is
 * never told about the last member's likes and messages. The next member
 * to sign in registers it again.
 */
export async function forgetPushToken(): Promise<void> {
  const token = takeToken();
  if (token) {
    try {
      if ((await unregisterPushToken(token)) > 0) {
        tokenRemoved();
        return;
      }
      // Nothing removed: gone already, or not this member's to remove.
    } catch {
      // Offline, or refused: the row stays. The phone stops receiving instead.
    }
  }
  await stopReceiving(token != null);
}

/**
 * On a sign-out that ends the member's sessions on every phone, while
 * still signed in: this phone stops speaking for them, and so does every
 * other phone of theirs. A phone whose session ended elsewhere hears of
 * it only when its app next runs (pushAfterSignedOut), and was sent the
 * member's likes and messages until then, for days if the app was not
 * opened.
 *
 * One request: every row of the member's goes, this phone's with them
 * when it is theirs, and the tokens that went come back. This phone is
 * let go as forgetPushToken lets it go: its row among them, the token is
 * done with; not among them (gone already, or another member's, which
 * row-level security neither removes nor reports), or no answer, the
 * phone stops receiving. It was two removals one after the other, two
 * waits on a slow connection before the sign-out could go on.
 *
 * Without a signal the rows stay: so does the sign-out, which then ends
 * only this phone's session (src/providers/SessionProvider.tsx), and the
 * other phones, still signed in, keep their notices.
 */
export async function forgetPushTokensEverywhere(userId: string | null | undefined): Promise<void> {
  if (!userId) return forgetPushToken();
  const token = takeToken();
  try {
    const removed = await unregisterAllPushTokens(userId);
    if (token && removed.includes(token)) {
      tokenRemoved();
      return;
    }
  } catch {
    // Offline, or refused: see above.
  }
  await stopReceiving(token != null);
}

/**
 * File the token when an approved member is present, and again on each
 * return to the app until it has worked (pushRoute.ts): a member who
 * allowed notices in iPhone Settings meanwhile is filed on the way back.
 * Nothing is asked. Kept with the tabs, so a member who signs out and
 * back in is filed afresh.
 */
export function usePushRegistration(userId: string | null | undefined, approved: boolean): void {
  const file = useRef<((userId: string) => void) | null>(null);
  file.current ??= tokenFiler(registerForPush);
  useEffect(() => {
    if (!userId || !approved) return;
    const want = () => file.current?.(userId);
    want();
    return onReturnFromBackground(want);
  }, [userId, approved]);
}

/** The app's one follower of taps (see useNotificationTaps). */
let follow: ReturnType<typeof tapFollower> | null = null;

/**
 * Follow a tapped notice to the thing it is about, and keep Activity
 * fresh while the app is open. Mount once, anywhere under the router.
 */
export function useNotificationTaps(): void {
  const router = useRouter();
  // The container's own ref, for what is in front when a tap is followed.
  const navigation = useNavigationContainerRef();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (Platform.OS === "web" || isDemoMode()) return;

    // Each tap followed once, and waited for if the navigator is not up
    // yet (pushRoute.ts). Kept for the life of the app, not of this
    // effect, so a tap already followed is never followed again.
    // A tab is gone back to, never pushed over the screen open (pushRoute.ts).
    const go = (follow ??= tapFollower({
      navigate: (route) =>
        openNoticeRoute(
          {
            rootState: () => (navigation.isReady() ? (navigation.getRootState() as NavState) : null),
            dismissTo: (to) => router.dismissTo(to as never),
            navigate: (to) => router.navigate(to as never),
            push: (to) => router.push(to as never),
          },
          route,
        ),
      clear: () => Notifications.clearLastNotificationResponse(),
    }));

    // The tap that opened the app from cold, if there was one.
    Notifications.getLastNotificationResponseAsync()
      .then((last) => {
        if (last) go(last);
      })
      .catch(() => undefined);
    const tapped = Notifications.addNotificationResponseReceivedListener(go);
    // A notice arriving while the app is open: what it describes is new,
    // so Activity and the unread count go and look.
    const arrived = Notifications.addNotificationReceivedListener(() => {
      queryClient.invalidateQueries({ queryKey: ["activity"] });
      queryClient.invalidateQueries({ queryKey: ["unread-messages"] });
    });
    return () => {
      tapped.remove();
      arrived.remove();
    };
  }, [router, navigation, queryClient]);
}
