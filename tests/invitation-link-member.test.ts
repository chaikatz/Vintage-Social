import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The routes a tapped invitation opens (app/i/[slug].tsx, from 1.2 the
 * web address by a universal link, and app/invite/[slug].tsx, the app's
 * own scheme), drawn with react-dom in node. A member already let in is
 * left where they were, or sent to Home when the link opened the app: the
 * card would take anyone signed in through the door at once, closing
 * every screen they had open. Anyone signed out, or still waiting, is
 * taken to the card as before. Until it is known who tapped, nothing is
 * drawn and nothing moves.
 */

type Href = string | { pathname: string; params?: Record<string, string> };

const h = vi.hoisted(() => ({
  slug: "june-nakamura" as string | undefined,
  routes: [] as { name: string }[],
  session: undefined as unknown,
  profile: null as null | { status: string },
  profileLoaded: false,
  canGoBack: true,
  calls: [] as string[],
  redirects: [] as unknown[],
  /** A new router object on every render, as a hook may hand one. */
  freshRouter: false,
}));

vi.mock("expo-router", async () => {
  const React = await import("react");
  const make = () => ({
    canGoBack: () => h.canGoBack,
    back: () => void h.calls.push("back"),
    replace: (href: Href) => void h.calls.push(`replace ${typeof href === "string" ? href : href.pathname}`),
    dismissTo: (href: Href) => void h.calls.push(`dismissTo ${typeof href === "string" ? href : href.pathname}`),
  });
  const stable = make();
  return {
    useLocalSearchParams: () => ({ slug: h.slug }),
    useNavigation: () => ({ getState: () => ({ routes: h.routes }) }),
    useRouter: () => (h.freshRouter ? make() : stable),
    useFocusEffect: (effect: () => void) => React.useEffect(effect, [effect]),
    Redirect: ({ href }: { href: Href }) => {
      h.redirects.push(href);
      return null;
    },
  };
});
vi.mock("@/providers/SessionProvider", () => ({
  useSession: () => ({ session: h.session, profile: h.profile, profileLoaded: h.profileLoaded }),
  enterApp: async () => void h.calls.push("enterApp"),
}));
vi.mock("@/navigation/Recover", () => ({ RecoverPageWithBack: () => null }));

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
const { default: InvitationLink } = await import("../app/i/[slug]");
const { default: InviteDeepLink } = await import("../app/invite/[slug]");

const MEMBER = { user: { id: "member" } };

async function open(route: React.ComponentType) {
  const root = createRoot(container());
  const draw = () => act(async () => root.render(React.createElement(route)));
  await draw();
  return { draw, unmount: () => act(async () => root.unmount()) };
}

beforeEach(() => {
  h.slug = "june-nakamura";
  h.routes = [{ name: "(tabs)" }, { name: "post/[id]" }, { name: "i/[slug]" }];
  h.session = undefined;
  h.profile = null;
  h.profileLoaded = false;
  h.canGoBack = true;
  h.calls = [];
  h.redirects = [];
  h.freshRouter = false;
});

describe.each([
  ["the web address, app/i/[slug]", InvitationLink],
  ["the app's scheme, app/invite/[slug]", InviteDeepLink],
] as const)("an invitation tapped, by %s", (_name, route) => {
  it("leaves a member already let in where they were, with the card never opened", async () => {
    h.session = MEMBER;
    h.profile = { status: "approved" };
    h.profileLoaded = true;
    const link = await open(route);
    expect(h.calls).toEqual(["back"]);
    expect(h.redirects).toEqual([]);
    // Drawn again (the stack settling as it pops): still once.
    h.freshRouter = true;
    await link.draw();
    await link.draw();
    expect(h.calls).toEqual(["back"]);
    await link.unmount();
  });

  it("sends a member to Home when the link opened the app, with nothing beneath it", async () => {
    h.routes = [{ name: "i/[slug]" }];
    h.canGoBack = false;
    h.session = MEMBER;
    h.profile = { status: "approved" };
    h.profileLoaded = true;
    const link = await open(route);
    expect(h.calls).toEqual(["replace /"]);
    expect(h.redirects).toEqual([]);
    await link.unmount();
  });

  it("draws nothing and moves nothing until it is known who tapped, then a member stays put", async () => {
    // A cold start: the session, then the profile, still being read.
    const link = await open(route);
    expect(h.calls).toEqual([]);
    expect(h.redirects).toEqual([]);
    h.session = MEMBER;
    await link.draw();
    expect(h.calls).toEqual([]);
    expect(h.redirects).toEqual([]);
    h.profile = { status: "approved" };
    h.profileLoaded = true;
    await link.draw();
    expect(h.calls).toEqual(["back"]);
    expect(h.redirects).toEqual([]);
    await link.unmount();
  });

  it("takes a visitor signed out to the card with the invitation, once it is known they are", async () => {
    const link = await open(route);
    expect(h.redirects).toEqual([]);
    h.session = null;
    await link.draw();
    expect(h.calls).toEqual([]);
    expect(h.redirects).toEqual([{ pathname: "/(gate)/invite", params: { slug: "june-nakamura" } }]);
    await link.unmount();
  });

  it("takes someone still waiting to the card, which carries the invitation to the waiting room", async () => {
    for (const status of ["pending", "waitlisted", "rejected"]) {
      h.redirects = [];
      h.session = MEMBER;
      h.profile = { status };
      h.profileLoaded = true;
      const link = await open(route);
      expect(h.calls).toEqual([]);
      expect(h.redirects).toEqual([{ pathname: "/(gate)/invite", params: { slug: "june-nakamura" } }]);
      await link.unmount();
    }
  });
});
