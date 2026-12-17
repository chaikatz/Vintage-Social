import { describe, expect, it } from "vitest";
import type { Admission, KeyRecord, KeySlot } from "@/types/keys";
import {
  DOOR_CODE,
  KEY_COUNT,
  admissionNameLine,
  admissionWords,
  clockTime,
  eveningDate,
  eveningDay,
  eveningLine,
  holderName,
  isDoorCode,
  keyLineLabel,
  keyLineText,
  keyNumberText,
  keySlots,
  keysDashboardLine,
  keysSummary,
  nameParts,
  notOurCard,
  slotWords,
  suggestedKeyNo,
  todayIso,
  type ShownAdmission,
} from "@/utils/keys";
import { signatureDate } from "@/utils/time";

/**
 * The words of the first hundred keys (src/utils/keys.ts): the Nº as
 * every surface writes it, the profile line, the hundred slots of Admin
 * → Keys, the evenings' days, and Reception's quiet lines, never a
 * "denied" among them.
 */

/** An ISO time for a local wall-clock time, so the tests read the same in any time zone. */
const at = (y: number, mo: number, d: number, hh = 12, mm = 0) => new Date(y, mo - 1, d, hh, mm).toISOString();

const ANA = { id: "u1", username: "ana", full_name: "Ana Duarte", avatar_url: null, member_no: 14, status: "approved" };
const BEN = { id: "u2", username: "ben", full_name: null, avatar_url: null, member_no: 120, status: "approved" };

function record(over: Partial<KeyRecord> = {}): KeyRecord {
  return {
    id: "k",
    key_no: 14,
    status: "issued",
    holder: ANA,
    issued_at: at(2026, 12, 20, 19, 30),
    issued_by: "vintage",
    status_changed_at: at(2026, 12, 20, 19, 30),
    created_at: at(2026, 12, 20, 19, 30),
    has_chip: false,
    ...over,
  };
}

function admission(over: Partial<Admission> = {}): Admission {
  return {
    outcome: "admitted",
    member: { id: "u1", username: "ana", full_name: "Ana Duarte", avatar_url: null },
    key_no: 14,
    key_status: "issued",
    key_status_at: at(2026, 12, 20, 19, 30),
    entered_at: at(2026, 12, 21, 21, 14),
    admitted: 3,
    ...over,
  };
}

const slot = (over: Partial<KeySlot>): KeySlot => ({ key_no: 14, live: null, last: null, ...over });

describe("the key's number", () => {
  it("is Nº and three digits, everywhere", () => {
    expect(keyNumberText(1)).toBe("Nº 001");
    expect(keyNumberText(14)).toBe("Nº 014");
    expect(keyNumberText(100)).toBe("Nº 100");
    // The numero sign, not a letter o or a degree sign.
    expect(keyNumberText(7).charCodeAt(1)).toBe(0x00ba);
    expect(KEY_COUNT).toBe(100);
  });

  it("is the profile's line, and said to VoiceOver as a number", () => {
    expect(keyLineText(14)).toBe("YOUR KEY · Nº 014 ›");
    expect(keyLineLabel(14)).toBe("Your key, number 14");
  });
});

describe("a door code", () => {
  const code = "VK1" + "0123456789ABCDEF".repeat(4);

  it("is VK1 and 64 upper-case hexadecimal characters", () => {
    expect(DOOR_CODE.source).toBe("^VK1[0-9A-F]{64}$");
    expect(isDoorCode(code)).toBe(true);
    // Read as the server reads it: trimmed and upper-cased.
    expect(isDoorCode(`  ${code.toLowerCase()}\n`)).toBe(true);
  });

  it("is nothing else: a member number, a link, a code one short or one long", () => {
    for (const text of ["", "14", "00014", "https://vintagesocial.app/k/14", code.slice(0, -1), `${code}0`, `VK2${code.slice(3)}`, code.replace("A", "G")]) {
      expect(isDoorCode(text), text).toBe(false);
    }
  });
});

