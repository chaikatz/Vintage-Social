import React, { useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { showAlert } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Screen } from "@/components/Screen";
import { useSession } from "@/providers/SessionProvider";
import { LoadFailed } from "@/components/LoadFailed";
import { InvitationDrawing } from "@/components/InvitationDrawing";
import { MarkStage } from "@/components/MarkStage";
import { NoticeOffer } from "@/components/NoticeOffer";
import { UserRow } from "@/components/UserRow";
import { Wordmark } from "@/components/Wordmark";
import { colors, radii, spacing, type } from "@/theme";
import {
  INVITATIONS_NOT_READY,
  cancelInvitation,
  closeSharedLink,
  fetchJoinedWithMyInvitation,
  fetchMyInvitations,
  makeInvitation,
  type UnusedInvitation,
} from "@/api/invitations";
import { postAge } from "@/utils/time";
import { inviteShareContent, inviteUrl, inviteUrlLabel } from "@/utils/inviteLink";
import { invitationDay } from "@/utils/inviteShare";
import { ruleWidth } from "@/components/gate/rule";
import { waitOnInviteSheet } from "@/utils/inviteSheet";
import { fetchMyKey } from "@/api/keys";
import { KeyButton } from "@/components/keys/KeyButton";

// A row that breaks this screen breaks only this screen, with the way back on its
// page as well as in its header: a screen opened from a link has no back button
// (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/**
 * Invitations.
 *
 * Each invitation is for one person the member knows (house rule II), and
 * lets one person in: "Send an invitation" makes one on the server
 * (create_invitation, migration 0053) and hands its link to the share
 * sheet. It is spent when that person joins, so a link that travels
 * further than meant lets in one person, not everyone who sees it. One
 * nobody uses lapses after 30 days, and the member may cancel any not used
 * yet; while unused, each holds a place in the member's allowance.
 *
 * How many a member has is the admins' to say, a setting on the server
 * (default_invite_quota, 0016), and is never shown here as a number (the
 * owner's decision A): only, when none is left, that none is.
 *
 * A share sheet put away untouched (iOS says so) cancels the invitation
 * it was given, quietly, so a member who changes their mind is not left
 * holding a place for nobody. An app chosen and backed out of says
 * nothing, nor does Android's sheet, and should the cancel fail, the
 * invitation waits under "Not used yet", where it can be cancelled by hand.
 *
 * The card is what the recipient sees on the way in — the V on cream — so
 * a member knows what they are handing over. Its words and its V are
 * printed over the owner's faint pencil drawing of an evening in a ballroom
 * (InvitationDrawing), edge to edge. The actions are words with
 * the short rule, as they are at the door. A member's old shared link,
 * from before invitations were made one at a time, is shown while it
 * still lets people in, and can be closed.
 *
 * Above the card's top-right corner, the member's own key (0058: every
 * member receives theirs when they're accepted), which opens it
 * (app/key.tsx). A member who holds none (one whose key was reported lost,
 * an account without a member number) sees nothing there.
 */

export default function Invitations() {
  const router = useRouter();
  const queryClient = useQueryClient();
  // Keyed to the member: on a shared phone the next account must never see this one's invitations.
  const { session } = useSession();
  const myId = session?.user?.id ?? "";
  const mine = useQuery({ queryKey: ["my-invitations", myId], queryFn: fetchMyInvitations, enabled: Boolean(myId) });
  // The members who joined with this member's invitation, newest first (src/api/invitations.ts).
  const joined = useQuery({
    queryKey: ["joined-with-my-invitation", myId],
    queryFn: () => fetchJoinedWithMyInvitation(myId),
    enabled: Boolean(myId),
  });
  // The member's own key, under the key screen's own query (null before 0057, and for a member who holds none).
  const myKey = useQuery({ queryKey: ["my-key", myId], queryFn: fetchMyKey, enabled: Boolean(myId) });

  // Every hook lives above the loading return below. One declared after it
  // ran on some renders and not others, and React threw the moment the
  // invitations arrived — which is what "Invitations crashes" was.
  // The invitation whose link was copied last, said as "Copied" for two seconds.
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // An invitation went out through the share sheet: the offer to hear when they join may follow it.
  const [sent, setSent] = useState(false);
  // One sheet per tap: a second tap while the first is on its way does nothing.
  const [making, setMaking] = useState(false);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["my-invitations", myId] });

  // False when there was nothing to cancel: someone joined with it a moment
  // before, or it was cancelled already (on another phone, or by an admin
  // lowering the allowance). The title holds either way, and both lists read
  // again, so whoever joined shows under "Joined with your invitation".
  const cancel = useMutation({
    mutationFn: cancelInvitation,
    onSuccess: (done) => {
      refresh();
      queryClient.invalidateQueries({ queryKey: ["joined-with-my-invitation", myId] });
      if (!done) showAlert("Nothing to cancel", "Someone joined with that invitation, or it was cancelled already.");
    },
    onError: (err) => showAlert("Couldn’t cancel it", errorMessage(err, "The invitation is unchanged. Try again in a moment.")),
  });
  const close = useMutation({
    mutationFn: closeSharedLink,
    onSuccess: refresh,
    onError: (err) => showAlert("Couldn’t close it", errorMessage(err, "Your old link is unchanged. Try again in a moment.")),
  });

  if (mine.isLoading || !mine.data) {
    const notReady = mine.error instanceof Error && mine.error.message === INVITATIONS_NOT_READY;
    return (
      <Screen>
        {notReady ? (
          <Text style={styles.notReady}>{INVITATIONS_NOT_READY}</Text>
        ) : mine.isError ? (
          <LoadFailed what="your invitations" onRetry={() => mine.refetch()} />
        ) : (
          <ActivityIndicator style={{ marginTop: spacing.xxl }} color={colors.inkFaint} />
        )}
      </Screen>
    );
  }

  const { unused, left, shared } = mine.data;
  const canMake = left > 0;

  // Made on the server, then handed to the share sheet: the link alone, as
  // the owner asked (inviteShareContent). The page it opens shows the code
  // too, which is what the recipient types after installing the app.
  const sendOne = async () => {
    if (making || !canMake) return;
    setMaking(true);
    try {
      let made: { id: string; code: string };
      try {
        made = await makeInvitation();
      } catch (err) {
        showAlert("Couldn’t make an invitation", errorMessage(err, "No invitation was made. Try again in a moment."));
        return;
      }
      const id = made.id;
      try {
        // Waited on until the sheet is up at the latest (src/utils/inviteSheet.ts): iOS never answers
        // an app chosen and backed out of. What the sheet does say is acted on when it says it: one
        // that went out offers the notice; one put away untouched takes the invitation with it (a
        // failure here leaves it under Not used yet).
        await waitOnInviteSheet(Share.share(inviteShareContent(inviteUrl(made.code), Platform.OS)), {
          shared: () => setSent(true),
          dismissed: () => cancelInvitation(id).catch(() => undefined).then(refresh),
        });
      } catch {
        showAlert("Couldn’t open sharing", "Your invitation is made. Copy it under Not used yet and send it yourself.");
      }
    } finally {
      setMaking(false);
      refresh();
    }
  };

  const copy = async (invitation: UnusedInvitation) => {
    await Clipboard.setStringAsync(inviteUrl(invitation.code));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCopiedId(invitation.id);
    setTimeout(() => setCopiedId((current) => (current === invitation.id ? null : current)), 2000);
  };

  const confirmCancel = (invitation: UnusedInvitation) =>
    showAlert("Cancel this invitation?", "Its link stops working, and you can make another.", [
      { text: "Keep it", style: "cancel" },
      { text: "Cancel invitation", style: "destructive", onPress: () => cancel.mutate(invitation.id) },
    ]);

  const confirmClose = () =>
    showAlert("Close your old link?", "No one else can join through it. Everyone who already joined stays yours.", [
      { text: "Keep it", style: "cancel" },
      { text: "Close it", style: "destructive", onPress: () => close.mutate() },
    ]);

  return (
    <Screen padded={false}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Your key, above the card's top-right corner: its place is kept while it is read, so the card stays put. */}
        {myKey.data || myKey.isLoading ? (
          <View style={styles.keyRow}>
            {myKey.data ? <KeyButton keyNo={myKey.data.key_no} onPress={() => router.push("/key")} /> : null}
          </View>
        ) : null}
        {/* What the other person receives, shown to the person sending it. */}
        <View style={styles.card}>
          {/* The ballroom, faint, behind everything the card says: first, so all of it is printed over the drawing. */}
          <InvitationDrawing radius={radii.sm} />
          <Wordmark style={styles.cardBrand} tagline="Members only" />
          <MarkStage height={140} fill={1.15} style={styles.cardMark} />
          <Text style={styles.cardEyebrow}>By invitation</Text>
          <Text style={styles.cardFor}>For one person you know.</Text>
        </View>
        {/* After an invitation has gone out, the offer to hear when they join (it draws nothing unless one is due). */}
        {sent && myId ? <NoticeOffer userId={myId} moment="invitation" /> : null}

        <View style={styles.actions}>
          <Pressable
            style={({ pressed }) => [styles.word, !canMake && styles.wordOff, pressed && styles.pressed]}
            onPress={sendOne}
            disabled={!canMake || making}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canMake || making }}
          >
            <Text style={styles.wordText}>Send an invitation</Text>
            <View style={[styles.wordRule, { width: ruleWidth("Send an invitation") }]} />
          </Pressable>
        </View>

        {/* What an invitation is, said the way it behaves. No number: only, when none is left, that none is, and why. */}
        <Text style={styles.note}>
          {canMake
            ? "Each invitation lets one person in. Make one for someone you know, and send it to them. One nobody uses lapses after 30 days."
            : unused.length > 0
              ? "Every invitation you were given is used or waiting under Not used yet. Cancel one to make another, or the admins can give you more."
              : "You have no invitations to send. The admins can give you more."}
        </Text>

        {/* The invitations made and not used yet, newest first: each can be copied again, or cancelled. */}
        {unused.length > 0 ? (
          <View style={styles.unused}>
            <Text style={styles.sectionLabel}>Not used yet</Text>
            {unused.map((invitation) => (
              <View key={invitation.id} style={styles.unusedRow}>
                <View style={styles.grow}>
                  <Text style={styles.code}>{invitation.code}</Text>
                  <Text style={styles.dates}>
                    Made {invitationDay(invitation.created_at)} · lapses {invitationDay(invitation.expires_at)}
                  </Text>
                </View>
                <Pressable onPress={() => copy(invitation)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Copy invitation">
                  <Text style={styles.rowAction}>{copiedId === invitation.id ? "Copied" : "Copy"}</Text>
                </Pressable>
                <Pressable
                  onPress={() => confirmCancel(invitation)}
                  hitSlop={8}
                  disabled={cancel.isPending}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel invitation"
                >
                  <Text style={[styles.rowAction, styles.rowCancel]}>Cancel</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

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

        {/* The link shared before 1.3, while it still lets people in: said once, and closed with a tap. */}
        {shared ? (
          <View style={styles.oldLink}>
            <View style={styles.rule} />
            <Text style={styles.sectionLabel}>Your old link</Text>
            <Text style={styles.oldLinkText}>
              {canMake
                ? `${inviteUrlLabel(shared.slug)}, from before invitations were made one at a time, still lets people in ${
                    shared.until ? `until ${invitationDay(shared.until, { utc: true })}` : "for now"
                  }.`
                : `${inviteUrlLabel(shared.slug)}, from before invitations were made one at a time, lets no one in while you have no invitations to send.`}
            </Text>
            <Pressable style={styles.closeLink} onPress={confirmClose} disabled={close.isPending} accessibilityRole="button">
              <Text style={styles.closeLinkText}>Close it</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxl },

  // Your key (KeyButton): above the card's top-right corner, its right edge on the card's, the row as tall as its
  // 44-point target. Raised into the page's top padding, and clear of the card: its target ends 12 points above the
  // card's edge, the key and its words 16.
  keyRow: { flexDirection: "row", justifyContent: "flex-end", minHeight: 44, marginTop: -spacing.md, marginBottom: spacing.md },

  // The card a member hands over, printed like the door: the name small in
  // the corner, the V, and who it is for beneath. It is a card, the thing
  // that is sent, so it reads as one lying on the page: on a stock a shade
  // brighter than the paper, with a fine edge and a soft shadow under it,
  // the way a printed invitation casts one on a desk. (On the dark print
  // the shadow is lost on black; the raised stock and its edge carry it
  // there.) The drawing behind its words is clipped to these corners inside
  // the card (InvitationDrawing), not by the card itself, which would clip
  // the shadow on the iPhone.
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
  cardFor: {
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

  note: { ...type.caption, marginTop: spacing.md, lineHeight: 19, textAlign: "center" },
  notReady: { ...type.caption, color: colors.inkSoft, marginTop: spacing.xxl, textAlign: "center", lineHeight: 19 },

  grow: { flex: 1 },
  unused: { marginTop: spacing.xl },
  unusedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  code: { fontFamily: type.mono, fontSize: 15, letterSpacing: 1.5, color: colors.ink },
  dates: { ...type.caption, fontSize: 12, color: colors.inkFaint, marginTop: 3 },
  rowAction: {
    fontFamily: type.mono,
    fontSize: 11,
    letterSpacing: 2,
    textTransform: "uppercase",
    color: colors.accent,
  },
  rowCancel: { color: colors.danger },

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

  rule: { height: 1, backgroundColor: colors.border, marginBottom: spacing.xl },
  oldLink: { marginTop: spacing.xl },
  oldLinkText: { ...type.caption, color: colors.inkSoft, marginTop: spacing.sm, lineHeight: 19 },
  closeLink: { marginTop: spacing.lg, alignItems: "center" },
  closeLinkText: { ...type.caption, color: colors.danger },
});
