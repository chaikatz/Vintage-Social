import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Home's fetch ahead (src/media/prefetch.ts) leaves out, on iOS, the
 * pictures already on the disk. expo-image's prefetch there never looks in
 * the disk cache (ImageModule.swift sets queryCacheType none), so it
 * downloaded again what the phone already had, at every launch.
 */

const h = vi.hoisted(() => ({
  os: "ios" as string,
  onDisk: new Set<string>(),
  unreadable: new Set<string>(),
  checked: [] as string[],
  fetched: [] as string[][],
}));

vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return h.os;
    },
  },
}));

vi.mock("expo-image", () => ({
  Image: {
    getCachePathAsync: async (url: string) => {
      h.checked.push(url);
      if (h.unreadable.has(url)) throw new Error("cache not readable");
      return h.onDisk.has(url) ? `/caches/${url.length}` : null;
    },
    prefetch: async (urls: string[]) => {
      h.fetched.push([...urls]);
      return true;
    },
  },
}));

vi.mock("@/api/media", () => ({
  mediaUrlString: (bucket: string, path: string | null) => (path ? `https://cdn.test/${bucket}/${path}` : null),
}));

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const post = (id: string) => ({ media_type: "photo" as const, media_path: `u1/${id}.jpg`, thumb_path: `u1/${id}.jpg` });
const thumb = (id: string) => `https://cdn.test/thumbnails/u1/${id}.jpg`;
const photo = (id: string) => `https://cdn.test/media/u1/${id}.jpg`;

/** A fresh module each time: what it has asked for is remembered for the life of the app. */
const load = async () => {
  vi.resetModules();
  return import("@/media/prefetch");
};

beforeEach(() => {
  h.os = "ios";
  h.onDisk.clear();
  h.unreadable.clear();
  h.checked.length = 0;
  h.fetched.length = 0;
});

describe("fetching ahead on iOS", () => {
  it("asks for only what is not on the disk yet", async () => {
    const { prefetchAhead } = await load();
    h.onDisk.add(thumb("b"));
    h.onDisk.add(photo("b"));
    prefetchAhead([post("a"), post("b"), post("c")], 0);
    await settle();
    expect(h.checked.sort()).toEqual([photo("b"), photo("c"), thumb("b"), thumb("c")].sort());
    expect(h.fetched).toEqual([[thumb("c")], [photo("c")]]);
  });

  it("asks for nothing when every picture is on the disk", async () => {
    const { prefetchAhead } = await load();
    for (const id of ["b", "c"]) {
      h.onDisk.add(thumb(id));
      h.onDisk.add(photo(id));
    }
    prefetchAhead([post("a"), post("b"), post("c")], 0);
    await settle();
    expect(h.fetched).toEqual([]);
  });

  it("fetches an address the cache could not answer for, as it did before", async () => {
    const { prefetchAhead } = await load();
    h.unreadable.add(thumb("b"));
    h.onDisk.add(photo("b"));
    prefetchAhead([post("a"), post("b")], 0);
    await settle();
    expect(h.fetched).toEqual([[thumb("b")]]);
  });

  it("still asks about each address once while the app runs", async () => {
    const { prefetchAhead } = await load();
    prefetchAhead([post("a"), post("b")], 0);
    await settle();
    const asked = h.checked.length;
    prefetchAhead([post("a"), post("b")], 0);
    await settle();
    expect(h.checked.length).toBe(asked);
    expect(h.fetched).toEqual([[thumb("b")], [photo("b")]]);
  });
});

describe("fetching ahead elsewhere", () => {
  it("hands every address to the prefetch, which reads its own cache on Android", async () => {
    h.os = "android";
    const { prefetchAhead } = await load();
    h.onDisk.add(thumb("b"));
    prefetchAhead([post("a"), post("b")], 0);
    await settle();
    expect(h.checked).toEqual([]);
    expect(h.fetched).toEqual([[thumb("b")], [photo("b")]]);
  });

  it("and in the browser, which has no cache to ask", async () => {
    h.os = "web";
    const { prefetchNewPosts } = await load();
    prefetchNewPosts([post("n")]);
    await settle();
    expect(h.checked).toEqual([]);
    expect(h.fetched).toEqual([[thumb("n")], [photo("n")]]);
  });
});
