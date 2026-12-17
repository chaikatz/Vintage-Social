import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, LayoutAnimation, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@expo/vector-icons/Feather";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Screen } from "@/components/Screen";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadFailed } from "@/components/LoadFailed";
import { Key3D } from "@/components/keys/Key3D";
import {
  KEY_PAGE_GAP,
  KEY_PAGE_TOP,
  KEY_WAIT_MS,
  keyMayShow,
  keyPageBottom,
  keyPageTop,
  keyWordsSettled,
  keyWordsWallet,
  type KeyWordsWallet,
} from "@/components/keys/keyPageLayout";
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
 *
 * The key sits at the centre of the page, its words at the foot, above the
 * home indicator (src/components/keys/keyPageLayout.ts); where they would
 * meet, the key rises to keep its gap, and past that the page scrolls. It
 * waits unseen until the words are as they will stay, the Wallet card's
 * reads included (a moment at most, KEY_WAIT_MS), so it never jumps when
 * the card arrives; once seen, it glides to a new place. A
 * finger turns the key from side to side, so the back swipe is off on this
 * page (app/_layout.tsx): the header's back button is the way back.
 */

/** The page's words stop growing here, as the app's other small type does. */
const TYPE_CAP = 2;

/** The page's three parts, as last drawn (0 until drawn): the page under the header, the key's box, the words under it. */
interface Sizes {
  page: number;
  hero: number;
  words: number;
}

/** The three, and what the words said of Wallet when they were last drawn (null until drawn). */
interface Drawn extends Sizes {
  wordsAs: KeyWordsWallet | null;
}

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
  // Where the key goes is read from the page as drawn: the words under it change with the type size and the card.
  const insets = useSafeAreaInsets();
  const [drawn, setDrawn] = useState<Drawn>({ page: 0, hero: 0, words: 0, wordsAs: null });
  const wallet = keyWordsWallet({ walletHere, cardReady: pass !== null, inWallet: inWallet.data === true });
  // Whether the key has been seen: from then on, a change in what is drawn moves it by a glide, never a jump.
  const keySeen = useRef(false);
  const measure = (part: keyof Sizes) => (e: LayoutChangeEvent) => {
    const height = e.nativeEvent.layout.height;
    // The words, drawn as they now stand of Wallet.
    const as = part === "words" ? wallet : null;
    if (keySeen.current && drawn[part] !== height) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setDrawn((was) => (was[part] === height && (as === null || was.wordsAs === as) ? was : { ...was, [part]: height, wordsAs: as ?? was.wordsAs }));
  };
  // The most the key waits unseen for the Wallet card's reads, from the moment the key is there.
  const keyHere = key !== null;
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!keyHere) return;
    const wait = setTimeout(() => setWaited(true), KEY_WAIT_MS);
    return () => clearTimeout(wait);
  }, [keyHere]);

  const bottom = keyPageBottom(insets.bottom);
  // Null until the page, the key and the words are drawn, and the words are as they will stay (the card's reads
  // answered) or the wait is over: the key waits unseen for its place rather than being seen to move into it.
  const settled = keyWordsSettled({
    walletHere,
    cardAnswered: card.isFetched || card.isError,
    cardReady: pass !== null,
    inWalletAnswered: inWallet.isFetched || inWallet.isError,
  });
  const top = keyMayShow({ seen: keySeen.current, waited, settled, drawnAs: drawn.wordsAs, wallet }) ? keyPageTop({ ...drawn, bottom }) : null;
  if (top !== null) keySeen.current = true;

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

  // Every state of the page sits where the key does, at its centre.
  if (!key) {
    return (
      <Screen padded={false} style={styles.centred}>
        {myKey.data === null ? (
          <EmptyState title="No key" body="Every member receives their key when they’re accepted. A key reported lost is issued again by the club." />
        ) : myKey.isError ? (
          <LoadFailed what="your key" onRetry={() => myKey.refetch()} />
        ) : (
          <ActivityIndicator color={colors.inkFaint} />
        )}
      </Screen>
    );
  }

  // A key whose Nº is the member's own number says so, to them alone: the card shows it to anyone, whatever they chose
  // about their number in Settings (0041).
  const isMemberNo = typeof profile?.member_no === "number" && profile.member_no === key.key_no;

  return (
    <Screen padded={false}>
      <ScrollView
        onLayout={measure("page")}
        contentContainerStyle={[styles.content, { paddingBottom: bottom }]}
        // Still when it all fits, so a drag on the key turns only the key.
        alwaysBounceVertical={false}
      >
        <View style={[styles.hero, { marginTop: top ?? KEY_PAGE_TOP, opacity: top === null ? 0 : 1 }]} onLayout={measure("hero")}>
          <Key3D keyNo={key.key_no} />
        </View>
        <View style={styles.between} />
        <View style={styles.words} onLayout={measure("words")}>
          <Text style={styles.number} accessibilityLabel={`Number ${key.key_no}`} maxFontSizeMultiplier={TYPE_CAP}>
            {keyNumberText(key.key_no)}
          </Text>
          {key.issued_at ? (
            <Text style={styles.since} maxFontSizeMultiplier={TYPE_CAP}>{`Since ${signatureDate(key.issued_at)}`}</Text>
          ) : null}
          {isFirstHundred(key.key_no) ? (
            <Text style={styles.hundred} maxFontSizeMultiplier={TYPE_CAP}>
              One of the first hundred.
            </Text>
          ) : null}

          {walletHere && card.data?.kind === "ready" ? (
            <View style={styles.wallet}>
              {inWallet.data === true ? (
                <View style={styles.inWallet} accessible accessibilityLabel="In Wallet">
                  <Feather name="check" size={16} color={colors.inkSoft} />
                  <Text style={styles.inWalletText} maxFontSizeMultiplier={TYPE_CAP}>
                    In Wallet
                  </Text>
                </View>
              ) : (
                <>
                  <Text style={styles.note} maxFontSizeMultiplier={TYPE_CAP}>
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
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  // At least the page's height, so the words can sit at its foot; taller only when they and the key need it.
  content: { flexGrow: 1, alignItems: "center", paddingHorizontal: spacing.lg },
  // The key at the page's full width, framed by Key3D at its full turning length, with its shadow under it on paper.
  hero: { alignSelf: "stretch" },
  // The room between the key and its words: whatever the page leaves, and never less than the gap.
  between: { flexGrow: 1, minHeight: KEY_PAGE_GAP },
  words: { alignSelf: "stretch", alignItems: "center" },
  // No key, no connection, or the key on its way: said at the page's centre, where the key would be.
  centred: { justifyContent: "center" },
  number: { fontFamily: type.serif, fontSize: 34, letterSpacing: 2, color: colors.ink, textAlign: "center" },
  since: { ...type.caption, marginTop: spacing.sm, textAlign: "center" },
  hundred: { ...type.caption, color: colors.inkFaint, marginTop: spacing.xs, textAlign: "center" },
  wallet: { alignSelf: "stretch", alignItems: "center", marginTop: spacing.xxl },
  note: { ...type.caption, textAlign: "center", marginBottom: spacing.md },
  addButton: { alignSelf: "stretch" },
  inWallet: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  inWalletText: { ...type.body, color: colors.inkSoft },
  lost: { marginTop: spacing.xxl },
});
