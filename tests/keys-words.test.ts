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
  foundingAskWords,
  foundingDoneWords,
  foundingIssued,
  foundingIssues,
  holderName,
  isDoorCode,
  keyLineLabel,
  keyLineText,
  keyNumberText,
  keySlots,
  keysDashboardLine,
  keysSummary,
  nameParts,
  nothingToIssueWords,
  notOurCard,
  slotWords,
  suggestedKeyNo,
  todayIso,
  type FoundingMember,
  type FoundingPlan,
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
    expect(slotWords(slot({ live: record({ status: "made", holder: null, issued_at: null }) }))).toEqual({ title: "Made", line: "Not issued yet" });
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
    for (const s of keySlots([record(), record({ key_no: 2, status: "lost" }), record({ key_no: 3, status: "made" })])) {
      const w = slotWords(s);
      lines.push(w.title, w.line);
    }
    lines.push(keysDashboardLine(null, false), keysDashboardLine(undefined, true), keyLineText(1));
    for (const line of lines) expect(line).not.toMatch(/denied|rejected|invalid/i);
  });
});

describe("issuing the first hundred at once", () => {
  const key = (key_no: number, holder: string | null, status: KeyRecord["status"] = "issued") =>
    record({
      id: `k${key_no}-${status}`,
      key_no,
      status,
      holder: holder ? { id: holder, username: holder, full_name: null, avatar_url: null, member_no: key_no, status: "approved" } : null,
    });
  const member = (id: string, member_no: number | null, over: Partial<FoundingMember> = {}): FoundingMember => ({
    id,
    member_no,
    status: "approved",
    ...over,
  });

  it("gives each approved member numbered 1 to 100 without a key their own number, in order", () => {
    const records = [key(2, "b"), key(5, "z")];
    const members = [
      member("c", 3),
      member("a", 1),
      member("b", 2), // already holds Nº 002
      member("h", 4, { is_house: true }), // a house account
      member("s", 6, { status: "suspended" }),
      member("x", 101),
      member("n", null),
    ];
    expect(foundingIssues(members, records)).toEqual({
      issues: [
        { keyNo: 1, memberId: "a" },
        { keyNo: 3, memberId: "c" },
      ],
      taken: [],
      revoked: [],
      holding: 1,
    });
    expect(foundingIssues([], records)).toEqual({ issues: [], taken: [], revoked: [], holding: 0 });
    // Before anything is on record: everyone their own number.
    expect(foundingIssues([member("a", 1)], null).issues).toEqual([{ keyNo: 1, memberId: "a" }]);
  });

  it("never gives a key back to a member whose key an admin revoked, and says who", () => {
    const records = [key(7, "g", "revoked"), key(8, "r", "revoked")];
    const plan = foundingIssues([member("g", 7), member("a", 1), member("r", 12)], records);
    // Nº 007 is free again, but not for the member it was taken from; nor any other Nº for one revoked.
    expect(plan.issues).toEqual([{ keyNo: 1, memberId: "a" }]);
    expect(plan.revoked.map((m) => m.id)).toEqual(["g", "r"]);
    expect(plan.taken).toEqual([]);
    // A revoked key with no holder on record (their account was deleted) holds nobody back.
    expect(foundingIssues([member("g", 7)], [key(7, null, "revoked")]).issues).toEqual([{ keyNo: 7, memberId: "g" }]);
    // One who holds a key now is counted as holding, whatever was revoked before.
    expect(foundingIssues([member("g", 7)], [key(7, "g", "revoked"), key(9, "g")])).toEqual({ issues: [], taken: [], revoked: [], holding: 1 });
  });

  it("says who it leaves out because their own Nº is already another member's key", () => {
    const records = [key(5, "z"), key(9, "y")];
    const plan = foundingIssues([member("i", 9), member("e", 5), member("a", 1)], records);
    expect(plan.issues).toEqual([{ keyNo: 1, memberId: "a" }]);
    expect(plan.taken.map((m) => m.id)).toEqual(["e", "i"]);
    expect(plan.revoked).toEqual([]);
    // Two read with the same number: the first has it, the second is left out.
    const twice = foundingIssues([member("p", 3), member("q", 3)], []);
    expect(twice.issues).toEqual([{ keyNo: 3, memberId: "p" }]);
    expect(twice.taken.map((m) => m.id)).toEqual(["q"]);
  });

  it("gives a member who reported their key lost their Nº again, and a Nº made but not issued to its member", () => {
    const plan = foundingIssues([member("l", 4), member("m", 6)], [key(4, "l", "lost"), key(6, null, "made")]);
    expect(plan.issues).toEqual([
      { keyNo: 4, memberId: "l" },
      { keyNo: 6, memberId: "m" },
    ]);
    expect(plan.taken).toEqual([]);
    expect(plan.revoked).toEqual([]);
  });

  it("counts the keys issued as the keys read again show them: that Nº, live, to that member", () => {
    const todo = [
      { keyNo: 1, memberId: "a" },
      { keyNo: 3, memberId: "c" },
      { keyNo: 4, memberId: "d" },
    ];
    expect(foundingIssued([key(1, "a"), key(3, "someone else"), key(4, "d", "lost")], todo)).toBe(1);
    expect(foundingIssued([key(1, "a"), key(3, "c"), key(4, "d")], todo)).toBe(3);
    expect(foundingIssued(null, todo)).toBe(0);
  });

  const plan = (issues: number, taken: number, revoked: number, holding: number): FoundingPlan => ({
    issues: Array.from({ length: issues }, (_, i) => ({ keyNo: i + 1, memberId: `m${i}` })),
    taken: Array.from({ length: taken }, (_, i) => member(`t${i}`, 50 + i)),
    revoked: Array.from({ length: revoked }, (_, i) => member(`r${i}`, 70 + i)),
    holding,
  });
  const EACH =
    "Each approved member numbered 1 to 100 without a key gets their own number as their Nº. It shows on their profile and on their Wallet card.";

  it("asks first, saying how many and who can't have theirs", () => {
    expect(foundingAskWords(plan(12, 0, 0, 3))).toEqual({ title: "Issue 12 keys?", message: EACH });
    expect(foundingAskWords(plan(1, 0, 0, 0)).title).toBe("Issue 1 key?");
    expect(foundingAskWords(plan(12, 1, 2, 0)).message).toBe(
      `${EACH} 3 can’t: their number is already another member’s key, or their key was revoked. Issue theirs by hand below.`,
    );
    expect(foundingAskWords(plan(12, 2, 0, 0)).message).toBe(`${EACH} 2 can’t: their number is already another member’s key. Issue theirs by hand below.`);
    expect(foundingAskWords(plan(12, 0, 1, 0)).message).toBe(`${EACH} 1 can’t: their key was revoked. Issue theirs by hand below.`);
  });

  it("says why there is nothing to issue, true whoever was left out", () => {
    expect(nothingToIssueWords(plan(0, 0, 0, 0))).toBe("No approved member is numbered 1 to 100 yet.");
    expect(nothingToIssueWords(plan(0, 0, 0, 40))).toBe("Every approved member numbered 1 to 100 already holds a key.");
    expect(nothingToIssueWords(plan(0, 1, 1, 40))).toBe(
      "Every other approved member numbered 1 to 100 already holds a key. 2 can’t: their number is already another member’s key, or their key was revoked. Issue theirs by hand below.",
    );
    expect(nothingToIssueWords(plan(0, 0, 1, 0))).toBe("None can be issued at once. 1 can’t: their key was revoked. Issue theirs by hand below.");
  });

  it("says at the end how many were issued, how many weren't, and why the first wasn't", () => {
    expect(foundingDoneWords(40, 0, "")).toEqual({
      title: "Keys issued",
      message: "40 keys issued. Each shows on its member’s profile, ready for Apple Wallet.",
    });
    expect(foundingDoneWords(1, 0, "").message).toBe("1 key issued. Each shows on its member’s profile, ready for Apple Wallet.");
    expect(foundingDoneWords(38, 1, "Nº 007 is already issued.")).toEqual({
      title: "Keys issued",
      message: "38 issued. 1 couldn’t be, and still shows as not issued below. Nº 007 is already issued.",
    });
    expect(foundingDoneWords(37, 3, "Nº 007 is already issued.").message).toBe(
      "37 issued. 3 couldn’t be, and still show as not issued below. The first: Nº 007 is already issued.",
    );
    expect(foundingDoneWords(0, 40, "")).toEqual({
      title: "No key was issued",
      message: "0 issued. 40 couldn’t be, and still show as not issued below. Try those again in a moment.",
    });
  });

  it("never denies, rejects or calls anything invalid", () => {
    const lines = [
      ...[plan(3, 1, 1, 1), plan(3, 0, 0, 0)].flatMap((p) => Object.values(foundingAskWords(p))),
      ...[plan(0, 0, 0, 0), plan(0, 0, 0, 1), plan(0, 1, 1, 0), plan(0, 1, 1, 1)].map(nothingToIssueWords),
      ...Object.values(foundingDoneWords(2, 1, "")),
    ];
    for (const line of lines) expect(line).not.toMatch(/denied|rejected|invalid|in person|handed|physical/i);
  });
});
