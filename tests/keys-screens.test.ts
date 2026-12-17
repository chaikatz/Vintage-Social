import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { code, hooksAfterFirstReturn, root } from "./helpers/screenSource";

/**
 * The members' keys on screen (builds 76 to 78): your key above your
 * invitation card on Invitations, your key's page with the turning gold
 * key and its Wallet card, the admins' Keys, and Reception. Read from the
 * source, for what only the source can show (no screen can be drawn
 * here), and the two small parts that can be drawn (the key on
 * Invitations, Reception's result) drawn over React Native stand-ins
 * (tests/helpers/rnStandIns.ts).
 */

vi.mock("react-native", async () => (await import("./helpers/rnStandIns")).rn);
vi.mock("@/components/Avatar", async () => ({ Avatar: (await import("./helpers/rnStandIns")).standIn("Avatar") }));
vi.mock("@expo/vector-icons/Feather", async () => ({ default: (await import("./helpers/rnStandIns")).standIn("Feather") }));

const theme = await import("@/theme");
const { colors, type } = theme;
const { KEY_AMBER } = await import("@/components/keys/palette");
const { KeyButton } = await import("@/components/keys/KeyButton");
const { AdmissionCard } = await import("@/components/keys/AdmissionCard");
const { clearDrawn, drawn, drawnOf, textNamed } = await import("./helpers/rnStandIns");
const { notOurCard } = await import("@/utils/keys");
const server = "react-dom/server";
const { renderToStaticMarkup } = (await import(/* @vite-ignore */ server)) as { renderToStaticMarkup: (element: unknown) => string };

const APP_FILES = [
  "app/key.tsx",
  "app/admin/keys.tsx",
  "app/admin/reception.tsx",
  "src/components/keys/KeyButton.tsx",
  "src/components/keys/AdmissionCard.tsx",
  "src/components/keys/palette.ts",
  "src/utils/keys.ts",
  "src/api/keys.ts",
  "src/types/keys.ts",
];

/** Every string literal in a file's code (comments left out). */
const literals = (file: string) => code(file).match(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g) ?? [];

const RECOVER_WITH_BACK = /^export \{ RecoverPageWithBack as ErrorBoundary \} from "@\/navigation\/Recover";$/m;

