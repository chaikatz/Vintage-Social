import React, { useRef, useState } from "react";
import { Alert, FlatList, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Button } from "@/components/Button";
import { NamedWords } from "@/components/MemberText";
import { GRID_GAP, PhotoTile } from "@/components/PhotoGrid";
import { RemovalDeadline } from "@/components/admin/RemovalDeadline";
import { removePost, type ReportWithRefs } from "@/api/moderation";
import { fetchProfileByUsername, usernameNow } from "@/api/profiles";
import { fetchUserPosts } from "@/api/posts";
import { colors, radii, spacing, type } from "@/theme";
import { showAlert, showPrompt } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { firstUsername } from "@/utils/removalWhere";
import { removalLookup, type NamedMember } from "@/utils/usernameChange";
import type { PostRow, RemovalRequestRow } from "@/types/db";

/**
 * A removal request from the website's form (0046), as the admins' queue
 * shows it: one report per request, read with the request as it was sent.
 *
 * What it asks, who asked and for whom, and where they say the photograph
 * is. When the database matched a link in it to a photograph (post_id),
 * that photograph can be opened and removed from here; whether it matched
 * or not, any photograph can be found by its member and removed, for the
 * copies are found by hand. The card stays open after a removal, so they
 * can be: it is closed once the person who asked has been written to
 * (Mark handled), or when the request is not one (Not a valid request).
 *
 * The member whose photograph is removed is told only "Removed after
 * report: <reason>" (admin_remove_post, 0030), never who asked. Nothing
 * here writes to the person who asked: their address is copied, to be
 * written to from the support address, so no admin's own address reaches
 * them.
 */

/** The line above the card: what it is, its reference, and its kind. */
export function removalEyebrow(request: Pick<RemovalRequestRow, "reference" | "kind">): string {
  const kind = request.kind === "intimate" ? " · INTIMATE IMAGE" : request.kind === "copyright" ? " · COPYRIGHT" : "";
  return `REMOVAL REQUEST · ${request.reference}${kind}`;
}

/** Who asked, and for whom. */
export function removalFrom(request: Pick<RemovalRequestRow, "name" | "kind" | "acting_for" | "relationship">): string {
  const self = request.acting_for === "self";
  const as = request.relationship ? ` (${request.relationship})` : "";
  const who =
    request.kind === "intimate"
      ? self
        ? "the person shown"
        : `acting for them${as}`
      : request.kind === "copyright"
        ? self
          ? "the owner of the work"
          : `acting for the owner${as}`
        : self
          ? "asking for themselves"
          : `acting for someone${as}`;
  return `From ${request.name}, ${who}.`;
}

/** The note a removal leaves the photograph's member: the reason alone, never who asked. */
export function removalNote(report: Pick<ReportWithRefs, "reason">): string {
  return "Removed after report: " + report.reason;
}

interface Props {
  report: ReportWithRefs;
  request: RemovalRequestRow;
  /** On the open list: its deadline and its buttons. */
  open: boolean;
  /** What the queue says has gone since it was filed, or that nothing was matched (goneSince). */
  gone: string | null;
  /** Opens the photograph the request was matched to. */
  onView: () => void;
  /** Closes the request, through the queue's one action: handled, or not a valid request. */
  onClose: (status: "resolved" | "dismissed", note: string) => void;
}

