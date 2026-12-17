import React, { useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Screen } from "@/components/Screen";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadFailed } from "@/components/LoadFailed";
import { Key3D } from "@/components/keys/Key3D";
import { fetchMyKey, fetchWalletPass, reportMyKeyLost } from "@/api/keys";
import { AddToWalletButton } from "@/wallet/AddToWalletButton";
import { addToWallet, canAddToWallet, isInWallet } from "@/wallet/wallet";
import { useSession } from "@/providers/SessionProvider";
import { showAlert } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { isFirstHundred, keyNumberText } from "@/utils/keys";
import { signatureDate } from "@/utils/time";
import { colors, spacing, type } from "@/theme";

// A row that breaks this screen breaks only this screen, with the way back on its
// page as well as in its header (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/**
 * Your key (migrations 0057 and 0058), from the key above your invitation
 * card on Invitations, or from the note that told you it was yours: the
 * gold key itself, turning slowly, its bit cut from your number and the
 * number engraved on its back (Key3D); its Nº, the day it became yours,
 * and its card in Apple Wallet. Every member receives their key when
 * they're accepted, their own member number its Nº. Keys are digital: the
 * club gives them in the app, and there is no physical key to hand over.
 * The first hundred say so: "One of the first hundred."
 *
 * The card is made and signed on the server (wallet-pass) for you alone,
 * and carries a code that only Reception reads, never your member number.
 * Apple's own button adds it; once Wallet holds it, "In Wallet". The
 * button is there only on an iPhone that can add a card and once the
 * server is ready to make one: until the owner has set the card up, there
 * is nothing about Wallet here at all, never anything that looks broken.
 *
 * A key reported lost stops working at once, card and all, and the club
 * issues a new one; the key on Invitations goes until it does.
 */
export default function OwnKey() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session, profile } = useSession();
  const userId = session?.user?.id ?? "";
  const myKey = useQuery({
    queryKey: ["my-key", userId],
    queryFn: fetchMyKey,
    enabled: Boolean(userId),
  });
  const key = myKey.data ?? null;
  // Asked of the server only on an iPhone that can add a card. A card that cannot be made (not set up yet, no key) is
  // not asked for again on this visit.
  const walletHere = canAddToWallet();
  const card = useQuery({
    queryKey: ["wallet-pass", key?.id],
    queryFn: fetchWalletPass,
    enabled: Boolean(key) && walletHere,
    retry: false,
    staleTime: Infinity,
  });
  const pass = card.data?.kind === "ready" ? card.data.pass : null;
  const inWallet = useQuery({
    queryKey: ["in-wallet", key?.id],
    queryFn: () => (pass ? isInWallet(pass) : Promise.resolve(false)),
    enabled: pass !== null,
  });
  const [adding, setAdding] = useState(false);
  // Checked and set in the tap itself: a second tap while Apple's sheet is coming asks for no second sheet.
  const opening = useRef(false);

  const report = useMutation({
    mutationFn: reportMyKeyLost,
    onSuccess: () => {
      queryClient.setQueryData(["my-key", userId], null);
      if (key) {
        queryClient.removeQueries({ queryKey: ["wallet-pass", key.id] });
        queryClient.removeQueries({ queryKey: ["in-wallet", key.id] });
      }
      queryClient.invalidateQueries({ queryKey: ["admin-keys"] });
      showAlert("Reported", "Thank you. The club will be in touch about a new key.");
      // Opened from a link, with nothing to go back to, the page says "No key" in place.
      if (router.canGoBack()) router.back();
    },
    onError: (err) => showAlert("Couldn’t report it", errorMessage(err, "Nothing changed. Try again in a moment.")),
  });

  const askReport = (keyNo: number) =>
    showAlert("Report your key lost?", `${keyNumberText(keyNo)} and its card stop working at once. The club will issue you a new one.`, [
      { text: "Report lost", style: "destructive", onPress: () => report.mutate() },
      { text: "Cancel", style: "cancel" },
    ]);

  const add = async () => {
    if (!pass || !key || opening.current) return;
    opening.current = true;
    setAdding(true);
    try {
      // True once Wallet holds it (added now, or there already); false when the member cancelled.
      if (await addToWallet(pass)) queryClient.setQueryData(["in-wallet", key.id], true);
    } catch (err) {
      showAlert("Couldn’t open Wallet", errorMessage(err, "Nothing changed. Try again in a moment."));
    } finally {
      opening.current = false;
      setAdding(false);
    }
  };

  if (!key) {
    return (
      <Screen padded={false}>
        {myKey.data === null ? (
          <EmptyState title="No key" body="Every member receives their key when they’re accepted. A key reported lost is issued again by the club." />
        ) : myKey.isError ? (
          <LoadFailed what="your key" onRetry={() => myKey.refetch()} />
        ) : null}
      </Screen>
    );
  }

  // A key whose Nº is the member's own number says so, to them alone: the card shows it to anyone, whatever they chose
  // about their number in Settings (0041).
  const isMemberNo = typeof profile?.member_no === "number" && profile.member_no === key.key_no;

  return (
    <Screen padded={false}>
      <ScrollView contentContainerStyle={styles.content}>
        <Key3D keyNo={key.key_no} style={styles.hero} />
        <Text style={styles.number} accessibilityLabel={`Number ${key.key_no}`}>
          {keyNumberText(key.key_no)}
        </Text>
        {key.issued_at ? <Text style={styles.since}>{`Since ${signatureDate(key.issued_at)}`}</Text> : null}
        {isFirstHundred(key.key_no) ? <Text style={styles.hundred}>One of the first hundred.</Text> : null}

        {walletHere && card.data?.kind === "ready" ? (
          <View style={styles.wallet}>
            {inWallet.data === true ? (
              <View style={styles.inWallet} accessible accessibilityLabel="In Wallet">
                <Feather name="check" size={16} color={colors.inkSoft} />
                <Text style={styles.inWalletText}>In Wallet</Text>
              </View>
            ) : (
              <>
                <Text style={styles.note}>
                  {isMemberNo
                    ? "Your Nº is your member number. It shows on the card to anyone who sees it."
                    : "Your Nº shows on the card to anyone who sees it."}
                </Text>
                <AddToWalletButton onPress={() => void add()} disabled={adding} style={styles.addButton} />
              </>
            )}
          </View>
        ) : null}

        <Button title="Report lost" variant="quiet" small disabled={report.isPending} onPress={() => askReport(key.key_no)} style={styles.lost} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { alignItems: "center", padding: spacing.lg, paddingBottom: spacing.xxl },
  // The key at the page's full width, framed by Key3D at its full turning length, with its shadow under it on paper.
  hero: { marginTop: spacing.sm },
  number: { fontFamily: type.serif, fontSize: 34, letterSpacing: 2, color: colors.ink, marginTop: spacing.lg, textAlign: "center" },
  since: { ...type.caption, marginTop: spacing.sm, textAlign: "center" },
  hundred: { ...type.caption, color: colors.inkFaint, marginTop: spacing.xs, textAlign: "center" },
  wallet: { alignSelf: "stretch", alignItems: "center", marginTop: spacing.xxl },
  note: { ...type.caption, textAlign: "center", marginBottom: spacing.md },
  addButton: { alignSelf: "stretch" },
  inWallet: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  inWalletText: { ...type.body, color: colors.inkSoft },
  lost: { marginTop: spacing.xxl },
});
