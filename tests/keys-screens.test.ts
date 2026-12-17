import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { code, hooksAfterFirstReturn, root } from "./helpers/screenSource";

/**
 * The first hundred keys on screen (build 76): the line on your own
 * profile, your key's page with its Wallet card, the admins' Keys, and
 * Reception. Read from the source, for what only the source can show (no
 * screen can be drawn here), and the two small parts that can be drawn
 * (the profile's line, Reception's result) drawn over React Native
 * stand-ins (tests/helpers/rnStandIns.ts).
 */

vi.mock("react-native", async () => (await import("./helpers/rnStandIns")).rn);
vi.mock("@/components/Avatar", async () => ({ Avatar: (await import("./helpers/rnStandIns")).standIn("Avatar") }));

const { colors, type } = await import("@/theme");
const { KEY_AMBER } = await import("@/components/keys/palette");
const { KeyLine } = await import("@/components/keys/KeyLine");
const { AdmissionCard } = await import("@/components/keys/AdmissionCard");
const { clearDrawn, drawn, drawnOf, textNamed } = await import("./helpers/rnStandIns");
const { notOurCard } = await import("@/utils/keys");
const server = "react-dom/server";
const { renderToStaticMarkup } = (await import(/* @vite-ignore */ server)) as { renderToStaticMarkup: (element: unknown) => string };