describe("your own profile", () => {
  const profile = code("app/(tabs)/profile.tsx");

  it("no longer has a key line: your key is on Invitations, a tap away", () => {
    expect(profile).not.toMatch(/KeyLine|fetchMyKey|my_key|"my-key"|YOUR KEY|"\/key"/);
    expect(existsSync(path.join(root, "src/components/keys/KeyLine.tsx"))).toBe(false);
    expect(profile).toContain('onPress={() => router.push("/invites")}');
    expect(hooksAfterFirstReturn(profile)).toEqual([]);
  });

  it("leaves ProfileHeader alone: it draws other members' pages too", () => {
    const header = code("src/components/ProfileHeader.tsx");
    expect(header).not.toMatch(/KeyLine|KeyButton|fetchMyKey|my_key|keys"/);
    expect(code("app/user/[username].tsx")).not.toMatch(/KeyLine|KeyButton|fetchMyKey/);
  });
});

describe("your key on Invitations", () => {
  const invites = code("app/invites.tsx");
  const row =
    '{myKey.data || myKey.isLoading ? (\n          <View style={styles.keyRow}>\n            {myKey.data ? <KeyButton keyNo={myKey.data.key_no} onPress={() => router.push("/key")} /> : null}\n          </View>\n        ) : null}';

  it("reads your key under the key screen's own query, before the page waits for your invitations", () => {
    expect(invites).toMatch(/^import \{ fetchMyKey \} from "@\/api\/keys";$/m);
    expect(invites).toMatch(/^import \{ KeyButton \} from "@\/components\/keys\/KeyButton";$/m);
    const query = 'const myKey = useQuery({ queryKey: ["my-key", myId], queryFn: fetchMyKey, enabled: Boolean(myId) });';
    expect(invites).toContain(query);
    expect(invites.indexOf(query)).toBeLessThan(invites.indexOf("if (mine.isLoading || !mine.data) {"));
    expect(hooksAfterFirstReturn(invites)).toEqual([]);
    // The key screen's own: a key reported lost there (set to null) is gone from here at once, and Keys' changes
    // (["my-key"] read again) reach it too.
    expect(code("app/key.tsx")).toMatch(/queryKey: \["my-key", userId\],\s*queryFn: fetchMyKey,/);
    expect(code("app/key.tsx")).toContain('queryClient.setQueryData(["my-key", userId], null);');
    expect(code("app/admin/keys.tsx")).toContain('queryClient.invalidateQueries({ queryKey: ["my-key"] }),');
  });

  it("sits right above the card's top-right corner, only while you hold a key, its place kept while it is read", () => {
    expect(invites).toContain(row);
    expect(invites.match(/<KeyButton /g)).toHaveLength(1);
    // The first thing on the page, straight before the card.
    const scroll = invites.indexOf("<ScrollView contentContainerStyle={styles.scroll}>");
    expect(scroll).toBeGreaterThan(0);
    expect(invites.slice(scroll + "<ScrollView contentContainerStyle={styles.scroll}>".length).trimStart().startsWith(row)).toBe(true);
    expect(invites.slice(invites.indexOf(row) + row.length).trimStart().startsWith("<View style={styles.card}>")).toBe(true);
    // At the right, on the card's own edge (the page's padding), as tall as the button's target.
    expect(invites).toContain(
      'keyRow: { flexDirection: "row", justifyContent: "flex-end", minHeight: 44, marginTop: -spacing.md, marginBottom: spacing.md },',
    );
  });

  it("stands clear above the card (build 79: it sat too low): its target 12 points above the card's edge, the key and its words 16", () => {
    // The row's style as the page sets it, its tokens read from the theme, and the button's own target as it is drawn.
    const { spacing } = theme;
    const literal = /keyRow: (\{[^}]*\}),/.exec(invites)?.[1] ?? "";
    const keyRow = new Function("spacing", `return (${literal});`)(spacing) as Record<string, number | string>;
    const scroll = new Function("spacing", `return (${/scroll: (\{[^}]*\}),/.exec(invites)?.[1] ?? ""});`)(spacing) as Record<string, number>;
    clearDrawn();
    renderToStaticMarkup(React.createElement(KeyButton, { keyNo: 14, onPress: () => undefined }));
    const target = drawnOf("Pressable")[0].style as Record<string, number | string>;
    expect(keyRow.justifyContent).toBe("flex-end");
    expect(keyRow.minHeight).toBe(44);
    expect(target.minHeight).toBe(44);
    expect(target.justifyContent).toBe("flex-end");
    // Between the button and the card's top edge: a clear gap, its target 12 to 16 points off, the key and its words too.
    const targetGap = keyRow.marginBottom as number;
    const markGap = targetGap + (target.paddingBottom as number);
    expect(targetGap).toBeGreaterThanOrEqual(12);
    expect(markGap).toBeGreaterThanOrEqual(12);
    expect(markGap).toBeLessThanOrEqual(16);
    // Higher than build 78's: the key and its words were 8 points off the card (spacing.xs, under spacing.xs).
    expect(markGap).toBeGreaterThan(spacing.xs + spacing.xs);
    // Raised into the page's own top padding, never above the page's top edge, so nothing reaches the header's title.
    expect(scroll.padding + (keyRow.marginTop as number)).toBeGreaterThanOrEqual(0);
    expect(keyRow.marginTop as number).toBeLessThanOrEqual(-spacing.sm);
    // Its right edge stays on the card's: no margin or padding of its own on the right, the words' trailing space taken back.
    expect(keyRow.marginRight ?? 0).toBe(0);
    expect(keyRow.paddingRight ?? 0).toBe(0);
    expect(target.paddingRight ?? 0).toBe(0);
    expect(textNamed("Your key")?.style).toMatchObject({ letterSpacing: 2.4, marginRight: -2.4 });
  });

  it("draws a key and YOUR KEY in the accent, a 44-point button that VoiceOver says as a number, and opens your key", () => {
    clearDrawn();
    let opened = 0;
    renderToStaticMarkup(React.createElement(KeyButton, { keyNo: 14, onPress: () => (opened += 1) }));
    const pressable = drawnOf("Pressable")[0];
    expect(pressable.props).toMatchObject({
      testID: "invites-key",
      accessibilityRole: "button",
      accessibilityLabel: "Your key, number 14",
      accessibilityHint: "Opens your key.",
    });
    expect(pressable.style).toMatchObject({ minHeight: 44, minWidth: 44, justifyContent: "flex-end" });
    (pressable.props.onPress as () => void)();
    expect(opened).toBe(1);
    expect(drawnOf("Feather")).toHaveLength(1);
    expect(drawnOf("Feather")[0].props).toMatchObject({ name: "key", color: colors.accent });
    const words = textNamed("Your key");
    expect(words?.style).toMatchObject({ fontFamily: type.mono, fontSize: 10, textTransform: "uppercase", color: colors.accent });
    expect(words?.props.maxFontSizeMultiplier).toBe(2);
  });

  it("says a Nº past the first hundred whole", () => {
    clearDrawn();
    renderToStaticMarkup(React.createElement(KeyButton, { keyNo: 1204, onPress: () => undefined }));
    expect(drawnOf("Pressable")[0].props.accessibilityLabel).toBe("Your key, number 1204");
  });

  it("reads nothing itself, and is never in the danger colour", () => {
    const button = code("src/components/keys/KeyButton.tsx");
    expect(button).not.toMatch(/useQuery|fetch|supabase/);
    expect(button).not.toMatch(/colors\.(danger|like|badge)\b/);
  });
});

