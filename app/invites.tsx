import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { showAlert } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { Screen } from "@/components/Screen";
import { useSession } from "@/providers/SessionProvider";
import { LoadFailed } from "@/components/LoadFailed";
import { MarkStage } from "@/components/MarkStage";
import { NoticeOffer } from "@/components/NoticeOffer";
import { UserRow } from "@/components/UserRow";
import { Wordmark } from "@/components/Wordmark";
import { colors, radii, spacing, type } from "@/theme";
import { fetchInviteLink, rotateInviteLink, setInviteSlug } from "@/api/membership";
import { fetchJoinedWithMyInvitation } from "@/api/invitations";
import { postAge } from "@/utils/time";
import {
  SLUG_MAX,
  SLUG_MIN,
  describeSlugProblem,
  inviteLinkIsWeb,
  inviteShareContent,
  inviteUrl,
  inviteUrlLabel,
} from "@/utils/inviteLink";
import { KEYBOARD_DONE } from "@/components/KeyboardDone";
import { ruleWidth } from "@/components/gate/rule";

// A row that breaks this screen breaks only this screen, with the way back on its
// page as well as in its header: a screen opened from a link has no back button
// (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/**
 * Invitations.
 *
 * One link, kept for as long as the member wants it. Each invitation is
 * for someone the member knows (house rule II). The allowance is only
 * spent when somebody actually joins through it — sending costs nothing —
 * which is the whole reason this is a link and not a pile of one-shot
 * codes. People hoarded the codes because sending one cost you it whether
 * or not anybody came. How many a member has is the admins' to say, a
 * setting on the server (default_invite_quota, 0016), never a number here.
 *
 * The card is what the recipient sees on the way in — the V on cream, the
 * address beneath it — so a member knows what they are handing over. The
 * actions are words with the short rule, as they are at the door.
 */

