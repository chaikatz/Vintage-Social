import React, { useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import Feather from "@expo/vector-icons/Feather";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Screen } from "@/components/Screen";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadFailed } from "@/components/LoadFailed";
import { fetchMyKey, fetchWalletPass, reportMyKeyLost } from "@/api/keys";
import { AddToWalletButton } from "@/wallet/AddToWalletButton";
import { addToWallet, canAddToWallet, isInWallet } from "@/wallet/wallet";
import { useSession } from "@/providers/SessionProvider";
import { showAlert } from "@/utils/alert";
import { errorMessage } from "@/utils/errorMessage";
import { keyNumberText } from "@/utils/keys";
import { signatureDate } from "@/utils/time";
import { colors, spacing, type } from "@/theme";

// A row that breaks this screen breaks only this screen, with the way back on its
// page as well as in its header (src/navigation/Recover.tsx).
export { RecoverPageWithBack as ErrorBoundary } from "@/navigation/Recover";

/** The gold key, the club's emblem for a key it issues in the app: the bow with its V, the stem, the bit. */
const KEY_PICTURE = require("../assets/brand/key.png");

/**
 * Your key (migration 0057), from the line on your own profile: the gold
 * key's picture, its Nº, the day it was issued to you, and its card in
 * Apple Wallet. Keys are digital: the club issues them in the app, and
 * there is no physical key to hand over.
 *
 * The card is made and signed on the server (wallet-pass) for you alone,
 * and carries a code that only Reception reads, never your member number.
 * Apple's own button adds it; once Wallet holds it, "In Wallet". The
 * button is there only on an iPhone that can add a card and once the
 * server is ready to make one: until the owner has set the card up, there
 * is nothing about Wallet here at all, never anything that looks broken.
 *
 * A key reported lost stops working at once, card and all, and the club
 * issues a new one; the line on your profile goes until it does.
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
          <EmptyState title="No key" body="The club issues the first hundred keys in the app." />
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
        <Image source={KEY_PICTURE} style={styles.picture} contentFit="contain" accessibilityLabel="The gold key" />
        <Text style={styles.number} accessibilityLabel={`Number ${key.key_no}`}>
          {keyNumberText(key.key_no)}
        </Text>
        {key.issued_at ? <Text style={styles.since}>{`Keyholder since ${signatureDate(key.issued_at)}`}</Text> : null}
        <Text style={styles.hundred}>One of the first hundred.</Text>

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
  picture: { width: "100%", aspectRatio: 1320 / 400, marginTop: spacing.lg },
  number: { fontFamily: type.serif, fontSize: 34, letterSpacing: 2, color: colors.ink, marginTop: spacing.xl, textAlign: "center" },
  since: { ...type.caption, marginTop: spacing.sm, textAlign: "center" },
  hundred: { ...type.caption, color: colors.inkFaint, marginTop: spacing.xs, textAlign: "center" },
  wallet: { alignSelf: "stretch", alignItems: "center", marginTop: spacing.xxl },
  note: { ...type.caption, textAlign: "center", marginBottom: spacing.md },
  addButton: { alignSelf: "stretch" },
  inWallet: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  inWalletText: { ...type.body, color: colors.inkSoft },
  lost: { marginTop: spacing.xxl },
});