describe("your key's page", () => {
  const page = code("app/key.tsx");

  it("is its own route, which breaks alone, titled Your key", () => {
    expect(page).toMatch(RECOVER_WITH_BACK);
    expect(page).toMatch(/export default function OwnKey\(\)/);
    expect(code("app/_layout.tsx")).toMatch(
      /<Stack\.Screen name="username" options=\{\{ title: "Username" \}\} \/>\s*<Stack\.Screen name="key" options=\{\{ title: "Your key", gestureEnabled: false, fullScreenGestureEnabled: false \}\} \/>/,
    );
  });

  it("cannot be swiped away (build 79): a sideways drag on the key only turns it, and the header's back button is the way back", () => {
    const layout = code("app/_layout.tsx");
    const screens = layout.match(/<Stack\.Screen name="key"[^\n]*\/>/g) ?? [];
    expect(screens).toEqual(['<Stack.Screen name="key" options={{ title: "Your key", gestureEnabled: false, fullScreenGestureEnabled: false }} />']);
    // The stack's own default is a swipe from anywhere, which is what took the page away mid-turn.
    expect(layout).toMatch(/screenOptions=\{\{[\s\S]*gestureEnabled: true,\s*fullScreenGestureEnabled: true,[\s\S]*\}\}\s*>/);
    // The header and its back button stay: not hidden, not replaced, and the screen turns no gesture back on.
    expect(screens[0]).not.toMatch(/headerShown|headerBackVisible|headerLeft/);
    expect(page).not.toMatch(/setOptions|gestureEnabled|headerShown|headerLeft/);
    // Nothing on the page holds a pop, so the system's back button cannot stick as New post's did on iOS 26
    // (src/navigation/composeBack.tsx): no guard on leaving, and the page goes back only when told to.
    expect(page).not.toMatch(/usePreventRemove|beforeRemove|preventDefault|BackHandler/);
    // The web view on the page cannot take a swipe as "back" either.
    expect(code("src/components/keys/Key3D.tsx")).toContain("allowsBackForwardNavigationGestures={false}");
  });

  it("sets the key at the page's centre and its words at the foot, above the home indicator (build 79)", () => {
    expect(page).toMatch(/^import \{ useSafeAreaInsets \} from "react-native-safe-area-context";$/m);
    expect(page.replace(/\s+/g, " ")).toContain(
      'import { KEY_PAGE_GAP, KEY_PAGE_TOP, KEY_WAIT_MS, keyMayShow, keyPageBottom, keyPageTop, keyWordsSettled, keyWordsWallet, type KeyWordsWallet, } from "@/components/keys/keyPageLayout";',
    );
    // The page, the key's box and its words are measured as drawn, and the key placed from them.
    expect(page).toContain("const [drawn, setDrawn] = useState<Drawn>({ page: 0, hero: 0, words: 0, wordsAs: null });");
    expect(page).toContain(
      "setDrawn((was) => (was[part] === height && (as === null || was.wordsAs === as) ? was : { ...was, [part]: height, wordsAs: as ?? was.wordsAs }));",
    );
    expect(page).toContain("const bottom = keyPageBottom(insets.bottom);");
    expect(page).toContain("? keyPageTop({ ...drawn, bottom }) : null;");
    // Every hook above the first return, the measuring ones included.
    expect(hooksAfterFirstReturn(page)).toEqual([]);
    const body = page.slice(page.indexOf("<ScrollView\n"));
    const at = (s: string) => {
      const i = body.indexOf(s);
      expect(i, s).toBeGreaterThan(0);
      return i;
    };
    expect(body).toMatch(/^<ScrollView\s+onLayout=\{measure\("page"\)\}\s+contentContainerStyle=\{\[styles\.content, \{ paddingBottom: bottom \}\]\}\s+alwaysBounceVertical=\{false\}\s*>/);
    // In order: the key (unseen until placed), the room between, then the words, all of them, Report lost last.
    const hero = at('<View style={[styles.hero, { marginTop: top ?? KEY_PAGE_TOP, opacity: top === null ? 0 : 1 }]} onLayout={measure("hero")}>');
    const key = at("<Key3D keyNo={key.key_no} />");
    const between = at("<View style={styles.between} />");
    const words = at('<View style={styles.words} onLayout={measure("words")}>');
    const number = at("{keyNumberText(key.key_no)}");
    const wallet = at("<AddToWalletButton ");
    const lost = at('<Button title="Report lost"');
    const end = at("</ScrollView>");
    expect([hero, key, between, words, number, wallet, lost, end]).toEqual([...[hero, key, between, words, number, wallet, lost, end]].sort((a, b) => a - b));
    expect(body.slice(lost, end).match(/<\/View>/g)).toHaveLength(1);
    // The room fills the page, never under the gap, so the words sit at the foot whatever their height.
    expect(page).toContain("content: { flexGrow: 1, alignItems: \"center\", paddingHorizontal: spacing.lg },");
    expect(page).toContain("hero: { alignSelf: \"stretch\" },");
    expect(page).toContain("between: { flexGrow: 1, minHeight: KEY_PAGE_GAP },");
    expect(page).toContain('words: { alignSelf: "stretch", alignItems: "center" },');
    // The Nº sits on the room above it, not a margin of its own.
    expect(page).toMatch(/number: \{ fontFamily: type\.serif, fontSize: 34, letterSpacing: 2, color: colors\.ink, textAlign: "center" \},/);
  });

  it("keeps the key unseen until the Wallet card's reads have answered, a moment at most, then glides rather than jumps (build 79)", () => {
    // What the words say of Wallet, as the page shows it: the card ready, then In Wallet or Apple's button.
    expect(page).toContain('const wallet = keyWordsWallet({ walletHere, cardReady: pass !== null, inWallet: inWallet.data === true });');
    expect(page).toMatch(/\{walletHere && card\.data\?\.kind === "ready" \? \(\s*<View style=\{styles\.wallet\}>\s*\{inWallet\.data === true \? \(/);
    // The words are measured with what they said of Wallet.
    expect(page).toContain('const as = part === "words" ? wallet : null;');
    // Settled once the card has answered, and, for a card that is ready, whether Wallet holds it.
    expect(page.replace(/\s+/g, " ")).toContain(
      "const settled = keyWordsSettled({ walletHere, cardAnswered: card.isFetched || card.isError, cardReady: pass !== null, inWalletAnswered: inWallet.isFetched || inWallet.isError, });",
    );
    expect(page).toContain(
      "const top = keyMayShow({ seen: keySeen.current, waited, settled, drawnAs: drawn.wordsAs, wallet }) ? keyPageTop({ ...drawn, bottom }) : null;",
    );
    expect(page).toContain("if (top !== null) keySeen.current = true;");
    // The wait, from the moment the key is there, cleared with the page.
    expect(page).toMatch(
      /useEffect\(\(\) => \{\s*if \(!keyHere\) return;\s*const wait = setTimeout\(\(\) => setWaited\(true\), KEY_WAIT_MS\);\s*return \(\) => clearTimeout\(wait\);\s*\}, \[keyHere\]\);/,
    );
    // Once seen, a change in the words or the page moves the key by a glide.
    expect(page).toContain(
      "if (keySeen.current && drawn[part] !== height) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);",
    );
    expect(page.indexOf("LayoutAnimation.configureNext(")).toBeLessThan(page.indexOf("setDrawn((was) =>"));
    // All of it before the first return, with the hooks.
    expect(page.indexOf("const top = keyMayShow(")).toBeLessThan(page.indexOf("if (!key) {"));
  });

  it("keeps every word to the app's cap on Dynamic Type", () => {
    expect(page).toContain("const TYPE_CAP = 2;");
    const texts = page.match(/<Text\b[^>]*>/g) ?? [];
    expect(texts.length).toBe(5);
    for (const t of texts) expect(t, t).toContain("maxFontSizeMultiplier={TYPE_CAP}");
  });

  it("says no key, a failed read, or the key on its way at the page's centre, where the key would be", () => {
    expect(page).toContain("<Screen padded={false} style={styles.centred}>");
    expect(page).toContain('centred: { justifyContent: "center" },');
    expect(page).toMatch(/<LoadFailed what="your key" onRetry=\{\(\) => myKey\.refetch\(\)\} \/>\s*\) : \(\s*<ActivityIndicator color=\{colors\.inkFaint\} \/>\s*\)\}/);
  });

  it("reads your key, and the card only on an iPhone that can add one, once, never tried again on this visit", () => {
    expect(page).toMatch(/queryKey: \["my-key", userId\],\s*queryFn: fetchMyKey,\s*enabled: Boolean\(userId\),/);
    expect(page).toContain("const walletHere = canAddToWallet();");
    expect(page).toMatch(
      /queryKey: \["wallet-pass", key\?\.id\],\s*queryFn: fetchWalletPass,\s*enabled: Boolean\(key\) && walletHere,\s*retry: false,\s*staleTime: Infinity,/,
    );
    expect(page).toMatch(/queryKey: \["in-wallet", key\?\.id\],\s*queryFn: \(\) => \(pass \? isInWallet\(pass\) : Promise\.resolve\(false\)\),\s*enabled: pass !== null,/);
    expect(page).toContain('const pass = card.data?.kind === "ready" ? card.data.pass : null;');
  });

  it("shows your own gold key in 3D first, cut and engraved for your Nº, then the Nº, since when, and one of the first hundred only for Nº 1 to 100", () => {
    expect(page).toMatch(/^import \{ Key3D \} from "@\/components\/keys\/Key3D";$/m);
    expect(page).toContain("<Key3D keyNo={key.key_no} />");
    expect(page.match(/<Key3D /g)).toHaveLength(1);
    expect(page).not.toMatch(/KEY_PICTURE|assets\/brand\/key\.png|<Image /);
    expect(page.indexOf("<Key3D ")).toBeLessThan(page.indexOf("{keyNumberText(key.key_no)}"));
    expect(page).toContain("{keyNumberText(key.key_no)}");
    expect(page).toMatch(/number: \{ fontFamily: type\.serif, fontSize: 34, letterSpacing: 2,/);
    expect(page).toContain("`Since ${signatureDate(key.issued_at)}`");
    expect(page).not.toContain("Keyholder since");
    expect(page).toMatch(
      /\{isFirstHundred\(key\.key_no\) \? \(\s*<Text style=\{styles\.hundred\} maxFontSizeMultiplier=\{TYPE_CAP\}>\s*One of the first hundred\.\s*<\/Text>\s*\) : null\}/,
    );
    expect(page.match(/One of the first hundred\./g)).toHaveLength(1);
    expect(page).toMatch(/hundred: \{ \.\.\.type\.caption, color: colors\.inkFaint,/);
  });

  it("keeps the still the 3D key falls back to: a PNG of the render, on transparent, 1320 by 400", () => {
    expect(code("src/components/keys/Key3D.tsx")).toContain('const STILL = require("../../../assets/brand/key.png");');
    const file = path.join(root, "assets/brand/key.png");
    expect(existsSync(file)).toBe(true);
    const png = readFileSync(file);
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(1320);
    expect(png.readUInt32BE(20)).toBe(400);
    // Colour type 6: RGBA, so it sits on paper and on black alike.
    expect(png[25]).toBe(6);
    expect(png.length).toBeLessThan(400_000);
  });

  it("offers Apple's button only on an iPhone that can add a card, once the server has made one", () => {
    expect(page.match(/<AddToWalletButton /g)).toHaveLength(1);
    const block = page.slice(page.indexOf('{walletHere && card.data?.kind === "ready" ? ('));
    expect(block.length).toBeLessThan(page.length);
    expect(block.indexOf("<AddToWalletButton ")).toBeGreaterThan(0);
    expect(page.indexOf('{walletHere && card.data?.kind === "ready" ? (')).toBeLessThan(page.indexOf("<AddToWalletButton "));
    expect(page).toContain("<AddToWalletButton onPress={() => void add()} disabled={adding} style={styles.addButton} />");
    expect(page).toContain('"Your Nº shows on the card to anyone who sees it."');
    // A Nº that is the member's own number says so, to them: the card shows it whatever they chose in Settings.
    expect(page).toContain('const isMemberNo = typeof profile?.member_no === "number" && profile.member_no === key.key_no;');
    expect(page).toMatch(/\{isMemberNo\s*\?\s*"Your Nº is your member number\. It shows on the card to anyone who sees it\."\s*:\s*"Your Nº shows on the card to anyone who sees it\."\}/);
    // In Wallet already: said, with no button.
    expect(page).toMatch(/\{inWallet\.data === true \? \(\s*<View style=\{styles\.inWallet\}[^>]*>\s*<Feather name="check" size=\{16\} color=\{colors\.inkSoft\} \/>\s*<Text style=\{styles\.inWalletText\} maxFontSizeMultiplier=\{TYPE_CAP\}>\s*In Wallet\s*<\/Text>/);
  });

  it("adds the card with Apple's sheet, once a tap, and says when Wallet could not open", () => {
    expect(page).toMatch(/if \(await addToWallet\(pass\)\) queryClient\.setQueryData\(\["in-wallet", key\.id\], true\);/);
    expect(page).toContain('showAlert("Couldn’t open Wallet", errorMessage(err, "Nothing changed. Try again in a moment."));');
    expect(page).toMatch(/if \(!pass \|\| !key \|\| opening\.current\) return;\s*opening\.current = true;/);
  });

  it("reports a key lost only once asked, then forgets it on the phone", () => {
    expect(page).toContain('<Button title="Report lost" variant="quiet" small');
    expect(page).toContain('showAlert("Report your key lost?", `${keyNumberText(keyNo)} and its card stop working at once. The club will issue you a new one.`, [');
    expect(page).toMatch(/\{ text: "Report lost", style: "destructive", onPress: \(\) => report\.mutate\(\) \},\s*\{ text: "Cancel", style: "cancel" \},/);
    expect(page).toMatch(/mutationFn: reportMyKeyLost,\s*onSuccess: \(\) => \{\s*queryClient\.setQueryData\(\["my-key", userId\], null\);/);
    expect(page).toContain('queryClient.invalidateQueries({ queryKey: ["admin-keys"] });');
    expect(page).toContain('showAlert("Reported", "Thank you. The club will be in touch about a new key.");');
    expect(page).toContain("router.back();");
    expect(page).toContain('onError: (err) => showAlert("Couldn’t report it", errorMessage(err, "Nothing changed. Try again in a moment.")),');
  });

  it("says when there is no key, or it could not be read", () => {
    expect(page).toContain(
      '<EmptyState title="No key" body="Every member receives their key when they’re accepted. A key reported lost is issued again by the club." />',
    );
    expect(page).toContain('<LoadFailed what="your key" onRetry={() => myKey.refetch()} />');
  });
});

describe("Admin → Keys", () => {
  const keys = code("app/admin/keys.tsx");

  it("reads the keys and, to issue one by hand, the members under the Members screen's own key", () => {
    expect(keys).toMatch(/queryKey: \["admin-keys"\],\s*queryFn: fetchKeys,\s*enabled: isAdmin,\s*\}\);/);
    expect(keys).toMatch(/const settledQ = useDebounced\(q, 250\);/);
    expect(keys).toMatch(/queryKey: \["admin-members", settledQ\],\s*queryFn: \(\) => fetchMembers\(settledQ\),\s*enabled: isAdmin,\s*placeholderData: keepPreviousData,/);
    expect(code("app/admin/members.tsx")).toMatch(/queryKey: \["admin-members", settledQ\],\s*queryFn: \(\) => fetchMembers\(settledQ\),/);
  });

  it("lists the keys that exist, any Nº, under the lead and the count", () => {
    expect(keys).toContain("const rows = useMemo(() => keyRows(keys.data), [keys.data]);");
    expect(keys).toContain("data={data ? rows : []}");
    expect(keys).toContain(
      "Every member receives their key when they’re accepted. Here a key can be marked lost or revoked, and a new one issued by hand.",
    );
    expect(keys).toContain("{keysSummary(rows)}");
    expect(keys).not.toMatch(/keySlots|KeySlot|KEY_COUNT|first hundred|1 to 100/);
    // Only a live key opens its actions.
    expect(keys).toContain("onPress={item.live ? () => openRow(item) : undefined}");
    expect(keys).toContain('<Text style={styles.none}>No keys yet.</Text>');
    // A long Nº widens its own row rather than being cut.
    expect(keys).toMatch(/no: \{ fontFamily: type\.mono, fontSize: 13, letterSpacing: 1, color: colors\.ink, minWidth: 72 \}/);
  });

  it("issues no keys all at once any more: every member receives theirs when they're accepted (0058)", () => {
    expect(keys).not.toMatch(/[Ff]ounding|Issue keys to the first hundred|Issuing…|bulk|useSyncExternalStore/);
    const api = code("src/api/keys.ts");
    expect(api).not.toMatch(/[Ff]ounding|issueFoundingKeys/);
    expect(code("src/utils/keys.ts")).not.toMatch(/[Ff]ounding|nothingToIssue/);
  });

  it("issues a key by hand, to an approved member who holds none, always asking which Nº: their own written in when it is free", () => {
    expect(keys).toMatch(/accessibilityRole="header">\s*Issue a key by hand\s*<\/Text>/);
    expect(keys).toContain('placeholder="Find a member"');
    expect(keys).toContain("inputAccessoryViewID={KEYBOARD_DONE}");
    expect(keys).toContain('(members.data ?? []).filter((m) => m.status === "approved" && m.is_house !== true)');
    // What each member found holds, or last lost or had revoked, beside their number.
    expect(keys).toContain("const theirs = memberKeyWords(m.id, data);");
    expect(keys).toContain('const subtitle = [number, theirs.line].filter(Boolean).join(" · ");');
    expect(keys).toContain("theirs.holds !== null ? undefined : (");
    expect(keys).toContain('title={suggested !== null ? `Issue ${keyNumberText(suggested)}…` : "Issue…"}');
    // Never issued straight from the suggestion: the prompt always opens, with it written in, so any free Nº can be given.
    const ask = keys.slice(keys.indexOf("const askIssue = (member: ProfileRow) => {"), keys.indexOf("const askMarkLost"));
    expect(ask).toContain("const suggested = suggestedKeyNo(member, keys.data);");
    // What it says beneath (src/utils/keys.ts, issuePromptWords): their own number, the key that holds it, or, with no
    // number, a Nº far above the members' own.
    expect(ask).toMatch(/showPrompt\(\s*`Which key for \$\{holderName\(member\)\}\?`,\s*issuePromptWords\(member, keys\.data\),\s*\(value\) => \{/);
    expect(ask).toMatch(/suggested !== null \? String\(suggested\) : undefined,\s*\);\s*\};\s*$/);
    expect(ask.match(/confirmIssue\(/g)).toHaveLength(1);
    expect(ask).toContain("const keyNo = typedKeyNo(value);");
    expect(ask).toContain('if (keyNo === null) return showAlert("Not a number we can use", "Enter a whole number from 1.");');
    expect(ask).toContain("confirmIssue(keyNo, member);");
    // Asked first, and told when the Nº is above every member's number: a later member's own (laterMemberWords).
    expect(keys).toMatch(
      /showAlert\(\s*`Issue \$\{keyNumberText\(keyNo\)\} to \$\{holderName\(member\)\}\?`,\s*\["They’re told at once, and can add it to Apple Wallet\.", laterMemberWords\(keyNo, member, keys\.data\)\]\.filter\(Boolean\)\.join\(" "\),\s*\[\s*\{ text: "Issue", onPress: \(\) => issue\.mutate\(\{ keyNo, member \}\) \},/,
    );
    expect(keys).toContain('showAlert("Issued", `${keyNumberText(keyNo)} is ${whose(holderName(member))}. They’ve been told.`);');
    expect(keys).toContain('showAlert("Couldn’t issue the key", errorMessage(err, "No key was issued. Try again in a moment."))');
  });

  it("marks a live key lost or revokes it, each asked first", () => {
    expect(keys).toContain('showAlert(`${keyNumberText(row.key_no)} · ${keyRowWords(row).title}`, undefined, [');
    expect(keys).toMatch(/\{ text: "Mark lost", onPress: \(\) => askMarkLost\(row\.key_no\) \},\s*\{ text: "Revoke", style: "destructive", onPress: \(\) => askRevoke\(row\) \},\s*\{ text: "Cancel", style: "cancel" \},/);
    expect(keys).toContain('showAlert(`Mark ${keyNumberText(keyNo)} lost?`, "Its card stops working at Reception at once. Issue them a new key when you’re ready.", [');
    expect(keys).toContain("`${holderName(holder)} no longer holds it, and its card stops working at Reception.`");
    expect(keys).toContain('showAlert("Couldn’t change the key", errorMessage(err, "Nothing changed. Try again in a moment."))');
  });

  it("reads the keys again after a change, and every member's own key with them", () => {
    expect(keys).toMatch(/queryClient\.invalidateQueries\(\{ queryKey: \["admin-keys"\] \}\),\s*queryClient\.invalidateQueries\(\{ queryKey: \["my-key"\] \}\),/);
  });

  it("says what it needs before 0057, and when the keys could not be read, with a pull to read again", () => {
    expect(keys).toContain(">Keys needs migration 0057.<");
    expect(keys).toContain('<LoadFailed what="the keys" onRetry={() => keys.refetch()} />');
    expect(keys).toContain("<RefreshControl refreshing={keys.isRefetching} onRefresh={refresh} tintColor={colors.inkFaint} />");
  });
});

describe("Reception", () => {
  const reception = code("app/admin/reception.tsx");

  it("keeps the screen on while it is open", () => {
    expect(reception).toContain('import { useKeepAwake } from "expo-keep-awake";');
    expect(reception).toContain('useKeepAwake("reception");');
    expect(reception.indexOf('useKeepAwake("reception");')).toBeLessThan(reception.indexOf("if (profileLoaded && !isAdmin)"));
  });

  it("reads the evenings, and members by name from two letters, never in place of the Members screen's newest", () => {
    expect(reception).toMatch(/queryKey: \["admin-events"\],\s*queryFn: fetchEvents,\s*enabled: isAdmin,\s*\}\);/);
    expect(reception).toContain("const asked = settledQ.trim().length < NAME_FROM ? null : settledQ;");
    expect(reception).toMatch(/const NAME_FROM = 2;/);
    expect(reception).toMatch(
      /queryKey: \["admin-members", asked\],\s*queryFn: \(\) => \(asked === null \? Promise\.resolve\(\[\]\) : fetchMembers\(asked\)\),\s*enabled: isAdmin,\s*placeholderData: keepPreviousData,/,
    );
  });

  it("takes tonight's evening when there is one alone, and otherwise lists them, with a way to make one", () => {
    expect(reception).toContain("const tonight = list ? list.filter((e) => e.held_on === today) : [];");
    // Taken once and kept as chosen, before the redirect (a hook): past midnight it is still the evening on screen.
    expect(reception).toContain("const taken = chosen === undefined && tonight.length === 1 ? tonight[0].id : null;");
    expect(reception).toMatch(/useEffect\(\(\) => \{\s*if \(taken !== null\) setChosen\(taken\);\s*\}, \[taken\]\);/);
    expect(reception.indexOf("if (taken !== null) setChosen(taken);")).toBeLessThan(reception.indexOf("if (profileLoaded && !isAdmin)"));
    expect(reception).toContain("const eventId = chosen !== undefined ? chosen : taken;");
    expect(reception).toMatch(/accessibilityRole="header">\s*Evenings\s*<\/Text>/);
    for (const words of [">No evenings yet.<", 'title="New evening"', 'title="Change evening"']) expect(reception).toContain(words);
    expect(reception).toContain('showPrompt("A new evening", "Its name, as hosts will see it.", (name) =>');
    expect(reception).toMatch(/"Which day\?",\s*"Year, month and day, like 2026-12-19\.",/);
    expect(reception).toContain('showAlert("Not a date we can use", "Write it as year, month and day, like 2026-12-19.")');
    expect(reception).toMatch(/create\.mutate\(\{ name, heldOn \}\);\s*\},\s*todayIso\(\),/);
    expect(reception).toContain('showAlert("Couldn’t add the evening", errorMessage(err, "Nothing changed. Try again in a moment."))');
  });

  it("reads a card only while nothing is on screen and nothing is on its way", () => {
    expect(reception).toContain("<CardScanner active={!admission && !busy} onCode={scan} />");
    expect(reception).toContain(">Hold the member’s card in the frame.<");
    expect(reception).toContain("<AdmissionCard admission={admission} onNext={next} />");
  });

  it("answers a QR that is not ours on the phone, and never sends it", () => {
    const scan = reception.slice(reception.indexOf("const scan = (text: string) => {"), reception.indexOf("const admitByHand"));
    expect(scan).toMatch(/if \(!isDoorCode\(text\)\) \{\s*show\(notOurCard\(count\)\);\s*return;\s*\}/);
    expect(scan.indexOf("isDoorCode(text)")).toBeLessThan(scan.indexOf("admitByCode("));
    expect(scan).toContain("admitByCode(event.id, text.trim().toUpperCase())");
    expect(scan).toContain('showAlert("Couldn’t check the card", errorMessage(err, "Nothing was recorded. Try again in a moment."), [');
  });

  it("keeps the camera off after a failed check until the host has read the alert", () => {
    const scan = reception.slice(reception.indexOf("const scan = (text: string) => {"), reception.indexOf("const admitByHand"));
    expect(scan).toMatch(/\.then\(\(a\) => \{\s*setBusy\(false\);\s*return admitted\(a\);\s*\}\)/);
    expect(scan).toMatch(/\[\s*\{ text: "OK", onPress: \(\) => setBusy\(false\) \},\s*\]\);/);
    // Never turned back on behind the alert.
    expect(scan).not.toContain(".finally(");
    expect(scan.match(/setBusy\(false\)/g)).toHaveLength(2);
  });

  it("admits by name only once asked, after the host has compared the face", () => {
    expect(reception).toContain('showAlert(`Admit ${holderName(member)}?`, "Compare their face with their portrait first.", [');
    expect(reception).toContain('<Button title="Admit" small disabled={busy} onPress={() => askAdmit(m)} />');
    expect(reception).toContain('(members.data ?? []).filter((m) => m.status === "approved" && m.is_house !== true)');
    expect(reception).toContain(">Nobody by that name.<");
    expect(reception).toContain('placeholder="Find a member by name"');
    expect(reception).toMatch(/accessibilityRole="header">\s*By name\s*<\/Text>/);
    expect(reception).toContain('showAlert("Couldn’t admit them", errorMessage(err, "Nothing was recorded. Try again in a moment."));');
  });

  it("ticks once for a member let in, twice for anything that needs a look, and counts again", () => {
    expect(reception).toContain('import * as Haptics from "expo-haptics";');
    expect(reception.match(/Haptics\.impactAsync\(Haptics\.ImpactFeedbackStyle\.Light\)\.catch\(\(\) => undefined\);/g)).toHaveLength(2);
    expect(reception).toMatch(/const SECOND_TICK_MS = 150;/);
    expect(reception).toContain("tick(admissionWords(a).attention ? 2 : 1);");
    expect(reception).toMatch(/show\(a\);\s*return queryClient\.invalidateQueries\(\{ queryKey: \["admin-events"\] \}\);/);
    expect(reception).toContain("const count = admission?.admitted ?? event?.admitted ?? 0;");
  });

  it("says what it needs before 0057, and when the evenings could not be read", () => {
    expect(reception).toContain(">Reception needs migration 0057.<");
    expect(reception).toContain('<LoadFailed what="the evenings" onRetry={() => events.refetch()} />');
  });
});

describe("Reception's result", () => {
  const card = code("src/components/keys/AdmissionCard.tsx");
  const palette = code("src/components/keys/palette.ts");

  it("is never red, and never says denied", () => {
    for (const [file, src] of [
      ["AdmissionCard", card],
      ["Reception", code("app/admin/reception.tsx")],
      ["palette", palette],
    ] as const) {
      expect(src, file).not.toMatch(/colors\.(danger|like|badge)\b/);
      expect(src, file).not.toMatch(/DENIED|Denied/);
      expect(src, file).not.toMatch(/variant="danger"/);
    }
  });

  it("is a quiet amber where it asks for a look, readable on the raised paper and the raised black", () => {
    expect(palette).toContain('Platform.OS === "ios" ? DynamicColorIOS({ light: "#8A5A14", dark: "#FFB03A" }) : "#8A5A14"');
    const theme = readFileSync(path.join(root, "src/theme/index.ts"), "utf8");
    const raised = (print: "light" | "dark") =>
      theme.slice(theme.indexOf(`export const ${print} = {`)).match(/paperRaised: "(#[0-9A-F]{6})"/i)?.[1] ?? "";
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    expect(ratio("#8A5A14", raised("light"))).toBeGreaterThanOrEqual(5.5);
    expect(ratio("#FFB03A", raised("dark"))).toBeGreaterThanOrEqual(9.3);
  });

  describe("drawn", () => {
    const ana = { id: "u1", username: "ana", full_name: "Ana Duarte", avatar_url: "u1/a.jpg" };
    const draw = (admission: Parameters<typeof AdmissionCard>[0]["admission"]) => {
      clearDrawn();
      return renderToStaticMarkup(React.createElement(AdmissionCard, { admission, onNext: () => undefined }));
    };
    const base = {
      outcome: "admitted" as const,
      member: ana,
      key_no: 14,
      key_status: "issued" as const,
      key_status_at: null,
      entered_at: new Date(2026, 11, 21, 21, 14).toISOString(),
      admitted: 3,
    };

    beforeEach(() => clearDrawn());

    it("the portrait large, the first name large, the rest and the Nº small, the line in the ink", () => {
      draw(base);
      expect(drawnOf("Avatar")[0].props).toMatchObject({ path: "u1/a.jpg", username: "ana", size: 112 });
      expect(textNamed("Ana")?.style).toMatchObject({ fontFamily: type.serif, fontSize: 34 });
      expect(textNamed("Duarte · Nº 014")?.style).toMatchObject({ fontFamily: type.mono, fontSize: 11, textTransform: "uppercase", color: colors.inkSoft });
      expect(textNamed("In at 21:14")?.style).toMatchObject({ fontSize: 17, color: colors.ink });
      expect(textNamed("Next guest")).toBeTruthy();
      expect(drawnOf("View")[0].style).toMatchObject({ backgroundColor: colors.paperRaised, borderColor: colors.border });
    });

    it("already in, in amber", () => {
      draw({ ...base, outcome: "already_in" });
      expect(textNamed("Already in since 21:14")?.style).toMatchObject({ color: KEY_AMBER });
    });

    it("a card that is not ours: the line alone, in amber, no portrait", () => {
      draw(notOurCard(3));
      expect(drawnOf("Avatar")).toHaveLength(0);
      expect(textNamed("Not a VINTAGE card. Find them by name.")?.style).toMatchObject({ color: KEY_AMBER });
    });

    it("draws nothing in the danger, like or badge colours", () => {
      for (const outcome of ["admitted", "already_in", "unknown_code", "key_not_live", "not_a_member"] as const) {
        draw({ ...base, outcome, key_status: outcome === "key_not_live" ? "lost" : "issued" });
        const used = drawn.flatMap((d) => Object.values(d.style));
        for (const bad of [colors.danger, colors.like, colors.badge]) expect(used).not.toContainEqual(bad);
      }
    });
  });
});

describe("the admin pages", () => {
  it("are on the dashboard, after Launch", () => {
    const index = code("app/admin/index.tsx");
    expect(index).toMatch(/queryKey: \["admin-keys"\],\s*queryFn: fetchKeys,\s*enabled: isAdmin,/);
    expect(index).toContain(
      '{ icon: "target" as const, title: "Launch", sub: launchLine, href: "/admin/launch" },\n    { icon: "key" as const, title: "Keys", sub: keysDashboardLine(keys.data, keys.isError), href: "/admin/keys" },\n    { icon: "user-check" as const, title: "Reception", sub: "Admit members at an evening", href: "/admin/reception" },',
    );
  });

  it("are routes of their own, after Launch, each breaking alone", () => {
    expect(code("app/_layout.tsx")).toMatch(
      /<Stack\.Screen name="admin\/launch" options=\{\{ title: "Launch" \}\} \/>\s*<Stack\.Screen name="admin\/keys" options=\{\{ title: "Keys" \}\} \/>\s*<Stack\.Screen name="admin\/reception" options=\{\{ title: "Reception" \}\} \/>/,
    );
    for (const file of ["app/admin/keys.tsx", "app/admin/reception.tsx"]) expect(code(file), file).toMatch(RECOVER_WITH_BACK);
  });
});

describe("KEYS.md, on keys being digital", () => {
  const doc = readFileSync(path.join(root, "KEYS.md"), "utf8");
  const flat = doc.replace(/\s+/g, " ");
  const section = (n: number) => {
    const from = flat.indexOf(`## ${n}. `);
    const to = flat.indexOf(`## ${n + 1}. `);
    return flat.slice(from, to < 0 ? undefined : to);
  };
  /** The App Review note, as it is pasted: its quoted lines, joined. */
  const reviewNote = doc
    .split("\n")
    .filter((l) => l.startsWith("> "))
    .map((l) => l.slice(2))
    .join(" ");

  it("says in its opening that every accepted member receives a key from the club, digital, on Invitations", () => {
    const intro = flat.slice(0, flat.indexOf("## 1. "));
    expect(intro).toContain("Keys are digital: there is no physical key and nothing is handed over in person.");
    expect(intro).toContain("Every accepted member holds a key.");
    expect(intro).toContain("Since build 78 (0058) the club gives each member theirs itself, the moment they are accepted");
    expect(intro).toContain("**YOUR KEY**, right above the invitation card on Invitations");
    expect(intro).toContain("**Admin → Keys** lists every key, marks one lost or revoked, and issues a key by hand");
    // Build 77's bulk issue and the profile's key line are gone.
    expect(intro).not.toContain("**Issue keys to the first hundred**");
    expect(intro).not.toContain("YOUR KEY · Nº");
    expect(flat).not.toMatch(/gold keys the club hands/);
  });

  it("tells App Review that every member receives one in the app, found on Invitations, and the review account none", () => {
    expect(reviewNote).toContain("Keys are digital: every member accepted into the club receives one in the app");
    expect(reviewNote).toContain('A member finds theirs as "YOUR KEY" above the invitation card on Invitations');
    expect(reviewNote).toContain("The review account holds no key.");
    expect(reviewNote).not.toMatch(/admins issue them|first hundred|on their profile|physical gold keys|hands to its first hundred/);
    const review = section(7);
    // A Nº for the review account: never a member's, far above theirs.
    expect(review).toContain("Admin → Keys refuses any member's number");
    expect(review).toContain("the member later given it would be let in with no key of their own");
  });

  it("smoke-tests build 78: a member let in, their key on Invitations, issued again by hand, the review account's Nº", () => {
    const smoke = section(5);
    expect(smoke).toContain("**A member let in.**");
    expect(smoke).toContain("**YOUR KEY** sits right above the invitation card");
    expect(smoke).toContain("**Issue Nº 014…**");
    expect(smoke).toContain("**\"Nº 015 is another member’s number.\"**");
    expect(smoke).toContain("**The review account.**");
    expect(smoke).not.toMatch(/Issue keys to the first hundred|Issuing… n of m|Nothing to issue|YOUR KEY · Nº/);
  });

  it("runs 0058 after the functions, on staging then production, with its tests, its notices to every member, and its way back", () => {
    const run = section(11);
    expect(run).toContain("## 11. Build 78: a key for every member (0058)");
    const order = [
      "**Deploy `wallet`, then `wallet-pass`**",
      "**0058 on staging**",
      "supabase/tests/38_keys_0058.sql",
      "supabase/tests/37_keys_0057.sql",
      "**0058 on production**",
    ].map((s) => run.indexOf(s));
    for (const at of order) expect(at).toBeGreaterThan(0);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(run).toContain("**Each of them is told, once, as it runs**");
    expect(run).toContain("a notice to every member already approved");
    expect(run).toContain("supabase/tests/0058_rollback.sql");
    // 0058's way back before 0057's, in the way back for everything.
    const back = section(6);
    expect(back.indexOf("0058's way back")).toBeGreaterThan(0);
    expect(back.indexOf("0058's way back")).toBeLessThan(back.indexOf("supabase/tests/0057_rollback.sql"));
  });
});

describe("every new word", () => {
  it("calls the host's mode Reception, never the door (that is the sign-in gate)", () => {
    for (const file of APP_FILES) {
      for (const s of literals(file)) expect(s, file).not.toMatch(/door/i);
    }
  });

  it("never denies, rejects, or calls a card invalid", () => {
    for (const file of APP_FILES) {
      for (const s of literals(file)) expect(s, file).not.toMatch(/denied|rejected|invalid/i);
    }
  });

  it("says keys are digital, issued in the app: never handed over, in person, physical, or made", () => {
    for (const file of APP_FILES) {
      for (const s of literals(file)) expect(s, file).not.toMatch(/hand(ed|s)? (it |them )?over|handover|in person|physical|when it is made|make you a new/i);
    }
  });
});
