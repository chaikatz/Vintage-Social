import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The notices offer as a hook, drawn with react-dom in node: a screen kept
 * mounted out of view (Home, under a post opened from a notice or another
 * tab) starts no offer, so none of the three is spent unseen. An offer
 * already up today stays drawn across a look out of view, and one that is
 * due starts once the screen is back in view.
 */

const h = vi.hoisted(() => ({
  disk: new Map<string, unknown>(),
  status: "undetermined" as string,
  canAskAgain: true,
  returns: [] as (() => void)[],
}));

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  StyleSheet: { create: <T,>(s: T) => s },
  ActivityIndicator: () => null,
  Pressable: () => null,
  Text: () => null,
  View: () => null,
}));
vi.mock("@/theme", () => ({ colors: {}, radii: {}, spacing: {}, type: {} }));
vi.mock("@/utils/alert", () => ({ showAlert: () => undefined }));
vi.mock("@/utils/errorMessage", () => ({ errorMessage: (_e: unknown, fallback: string) => fallback }));
vi.mock("@/utils/appReturn", () => ({
  onReturnFromBackground: (listener: () => void) => {
    h.returns.push(listener);
    return () => {
      h.returns = h.returns.filter((l) => l !== listener);
    };
  },
}));
vi.mock("@/utils/push", () => ({
  askForNotices: async () => "granted",
  noticePermission: async () => ({ status: h.status, canAskAgain: h.canAskAgain }),
}));
vi.mock("@/utils/diskCache", () => ({
  readDiskCache: (file: string, _key: string, parse: (raw: unknown) => unknown) => {
    const raw = h.disk.get(file);
    return raw === undefined ? null : parse(JSON.parse(JSON.stringify(raw)));
  },
  writeDiskCache: (file: string, _key: string, value: unknown) => void h.disk.set(file, JSON.parse(JSON.stringify(value))),
  deleteDiskCache: (file: string) => void h.disk.delete(file),
}));

// react-dom in node, with nothing to draw into but a container it never writes to.
const g = globalThis as Record<string, unknown>;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.window ??= globalThis;
g.HTMLIFrameElement ??= class {};
const doc = { nodeType: 9, addEventListener() {}, removeEventListener() {} };
const container = () => ({
  nodeType: 1,
  nodeName: "DIV",
  tagName: "DIV",
  namespaceURI: "http://www.w3.org/1999/xhtml",
  ownerDocument: doc,
  addEventListener() {},
  removeEventListener() {},
  textContent: "",
  firstChild: null,
  removeChild() {},
  appendChild() {},
});
const reactDomClient = "react-dom/client";
const { createRoot } = (await import(/* @vite-ignore */ reactDomClient)) as {
  createRoot: (container: unknown) => { render: (node: React.ReactNode) => void; unmount: () => void };
};
const { act } = await import("react");
const { useNoticeOffer } = await import("@/components/NoticeOffer");
const { NO_OFFERS, localDay, readNoticeAsk, writeNoticeAsk } = await import("@/utils/noticeAsk");

const settle = () => act(async () => new Promise<void>((r) => setTimeout(r, 5)));

let serial = 0;
/** Home's use of the hook, for a member of its own, in view or not. */
async function drawHome(inView: boolean) {
  const userId = `member-${serial++}`;
  let up: boolean | null = null;
  function Probe({ inView }: { inView: boolean }) {
    up = useNoticeOffer(userId, true, inView);
    return null;
  }
  const root = createRoot(container());
  const draw = async (v: boolean) => {
    await act(async () => root.render(React.createElement(Probe, { inView: v })));
    await settle();
  };
  await draw(inView);
  return { userId, up: () => up, draw, unmount: () => act(async () => root.unmount()) };
}

beforeEach(() => {
  h.disk.clear();
  h.status = "undetermined";
  h.canAskAgain = true;
  h.returns = [];
});

describe("an offer on a screen kept out of view", () => {
  it("is not started, nor counted, until the screen is in view", async () => {
    const home = await drawHome(false);
    expect(home.up()).toBe(false);
    expect(readNoticeAsk(home.userId)).toEqual(NO_OFFERS);

    // A return to the app while still out of view (a new day, on Profile): still nothing.
    await act(async () => h.returns.forEach((l) => l()));
    await settle();
    expect(home.up()).toBe(false);
    expect(readNoticeAsk(home.userId)).toEqual(NO_OFFERS);

    // In view: it starts, and is counted once.
    await home.draw(true);
    expect(home.up()).toBe(true);
    expect(readNoticeAsk(home.userId)).toEqual({ v: 1, offers: 1, lastDay: localDay(new Date()) });
    await home.unmount();
  });

  it("stays drawn once up today, out of view and back, and is counted once", async () => {
    const home = await drawHome(true);
    expect(home.up()).toBe(true);
    await home.draw(false);
    expect(home.up()).toBe(true);
    await home.draw(true);
    expect(home.up()).toBe(true);
    expect(readNoticeAsk(home.userId).offers).toBe(1);
    await home.unmount();
  });

  it("shows one started today elsewhere even out of view", async () => {
    const userId = `member-${serial}`;
    writeNoticeAsk(userId, { v: 1, offers: 2, lastDay: localDay(new Date()) });
    const home = await drawHome(false);
    expect(home.userId).toBe(userId);
    expect(home.up()).toBe(true);
    expect(readNoticeAsk(userId).offers).toBe(2);
    await home.unmount();
  });

  it("draws nothing once the phone has been asked, in view or not", async () => {
    h.status = "denied";
    h.canAskAgain = false;
    const home = await drawHome(true);
    expect(home.up()).toBe(false);
    await home.draw(false);
    expect(home.up()).toBe(false);
    expect(readNoticeAsk(home.userId)).toEqual(NO_OFFERS);
    await home.unmount();
  });
});
