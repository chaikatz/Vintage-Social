import { describe, expect, it } from "vitest";
import type { Admission, KeyRecord, KeyRow } from "@/types/keys";
import {
  DOOR_CODE,
  FIRST_HUNDRED,
  KEY_NO_MAX,
  admissionNameLine,
  admissionWords,
  clockTime,
  eveningDate,
  eveningDay,
  eveningLine,
  holderName,
  isDoorCode,
  isFirstHundred,
  keyLabel,
  keyNumberText,
  keyRowWords,
  keyRows,
  keysDashboardLine,
  keysSummary,
  memberKeyWords,
  nameParts,
  notOurCard,
  suggestedKeyNo,
  todayIso,
  typedKeyNo,
  type ShownAdmission,
} from "@/utils/keys";
import { signatureDate } from "@/utils/time";

/**
 * The words of the members' keys (src/utils/keys.ts): the Nº as every
 * surface writes it, any whole number from 1 (0058), the first hundred,
 * the key to VoiceOver, the keys an admin sees in Admin → Keys and what is
 * said of a member found there, the evenings' days, and Reception's quiet
 * lines, never a "denied" among them.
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

const row = (over: Partial<KeyRow>): KeyRow => ({ key_no: 14, live: null, last: null, ...over });

describe("the key's number", () => {
  it("is Nº and three digits at least, everywhere, never cut short past the hundred", () => {
    expect(keyNumberText(1)).toBe("Nº 001");
    expect(keyNumberText(14)).toBe("Nº 014");
    expect(keyNumberText(100)).toBe("Nº 100");
    expect(keyNumberText(250)).toBe("Nº 250");
    expect(keyNumberText(1204)).toBe("Nº 1204");
    expect(keyNumberText(123456)).toBe("Nº 123456");
    // The numero sign, not a letter o or a degree sign.
    expect(keyNumberText(7).charCodeAt(1)).toBe(0x00ba);
  });

  it("is said to VoiceOver as a number, which reads Nº badly", () => {
    expect(keyLabel(14)).toBe("Your key, number 14");
    expect(keyLabel(1204)).toBe("Your key, number 1204");
    expect(keyLabel(14)).not.toContain("Nº");
  });

  it("marks the first hundred, Nº 1 to 100, and no other", () => {
    expect(FIRST_HUNDRED).toBe(100);
    for (const n of [1, 14, 99, 100]) expect(isFirstHundred(n), String(n)).toBe(true);
    for (const n of [0, -1, 101, 250, 1204, 14.5, Number.NaN]) expect(isFirstHundred(n), String(n)).toBe(false);
  });

  it("is typed by an admin as digits alone, a whole number from 1 the database can hold", () => {
    expect(typedKeyNo("14")).toBe(14);
    expect(typedKeyNo(" 014 ")).toBe(14);
    expect(typedKeyNo("1204")).toBe(1204);
    expect(typedKeyNo("123456")).toBe(123456);
    expect(KEY_NO_MAX).toBe(2_147_483_647);
    expect(typedKeyNo(String(KEY_NO_MAX))).toBe(KEY_NO_MAX);
    for (const typed of ["", " ", "0", "000", "-3", "+3", "1.5", "1e3", "14a", "Nº 014", "0x10", String(KEY_NO_MAX + 1), "9".repeat(30)]) {
      expect(typedKeyNo(typed), typed).toBeNull();
    }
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

describe("the keys in Admin → Keys", () => {
  it("are every Nº on record, in order, any number, each with its live key, else the newest it lost", () => {
    const lostOld = record({ id: "a", key_no: 14, status: "lost", status_changed_at: at(2026, 12, 1) });
    const revokedNew = record({ id: "b", key_no: 14, status: "revoked", status_changed_at: at(2026, 12, 5) });
    const live = record({ id: "c", key_no: 14, status: "issued" });
    const onlyLost = record({ id: "d", key_no: 4, status: "lost", status_changed_at: at(2026, 12, 9) });
    const past = record({ id: "e", key_no: 1204, status: "issued", holder: BEN });
    const rows = keyRows([past, lostOld, live, revokedNew, onlyLost, record({ id: "x", key_no: 0 }), record({ id: "y", key_no: -2 }), record({ id: "z", key_no: 2.5 })]);
    // Only the Nº that exist: no hundred empty places, and nothing that is not a whole number from 1.
    expect(rows.map((r) => r.key_no)).toEqual([4, 14, 1204]);
    expect(rows[1]).toEqual({ key_no: 14, live, last: null });
    expect(rows[0]).toEqual({ key_no: 4, live: null, last: onlyLost });
    expect(rows[2]).toEqual({ key_no: 1204, live: past, last: null });
    // Without a live key, the newest of those it lost.
    expect(keyRows([lostOld, revokedNew])[0].last).toBe(revokedNew);
    expect(keyRows(null)).toEqual([]);
    expect(keyRows([])).toEqual([]);
  });

  it("say who holds a key and since when, or why nobody does now", () => {
    const issued = record();
    expect(keyRowWords(row({ live: issued }))).toEqual({ title: "Ana Duarte", line: `Since ${signatureDate(issued.issued_at ?? "")}` });
    // A key the club gave (0058) has no issuing admin, and reads the same.
    expect(keyRowWords(row({ live: record({ issued_by: null }) }))).toEqual({ title: "Ana Duarte", line: `Since ${signatureDate(issued.issued_at ?? "")}` });
    expect(keyRowWords(row({ live: record({ holder: null }) }))).toEqual({ title: "No holder", line: "Their account was deleted" });
    expect(keyRowWords(row({ live: record({ status: "made", holder: null, issued_at: null }) }))).toEqual({ title: "Made", line: "Not issued yet" });
    const lost = record({ status: "lost", status_changed_at: at(2026, 12, 9) });
    expect(keyRowWords(row({ last: lost }))).toEqual({ title: "Not issued", line: `Lost on ${signatureDate(lost.status_changed_at)} · was Ana Duarte` });
    const revoked = record({ status: "revoked", holder: null, status_changed_at: at(2026, 12, 10) });
    expect(keyRowWords(row({ last: revoked }))).toEqual({ title: "Not issued", line: `Revoked on ${signatureDate(revoked.status_changed_at)}` });
    expect(keyRowWords(row({ last: record({ status: "revoked", holder: BEN }) })).line).toMatch(/ · was ben$/);
    expect(keyRowWords(row({}))).toEqual({ title: "Not issued", line: "" });
  });

  it("are summed up: issued, and lost or revoked only where no key is live under that Nº", () => {
    const rows = keyRows([
      record({ key_no: 1 }),
      record({ key_no: 2 }),
      record({ key_no: 1204 }),
      record({ key_no: 3, status: "made", holder: null }),
      record({ key_no: 4, status: "lost" }),
      record({ key_no: 5, status: "revoked" }),
      // Lost, then issued again under the same Nº: issued.
      record({ key_no: 6, status: "lost" }),
      record({ key_no: 6 }),
    ]);
    expect(keysSummary(rows)).toBe("4 issued · 1 lost · 1 revoked");
    expect(keysSummary(keyRows([record({ key_no: 1 })]))).toBe("1 issued");
    expect(keysSummary(keyRows([]))).toBe("0 issued");
    expect(keysSummary(keyRows([record({ key_no: 1, status: "lost" }), record({ key_no: 2, status: "lost" })]))).toBe("0 issued · 2 lost");
  });

  it("are counted on the dashboard, any number of them, which says what 0057 needs, and never a count it could not read", () => {
    expect(keysDashboardLine(null, false)).toBe("Keys needs migration 0057");
    expect(keysDashboardLine([record({ key_no: 1 }), record({ key_no: 2, status: "lost" })], false)).toBe("1 key issued");
    expect(keysDashboardLine([record({ key_no: 1 }), record({ key_no: 120 }), record({ key_no: 1204 })], false)).toBe("3 keys issued");
    expect(keysDashboardLine([], true)).toBe("0 keys issued");
    expect(keysDashboardLine(undefined, true)).toBe("Couldn’t read it just now");
    expect(keysDashboardLine(undefined, false)).toBe("\u00a0");
    expect(keysDashboardLine([], false)).not.toMatch(/of 100|hundred/);
  });

  it("write in a member's own number, any number, while no live key holds that Nº", () => {
    const records = [record({ key_no: 14 }), record({ key_no: 15, status: "lost" }), record({ key_no: 16, status: "revoked" })];
    expect(suggestedKeyNo({ member_no: 7 }, records)).toBe(7);
    expect(suggestedKeyNo({ member_no: 14 }, records)).toBeNull();
    // A Nº lost or revoked is free again: the member whose key it was is offered it back.
    expect(suggestedKeyNo({ member_no: 15 }, records)).toBe(15);
    expect(suggestedKeyNo({ member_no: 16 }, records)).toBe(16);
    expect(suggestedKeyNo({ member_no: 100 }, records)).toBe(100);
    expect(suggestedKeyNo({ member_no: 101 }, records)).toBe(101);
    expect(suggestedKeyNo({ member_no: 1204 }, records)).toBe(1204);
    expect(suggestedKeyNo({ member_no: 1204 }, [record({ key_no: 1204 })])).toBeNull();
    // A Nº made and not yet issued is not offered.
    expect(suggestedKeyNo({ member_no: 3 }, [record({ key_no: 3, status: "made", holder: null })])).toBeNull();
    expect(suggestedKeyNo({ member_no: 7 }, null)).toBe(7);
  });

  it("write in nothing for a member without a number (the App Review account), or one that cannot be a Nº", () => {
    for (const member_no of [null, 0, -4, 2.5, KEY_NO_MAX + 1]) expect(suggestedKeyNo({ member_no }, []), String(member_no)).toBeNull();
  });

  it("whatever the member chose about showing their number (0041): every key's Nº is its member's number (0058)", () => {
    const hidden = { member_no: 7, show_member_no: false };
    expect(suggestedKeyNo(hidden, [])).toBe(7);
  });

  it("say of a member found by name the key they hold, else the last they lost or had revoked", () => {
    const anaLostOld = record({ id: "a1", key_no: 14, status: "lost", status_changed_at: at(2026, 12, 1) });
    const anaRevoked = record({ id: "a2", key_no: 30, status: "revoked", status_changed_at: at(2026, 12, 5) });
    const anaNow = record({ id: "a3", key_no: 31, status: "issued" });
    const ben = record({ id: "b1", key_no: 120, holder: BEN });
    expect(memberKeyWords("u1", [anaLostOld, anaRevoked, anaNow, ben])).toEqual({ holds: 31, line: "holds Nº 031" });
    expect(memberKeyWords("u1", [anaLostOld, anaRevoked, ben])).toEqual({ holds: null, line: "Nº 030 revoked" });
    expect(memberKeyWords("u1", [anaLostOld, ben])).toEqual({ holds: null, line: "Nº 014 lost" });
    expect(memberKeyWords("u2", [anaLostOld, ben])).toEqual({ holds: 120, line: "holds Nº 120" });
    expect(memberKeyWords("u3", [anaLostOld, ben])).toEqual({ holds: null, line: null });
    expect(memberKeyWords("u1", null)).toEqual({ holds: null, line: null });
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
    expect(admissionWords(admission({ outcome: "key_not_live", key_status: "made", member: null }))).toEqual({ line: "Not issued yet", attention: true });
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
    for (const r of keyRows([record(), record({ key_no: 2, status: "lost" }), record({ key_no: 3, status: "made" }), record({ key_no: 4, status: "revoked" })])) {
      const w = keyRowWords(r);
      lines.push(w.title, w.line);
    }
    lines.push(keysDashboardLine(null, false), keysDashboardLine(undefined, true), keysDashboardLine([record()], false), keyLabel(1));
    lines.push(keysSummary(keyRows([record({ status: "lost" }), record({ key_no: 2, status: "revoked" })])));
    lines.push(memberKeyWords("u1", [record({ status: "revoked" })]).line ?? "");
    for (const line of lines) expect(line).not.toMatch(/denied|rejected|invalid/i);
  });
});
