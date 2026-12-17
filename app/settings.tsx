import React, { useCallback, useRef, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { showAlert } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Feather from "@expo/vector-icons/Feather";
import { Screen } from "@/components/Screen";
import { TextField } from "@/components/TextField";
import { Button } from "@/components/Button";
import { colors, radii, spacing, type } from "@/theme";
import { fetchMyUsername, fetchPendingRequests, updateOwnProfile } from "@/api/profiles";
import { mediaUrl, prepareAvatar, uploadFile } from "@/api/media";
import { isDemoMode } from "@/lib/env";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/providers/SessionProvider";
import { darkroomAvailable } from "@/darkroom/source";
import { forgetDarkroomHistory } from "@/darkroom/forget";
import { MAX_BIO_LENGTH } from "@/utils/validation";
import { memberNumberText, showsMemberNumber } from "@/utils/membership";
import { loadAppearance, setAppearance, type AppearanceChoice } from "@/utils/appearance";
import { FEED_LAYOUTS, setFeedLayout, useFeedLayout } from "@/utils/feedLayout";
import { FEED_PAPERS, setFeedPaper, useFeedPaper } from "@/utils/feedPaper";
import {
  DEFAULT_PREFS,
  fetchNotificationPrefs,
  updateNotificationPrefs,
  type NotificationPrefs,
} from "@/api/notifications";
import { askForNotices, noticePermission, pushSupported, registerForPush, type NoticeStatus } from "@/utils/push";
import { cancelDayNotices, cancelPostReminders } from "@/utils/pushKept";
import { onReturnFromBackground } from "@/utils/appReturn";
import { libraryAccess, libraryNeverAsked, type LibraryAccess } from "@/utils/library";
import { readDaySwitch, writeDaySwitch } from "@/memories/daySwitch";
import { forgetDayCounts } from "@/memories/dayCounts";
import { refreshDayNotices } from "@/memories/dayNotices";
import { readPostReminderSwitch, writePostReminderSwitch } from "@/memories/postReminderSwitch";
import { refreshPostReminders } from "@/memories/postReminders";
import { deleteMyAccount } from "@/api/account";
import { PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL, supportMailto } from "@/config/launch";
import { createSettingWriter } from "@/components/settingWriter";
import { DELETION_KEEPS_REPORTS } from "@/legal/documents";
import { usernameHint } from "@/utils/usernameChange";
import { useNameFace } from "@/utils/nameFace";

// A row that breaks this screen breaks only this screen, with the way back on its
// page as well as in its header: a screen opened from a link has no back button
// (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/**
 * Whether the club has an admin besides this one. The database refuses to
 * delete the only admin's account, but only after the app has already
 * removed every one of that member's files (deleteMyAccount removes the
 * files first), so the only admin who tapped Delete kept the account and
 * lost every photograph in it. Asked before anything is removed.
 */
async function anotherAdminExists(myId: string): Promise<boolean> {
  if (isDemoMode()) return true;
  const { count, error } = await supabase
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("role", "admin")
    .neq("id", myId);
  if (error) throw error;
  return (count ?? 0) > 0;
}

