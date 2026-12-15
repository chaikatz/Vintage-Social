import React from "react";
import { describe, expect, it, vi } from "vitest";
import { AgainTabContext, emitTabAgain, useTopOnAgain, type AgainTab, type Scroller } from "@/navigation/tabAgain";

/**
 * The hook that joins the tab bar's "again" to a page's scroll view,
 * drawn with react-dom in node: what tests/tab-again.test.ts reads from
 * the source, done here. A tab tapped again takes the scroll view drawn
 * under it to its top, animated (a list to offset 0, a plain scroll view
 * to y 0), and then whatever more that view puts back with it (the
 * timeline's magnified line, brought down). Only on a tab: the Profile
 * tab says it is one (AgainTabContext), a member's page, drawn with the
 * same views, says nothing, and nothing there moves. A view that has gone
 * hears nothing more, and a tab named by the view itself is the one it
 * answers, whatever tab it is drawn on.
 */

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

/** A list (FlatList) and a plain scroll view (ScrollView), as far as the hook can see them. */
const list = () => ({ scrollToOffset: vi.fn() });
const scrollView = () => ({ scrollTo: vi.fn() });

type Drawn = { scroller: { current: Scroller | null }; tab?: AgainTab; also?: () => void };

function Probe({ scroller, tab, also }: Drawn) {
  useTopOnAgain(scroller, { tab, also });
  return null;
}

/** The views, drawn on the tab named (as the Profile tab draws them), or on no tab at all (a member's page). */
async function draw(on: AgainTab | null, views: Drawn[]) {
  const root = createRoot(container());
  const render = async (next: Drawn[]) => {
    const probes = next.map((v, i) => React.createElement(Probe, { key: i, ...v }));
    const page = on == null ? probes : React.createElement(AgainTabContext.Provider, { value: on }, probes);
    await act(async () => root.render(page));
  };
  await render(views);
  return { render, unmount: () => act(async () => root.unmount()) };
}

const tap = (tab: AgainTab) => act(async () => emitTabAgain(tab));

describe("a tab tapped again, on the page drawn under it", () => {
  it("takes a list to offset 0 and a plain scroll view to y 0, animated, then puts back what more the view has", async () => {
    const grid = list();
    const eras = scrollView();
    const also = vi.fn();
    const page = await draw("profile", [{ scroller: { current: grid } }, { scroller: { current: eras }, also }]);
    await tap("profile");
    expect(grid.scrollToOffset).toHaveBeenCalledTimes(1);
    expect(grid.scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: true });
    expect(eras.scrollTo).toHaveBeenCalledTimes(1);
    expect(eras.scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
    expect(also).toHaveBeenCalledTimes(1);
    // The scroll view is at its top first, and only then is the rest put back.
    expect(eras.scrollTo.mock.invocationCallOrder[0]).toBeLessThan(also.mock.invocationCallOrder[0]);
    await page.unmount();
  });

  it("answers its own tab only: another tab tapped again moves nothing here", async () => {
    const grid = list();
    const also = vi.fn();
    const page = await draw("profile", [{ scroller: { current: grid }, also }]);
    await tap("search");
    await tap("activity");
    expect(grid.scrollToOffset).not.toHaveBeenCalled();
    expect(also).not.toHaveBeenCalled();
    await page.unmount();
  });

  it("reads the scroll view as it is when tapped, and calls the latest of what more it puts back", async () => {
    const ref: { current: Scroller | null } = { current: null };
    const first = vi.fn();
    const latest = vi.fn();
    const page = await draw("profile", [{ scroller: ref, also: first }]);
    // The list drawn after the hook was set up, and the view drawn again with a newer `also`.
    const timeline = scrollView();
    ref.current = timeline;
    await page.render([{ scroller: ref, also: latest }]);
    await tap("profile");
    expect(timeline.scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
    await page.unmount();
  });

  it("is a tap that did nothing to a list not drawn yet, and still puts back the rest", async () => {
    const also = vi.fn();
    const page = await draw("profile", [{ scroller: { current: null }, also }]);
    await tap("profile");
    expect(also).toHaveBeenCalledTimes(1);
    await page.unmount();
  });
});

describe("a member's page, drawn with the same views, is no tab", () => {
  it("moves nothing, whichever tab is tapped again", async () => {
    const grid = list();
    const eras = scrollView();
    const also = vi.fn();
    const page = await draw(null, [{ scroller: { current: grid } }, { scroller: { current: eras }, also }]);
    for (const tab of ["profile", "search", "activity"] as const) await tap(tab);
    expect(grid.scrollToOffset).not.toHaveBeenCalled();
    expect(eras.scrollTo).not.toHaveBeenCalled();
    expect(also).not.toHaveBeenCalled();
    await page.unmount();
  });
});

describe("a view that has gone", () => {
  it("hears nothing more once it is no longer drawn", async () => {
    const grid = list();
    const also = vi.fn();
    const page = await draw("profile", [{ scroller: { current: grid }, also }]);
    await page.unmount();
    await tap("profile");
    expect(grid.scrollToOffset).not.toHaveBeenCalled();
    expect(also).not.toHaveBeenCalled();
  });
});

describe("a tab the view names itself", () => {
  it("wins over the tab it is drawn on (Search's own lists, and Activity's)", async () => {
    const results = list();
    const page = await draw("profile", [{ scroller: { current: results }, tab: "search" }]);
    await tap("profile");
    expect(results.scrollToOffset).not.toHaveBeenCalled();
    await tap("search");
    expect(results.scrollToOffset).toHaveBeenCalledTimes(1);
    expect(results.scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: true });
    await page.unmount();
  });

  it("is heard on no tab at all, where it is named", async () => {
    const activity = list();
    const page = await draw(null, [{ scroller: { current: activity }, tab: "activity" }]);
    await tap("activity");
    expect(activity.scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: true });
    await page.unmount();
  });
});