describe("names", () => {
  it("a holder: their full name, else their username, else nobody", () => {
    expect(holderName(ANA)).toBe("Ana Duarte");
    expect(holderName({ full_name: "  ", username: "ana" })).toBe("ana");
    expect(holderName(BEN)).toBe("ben");
    expect(holderName(null)).toBe("No holder");
    expect(holderName({ full_name: null, username: "" })).toBe("No holder");
  });

  it("splits a full name at its first space; a username alone is the first name", () => {
    expect(nameParts({ full_name: "Ana Duarte", username: "ana" })).toEqual({ first: "Ana", rest: "Duarte" });
    expect(nameParts({ full_name: " Maria  de la Cruz ", username: "m" })).toEqual({ first: "Maria", rest: "de la Cruz" });
    expect(nameParts({ full_name: "Inês", username: "ines" })).toEqual({ first: "Inês", rest: "" });
    expect(nameParts({ full_name: null, username: "ben" })).toEqual({ first: "ben", rest: "" });
  });
});

describe("times and days", () => {
  it("a time on the 24-hour clock", () => {
    expect(clockTime(at(2026, 12, 21, 21, 14))).toBe("21:14");
    expect(clockTime(at(2026, 12, 21, 9, 5))).toBe("09:05");
    expect(clockTime(at(2026, 12, 21, 0, 0))).toBe("00:00");
  });

  it("an evening's day, from its date alone, with no time zone moving it", () => {
    expect(eveningDay("2026-12-19")).toBe("Saturday, December 19");
    expect(eveningDay("2027-01-01")).toBe("Friday, January 1");
    expect(eveningDay("nonsense")).toBe("nonsense");
    expect(eveningLine({ held_on: "2026-12-19", admitted: 12 })).toBe("Saturday, December 19 · 12 in");
  });

  it("today, on the phone", () => {
    expect(todayIso(new Date(2026, 11, 19, 23, 59))).toBe("2026-12-19");
    expect(todayIso(new Date(2027, 0, 2, 0, 1))).toBe("2027-01-02");
  });

  it("a typed day: a real one, written year, month and day", () => {
    expect(eveningDate("2026-12-19")).toBe("2026-12-19");
    expect(eveningDate(" 2028-02-29 ")).toBe("2028-02-29");
    for (const typed of ["2026-02-30", "2027-02-29", "2026-13-01", "2026-00-10", "19/12/2026", "2026-12-9", "", "tonight"]) {
      expect(eveningDate(typed), typed).toBeNull();
    }
  });
});

