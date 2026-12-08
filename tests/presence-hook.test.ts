import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

/**
 * That an approved member opened the app today, once a UTC day, for the
 * admins' totals (note_presence, 0049): the day marked only once the
 * database took it, a failure tried again on the next return, and a
 * database without the function not asked again.
 */

vi.mock("react-native", () => ({ AppState: { currentState: "active", addEventListener: () => ({ remove: () => undefined }) } }));
vi.mock("@/lib/env", () => ({ isDemoMode: () => false }));
vi.mock("@/api/presence", () => ({ notePresence: async () => "noted" }));
vi.mock("@/utils/diskCache", () => ({ readDiskCache: () => null, writeDiskCache: () => undefined }));

const { presenceDay, presenceNoter } = await import("@/utils/presence");

type Answer = "noted" | "missing" | "failed";

/** A noter on a phone of our own: its file, its clock, and the database's answers, in turn. */
function phone(answers: Answer[], kept: Record<string, string> = {}) {
  const disk = new Map(Object.entries(kept));
  const clock = { day: "2027-03-01" };
  const note = vi.fn(async () => answers.shift() ?? "noted");
  const noter = presenceNoter({
    note,
    today: () => clock.day,
    readDay: (userId) => disk.get(userId) ?? null,
    writeDay: (userId, day) => void disk.set(userId, day),
  });
  return { noter, note, disk, clock };
}

describe("the day noted", () => {
  it("is the UTC date, whatever the phone's own day is", () => {
    expect(presenceDay(new Date("2027-03-01T23:30:00-05:00"))).toBe("2027-03-02");
    expect(presenceDay(new Date("2027-03-02T00:30:00+09:00"))).toBe("2027-03-01");
  });

  it("is asked for once a day, however often the app comes back", async () => {
    const { noter, note, disk, clock } = phone([]);
    await noter("u1");
    await noter("u1");
    await noter("u1");
    expect(note).toHaveBeenCalledTimes(1);
    expect(disk.get("u1")).toBe("2027-03-01");
    clock.day = "2027-03-02";
    await noter("u1");
    await noter("u1");
    expect(note).toHaveBeenCalledTimes(2);
    expect(disk.get("u1")).toBe("2027-03-02");
  });

  it("is not asked again on a launch after one that noted it", async () => {
    const { noter, note } = phone([], { u1: "2027-03-01" });
    await noter("u1");
    expect(note).not.toHaveBeenCalled();
  });

  it("is marked only once the database took it; a failure is tried on the next return", async () => {
    const { noter, note, disk } = phone(["failed", "failed", "noted"]);
    await noter("u1");
    expect(disk.has("u1")).toBe(false);
    await noter("u1");
    expect(disk.has("u1")).toBe(false);
    await noter("u1");
    expect(disk.get("u1")).toBe("2027-03-01");
    await noter("u1");
    expect(note).toHaveBeenCalledTimes(3);
  });

  it("stops asking, for the rest of the session, a database that has no such function", async () => {
    const { noter, note, disk, clock } = phone(["missing"]);
    await noter("u1");
    await noter("u1");
    clock.day = "2027-03-02";
    await noter("u1");
    await noter("u2");
    expect(note).toHaveBeenCalledTimes(1);
    expect(disk.size).toBe(0);
  });

  it("never asks twice at once", async () => {
    let answer!: (a: Answer) => void;
    const note = vi.fn(() => new Promise<Answer>((r) => (answer = r)));
    const noter = presenceNoter({ note, today: () => "2027-03-01", readDay: () => null, writeDay: () => undefined });
    const first = noter("u1");
    await noter("u1");
    expect(note).toHaveBeenCalledTimes(1);
    answer("noted");
    await first;
    await noter("u1");
    expect(note).toHaveBeenCalledTimes(1);
  });

  it("keeps each member's day apart", async () => {
    const { noter, note, disk } = phone([]);
    await noter("u1");
    await noter("u2");
    expect(note).toHaveBeenCalledTimes(2);
    expect(Object.fromEntries(disk)).toEqual({ u1: "2027-03-01", u2: "2027-03-01" });
  });
});

describe("in the app", () => {
  const src = readFileSync(path.resolve(import.meta.dirname, "..", "src/utils/presence.ts"), "utf8");
  const layout = readFileSync(path.resolve(import.meta.dirname, "..", "app/(tabs)/_layout.tsx"), "utf8");

  it("runs on arrival and on each return, for an approved member, outside the demo", () => {
    expect(src).toMatch(/if \(!userId \|\| !approved \|\| isDemoMode\(\)\) return;\s*const ping = \(\) => void notePresenceToday\(userId\);\s*ping\(\);\s*return onReturnFromBackground\(ping\);/);
    expect(src).toMatch(/return now\.toISOString\(\)\.slice\(0, 10\);/);
    expect(src).toContain('const FILE = "presence-day.json";');
  });

  it("is kept with the tabs, beside the push registration, before the layout can return early", () => {
    const body = layout.slice(layout.indexOf("export default function TabsLayout("), layout.indexOf("function TabHeader("));
    const push = body.indexOf("usePushRegistration(session?.user?.id");
    const presence = body.indexOf('usePresence(session?.user?.id, profileLoaded && profile?.status === "approved");');
    expect(presence).toBeGreaterThan(push);
    expect(presence).toBeLessThan(body.indexOf("if (session === null) return"));
  });
});