const APP_FILES = [
  "app/key.tsx",
  "app/admin/keys.tsx",
  "app/admin/reception.tsx",
  "src/components/keys/KeyLine.tsx",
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

  it("reads your key once you are signed in, before the page waits for your profile", () => {
    expect(profile).toMatch(/^import \{ KeyLine \} from "@\/components\/keys\/KeyLine";$/m);
    expect(profile).toMatch(/^import \{ fetchMyKey \} from "@\/api\/keys";$/m);
    const query = 'const myKey = useQuery({ queryKey: ["my-key", userId], queryFn: fetchMyKey, enabled: Boolean(userId), staleTime: 5 * 60_000 });';
    expect(profile).toContain(query);
    expect(profile.indexOf(query)).toBeLessThan(profile.indexOf("if (!profile) {"));
    expect(hooksAfterFirstReturn(profile)).toEqual([]);
  });

  it("shows the line under your header, above On this day's line, only while you hold a live key", () => {
    expect(profile).toMatch(
      /\n {6}\/>\n {6}\{myKey\.data \? <KeyLine keyNo=\{myKey\.data\.key_no\} onPress=\{\(\) => router\.push\("\/key"\)\} \/> : null\}\n {6}\{memories\.length > 0 \? <OnThisDayLine /,
    );
    expect(profile.match(/<KeyLine /g)).toHaveLength(1);
  });

  it("leaves ProfileHeader alone: it draws other members' pages too", () => {
    const header = code("src/components/ProfileHeader.tsx");
    expect(header).not.toMatch(/KeyLine|fetchMyKey|my_key|keys"/);
    expect(code("app/user/[username].tsx")).not.toMatch(/KeyLine|fetchMyKey/);
  });
});

describe("the line", () => {
  const line = code("src/components/keys/KeyLine.tsx");

  it("is a button to VoiceOver, said as a number, and opens your key", () => {
    expect(line).toContain('testID="profile-key"');
    expect(line).toContain('accessibilityRole="button"');
    expect(line).toContain("accessibilityLabel={keyLineLabel(keyNo)}");
    expect(line).toContain('accessibilityHint="Opens your key."');
    expect(line).toContain("maxFontSizeMultiplier={TYPE_CAP}");
    expect(line).toMatch(/const TYPE_CAP = 2;/);
  });

  it("is set as On this day's line is, in the MEMBER line's type, and reads nothing itself", () => {
    expect(line).toMatch(/marginHorizontal: spacing\.lg,/);
    expect(line).toMatch(/paddingVertical: spacing\.md,/);
    expect(line).toMatch(/borderBottomWidth: StyleSheet\.hairlineWidth,/);
    expect(line).toMatch(/borderColor: colors\.border,/);
    expect(line).toMatch(/minHeight: 44,/);
    expect(line).toMatch(/pressed: \{ opacity: 0\.6 \}/);
    expect(line).toMatch(/text: \{ fontFamily: type\.mono, fontSize: 9, letterSpacing: 1\.6, color: colors\.accent \}/);
    expect(line).not.toMatch(/useQuery|fetch|supabase/);
  });

  it("draws YOUR KEY · Nº 014 ›", () => {
    clearDrawn();
    renderToStaticMarkup(React.createElement(KeyLine, { keyNo: 14, onPress: () => undefined }));
    const pressable = drawnOf("Pressable")[0];
    expect(pressable.props).toMatchObject({ testID: "profile-key", accessibilityLabel: "Your key, number 14", accessibilityHint: "Opens your key." });
    const words = textNamed("YOUR KEY · Nº 014 ›");
    expect(words?.style).toMatchObject({ fontFamily: type.mono, fontSize: 9, letterSpacing: 1.6, color: colors.accent });
  });
});

describe("your key's page", () => {
  const page = code("app/key.tsx");

  it("is its own route, which breaks alone, titled Your key", () => {
    expect(page).toMatch(RECOVER_WITH_BACK);
    expect(page).toMatch(/export default function OwnKey\(\)/);
    expect(code("app/_layout.tsx")).toMatch(
      /<Stack\.Screen name="username" options=\{\{ title: "Username" \}\} \/>\s*<Stack\.Screen name="key" options=\{\{ title: "Your key" \}\} \/>/,
    );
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

  it("shows the gold key, its Nº, since when, and one of the hundred", () => {
    expect(page).toContain('const KEY_PICTURE = require("../assets/brand/key.png");');
    expect(page).toMatch(/<Image source=\{KEY_PICTURE\} style=\{styles\.picture\} contentFit="contain" accessibilityLabel="The gold key" \/>/);
    expect(page).toMatch(/picture: \{ width: "100%", aspectRatio: 1320 \/ 400,/);
    expect(page).toContain("{keyNumberText(key.key_no)}");
    expect(page).toMatch(/number: \{ fontFamily: type\.serif, fontSize: 34, letterSpacing: 2,/);
    expect(page).toContain("`Keyholder since ${signatureDate(key.issued_at)}`");
    expect(page).toContain(">One of the first hundred.<");
    expect(page).toMatch(/hundred: \{ \.\.\.type\.caption, color: colors\.inkFaint,/);
  });

  it("draws the key from a PNG of the render, on transparent, 1320 by 400", () => {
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
    expect(page).toMatch(/\{inWallet\.data === true \? \(\s*<View style=\{styles\.inWallet\}[^>]*>\s*<Feather name="check" size=\{16\} color=\{colors\.inkSoft\} \/>\s*<Text style=\{styles\.inWalletText\}>In Wallet<\/Text>/);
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
    expect(page).toContain('<EmptyState title="No key" body="The club issues the first hundred keys in the app." />');
    expect(page).toContain('<LoadFailed what="your key" onRetry={() => myKey.refetch()} />');
  });
});

describe("Admin → Keys", () => {
  const keys = code("app/admin/keys.tsx");

  it("reads the keys and, to issue one, the members under the Members screen's own key", () => {
    expect(keys).toMatch(/queryKey: \["admin-keys"\],\s*queryFn: fetchKeys,\s*enabled: isAdmin,\s*\}\);/);
    expect(keys).toMatch(/const settledQ = useDebounced\(q, 250\);/);
    expect(keys).toMatch(/queryKey: \["admin-members", settledQ\],\s*queryFn: \(\) => fetchMembers\(settledQ\),\s*enabled: isAdmin,\s*placeholderData: keepPreviousData,/);
    expect(code("app/admin/members.tsx")).toMatch(/queryKey: \["admin-members", settledQ\],\s*queryFn: \(\) => fetchMembers\(settledQ\),/);
  });

  it("lists the hundred, under the lead and the count", () => {
    expect(keys).toContain("data={data ? slots : []}");
    expect(keys).toContain("const slots = useMemo(() => keySlots(keys.data), [keys.data]);");
    expect(keys).toContain(">The first hundred keys. A member’s key shows on their profile, ready for Apple Wallet.<");
    expect(keys).toContain("{keysSummary(slots)}");
    expect(keys).toContain('placeholder="Find a member to issue a key to"');
    expect(keys).toContain("inputAccessoryViewID={KEYBOARD_DONE}");
    // Only a live key opens its actions.
    expect(keys).toContain("onPress={item.live ? () => openSlot(item) : undefined}");
  });

  it("offers a key only to an approved member who holds none, always asking which Nº: their own written in only when they show it", () => {
    expect(keys).toContain('(members.data ?? []).filter((m) => m.status === "approved" && m.is_house !== true)');
    expect(keys).toContain("holds !== undefined ? undefined : (");
    expect(keys).toContain('title={suggested !== null ? `Issue ${keyNumberText(suggested)}…` : "Issue…"}');
    expect(keys).toContain("`holds ${keyNumberText(holds)}`");
    // Never issued straight from the suggestion: the prompt always opens, with it written in, so any free Nº can be given.
    const ask = keys.slice(keys.indexOf("const askIssue = (member: ProfileRow) => {"), keys.indexOf("const askMarkLost"));
    expect(ask).toMatch(
      /showPrompt\(\s*`Which key for \$\{holderName\(member\)\}\?`,\s*"A number from 1 to 100 that isn’t issued\.",\s*\(value\) => \{/,
    );
    expect(ask).toMatch(/suggested !== null \? String\(suggested\) : undefined,\s*\);\s*\};\s*$/);
    expect(ask).not.toMatch(/return confirmIssue\(suggested/);
    expect(ask.match(/confirmIssue\(/g)).toHaveLength(1);
    expect(ask).toContain("confirmIssue(keyNo, member);");
    expect(keys).toContain('showAlert("Not a number we can use", "Enter a whole number from 1 to 100.")');
    expect(keys).toContain('showAlert(`Issue ${keyNumberText(keyNo)} to ${holderName(member)}?`, "It shows on their profile, ready for Apple Wallet.", [');
    expect(keys).toContain('showAlert("Issued", `${keyNumberText(keyNo)} is ${whose(holderName(member))}. It shows on their profile now.`);');
    expect(keys).toContain('showAlert("Couldn’t issue the key", errorMessage(err, "No key was issued. Try again in a moment."))');
  });

  describe("issuing the first hundred at once", () => {
    const ask = keys.slice(keys.indexOf("const askFounding = async () => {"), keys.indexOf("// After every hook"));
    const run = keys.slice(keys.indexOf("const runFounding = async (todo: FoundingIssue[]) => {"), keys.indexOf("const askFounding = async () => {"));

    it("is a secondary button, set as Reception's New evening is, counting as it goes and off while it runs", () => {
      expect(keys).toContain('title={run?.phase === "issuing" ? `Issuing… ${run.done} of ${run.total}` : "Issue keys to the first hundred"}');
      expect(keys).toMatch(
        /<Button\s+title=\{run\?\.phase === "issuing"[^\n]*\n\s*variant="secondary"\n\s*small\n\s*disabled=\{run !== null \|\| issue\.isPending\}\n\s*onPress=\{\(\) => void askFounding\(\)\}\n\s*style=\{styles\.bulk\}/,
      );
      expect(keys).toContain('bulk: { alignSelf: "flex-start", marginHorizontal: spacing.lg, marginTop: spacing.md },');
      // Nobody is issued a key by hand while it runs.
      expect(keys).toContain("disabled={issue.isPending || run !== null}");
    });

    it("keeps the run outside the page, so the page opened again in the middle still counts, with its button off", () => {
      expect(keys).toContain("const run = useSyncExternalStore(watchFoundingRun, foundingRunNow, foundingRunNow);");
      expect(keys).not.toMatch(/useState<\{ done: number; total: number \}/);
      expect(keys).not.toMatch(/setBulk|\bbulk\.(done|total)|bulk !== null/);
    });

    it("is taken at the first tap, before anything is read, and given back whenever nothing is issued", () => {
      expect(ask).toMatch(/^const askFounding = async \(\) => \{\s*if \(!startFoundingRun\(\)\) return;/);
      expect(ask.indexOf("startFoundingRun()")).toBeLessThan(ask.indexOf("fetchFoundingMembers()"));
      // Read now: the members, and the keys past any read still on its way.
      expect(ask).toContain("[members, records] = await Promise.all([fetchFoundingMembers(), keysNow()]);");
      expect(keys).toMatch(
        /const keysNow = async \(\) => \{\s*await queryClient\.cancelQueries\(\{ queryKey: \["admin-keys"\] \}\);\s*return queryClient\.fetchQuery\(\{ queryKey: \["admin-keys"\], queryFn: fetchKeys, staleTime: 0 \}\);\s*\};/,
      );
      // Every way out before the run gives it back: a read that failed, no 0057, nothing to issue, Cancel.
      expect(ask.match(/endFoundingRun\(\);\s*return showAlert\(/g)).toHaveLength(3);
      expect(ask).toContain('{ text: "Cancel", style: "cancel", onPress: endFoundingRun },');
      expect(ask).toContain('showAlert("Couldn’t read the members and their keys", errorMessage(err, "No key was issued. Try again in a moment."));');
    });

    it("plans from every key on record, and says it true: how many, and who can't have theirs", () => {
      expect(ask).toContain("const plan = foundingIssues(members, records);");
      expect(ask).toMatch(/if \(plan\.issues\.length === 0\) \{\s*endFoundingRun\(\);\s*return showAlert\("Nothing to issue", nothingToIssueWords\(plan\)\);/);
      expect(ask).toMatch(/const ask = foundingAskWords\(plan\);\s*showAlert\(ask\.title, ask\.message, \[\s*\{ text: "Issue", onPress: \(\) => void runFounding\(plan\.issues\) \},/);
    });

    it("issues through admin_issue_key, re-reads as it goes, counts from the keys read again, and says why the first failed", () => {
      expect(run).toContain('const tally = await issueFoundingKeys(todo, () => void queryClient.invalidateQueries({ queryKey: ["admin-keys"] }));');
      expect(run).toMatch(/const records = await keysNow\(\);\s*if \(records\) issued = foundingIssued\(records, todo\);/);
      expect(run).toContain('const reason = tally.first ? errorMessage(tally.first.error, "") : "";');
      expect(run).toContain("const words = foundingDoneWords(issued, todo.length - issued, reason);");
      expect(run).toMatch(/\} finally \{\s*endFoundingRun\(\);\s*\}/);
      expect(code("src/api/keys.ts")).toContain("await issueKey(t.keyNo, t.memberId);");
    });
  });

  it("marks a live key lost or revokes it, each asked first", () => {
    expect(keys).toContain('showAlert(`${keyNumberText(slot.key_no)} · ${slotWords(slot).title}`, undefined, [');
    expect(keys).toMatch(/\{ text: "Mark lost", onPress: \(\) => askMarkLost\(slot\.key_no\) \},\s*\{ text: "Revoke", style: "destructive", onPress: \(\) => askRevoke\(slot\) \},\s*\{ text: "Cancel", style: "cancel" \},/);
    expect(keys).toContain('showAlert(`Mark ${keyNumberText(keyNo)} lost?`, "Its card stops working at Reception at once. Issue them a new key when you’re ready.", [');
    expect(keys).toContain("`${holderName(holder)} no longer holds it, and its card stops working at Reception.`");
    expect(keys).toContain('showAlert("Couldn’t change the key", errorMessage(err, "Nothing changed. Try again in a moment."))');
  });

  it("reads the keys again after a change, and every profile line with them", () => {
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
  const section = (n: number) => flat.slice(flat.indexOf(`## ${n}. `), flat.indexOf(`## ${n + 1}. `));

  it("says in its opening and in the App Review note that keys are issued in the app, with no physical key", () => {
    const intro = flat.slice(0, flat.indexOf("## 1. "));
    expect(intro).toContain("Keys are digital: there is no physical key and nothing is handed over in person.");
    expect(intro).toContain("**Issue keys to the first hundred**");
    const review = section(7);
    expect(review).toContain("> Keys are digital: the club's admins issue them in the app to its first > hundred members");
    expect(review).not.toMatch(/physical gold keys|hands to its first hundred/);
    expect(flat).not.toMatch(/gold keys the club hands/);
  });

  it("smoke-tests Issue keys to the first hundred: who it leaves out, the count, the page opened again", () => {
    const smoke = section(5);
    expect(smoke).toContain("**Issue keys to the first hundred**");
    expect(smoke).toContain("**Issuing… n of m**");
    expect(smoke).toContain("their key was revoked");
    expect(smoke).toContain("**Nothing to issue**");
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