describe("the hundred slots", () => {
  it("are a hundred, by Nº, each with its live key, else the newest it lost", () => {
    const lostOld = record({ id: "a", key_no: 14, status: "lost", status_changed_at: at(2026, 12, 1) });
    const revokedNew = record({ id: "b", key_no: 14, status: "revoked", status_changed_at: at(2026, 12, 5) });
    const live = record({ id: "c", key_no: 14, status: "issued" });
    const onlyLost = record({ id: "d", key_no: 4, status: "lost", status_changed_at: at(2026, 12, 9) });
    const slots = keySlots([lostOld, live, revokedNew, onlyLost, record({ id: "x", key_no: 0 }), record({ id: "y", key_no: 101 })]);
    expect(slots).toHaveLength(100);
    expect(slots.map((s) => s.key_no)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
    expect(slots[13]).toEqual({ key_no: 14, live, last: null });
    expect(slots[3]).toEqual({ key_no: 4, live: null, last: onlyLost });
    // Without a live key, the newest of those it lost.
    expect(keySlots([lostOld, revokedNew])[13].last).toBe(revokedNew);
    expect(keySlots(null).every((s) => !s.live && !s.last)).toBe(true);
  });

  it("say who holds a key and since when, or why nobody does", () => {
    const issued = record();
    expect(slotWords(slot({ live: issued }))).toEqual({ title: "Ana Duarte", line: `Since ${signatureDate(issued.issued_at ?? "")}` });
    expect(slotWords(slot({ live: record({ holder: null }) }))).toEqual({ title: "No holder", line: "Their account was deleted" });
    expect(slotWords(slot({ live: record({ status: "made", holder: null, issued_at: null }) }))).toEqual({ title: "Made", line: "Not handed over yet" });
    const lost = record({ status: "lost", status_changed_at: at(2026, 12, 9) });
    expect(slotWords(slot({ last: lost }))).toEqual({ title: "Not issued", line: `Lost on ${signatureDate(lost.status_changed_at)} · was Ana Duarte` });
    const revoked = record({ status: "revoked", holder: null, status_changed_at: at(2026, 12, 10) });
    expect(slotWords(slot({ last: revoked }))).toEqual({ title: "Not issued", line: `Revoked on ${signatureDate(revoked.status_changed_at)}` });
    expect(slotWords(slot({ last: record({ status: "revoked", holder: BEN }) })).line).toMatch(/ · was ben$/);
    expect(slotWords(slot({}))).toEqual({ title: "Not issued", line: "" });
  });

  it("are summed up: issued, not issued, and lost when any", () => {
    const slots = keySlots([
      record({ key_no: 1 }),
      record({ key_no: 2 }),
      record({ key_no: 3, status: "made", holder: null }),
      record({ key_no: 4, status: "lost" }),
      record({ key_no: 5, status: "revoked" }),
    ]);
    expect(keysSummary(slots)).toBe("2 issued · 97 not issued · 1 lost");
    expect(keysSummary(keySlots([record({ key_no: 1 })]))).toBe("1 issued · 99 not issued");
    expect(keysSummary(keySlots([]))).toBe("0 issued · 100 not issued");
  });

  it("are counted on the dashboard, which says what 0057 needs, and never a count it could not read", () => {
    expect(keysDashboardLine(null, false)).toBe("Keys needs migration 0057");
    expect(keysDashboardLine([record({ key_no: 1 }), record({ key_no: 2, status: "lost" })], false)).toBe("1 of 100 issued");
    expect(keysDashboardLine([], true)).toBe("0 of 100 issued");
    expect(keysDashboardLine(undefined, true)).toBe("Couldn’t read it just now");
    expect(keysDashboardLine(undefined, false)).toBe("\u00a0");
  });

  it("offer a member their own number, while it is one of the hundred and free", () => {
    const slots = keySlots([record({ key_no: 14 }), record({ key_no: 15, status: "lost" })]);
    const shown = (member_no: number | null) => ({ member_no, show_member_no: true });
    expect(suggestedKeyNo(shown(7), slots)).toBe(7);
    expect(suggestedKeyNo(shown(14), slots)).toBeNull();
    expect(suggestedKeyNo(shown(15), slots)).toBe(15);
    expect(suggestedKeyNo(shown(100), slots)).toBe(100);
    expect(suggestedKeyNo(shown(101), slots)).toBeNull();
    expect(suggestedKeyNo(shown(0), slots)).toBeNull();
    expect(suggestedKeyNo(shown(null), slots)).toBeNull();
    expect(suggestedKeyNo(shown(3), keySlots([record({ key_no: 3, status: "made", holder: null })]))).toBeNull();
  });

  it("offer it only to a member who chose to show it (0041): the card shows the Nº to anyone", () => {
    const slots = keySlots([]);
    expect(suggestedKeyNo({ member_no: 7, show_member_no: false }, slots)).toBeNull();
    expect(suggestedKeyNo({ member_no: 7, show_member_no: null }, slots)).toBeNull();
    // A profile read from a database before 0041 has no such column: hidden.
    expect(suggestedKeyNo({ member_no: 7 }, slots)).toBeNull();
    expect(suggestedKeyNo({ member_no: 7, show_member_no: true }, slots)).toBe(7);
  });
});

describe("Reception's lines", () => {
  it("a member let in: the time, in the ink", () => {
    expect(admissionWords(admission())).toEqual({ line: "In at 21:14", attention: false });
  });

  it("everything else asks for a look", () => {
    expect(admissionWords(admission({ outcome: "already_in" }))).toEqual({ line: "Already in since 21:14", attention: true });
    const status_at = at(2026, 12, 9);
    expect(admissionWords(admission({ outcome: "key_not_live", key_status: "lost", key_status_at: status_at, entered_at: null }))).toEqual({
      line: `Reported lost on ${signatureDate(status_at)}`,
      attention: true,
    });
    expect(admissionWords(admission({ outcome: "key_not_live", key_status: "revoked", key_status_at: status_at, entered_at: null }))).toEqual({
      line: `Withdrawn on ${signatureDate(status_at)}`,
      attention: true,
    });
    expect(admissionWords(admission({ outcome: "key_not_live", key_status: "made", member: null }))).toEqual({ line: "Not handed over yet", attention: true });
    expect(admissionWords(admission({ outcome: "key_not_live", key_status: "issued", member: null }))).toEqual({ line: "This key has no holder", attention: true });
    expect(admissionWords(admission({ outcome: "not_a_member" }))).toEqual({ line: "Membership on hold", attention: true });
    expect(admissionWords(admission({ outcome: "unknown_code", member: null, key_no: null }))).toEqual({
      line: "A card we don’t know. Find them by name.",
      attention: true,
    });
  });

  it("a QR that is not ours, answered on the phone", () => {
    const local = notOurCard(7);
    expect(local).toMatchObject({ outcome: "unknown_code", member: null, key_no: null, admitted: 7, local: "not_our_card" });
    expect(admissionWords(local)).toEqual({ line: "Not a VINTAGE card. Find them by name.", attention: true });
  });

  it("the small line under the first name: the rest of the name and the Nº", () => {
    expect(admissionNameLine(admission())).toBe("Duarte · Nº 014");
    expect(admissionNameLine(admission({ key_no: null }))).toBe("Duarte");
    expect(admissionNameLine(admission({ member: { id: "u2", username: "ben", full_name: null, avatar_url: null } }))).toBe("Nº 014");
    expect(admissionNameLine(admission({ member: null, key_no: null }))).toBe("");
  });

  it("never denies, rejects or calls anything invalid", () => {
    const lines: string[] = [];
    const outcomes: Admission["outcome"][] = ["admitted", "already_in", "unknown_code", "key_not_live", "not_a_member"];
    for (const outcome of outcomes) {
      for (const key_status of ["made", "issued", "lost", "revoked", null] as const) {
        lines.push(admissionWords(admission({ outcome, key_status })).line);
        lines.push(admissionWords(admission({ outcome, key_status, key_status_at: null, entered_at: null })).line);
      }
    }
    lines.push(admissionWords(notOurCard(0) as ShownAdmission).line);
    for (const s of keySlots([record(), record({ key_no: 2, status: "lost" }), record({ key_no: 3, status: "made" })])) {
      const w = slotWords(s);
      lines.push(w.title, w.line);
    }
    lines.push(keysDashboardLine(null, false), keysDashboardLine(undefined, true), keyLineText(1));
    for (const line of lines) expect(line).not.toMatch(/denied|rejected|invalid/i);
  });
});

describe("issuing the first hundred at once", () => {
  it("gives each approved member numbered 1 to 100 without a key their own number, in order", async () => {
    const { foundingIssues, keySlots } = await import("@/utils/keys");
    const issued = (key_no: number, id: string) => ({
      id: `k${key_no}`, key_no, status: "issued" as const, issued_at: "2026-12-17T00:00:00Z", issued_by: null,
      status_changed_at: "2026-12-17T00:00:00Z", created_at: "2026-12-17T00:00:00Z", has_chip: false,
      holder: { id, username: id, full_name: null, avatar_url: null, member_no: key_no, status: "approved" },
    });
    const slots = keySlots([issued(2, "b"), issued(5, "z")]);
    const held = new Map([["b", 2], ["z", 5]]);
    const members = [
      { id: "c", member_no: 3, status: "approved" },
      { id: "a", member_no: 1, status: "approved" },
      { id: "b", member_no: 2, status: "approved" }, // already holds Nº 002
      { id: "e", member_no: 5, status: "approved" }, // Nº 005 issued to someone else
      { id: "h", member_no: 4, status: "approved", is_house: true }, // a house account
      { id: "s", member_no: 6, status: "suspended" },
      { id: "x", member_no: 101, status: "approved" },
      { id: "n", member_no: null, status: "approved" },
    ];
    expect(foundingIssues(members, slots, held)).toEqual([
      { keyNo: 1, memberId: "a" },
      { keyNo: 3, memberId: "c" },
    ]);
    expect(foundingIssues([], slots, held)).toEqual([]);
  });
});
