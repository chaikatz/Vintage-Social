import { readFileSync } from "node:fs";
import path from "node:path";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A member's key card in Apple Wallet, on the phone: the local module in
 * `modules/vintage-wallet` (Apple's Add sheet, Apple's button, and whether
 * Wallet holds the card), and the JS that loads it optionally.
 *
 * There is no native code under node. The Swift is held to what it must
 * call, and to what it must never call: nothing that needs a capability
 * the signing profile does not carry (the Wallet entitlement, NFC,
 * Associated Domains). The JS is run over a stand-in module that answers
 * as the Swift does, and over no module at all, as on the web, Android and
 * every binary before build 76.
 */

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

/** Swift or TypeScript without its comments, so a sentence in a comment can pass or fail nothing. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const phone = vi.hoisted(() => ({
  os: "ios",
  module: null as null | Record<string, unknown>,
  asked: [] as string[],
  views: [] as string[],
  scheme: "light" as string | null,
}));

vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return phone.os;
    },
  },
  StyleSheet: { create: <T,>(s: T) => s },
  useColorScheme: () => phone.scheme,
}));

/** The native view, as the button module gets it: a component that is only ever looked at here. */
function NativeAddPassButton() {
  return null;
}

vi.mock("expo-modules-core", () => ({
  requireOptionalNativeModule: (name: string) => {
    phone.asked.push(name);
    return phone.module;
  },
  requireNativeViewManager: (name: string) => {
    phone.views.push(name);
    return NativeAddPassButton;
  },
}));

beforeEach(() => {
  // Both files look the native side up once; each test loads them afresh.
  vi.resetModules();
  phone.os = "ios";
  phone.module = null;
  phone.asked = [];
  phone.views = [];
  phone.scheme = "light";
});

const loadWallet = () => import("@/wallet/wallet");
const loadButton = () => import("@/wallet/AddToWalletButton");

/** A VintageWallet that answers as the Swift does, noting what it was handed. */
function walletModule(over: Partial<Record<"isAvailable" | "addPass" | "containsPass", unknown>> = {}) {
  const handed: string[] = [];
  const module = {
    isAvailable: () => true,
    addPass: async (pass: string) => {
      handed.push(pass);
      return true;
    },
    containsPass: async (pass: string) => {
      handed.push(pass);
      return false;
    },
    ...over,
  };
  return { module, handed };
}

const PASS = "UEsDBAoAAAAAA";