export function RemovalCard({ report, request, open, gone, onView, onClose }: Props) {
  const { width } = useWindowDimensions();
  const [removed, setRemoved] = useState<readonly string[]>([]);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  // The photographs of the member the admin named, to choose from, under their name now, and the name typed when
  // it is one they have left.
  const [sheet, setSheet] = useState<{ member: string; formerly: string | null; posts: PostRow[] } | null>(null);
  // Checked and set in the tap itself: a second tap before the first is done does nothing.
  const working = useRef(false);

  const removeBy = report.remove_by ?? request.remove_by;
  const linked = report.post_id;
  const chosen = removed.filter((id) => id !== linked).length;

  const failed = (err: unknown) => showAlert("Action failed", errorMessage(err, "Nothing changed. Try again in a moment."));

  const work = async (step: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await step();
    } catch (err) {
      failed(err);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const removeOne = (postId: string) =>
    work(async () => {
      await removePost(postId, removalNote(report));
      setRemoved((r) => (r.includes(postId) ? r : [...r, postId]));
    });

  const confirmRemove = (postId: string) =>
    showAlert("Remove this photograph?", "Its member is told it was removed after a report, never who asked.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => void removeOne(postId) },
    ]);

  const openSheet = async (member: NamedMember, formerly: string | null) => {
    setSheet({ member: member.username, formerly, posts: await fetchUserPosts(member.id) });
  };

  // A request can name a member by a username they have since left (0056), and the name may be someone else's
  // now: who has it, and who left it last (username_now: for an admin, any name ever left, whoever has it now),
  // asked together (removalLookup). The sheet names the member whose photographs it shows, and the name typed
  // when they have left it; two members, and the admin is asked which.
  const findMember = (typed: string) =>
    work(async () => {
      const asked = typed.trim().replace(/^@/, "").toLowerCase();
      const [holder, before] = await Promise.all([fetchProfileByUsername(asked), usernameNow(asked)]);
      const leaver = before && before !== holder?.username ? await fetchProfileByUsername(before) : null;
      const found = removalLookup(asked, holder, leaver);
      if (found.found === "nobody") {
        showAlert("Not found", "No member has or had that username.");
        return;
      }
      if (found.found === "one") {
        await openSheet(found.member, found.formerly);
        return;
      }
      showAlert(
        "Two members",
        `${found.now.username} has this username now. ${found.before.username} had it before. Whose photograph is it?`,
        [
          { text: found.now.username, onPress: () => void work(() => openSheet(found.now, null)) },
          { text: found.before.username, onPress: () => void work(() => openSheet(found.before, asked)) },
          { text: "Cancel", style: "cancel" },
        ],
      );
    });

  const choose = () => {
    const suggested = firstUsername(request.locations);
    const title = "Whose photograph?";
    const message = suggested
      ? `The username of the member who posted it. What was sent points to ${suggested}.`
      : "The username of the member who posted it.";
    // showPrompt's prompt on iOS opens empty: this one opens with the name the request points at, to keep or change.
    if (Platform.OS === "ios") {
      Alert.prompt(
        title,
        message,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Find",
            onPress: (value?: string) => {
              if (value?.trim()) void findMember(value);
            },
          },
        ],
        "plain-text",
        suggested ?? "",
      );
      return;
    }
    showPrompt(title, message, (value) => void findMember(value), suggested ?? undefined);
  };

  const copyAddress = () =>
    work(async () => {
      await Clipboard.setStringAsync(request.email);
      setCopied(true);
    });

  const notValid = () =>
    showAlert("Not a valid request?", "It is closed, and nothing is removed.", [
      { text: "Cancel", style: "cancel" },
      { text: "Close it", style: "destructive", onPress: () => onClose("dismissed", "Not a valid request") },
    ]);

  const tile = (width - GRID_GAP * 2) / 3;
  const left = sheet ? sheet.posts.filter((p) => !removed.includes(p.id)) : [];

  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>{removalEyebrow(request)}</Text>
      {open && removeBy ? <RemovalDeadline removeBy={removeBy} /> : null}
      {request.suspect ? (
        <Text style={styles.suspect}>Sent with the form’s hidden field filled in: possibly automated. Read it before acting.</Text>
      ) : null}
      <Text style={styles.from}>{removalFrom(request)}</Text>
      <Text style={styles.part} selectable>
        <Text style={styles.partLabel}>Where: </Text>
        {request.locations}
      </Text>
      <Text style={styles.part} selectable>
        <Text style={styles.partLabel}>What: </Text>
        {request.description}
      </Text>
      {request.kind === "copyright" ? (
        <Text style={styles.part} selectable>
          <Text style={styles.partLabel}>The work: </Text>
          {request.work ?? ""}
        </Text>
      ) : null}
      {open && gone ? <Text style={styles.gone}>{gone}</Text> : null}
      {report.resolution_note ? (
        <View style={styles.resolution}>
          <Text style={styles.resolutionText}>Resolution: {report.resolution_note}</Text>
        </View>
      ) : null}
      {chosen > 0 ? <Text style={styles.done}>Removed: {chosen}</Text> : null}
      {copied ? <Text style={styles.done}>Copied. Write from support@vintagesocial.app, not your own address.</Text> : null}
      {open ? (
        <View style={styles.actions}>
          {linked ? (
            <>
              <Button title="View" variant="secondary" small onPress={onView} style={styles.action} />
              {removed.includes(linked) ? (
                <View style={[styles.action, styles.removedBox]}>
                  <Text style={styles.removed}>Removed</Text>
                </View>
              ) : (
                <Button
                  title="Remove the photograph"
                  variant="danger"
                  small
                  disabled={busy}
                  onPress={() => confirmRemove(linked)}
                  style={styles.action}
                />
              )}
            </>
          ) : null}
          <Button title="Choose a photograph" variant="secondary" small disabled={busy} onPress={choose} style={styles.action} />
          <Button title="Copy address" variant="secondary" small disabled={busy} onPress={copyAddress} style={styles.action} />
          <Button
            title="Mark handled"
            variant="secondary"
            small
            disabled={busy}
            onPress={() => onClose("resolved", "Handled: " + request.reference)}
            style={styles.action}
          />
          <Button title="Not a valid request" variant="secondary" small disabled={busy} onPress={notValid} style={styles.action} />
        </View>
      ) : null}
      <Modal visible={sheet != null} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSheet(null)}>
        {sheet ? (
          <View style={styles.sheet}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>Choose the photograph</Text>
              <Pressable onPress={() => setSheet(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Done">
                <Text style={styles.sheetDone}>Done</Text>
              </Pressable>
            </View>
            {/* Whose photographs these are, and the name they were found by when it is one they have left. */}
            <Text style={styles.sheetWho}>
              <NamedWords words={(name) => `${name}’s photographs.`} name={sheet.member} size={15} />
              {sheet.formerly ? " " : null}
              {sheet.formerly ? <NamedWords words={(name) => `They had the username ${name}.`} name={sheet.formerly} size={15} /> : null}
            </Text>
            <Text style={styles.sheetHint}>
              {left.length ? "Tap the photograph to remove." : "No photographs of theirs are left to remove."}
            </Text>
            <FlatList
              data={left}
              keyExtractor={(p) => p.id}
              numColumns={3}
              columnWrapperStyle={{ gap: GRID_GAP }}
              contentContainerStyle={{ gap: GRID_GAP }}
              renderItem={({ item }) => (
                <PhotoTile post={item} size={tile} onPress={() => confirmRemove(item.id)} accessibilityLabel="Remove this photograph" />
              )}
            />
          </View>
        ) : null}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderBottomWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },
  eyebrow: { ...type.label, fontSize: 11 },
  suspect: { fontSize: 13, color: colors.danger, marginTop: spacing.xs },
  from: { fontSize: 15, fontWeight: "600", color: colors.ink, marginTop: spacing.xs },
  part: { ...type.body, fontSize: 13, lineHeight: 18, color: colors.inkSoft, marginTop: spacing.xs },
  partLabel: { fontWeight: "600", color: colors.ink },
  gone: { ...type.body, fontSize: 13, fontStyle: "italic", color: colors.inkSoft, marginTop: spacing.xs },
  resolution: {
    marginTop: spacing.sm,
    backgroundColor: colors.paperSunken,
    borderRadius: radii.sm,
    padding: spacing.sm,
  },
  resolutionText: { fontSize: 12, color: colors.inkSoft },
  done: { fontSize: 13, color: colors.ink, marginTop: spacing.sm },
  actions: { flexDirection: "row", flexWrap: "wrap", marginTop: spacing.md, gap: spacing.sm },
  action: { flexGrow: 1, flexBasis: "45%" },
  removedBox: { alignItems: "center", justifyContent: "center" },
  removed: { fontSize: 13, fontWeight: "600", color: colors.inkSoft },
  sheet: { flex: 1, backgroundColor: colors.paper },
  sheetHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  sheetTitle: { fontSize: 15, fontWeight: "600", color: colors.ink },
  sheetDone: { fontSize: 15, fontWeight: "600", color: colors.accent },
  sheetWho: { fontSize: 15, color: colors.ink, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  sheetHint: { ...type.caption, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
});