export default function Invitations() {
  const router = useRouter();
  const queryClient = useQueryClient();
  // Keyed to the member: on a shared phone the next account must never see this one's link.
  const { session } = useSession();
  const myId = session?.user?.id ?? "";
  const link = useQuery({ queryKey: ["invite-link", myId], queryFn: fetchInviteLink, enabled: Boolean(myId) });
  // The members who joined with this member's invitation, newest first (src/api/invitations.ts).
  const joined = useQuery({
    queryKey: ["joined-with-my-invitation", myId],
    queryFn: () => fetchJoinedWithMyInvitation(myId),
    enabled: Boolean(myId),
  });

  const [suffix, setSuffix] = useState("");
  const [copied, setCopied] = useState(false);
  // Most members never change the address. The editor stays folded so the
  // screen is the card, the button and the count — nothing to read first.
  const [editing, setEditing] = useState(false);
  // Every hook lives above the loading return below. One declared after it
  // ran on some renders and not others, and React threw the moment the
  // link arrived — which is what "Invitations crashes" was.
  const [codeCopied, setCodeCopied] = useState(false);
  // An invitation went out through the share sheet: the offer to hear when they join may follow it.
  const [sent, setSent] = useState(false);

  // The field starts as whatever the link currently is, so editing it reads
  // as changing something rather than filling something in.
  useEffect(() => {
    if (link.data?.slug) setSuffix(link.data.slug);
  }, [link.data?.slug]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["invite-link", myId] });
  // The words our own SQL raised (a suffix taken, or reserved) are shown; never the database's own.
  const fail = (err: unknown) =>
    showAlert("That didn’t work", errorMessage(err, "Nothing changed. Try again in a moment."));

  const rename = useMutation({
    mutationFn: setInviteSlug,
    onSuccess: () => {
      refresh();
      setEditing(false);
    },
    onError: fail,
  });
  const rotate = useMutation({ mutationFn: rotateInviteLink, onSuccess: refresh, onError: fail });

  if (link.isLoading || !link.data) {
    return (
      <Screen>
        {link.isError ? (
          <LoadFailed what="your invitation" onRetry={() => link.refetch()} />
        ) : (
          <ActivityIndicator style={{ marginTop: spacing.xxl }} color={colors.inkFaint} />
        )}
      </Screen>
    );
  }

  const { slug, allowance, used } = link.data;
  const left = Math.max(0, allowance - used);
  const url = inviteUrl(slug);
  const problem = describeSlugProblem(suffix);
  const unchanged = suffix.trim().toLowerCase() === slug;

  const copy = async () => {
    await Clipboard.setStringAsync(url);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  // The code is the link's ending. It is what somebody types after
  // installing the app, when the link they tapped is long gone.
  const copyCode = async () => {
    await Clipboard.setStringAsync(slug);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 2000);
  };

  // The share sheet sends the link alone, as the owner asked: no words.
  // The page it opens shows the code too, which is what the recipient
  // types after installing the app (inviteShareContent).
  const send = () =>
    Share.share(inviteShareContent(url, Platform.OS)).catch(() =>
      // A share sheet that could not open used to end in silence.
      showAlert("Couldn’t open sharing", "Copy the link or the code and send it yourself."),
    );
  // Only a share that went somewhere counts as sent: a sheet put away unused, or one that never opened, does not.
  const sendThenOffer = async () => {
    const r = await send();
    if (r && r.action === Share.sharedAction) setSent(true);
  };

  const confirmRotate = () =>
    showAlert(
      "Replace this link?",
      "The address you have already given out will stop working. Anyone who has " +
        "already joined stays yours.",
      [
        { text: "Keep it", style: "cancel" },
        { text: "Replace", style: "destructive", onPress: () => rotate.mutate() },
      ],
    );

  return (
    <Screen padded={false}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {/* What the other person receives, shown to the person sending it. */}
        <View style={styles.card}>
          <Wordmark style={styles.cardBrand} tagline="Members only" />
          <MarkStage height={140} fill={1.15} style={styles.cardMark} />
          <Text style={styles.cardEyebrow}>By invitation</Text>
          <Text style={styles.cardLink} numberOfLines={2}>
            {inviteUrlLabel(slug)}
          </Text>
        </View>
        {/* After an invitation has gone out, the offer to hear when they join (it draws nothing unless one is due). */}
        {sent && myId ? <NoticeOffer userId={myId} moment="invitation" /> : null}

        <View style={styles.actions}>
          <Pressable style={({ pressed }) => [styles.word, pressed && styles.pressed]} onPress={sendThenOffer} accessibilityRole="button">
            <Text style={styles.wordText}>Send invitation</Text>
            <View style={[styles.wordRule, { width: ruleWidth("Send invitation") }]} />
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.word, pressed && styles.pressed]}
            onPress={copy}
            accessibilityRole="button"
            accessibilityLabel="Copy link"
          >
            <Text style={styles.wordText}>{copied ? "Copied" : "Copy"}</Text>
            <View style={[styles.wordRule, { width: ruleWidth(copied ? "Copied" : "Copy") }]} />
          </Pressable>
        </View>

        {/* The code on its own, for the person who has to type it. */}
        <Pressable style={styles.codeRow} onPress={copyCode} accessibilityLabel="Copy invitation code">
          <View style={styles.grow}>
            <Text style={styles.codeLabel}>Invitation code</Text>
            <Text style={styles.code}>{slug}</Text>
          </View>
          <Text style={styles.codeCopy}>{codeCopied ? "Copied" : "Copy code"}</Text>
        </Pressable>

        {/* The count, said the way it actually behaves. */}
        <View style={styles.allowanceRow}>
          <Text style={styles.allowance}>{left}</Text>
          <Text style={styles.allowanceOf}>
            {left === 1 ? "invitation" : "invitations"} left · {used} of {allowance} taken up
          </Text>
        </View>
        <Text style={styles.allowanceNote}>
          {left > 0
            ? "One is spent when someone joins through your link, not when you send it. Each one is for someone you know."
            : "Every invitation you were given has been taken up. Your link still opens VINTAGE, but no one else can join through it."}
        </Text>

        {/* Who came in through it, newest first: their pages are a tap away. Nothing at all until someone has. */}
        {joined.data && joined.data.length > 0 ? (
          <View style={styles.joined}>
            <Text style={[styles.sectionLabel, styles.joinedLabel]}>Joined with your invitation</Text>
            {joined.data.map((member) => (
              <UserRow
                key={member.id}
                username={member.username}
                avatarPath={member.avatar_url}
                title={member.full_name}
                subtitle={member.approved_at ? postAge(member.approved_at) : null}
                onPress={() => router.push(`/user/${member.username}`)}
              />
            ))}
          </View>
        ) : null}

        {!inviteLinkIsWeb() ? (
          <Text style={styles.note}>
            This link opens VINTAGE for anyone who already has it. Once the invitation
            page is live it will work for people who don't.
          </Text>
        ) : null}

        <View style={styles.rule} />

        {editing ? (
          <>
            <Text style={styles.sectionLabel}>The address</Text>
            <TextInput
              inputAccessoryViewID={KEYBOARD_DONE}
              value={suffix}
              onChangeText={(t) => setSuffix(t.replace(/[^A-Za-z0-9-]/g, "").toLowerCase().slice(0, SLUG_MAX))}
              style={styles.input}
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              placeholder="your-name-here"
              placeholderTextColor={colors.inkFaint}
            />
            <Text style={[styles.hint, problem && styles.hintBad]}>
              {problem ??
                `${SLUG_MIN} to ${SLUG_MAX} letters, numbers or hyphens. Changing it replaces the address you have given out; everyone who already joined stays yours.`}
            </Text>
            <View style={styles.editorActions}>
              <Pressable
                style={[styles.word, (Boolean(problem) || unchanged) && styles.wordOff]}
                disabled={Boolean(problem) || unchanged || rename.isPending}
                onPress={() => rename.mutate(suffix.trim().toLowerCase())}
                accessibilityRole="button"
              >
                <Text style={styles.wordText}>Update address</Text>
                <View style={[styles.wordRule, { width: ruleWidth("Update address") }]} />
              </Pressable>
              <Pressable
                style={styles.cancel}
                onPress={() => {
                  setSuffix(slug);
                  setEditing(false);
                }}
              >
                <Text style={styles.cancelText}>Keep it</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <Pressable style={styles.fold} onPress={() => setEditing(true)}>
            <View style={styles.foldText}>
              <Text style={styles.foldTitle}>Change the address</Text>
              <Text style={styles.foldBody}>{inviteUrlLabel(slug)}</Text>
            </View>
            <Feather name="chevron-right" size={16} color={colors.inkFaint} />
          </Pressable>
        )}

        <Pressable style={styles.revoke} onPress={confirmRotate} disabled={rotate.isPending}>
          <Text style={styles.revokeText}>Replace with a new link</Text>
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxl },

  // The card a member hands over, printed like the door: the name small in
  // the corner, the V, the address beneath. It is a card, the thing that is
  // sent, so it reads as one lying on the page: on a stock a shade brighter
  // than the paper, with a fine edge and a soft shadow under it, the way a
  // printed invitation casts one on a desk. (On the dark print the shadow
  // is lost on black; the raised stock and its edge carry it there.)
  card: {
    backgroundColor: colors.paperRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
    paddingHorizontal: spacing.xl,
    alignItems: "center",
  },
  cardBrand: { alignSelf: "flex-start" },
  cardMark: { marginTop: spacing.sm },
  cardEyebrow: {
    fontFamily: type.mono,
    fontSize: 9,
    letterSpacing: 2.6,
    textTransform: "uppercase",
    color: colors.inkFaint,
    marginTop: spacing.lg,
  },
  cardLink: {
    fontFamily: type.mono,
    fontSize: 11,
    letterSpacing: 1.2,
    color: colors.inkSoft,
    textAlign: "center",
    marginTop: spacing.sm,
  },

  // Words with the short rule, as at the door.
  actions: { flexDirection: "row", justifyContent: "center", gap: spacing.xxl, marginTop: spacing.md },
  word: { alignItems: "center", paddingVertical: spacing.md, paddingHorizontal: spacing.sm },
  wordOff: { opacity: 0.35 },
  wordText: {
    fontFamily: type.mono,
    fontSize: 11,
    letterSpacing: 2.4,
    marginRight: -2.4,
    textTransform: "uppercase",
    color: colors.ink,
  },
  wordRule: { width: 26, height: 1, backgroundColor: colors.ink, marginTop: 7, opacity: 0.8 },
  pressed: { opacity: 0.75 },

  grow: { flex: 1 },
  codeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginTop: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  codeLabel: {
    fontFamily: type.mono,
    fontSize: 10,
    letterSpacing: 2.4,
    textTransform: "uppercase",
    color: colors.inkFaint,
  },
  code: { fontFamily: type.mono, fontSize: 18, letterSpacing: 1.5, color: colors.ink, marginTop: 4 },
  codeCopy: {
    fontFamily: type.mono,
    fontSize: 11,
    letterSpacing: 2,
    textTransform: "uppercase",
    color: colors.accent,
  },
  allowanceRow: { flexDirection: "row", alignItems: "baseline", gap: spacing.sm, marginTop: spacing.xl },
  allowance: { ...type.title, fontSize: 28 },
  allowanceOf: { ...type.caption, color: colors.inkSoft },
  allowanceNote: { ...type.caption, marginTop: spacing.xs, lineHeight: 19 },
  note: { ...type.caption, color: colors.inkFaint, marginTop: spacing.md, lineHeight: 18 },

  rule: { height: 1, backgroundColor: colors.border, marginVertical: spacing.xl },

  // The members who joined with it: rows edge to edge, as every list of members is (UserRow keeps its own inset).
  joined: { marginTop: spacing.xl, marginHorizontal: -spacing.lg },
  joinedLabel: { paddingHorizontal: spacing.lg, marginBottom: spacing.xs },

  sectionLabel: {
    fontFamily: type.mono,
    fontSize: 10,
    letterSpacing: 2.4,
    textTransform: "uppercase",
    color: colors.inkFaint,
  },
  input: {
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    fontFamily: type.mono,
    fontSize: 14,
    color: colors.ink,
    backgroundColor: colors.paperRaised,
  },
  hint: { ...type.caption, fontSize: 12, color: colors.inkFaint, marginTop: spacing.sm, lineHeight: 17 },
  hintBad: { color: colors.danger },
  editorActions: { flexDirection: "row", alignItems: "center", gap: spacing.lg, marginTop: spacing.md },
  cancel: { paddingVertical: 11 },
  cancelText: { ...type.caption, color: colors.inkSoft },
  fold: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  foldText: { flex: 1 },
  foldTitle: { fontSize: 14, fontWeight: "600", color: colors.ink },
  foldBody: { fontFamily: type.mono, fontSize: 11, color: colors.inkFaint, marginTop: 2 },
  revoke: { marginTop: spacing.xl, alignItems: "center" },
  revokeText: { ...type.caption, color: colors.danger },
});