describe("the module's files", () => {
  it("declare one Apple module, VintageWalletModule, as the other local modules do", () => {
    expect(JSON.parse(read("modules/vintage-wallet/expo-module.config.json"))).toEqual({
      platforms: ["apple"],
      apple: { modules: ["VintageWalletModule"] },
    });
  });

  it("build a static Swift pod against PassKit and ExpoModulesCore, as vintage-places does", () => {
    const pod = read("modules/vintage-wallet/ios/VintageWallet.podspec");
    expect(pod).toMatch(/s\.name\s+= 'VintageWallet'/);
    expect(pod).toMatch(/s\.summary\s+= "Adds a member's key card to Apple Wallet\."/);
    expect(pod).toMatch(/PKAddPassesViewController/);
    expect(pod).toMatch(/PKAddPassButton/);
    expect(pod).toMatch(/containsPass/);
    expect(pod).toMatch(/No entitlement is needed/);
    expect(pod).toMatch(/s\.frameworks\s+= 'PassKit'$/m);
    expect(pod).toMatch(/s\.dependency 'ExpoModulesCore'/);
    expect(pod).toMatch(/s\.platforms\s+= \{ :ios => '15\.1' \}/);
    expect(pod).toMatch(/s\.swift_version\s+= '5\.9'/);
    expect(pod).toMatch(/s\.static_framework = true/);
    // The same build settings as the module it follows.
    const xcconfig = (text: string) => /s\.pod_target_xcconfig = \{[\s\S]*?\}/.exec(text)?.[0];
    expect(xcconfig(pod)).toBeTruthy();
    expect(xcconfig(pod)).toBe(xcconfig(read("modules/vintage-places/ios/VintagePlaces.podspec")));
  });

  it("give index.ts types only, pointing to the JS entry points", () => {
    const index = read("modules/vintage-wallet/index.ts");
    expect(index).toMatch(/src\/wallet\/wallet\.ts/);
    const body = code(index);
    expect(body).not.toMatch(/export (const|function|class|default)/);
    for (const line of body.split("\n").filter((l) => /^import /.test(l))) expect(line).toMatch(/^import type /);
    expect(body).toMatch(/export interface VintageWalletModule \{/);
    expect(body).toMatch(/isAvailable\(\): boolean;/);
    expect(body).toMatch(/addPass\(pass: string\): Promise<boolean>;/);
    expect(body).toMatch(/containsPass\(pass: string\): Promise<boolean>;/);
    expect(body).toMatch(/export interface AddPassButtonNativeProps \{ ?\n? *dark: boolean;\n? *onAddPass: \(\) => void;\n? *style\?: StyleProp<ViewStyle>;\n? *\}/);
  });
});

describe("the Swift", () => {
  const raw = read("modules/vintage-wallet/ios/VintageWalletModule.swift");
  const swift = code(raw);

  it("is the VintageWallet module, and asks Wallet whether it can add before it offers to", () => {
    expect(swift).toMatch(/Name\("VintageWallet"\)/);
    expect(swift).toMatch(/Function\("isAvailable"\)/);
    expect(swift).toMatch(/PKPassLibrary\.isPassLibraryAvailable\(\) && PKAddPassesViewController\.canAddPasses\(\)/);
    expect(swift).toMatch(/import PassKit/);
  });

  it("adds a card through Apple's own sheet, on the main thread, and answers once it is closed", () => {
    const add = swift.slice(swift.indexOf('AsyncFunction("addPass")'), swift.indexOf('AsyncFunction("containsPass")'));
    expect(add).toMatch(/AsyncFunction\("addPass"\) \{ \(pass: String, promise: Promise\) in/);
    expect(add).toMatch(/\}\n\s*\.runOnQueue\(\.main\)/);
    // Unreadable first, then already there, then a sheet already up, then the sheet.
    const order = ['"ERR_PASS"', "containsPass(card)", '"ERR_BUSY"', "PKAddPassesViewController(pass:", '"ERR_PRESENT"'].map((s) =>
      add.indexOf(s),
    );
    for (const at of order) expect(at).toBeGreaterThan(0);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(add).toMatch(/appContext\?\.utilities\?\.currentViewController\(\)/);
    // base64 or a file, read by PassKit itself.
    expect(swift).toMatch(/Data\(base64Encoded: text, options: \.ignoreUnknownCharacters\)/);
    expect(swift).toMatch(/hasPrefix\("file:\/\/"\)/);
    expect(swift).toMatch(/try\? PKPass\(data: bytes\)/);
    // The sheet's own delegate dismisses it, then answers whether Wallet holds the card, and lets go.
    expect(swift).toMatch(/PKAddPassesViewControllerDelegate/);
    expect(swift).toMatch(/func addPassesViewControllerDidFinish\(_ controller: PKAddPassesViewController\) \{\s*controller\.dismiss\(animated: true\)/);
    expect(swift).toMatch(/promise\.resolve\(PKPassLibrary\(\)\.containsPass\(pass\)\)/);
    expect(swift).toMatch(/AddPassSheet\.current = nil/);
  });

  it("answers too when the sheet is swiped away, which PassKit may not tell its delegate", () => {
    expect(swift).toMatch(/private final class AddPassSheet: NSObject, PKAddPassesViewControllerDelegate, UIAdaptivePresentationControllerDelegate \{/);
    const present = swift.slice(swift.indexOf("func present(from presenter: UIViewController) {"), swift.indexOf("func addPassesViewControllerDidFinish"));
    // Set before presenting, as UIKit asks.
    expect(present).toContain("controller.presentationController?.delegate = self");
    expect(present.indexOf("controller.presentationController?.delegate = self")).toBeLessThan(present.indexOf("presenter.present(controller, animated: true)"));
    expect(swift).toMatch(/func presentationControllerDidDismiss\(_ presentationController: UIPresentationController\) \{\s*finish\(\)\s*\}/);
    // finish answers once, whichever way the sheet closed.
    expect(swift).toMatch(/func finish\(\) \{\s*guard let promise = promise else \{\s*return\s*\}\s*self\.promise = nil/);
  });

  it("asks whether Wallet holds a card, false for one it cannot read", () => {
    expect(swift).toMatch(/AsyncFunction\("containsPass"\) \{ \(pass: String\) -> Bool in/);
    expect(swift).toMatch(/return PKPassLibrary\(\)\.containsPass\(card\)/);
  });

  it("draws Apple's button as Apple draws it, outlined on a dark page, and passes the tap on", () => {
    expect(swift).toMatch(/View\(VintageAddPassButtonView\.self\) \{\s*Events\("onAddPass"\)/);
    expect(swift).toMatch(/Prop\("dark"\) \{ \(view: VintageAddPassButtonView, dark: Bool\) in/);
    expect(swift).toMatch(/final class VintageAddPassButtonView: ExpoView/);
    expect(swift).toMatch(/let onAddPass = EventDispatcher\(\)/);
    expect(swift).toMatch(/PKAddPassButton\(addPassButtonStyle: \.black\)/);
    expect(swift).toMatch(/dark \? \.blackOutline : \.black/);
    expect(swift).toMatch(/addTarget\(self, action: #selector\(tapped\), for: \.touchUpInside\)/);
    expect(swift).toMatch(/@objc private func tapped\(\) \{\s*onAddPass\(\)\s*\}/);
    // Pinned to the view's four edges, as expo-clipboard's paste button is.
    for (const edge of ["top", "bottom", "leading", "trailing"]) {
      expect(swift).toContain(`button.${edge}Anchor.constraint(equalTo: ${edge}Anchor)`);
    }
    // Apple's look, unchanged: no tint, no title, no corners or layer of ours.
    expect(swift).not.toMatch(/tintColor|setTitle|cornerRadius|\.layer\b|backgroundColor|setImage/);
  });

  it("never reaches for anything the signing profile does not carry", () => {
    // Reading or opening Wallet's cards needs the Wallet entitlement; a chip needs NFC.
    expect(raw).not.toMatch(/\.passes\(\)/);
    expect(raw).not.toMatch(/pass\(withPassTypeIdentifier/);
    expect(raw).not.toMatch(/NFC|CoreNFC/);
    expect(raw).not.toMatch(/openPaymentSetup|PKPaymentAuthorization|PKSecureElementPass|PKIssuerProvisioning/);
    // And no required-reason API that the privacy manifest would have to declare.
    expect(raw).not.toMatch(/UserDefaults|systemUptime|mach_absolute_time|volumeAvailableCapacity|activeInputModes|contentModificationDateKey|\bstat\(/);
  });
});

describe("Wallet from JS (src/wallet/wallet.ts)", () => {
  it("with no module — the web, Android, a binary before build 76 — offers nothing and adds nothing", async () => {
    const { WALLET_UNAVAILABLE, addToWallet, canAddToWallet, isInWallet } = await loadWallet();
    expect(phone.asked).toEqual(["VintageWallet"]);
    expect(canAddToWallet()).toBe(false);
    expect(WALLET_UNAVAILABLE).toBe("Wallet isn’t available on this phone.");
    await expect(addToWallet(PASS)).rejects.toThrow("Wallet isn’t available on this phone.");
    expect(await isInWallet(PASS)).toBe(false);
  });

  it("is not even looked up off the iPhone", async () => {
    phone.os = "android";
    phone.module = walletModule().module;
    const { canAddToWallet, isInWallet } = await loadWallet();
    expect(phone.asked).toEqual([]);
    expect(canAddToWallet()).toBe(false);
    expect(await isInWallet(PASS)).toBe(false);
  });

  it("offers nothing where Wallet says no, or cannot say", async () => {
    phone.module = walletModule({ isAvailable: () => false }).module;
    expect((await loadWallet()).canAddToWallet()).toBe(false);

    vi.resetModules();
    phone.module = walletModule({
      isAvailable: () => {
        throw new Error("PassKit is not there");
      },
    }).module;
    expect((await loadWallet()).canAddToWallet()).toBe(false);

    vi.resetModules();
    phone.module = walletModule({ isAvailable: () => "yes" }).module;
    expect((await loadWallet()).canAddToWallet()).toBe(false);
  });

  it("hands the card to the sheet exactly as the server sent it, and says what Wallet answered", async () => {
    const { module, handed } = walletModule();
    phone.module = module;
    const { addToWallet, canAddToWallet } = await loadWallet();
    expect(canAddToWallet()).toBe(true);
    expect(await addToWallet(PASS)).toBe(true);
    expect(handed).toEqual([PASS]);

    vi.resetModules();
    phone.module = walletModule({ addPass: async () => false }).module;
    expect(await (await loadWallet()).addToWallet(PASS)).toBe(false);
  });

  it("lets the module's own refusals through, as they came", async () => {
    const busy = Object.assign(new Error("Wallet is already open."), { code: "ERR_BUSY" });
    phone.module = walletModule({
      addPass: async () => {
        throw busy;
      },
    }).module;
    const { addToWallet } = await loadWallet();
    await expect(addToWallet(PASS)).rejects.toBe(busy);
  });

  it("asks whether Wallet holds the card, and takes any doubt as no", async () => {
    const yes = walletModule({ containsPass: async () => true });
    phone.module = yes.module;
    const { isInWallet } = await loadWallet();
    expect(await isInWallet(PASS)).toBe(true);
    expect(await isInWallet("")).toBe(false);

    vi.resetModules();
    phone.module = walletModule({
      containsPass: async () => {
        throw Object.assign(new Error("unreadable"), { code: "ERR_PASS" });
      },
    }).module;
    expect(await (await loadWallet()).isInWallet(PASS)).toBe(false);

    vi.resetModules();
    phone.module = walletModule({ containsPass: undefined }).module;
    expect(await (await loadWallet()).isInWallet(PASS)).toBe(false);
  });
});

describe("Add to Apple Wallet (src/wallet/AddToWalletButton.tsx)", () => {
  type Drawn = React.ReactElement<{ dark: boolean; onAddPass: () => void; style: unknown[] }>;
  const flat = (style: unknown[]) => Object.assign({}, ...style.flat().filter(Boolean));

  it("is nothing, and asks for no native view, without the module", async () => {
    const { AddToWalletButton } = await loadButton();
    expect(AddToWalletButton({ onPress: () => undefined })).toBeNull();
    expect(phone.views).toEqual([]);

    vi.resetModules();
    phone.os = "android";
    phone.module = walletModule().module;
    expect((await loadButton()).AddToWalletButton({ onPress: () => undefined })).toBeNull();
    expect(phone.views).toEqual([]);
  });

  it("is Apple's button, full width and 48 points tall, looked up once", async () => {
    phone.module = walletModule().module;
    const { AddToWalletButton } = await loadButton();
    const drawn = AddToWalletButton({ onPress: () => undefined, style: { marginTop: 12 } }) as Drawn;
    expect(drawn.type).toBe(NativeAddPassButton);
    expect(flat(drawn.props.style)).toEqual({ height: 48, alignSelf: "stretch", marginTop: 12 });
    expect(drawn.props.dark).toBe(false);
    AddToWalletButton({ onPress: () => undefined });
    expect(phone.views).toEqual(["VintageWallet"]);
  });

  it("takes Apple's outlined style on a dark page", async () => {
    phone.module = walletModule().module;
    const { AddToWalletButton } = await loadButton();
    phone.scheme = "dark";
    expect((AddToWalletButton({ onPress: () => undefined }) as Drawn).props.dark).toBe(true);
    phone.scheme = null;
    expect((AddToWalletButton({ onPress: () => undefined }) as Drawn).props.dark).toBe(false);
  });

  it("passes a tap on, and none while it is disabled, dimmed to half", async () => {
    phone.module = walletModule().module;
    const { AddToWalletButton } = await loadButton();
    let taps = 0;
    const live = AddToWalletButton({ onPress: () => taps++ }) as Drawn;
    live.props.onAddPass();
    expect(taps).toBe(1);
    expect(flat(live.props.style).opacity).toBeUndefined();

    const off = AddToWalletButton({ onPress: () => taps++, disabled: true }) as Drawn;
    off.props.onAddPass();
    expect(taps).toBe(1);
    expect(flat(off.props.style).opacity).toBe(0.5);
  });

  it("reaches the native view manager only behind the optional module", () => {
    const button = code(read("src/wallet/AddToWalletButton.tsx"));
    expect(button.match(/requireNativeViewManager</g)).toHaveLength(1);
    const guard = button.indexOf('if (Platform.OS === "ios" && requireOptionalNativeModule<VintageWalletModule>("VintageWallet")) {');
    expect(guard).toBeGreaterThan(0);
    expect(button.indexOf("requireNativeViewManager<")).toBeGreaterThan(guard);
    expect(button).toMatch(/const dark = useColorScheme\(\) === "dark";/);
    expect(button).toMatch(/button: \{ height: 48, alignSelf: "stretch" \}/);
    // The hook comes before the early return.
    expect(button.indexOf("useColorScheme()")).toBeLessThan(button.indexOf("if (!Native) return null;"));
  });
});

describe("what the build asks Apple for", () => {
  const app = JSON.parse(read("app.json")).expo;
  const pkg = JSON.parse(read("package.json"));

  it("is no new capability: no Associated Domains, no entitlements, no NFC", () => {
    expect(app.version).toBe("1.4.0");
    expect(app.ios.associatedDomains).toBeUndefined();
    expect(app.ios.entitlements).toBeUndefined();
    expect(JSON.stringify(app)).not.toMatch(/com\.apple\.developer\.|associatedDomains|NFCReaderUsageDescription|"nfc"/i);
    expect(JSON.stringify(app.ios.infoPlist)).not.toMatch(/NFC|com\.apple\.developer/);
  });

  it("adds no NFC library", () => {
    const text = read("package.json");
    expect(text).not.toMatch(/react-native-nfc-manager/);
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((d) => /nfc/i.test(d))).toEqual([]);
  });
});