export default function Settings() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session, profile, isAdmin, refreshProfile, signOut } = useSession();
  const [deleting, setDeleting] = useState(false);
  // Signing out can wait a few seconds on the network (src/providers/
  // endSession.ts): the button shows it is at work, and a second tap,
  // checked and set in the tap itself, asks nothing more.
  const [signingOut, setSigningOut] = useState(false);
  const leaving = useRef(false);
  const leave = async () => {
    if (leaving.current) return;
    leaving.current = true;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      leaving.current = false;
      setSigningOut(false);
    }
  };

  const [fullName, setFullName] = useState(profile?.full_name ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [city, setCity] = useState(profile?.city ?? "");
  const [newAvatarUri, setNewAvatarUri] = useState<string | null>(null);
  const uploadedAvatar = useRef<{ uri: string; path: string } | null>(null);
  const [isPrivate, setIsPrivate] = useState(profile?.is_private ?? false);
  const [busy, setBusy] = useState(false);
  // Light print, dark print, or the phone's choice. Takes effect at once.
  const [appearance, setAppearanceChoice] = useState<AppearanceChoice>(loadAppearance);
  const chooseAppearance = (choice: AppearanceChoice) => {
    setAppearanceChoice(choice);
    setAppearance(choice);
  };
  // Editorial (Preview): how a feed sets out each post, and the paper it is
  // set on. Each takes effect at once, on this phone only.
  const feedLayout = useFeedLayout();
  const feedPaper = useFeedPaper();
  // Editorial (Preview): the member's username on the Username row, in the names' face.
  const face = useNameFace();

  // What the phone is allowed to say. Read once; each switch writes at once.
  const userId = session?.user?.id ?? "";
  // One write at a time and the newest last (settingWriter); a refusal puts
  // the switches back as the server has them.
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const refreshRef = useRef(refreshProfile);
  refreshRef.current = refreshProfile;
  // The member's username, and whether they may change it (0056): the
  // Username row, shown only once the server says, and never where it has
  // no such function (fetchMyUsername answers null there).
  const usernameQ = useQuery({
    queryKey: ["my-username", userId],
    queryFn: fetchMyUsername,
    enabled: Boolean(userId),
  });
  const prefsQuery = useQuery({
    queryKey: ["notification-prefs", userId],
    queryFn: () => fetchNotificationPrefs(userId),
    enabled: Boolean(userId),
  });
  const [prefsEdit, setPrefsEdit] = useState<NotificationPrefs | null>(null);
  const prefs = prefsEdit ?? prefsQuery.data ?? DEFAULT_PREFS;
  // Turning something on is also a reason to make sure the phone is registered.
  const registerAfterSave = useRef(false);
  const [prefsWriter] = useState(() =>
    createSettingWriter<NotificationPrefs>({
      write: async (next) => {
        await updateNotificationPrefs(userIdRef.current, next);
        queryClient.setQueryData(["notification-prefs", userIdRef.current], next);
      },
      onSaved: () => {
        if (registerAfterSave.current && pushSupported()) registerForPush(userIdRef.current);
        registerAfterSave.current = false;
      },
      onFailed: (err) => {
        registerAfterSave.current = false;
        setPrefsEdit(null);
        showAlert("Couldn’t save", errorMessage(err, "Try again in a moment."));
      },
    }),
  );
  // Each flip writes the whole row, so nothing is written until the row
  // has been read: switches drawn from the defaults while the read was on
  // its way, or after it failed, wrote every other one back on, undoing
  // what the member had turned off.
  const prefsKnown = prefsQuery.data != null;
  const togglePref = (key: keyof NotificationPrefs) => (on: boolean) => {
    if (!userId || !prefsKnown) return;
    const next = { ...prefs, [key]: on };
    setPrefsEdit(next);
    if (on) registerAfterSave.current = true;
    prefsWriter.set(next);
  };

  // What the phone says of notices, and, while On this day from this iPhone
  // is on, of the photo library: read each time Settings comes to the front
  // and on each return to the app (from iPhone Settings, say). Only read:
  // the phone is asked about notices from the member's own tap, and about
  // the library never from here.
  const approvedRef = useRef(profile?.status === "approved");
  approvedRef.current = profile?.status === "approved";
  // On this day from this iPhone is offered where it can work: an iPhone that can be sent notices.
  const dayOffered = Platform.OS === "ios" && pushSupported();
  const [notices, setNotices] = useState<{ status: NoticeStatus; canAskAgain: boolean } | null>(null);
  const [library, setLibrary] = useState<LibraryAccess | null>(null);
  const libraryRef = useRef<LibraryAccess | null>(null);
  // Never asked for yet: iPhone Settings has no Photos row for VINTAGE to
  // turn on, so the way in is the Memory Room, whose first page asks.
  const [libraryUnasked, setLibraryUnasked] = useState(false);
  const [dayOn, setDayOn] = useState(() => readDaySwitch(userId));
  const readPhone = useCallback(() => {
    void noticePermission().then(setNotices);
    if (!dayOffered || !readDaySwitch(userIdRef.current)) return;
    void libraryAccess().then((access) => {
      const came = libraryRef.current !== null && libraryRef.current !== "all" && access === "all";
      libraryRef.current = access;
      setLibrary(access);
      // Full access has just been given in iPhone Settings: the notices need not wait for tomorrow.
      if (came) void refreshDayNotices(userIdRef.current, approvedRef.current, queryClient, { force: true });
    });
    void libraryNeverAsked().then(setLibraryUnasked);
  }, [dayOffered, queryClient]);
  useFocusEffect(
    useCallback(() => {
      readPhone();
      return onReturnFromBackground(readPhone);
    }, [readPhone]),
  );
  const asking = useRef(false);
  const turnOnNotices = async () => {
    if (!userId || asking.current) return;
    asking.current = true;
    try {
      await askForNotices(userId);
    } catch (err) {
      showAlert("Couldn’t turn on notifications", errorMessage(err, "Nothing changed. Try again in a moment."));
    } finally {
      asking.current = false;
      setNotices(await noticePermission());
      // Allowed just now: the phone's own notices, On this day's and the reminders to post, set at once rather than
      // at the next return to the app (each run reads the permission as it stands, and sets nothing without it).
      void refreshDayNotices(userId, approvedRef.current, queryClient, { force: true });
      void refreshPostReminders(userId, approvedRef.current, queryClient);
    }
  };
  // On: notifications first, asked here only if the phone never has been
  // (the member's own tap); not allowed, the switch stays off and the line
  // under Notifications says why. Off: every such notice taken back, and
  // the member's counts deleted.
  const toggleDay = async (on: boolean) => {
    if (!userId || asking.current) return;
    asking.current = true;
    try {
      if (!on) {
        setDayOn(false);
        writeDaySwitch(userId, false);
        forgetDayCounts(userId);
        await cancelDayNotices();
        return;
      }
      const before = await noticePermission();
      let status = before.status;
      if (status === "undetermined" && before.canAskAgain) status = await askForNotices(userId);
      setNotices(await noticePermission());
      if (status !== "granted") return;
      setDayOn(true);
      writeDaySwitch(userId, true);
      const access = await libraryAccess();
      libraryRef.current = access;
      setLibrary(access);
      setLibraryUnasked(await libraryNeverAsked());
    } catch (err) {
      showAlert("Couldn’t change that", errorMessage(err, "Try again in a moment."));
    } finally {
      asking.current = false;
      void refreshDayNotices(userId, approvedRef.current, queryClient, { force: true });
    }
  };

  // Reminders to post, on unless turned off (src/memories/postReminders.ts).
  // Off: every reminder taken back at once. On: notifications first, asked
  // here only if the phone never has been (the member's own tap), as On this
  // day's switch does; not allowed, the switch stays off.
  const [remindOn, setRemindOn] = useState(() => readPostReminderSwitch(userId));
  const toggleRemind = async (on: boolean) => {
    if (!userId || asking.current) return;
    asking.current = true;
    try {
      if (!on) {
        setRemindOn(false);
        writePostReminderSwitch(userId, false);
        await cancelPostReminders();
        return;
      }
      const before = await noticePermission();
      let status = before.status;
      if (status === "undetermined" && before.canAskAgain) status = await askForNotices(userId);
      setNotices(await noticePermission());
      if (status !== "granted") return;
      setRemindOn(true);
      writePostReminderSwitch(userId, true);
    } catch (err) {
      showAlert("Couldn’t change that", errorMessage(err, "Try again in a moment."));
    } finally {
      asking.current = false;
      void refreshPostReminders(userId, approvedRef.current, queryClient);
    }
  };

  // A private account is private the moment the switch says so, as the
  // notification switches below it are: it used to wait for Save, and a
  // member who flipped it and went back was public with the switch on.
  const savedPrivate = useRef(profile?.is_private ?? false);
  const [privacyWriter] = useState(() =>
    createSettingWriter<boolean>({
      write: async (on) => {
        await updateOwnProfile(userIdRef.current, { is_private: on });
        savedPrivate.current = on;
      },
      onSaved: () => {
        refreshRef.current().catch(() => undefined);
      },
      onFailed: (err) => {
        setIsPrivate(savedPrivate.current);
        showAlert("Couldn’t change your account", errorMessage(err, "It is as it was. Try again in a moment."));
      },
    }),
  );
  const togglePrivate = (on: boolean) => {
    if (!userId) return;
    setIsPrivate(on);
    privacyWriter.set(on);
  };

  // Whether the profile shows the member's number after MEMBER: off unless
  // they turn it on, written as it is flipped, as the switch above is. A
  // database before 0041 has no such column and refuses the write: the
  // switch goes back, and says so, like any other refusal.
  const memberNo = profile?.member_no ?? null;
  const usernameRef = useRef(profile?.username ?? "");
  usernameRef.current = profile?.username ?? "";
  const savedShowNumber = useRef(showsMemberNumber(profile));
  const [showNumber, setShowNumber] = useState(() => showsMemberNumber(profile));
  const [numberWriter] = useState(() =>
    createSettingWriter<boolean>({
      write: async (on) => {
        await updateOwnProfile(userIdRef.current, { show_member_no: on });
        savedShowNumber.current = on;
      },
      onSaved: () => {
        refreshRef.current().catch(() => undefined);
        // The other copies of your own profile: the print's and the
        // gallery's author, and your page as others open it.
        queryClient.invalidateQueries({ queryKey: ["profile-by-id", userIdRef.current] });
        queryClient.invalidateQueries({ queryKey: ["profile", usernameRef.current] });
      },
      onFailed: (err) => {
        setShowNumber(savedShowNumber.current);
        showAlert("Couldn’t change that", errorMessage(err, "Your number is as it was. Try again in a moment."));
      },
    }),
  );
  const toggleNumber = (on: boolean) => {
    if (!userId) return;
    setShowNumber(on);
    numberWriter.set(on);
  };

  const requests = useQuery({
    queryKey: ["follow-requests", session?.user?.id ?? ""],
    queryFn: () => fetchPendingRequests(session?.user?.id ?? ""),
    enabled: Boolean(session?.user?.id) && isPrivate,
  });
  const pending = requests.data?.length ?? 0;

  const currentAvatar = newAvatarUri ?? mediaUrl("avatars", profile?.avatar_url ?? null);

  const pickAvatar = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9,
      });
      if (!result.canceled && result.assets[0]) setNewAvatarUri(result.assets[0].uri);
    } catch {
      // The picker can refuse outright (an iCloud original that would not
      // come down). The tap used to end in silence.
      showAlert("Couldn’t open that", "It couldn’t be read here. Try again in a moment, or choose another.");
    }
  };

  const save = async () => {
    const userId = session?.user?.id;
    if (!userId) return;
    setBusy(true);
    try {
      let avatarPath: string | undefined;
      // The portrait the new one replaces, removed only once the profile
      // names the new one.
      let replaced: string | null = null;
      if (newAvatarUri && isDemoMode()) {
        avatarPath = newAvatarUri; // demo mode: keep the local uri, no upload
      } else if (newAvatarUri) {
        // A new key for every portrait. The old one was overwritten in place
        // under a fixed name, and every cache between the bucket and the
        // screen — the CDN's, the image library's — went on serving the old
        // face for as long as it liked. A new address is new everywhere at
        // once; the previous file is cleared away afterwards, best-effort.
        // A Save tried again after a refused update sends the file already
        // uploaded for this photograph, not another copy of it.
        if (uploadedAvatar.current?.uri === newAvatarUri) {
          avatarPath = uploadedAvatar.current.path;
        } else {
          const prepared = await prepareAvatar(newAvatarUri);
          avatarPath = await uploadFile("avatars", `${userId}/avatar-${Date.now()}.jpg`, prepared.uri, "image/jpeg");
          uploadedAvatar.current = { uri: newAvatarUri, path: avatarPath };
        }
        const previous = profile?.avatar_url;
        if (previous && previous.startsWith(`${userId}/`) && previous !== avatarPath) replaced = previous;
      }
      await updateOwnProfile(userId, {
        full_name: fullName.trim(),
        bio: bio.trim(),
        city: city.trim(),
        ...(avatarPath ? { avatar_url: avatarPath } : {}),
      });
      // Only now: the old portrait used to be removed before this update,
      // and an update that failed (no signal, a timeout) left the profile
      // naming a file that was gone, a broken portrait for everyone.
      if (replaced) supabase.storage.from("avatars").remove([replaced]).catch(() => undefined);
      await refreshProfile();
      queryClient.invalidateQueries();
      router.back();
    } catch (err) {
      showAlert("Couldn’t save", errorMessage(err, "Your changes aren’t saved yet. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  };

  // The documents open on the web when a copy is hosted, and in the app
  // otherwise, so they are always one tap away.
  const openDoc = (doc: "privacy" | "terms", url: string | null) => {
    if (url) Linking.openURL(url).catch(() => router.push(`/legal/${doc}`));
    else router.push(`/legal/${doc}`);
  };

  // Two questions, then it is done. The words say what goes, as the
  // Privacy Policy lists it, and what stays: the reports this member filed
  // (0031), as the policy says too.
  const confirmDelete = () =>
    showAlert(
      "Delete your account?",
      `Your profile, photographs, comments, likes, follows, tags, messages, application and share links are removed for good. ${DELETION_KEEPS_REPORTS} Your membership number is never reissued. This cannot be undone.`,
      [
        {
          text: "Delete account",
          style: "destructive",
          onPress: () =>
            showAlert("Are you sure?", "This is the last step. Your account is deleted now.", [
              {
                text: "Yes, delete my account",
                style: "destructive",
                onPress: async () => {
                  const userId = session?.user?.id;
                  if (!userId) return;
                  setDeleting(true);
                  try {
                    if (isAdmin && !(await anotherAdminExists(userId))) {
                      setDeleting(false);
                      showAlert(
                        "You are the only admin",
                        "Make another member an admin before deleting this account, or the club has no one to let anyone in. Nothing has been deleted.",
                      );
                      return;
                    }
                  } catch (err) {
                    // Asked before anything is removed: nothing has changed.
                    setDeleting(false);
                    showAlert("Couldn’t delete the account", errorMessage(err, "Nothing has been deleted. Try again in a moment."));
                    return;
                  }
                  try {
                    await deleteMyAccount(userId);
                    queryClient.clear();
                    await signOut();
                  } catch (err) {
                    setDeleting(false);
                    // deleteMyAccount removes the files before it asks the
                    // database to close the account, so a failure here
                    // (no signal, a timeout) can come after the photographs
                    // have gone. It used to say only that the account was
                    // still here. A second try finishes the deletion.
                    showAlert(
                      "Couldn’t delete the account",
                      errorMessage(
                        err,
                        "Your account is still here, but your photographs may already have been removed. Try again to finish deleting it.",
                      ),
                    );
                  }
                },
              },
              { text: "Keep my account", style: "cancel" },
            ]),
        },
        { text: "Cancel", style: "cancel" },
      ],
    );

  return (
    <Screen scroll>
      <Pressable style={styles.avatarPicker} onPress={pickAvatar}>
        {currentAvatar ? (
          <Image source={currentAvatar} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.avatarEmpty]} />
        )}
        <Text style={styles.avatarLabel}>Change photograph</Text>
      </Pressable>

      {/* The username: changed on a page of its own (app/username.tsx), at most once every 14 days; the App Review
          account's is kept, and says so. */}
      {usernameQ.data && (usernameQ.data.can_change || usernameQ.data.kept) ? (
        <View style={styles.usernameWrap}>
          <Pressable
            style={styles.usernameRow}
            onPress={() => router.push("/username")}
            disabled={!usernameQ.data.can_change}
            accessibilityRole="button"
            accessibilityHint={usernameQ.data.can_change ? "Opens the page where you change your username." : undefined}
            accessibilityState={{ disabled: !usernameQ.data.can_change }}
          >
            <Text style={styles.settingLabel}>Username</Text>
            <View style={styles.usernameRight}>
              <Text style={[styles.usernameValue, face(15, "alone")]} numberOfLines={1}>{usernameQ.data.username}</Text>
              {usernameQ.data.can_change ? <Feather name="chevron-right" size={16} color={colors.inkFaint} /> : null}
            </View>
          </Pressable>
          <Text style={styles.settingHint}>{usernameHint(usernameQ.data)}</Text>
        </View>
      ) : null}

      <TextField label="Name" value={fullName} onChangeText={setFullName} />
      <TextField
        label="Bio"
        value={bio}
        onChangeText={(t) => setBio(t.slice(0, MAX_BIO_LENGTH))}
        multiline
        hint={`${bio.length}/${MAX_BIO_LENGTH}`}
      />
      <TextField label="City" value={city} onChangeText={setCity} />

      <View style={styles.divider} />

      <View style={styles.settingRow}>
        <View style={styles.settingText}>
          <Text style={styles.settingLabel}>Private account</Text>
          <Text style={styles.settingHint}>
            New followers become requests you approve by hand, and only the members you have let in
            can see your photographs.
          </Text>
        </View>
        <Switch
          value={isPrivate}
          onValueChange={togglePrivate}
          accessibilityLabel="Private account"
          trackColor={{ true: colors.accent, false: colors.borderStrong }}
          thumbColor={isPrivate ? colors.paperRaised : colors.knob}
        />
      </View>

      {isPrivate ? (
        <Pressable style={styles.requestsRow} onPress={() => router.push("/requests")}>
          <Text style={styles.requestsLabel}>
            {pending > 0
              ? `${pending} ${pending === 1 ? "request" : "requests"} waiting`
              : "Follow requests"}
          </Text>
          <Feather name="chevron-right" size={16} color={colors.inkFaint} />
        </Pressable>
      ) : null}

      {typeof memberNo === "number" && memberNo > 0 ? (
        <View style={[styles.settingRow, styles.settingNext]}>
          <View style={styles.settingText}>
            <Text style={styles.settingLabel}>Show my member number</Text>
            <Text style={styles.settingHint}>
              {`Your profile always says Member. Turn this on to show your number, ${memberNumberText(memberNo)}, beside it and on the prints you share.`}
            </Text>
          </View>
          <Switch
            value={showNumber}
            onValueChange={toggleNumber}
            accessibilityLabel="Show my member number"
            trackColor={{ true: colors.accent, false: colors.borderStrong }}
            thumbColor={showNumber ? colors.paperRaised : colors.knob}
          />
        </View>
      ) : null}

      <View style={styles.divider} />

      <View style={styles.settingText}>
        <Text style={styles.settingLabel}>Notifications</Text>
        <Text style={styles.settingHint}>
          A name and what happened, nothing more. Likes arrive at most once every half hour; a
          memory at most once a day.
        </Text>
        {prefsQuery.isError && !prefsKnown ? (
          <Pressable
            style={styles.linkHit}
            onPress={() => prefsQuery.refetch()}
            accessibilityRole="button"
            hitSlop={8}
          >
            <Text style={styles.prefsFailed}>Couldn’t load these. Tap to try again.</Text>
          </Pressable>
        ) : null}
        {notices?.status === "undetermined" && notices.canAskAgain ? (
          <Pressable
            style={styles.linkHit}
            onPress={() => void turnOnNotices()}
            accessibilityRole="button"
            accessibilityHint="Asks to send you notifications."
            hitSlop={8}
          >
            <Text style={styles.phoneLink}>Turn on notifications</Text>
          </Pressable>
        ) : notices?.status === "denied" ? (
          <>
            <Text style={styles.phoneSays}>Notifications are off for VINTAGE in iPhone Settings.</Text>
            <Pressable
              style={styles.linkHit}
              onPress={() => void Linking.openSettings()}
              accessibilityRole="link"
              hitSlop={8}
            >
              <Text style={styles.phoneLink}>Open Settings</Text>
            </Pressable>
          </>
        ) : null}
      </View>
      {(
        [
          ["likes", "Likes", "Someone liked your photograph."],
          ["comments", "Comments", "Someone wrote under your photograph."],
          ["follows", "Follows", "A new follower, or a request to follow you."],
          ["tags", "Tags", "Someone put you in a photograph."],
          ["messages", "Messages", "A letter in the tray."],
          ["posts", "New photographs", "Someone you follow posted. At most one notice an hour."],
          ["memories", "On this day", "One of your own, from this day in another year."],
        ] as [keyof NotificationPrefs, string, string][]
      ).map(([key, label, hint]) => (
        <View key={key} style={styles.prefRow}>
          <View style={styles.settingText}>
            <Text style={styles.prefLabel}>{label}</Text>
            <Text style={styles.prefHint}>{hint}</Text>
          </View>
          <Switch
            value={prefs[key]}
            onValueChange={togglePref(key)}
            disabled={!prefsKnown}
            accessibilityLabel={`${label} notifications`}
            trackColor={{ true: colors.accent, false: colors.borderStrong }}
            thumbColor={prefs[key] ? colors.paperRaised : colors.knob}
          />
        </View>
      ))}
      {dayOffered ? (
        <View style={styles.prefRow}>
          <View style={styles.settingText}>
            <Text style={styles.prefLabel}>On this day from this iPhone</Text>
            <Text style={styles.prefHint}>
              On the day, a reminder of photographs on this iPhone from that day in other years. Worked out on this
              iPhone; nothing about your library is sent.
            </Text>
            {dayOn && library !== null && library !== "all" ? (
              libraryUnasked && darkroomAvailable() ? (
                <>
                  <Text style={styles.phoneSays}>Open the Memory Room to allow access to your photographs.</Text>
                  <Pressable
                    style={styles.linkHit}
                    onPress={() => router.push("/darkroom")}
                    accessibilityRole="link"
                    hitSlop={8}
                  >
                    <Text style={styles.phoneLink}>Open the Memory Room</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={styles.phoneSays}>Needs full access to your photo library.</Text>
                  <Pressable
                    style={styles.linkHit}
                    onPress={() => void Linking.openSettings()}
                    accessibilityRole="link"
                    hitSlop={8}
                  >
                    <Text style={styles.phoneLink}>Open Settings</Text>
                  </Pressable>
                </>
              )
            ) : null}
          </View>
          <Switch
            value={dayOn}
            onValueChange={(on) => void toggleDay(on)}
            accessibilityLabel="On this day from this iPhone"
            trackColor={{ true: colors.accent, false: colors.borderStrong }}
            thumbColor={dayOn ? colors.paperRaised : colors.knob}
          />
        </View>
      ) : null}
      {dayOffered ? (
        <View style={styles.prefRow}>
          <View style={styles.settingText}>
            <Text style={styles.prefLabel}>Reminders to post</Text>
            <Text style={styles.prefHint}>
              In the evening, after a couple of days without a photograph, a quiet word to bring one. At most three a
              week, and none on a day you post.
            </Text>
          </View>
          <Switch
            value={remindOn}
            onValueChange={(on) => void toggleRemind(on)}
            accessibilityLabel="Reminders to post"
            trackColor={{ true: colors.accent, false: colors.borderStrong }}
            thumbColor={remindOn ? colors.paperRaised : colors.knob}
          />
        </View>
      ) : null}

      <View style={styles.divider} />

      <View style={styles.settingText}>
        <Text style={styles.settingLabel}>Appearance</Text>
        <Text style={styles.settingHint}>The same page, printed light or on black.</Text>
      </View>
      <View style={styles.choices} accessibilityRole="radiogroup">
        {(
          [
            ["system", "Automatic"],
            ["light", "Light"],
            ["dark", "Dark"],
          ] as [AppearanceChoice, string][]
        ).map(([value, label]) => {
          const on = appearance === value;
          return (
            <Pressable
              key={value}
              style={[styles.choice, on && styles.choiceOn]}
              onPress={() => chooseAppearance(value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
            >
              <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={[styles.settingText, styles.subSetting]}>
        <Text style={styles.prefLabel}>Feed layout</Text>
        <Text style={styles.prefHint}>The same posts, set out two ways. Kept on this phone.</Text>
      </View>
      <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel="Feed layout">
        {FEED_LAYOUTS.map(({ value, label }) => {
          const on = feedLayout === value;
          return (
            <Pressable
              key={value}
              style={[styles.choice, on && styles.choiceOn]}
              onPress={() => setFeedLayout(value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
            >
              <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* The paper is the editorial feed's alone, so it is offered only while that is the feed. */}
      {feedLayout === "editorial" ? (
        <>
          <View style={[styles.settingText, styles.subSetting]}>
            <Text style={styles.prefLabel}>Paper</Text>
            <Text style={styles.prefHint}>One paper for the whole feed. Dark stays black.</Text>
          </View>
          <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel="Paper">
            {FEED_PAPERS.map(({ value, label }) => {
              const on = feedPaper === value;
              return (
                <Pressable
                  key={value}
                  style={[styles.choice, on && styles.choiceOn]}
                  onPress={() => setFeedPaper(value)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}

      <View style={styles.divider} />

      <Button title="Save" onPress={save} loading={busy} />

      <View style={styles.divider} />

      <Pressable style={styles.linkRow} onPress={() => router.push("/blocked")} accessibilityRole="button">
        <Text style={styles.linkLabel}>Blocked members</Text>
        <Feather name="chevron-right" size={16} color={colors.inkFaint} />
      </Pressable>
      {darkroomAvailable() ? (
        <Pressable
          style={styles.linkRow}
          onPress={() =>
            showAlert(
              "Forget what the Memory Room has shown you?",
              "It keeps a short list, on this phone, of the photographs it has shown you and the ones you posted, so it doesn’t repeat itself. Nothing on it ever leaves your phone. Photographs you set aside stay set aside.",
              [
                { text: "Forget", style: "destructive", onPress: () => forgetDarkroomHistory() },
                { text: "Cancel", style: "cancel" },
              ],
            )
          }
          accessibilityRole="button"
          accessibilityHint="Clears the Memory Room’s list of photographs it has shown you, on this phone."
        >
          <Text style={styles.linkLabel}>Forget what the Memory Room has shown me</Text>
          <Feather name="chevron-right" size={16} color={colors.inkFaint} />
        </Pressable>
      ) : null}
      {/* The three house rules, each with what it means, always in the app's own page (they are part of the Terms). */}
      <Pressable style={styles.linkRow} onPress={() => router.push("/house-rules")} accessibilityRole="button">
        <Text style={styles.linkLabel}>House rules</Text>
        <Feather name="chevron-right" size={16} color={colors.inkFaint} />
      </Pressable>
      <Pressable style={styles.linkRow} onPress={() => openDoc("privacy", PRIVACY_URL)} accessibilityRole="link">
        <Text style={styles.linkLabel}>Privacy Policy</Text>
        <Feather name="chevron-right" size={16} color={colors.inkFaint} />
      </Pressable>
      <Pressable style={styles.linkRow} onPress={() => openDoc("terms", TERMS_URL)} accessibilityRole="link">
        <Text style={styles.linkLabel}>Terms of Use</Text>
        <Feather name="chevron-right" size={16} color={colors.inkFaint} />
      </Pressable>
      {SUPPORT_EMAIL ? (
        <Pressable
          style={styles.linkRow}
          onPress={() =>
            Linking.openURL(supportMailto("VINTAGE support") ?? "").catch(() =>
              showAlert("Write to us", `No mail account is set up on this phone. Our address is ${SUPPORT_EMAIL}.`),
            )
          }
          accessibilityRole="link"
        >
          <View>
            <Text style={styles.linkLabel}>Support</Text>
            <Text style={styles.linkHint}>{SUPPORT_EMAIL}</Text>
          </View>
          <Feather name="mail" size={16} color={colors.inkFaint} />
        </Pressable>
      ) : null}

      <View style={styles.divider} />

      <Button
        title="Sign out"
        variant="secondary"
        loading={signingOut}
        disabled={deleting}
        onPress={() =>
          showAlert("Sign out?", undefined, [
            { text: "Sign out", style: "destructive", onPress: leave },
            { text: "Cancel", style: "cancel" },
          ])
        }
      />
      <View style={styles.deleteWrap}>
        <Button title="Delete account" variant="danger" onPress={confirmDelete} loading={deleting} />
        <Text style={styles.deleteHint}>
          Removes your profile and everything you have posted. Cannot be undone.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  avatarPicker: { alignItems: "center", marginVertical: spacing.xl },
  avatar: { width: 88, height: 88, borderRadius: radii.round, backgroundColor: colors.paperSunken },
  avatarEmpty: { borderWidth: 1, borderColor: colors.borderStrong, borderStyle: "dashed" },
  avatarLabel: { ...type.label, marginTop: spacing.sm, color: colors.accent },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.xl },
  settingRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.lg },
  // A second switch under the first, with the room the requests row has above it.
  settingNext: { marginTop: spacing.xl },
  settingText: { flex: 1 },
  settingLabel: { fontSize: 15, color: colors.ink },
  settingHint: { ...type.caption, marginTop: 3, lineHeight: 18 },
  requestsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: spacing.lg,
    paddingVertical: spacing.sm,
  },
  requestsLabel: { fontSize: 15, color: colors.accent },
  linkRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  linkLabel: { fontSize: 15, color: colors.ink },
  // The Username row: the label, then the name and the way in, on one line, with the rule under it.
  usernameWrap: { marginBottom: spacing.lg },
  usernameRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    minHeight: 44,
  },
  usernameRight: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: spacing.xs },
  usernameValue: { flexShrink: 1, fontSize: 15, color: colors.inkSoft },
  linkHint: { ...type.caption, fontSize: 12, marginTop: 2 },
  deleteWrap: { marginTop: spacing.lg },
  deleteHint: { ...type.caption, fontSize: 12, textAlign: "center", marginTop: spacing.sm },
  prefsFailed: { ...type.caption, fontSize: 12, color: colors.danger },
  prefRow: { flexDirection: "row", alignItems: "center", gap: spacing.lg, marginTop: spacing.md },
  prefLabel: { fontSize: 14, color: colors.ink },
  prefHint: { ...type.caption, fontSize: 12, marginTop: 1 },
  phoneSays: { ...type.caption, fontSize: 12, marginTop: spacing.sm },
  // A link under a setting's words, 44 points tall to the finger: the room above its words is its own.
  linkHit: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  phoneLink: { fontSize: 13, color: colors.accent },
  subSetting: { marginTop: spacing.xl },
  choices: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  choice: {
    flex: 1,
    paddingVertical: 9,
    alignItems: "center",
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.paperRaised,
  },
  choiceOn: { backgroundColor: colors.shutter, borderColor: colors.shutter },
  choiceText: { fontSize: 13, fontWeight: "600", color: colors.ink },
  choiceTextOn: { color: colors.onShutter },
});
