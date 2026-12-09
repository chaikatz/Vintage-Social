import { describe, expect, it } from "vitest";
import {
  ANSWER_WITHIN_DAYS,
  FLAG_FROM_DAY,
  SETTLED,
  applicationsLine,
  circleProgress,
  foundingLine,
  launchDashboardLine,
  markedLine,
  newcomerLine,
  outCutLine,
  outLine,
  settledIn,
  waitingLine,
} from "@/utils/launchWords";

/**
 * The admins' Launch screen, and the Applications card's waiting time, in
 * words (src/utils/launchWords.ts): each line at its edges. Plain, quiet
 * and true: no exclamation mark, and nothing a member sees.
 */

const NOW = new Date("2026-12-09T12:00:00.000Z");
const ago = (days: number, hours = 0) => new Date(NOW.getTime() - days * 86_400_000 - hours * 3_600_000).toISOString();

describe("how long an application has waited", () => {
  it("holds the owner's numbers: answered within a week, marked from the fifth day", () => {
    expect(ANSWER_WITHIN_DAYS).toBe(7);
    expect(FLAG_FROM_DAY).toBe(5);
  });

  it("says each day as it is, from the day it came to over a week", () => {
    expect(waitingLine(ago(0), NOW)).toEqual({ text: "Came today", flag: null });
    expect(waitingLine(ago(0, 23), NOW)).toEqual({ text: "Came today", flag: null });
    expect(waitingLine(ago(1), NOW)).toEqual({ text: "Waiting 1 day", flag: null });
    expect(waitingLine(ago(4, 23), NOW)).toEqual({ text: "Waiting 4 days", flag: null });
    expect(waitingLine(ago(5), NOW)).toEqual({ text: "Waiting 5 days · answer within 2 days", flag: "due" });
    expect(waitingLine(ago(6), NOW)).toEqual({ text: "Waiting 6 days · answer within a day", flag: "due" });
    expect(waitingLine(ago(7), NOW)).toEqual({ text: "Waiting 7 days · over a week", flag: "late" });
    expect(waitingLine(ago(8), NOW)).toEqual({ text: "Waiting 8 days · over a week", flag: "late" });
  });

  it("never counts a time from the phone's future as days", () => {
    expect(waitingLine(new Date(NOW.getTime() + 3_600_000).toISOString(), NOW)).toEqual({ text: "Came today", flag: null });
  });
});

describe("the applications waiting, in a sentence", () => {
  it("says nothing is waiting, or how many and for how long, the singular as it is", () => {
    expect(applicationsLine({ pending: 0, due: 0, late: 0, oldest_days: null })).toBe("Nothing waiting.");
    expect(applicationsLine({ pending: 1, due: 0, late: 0, oldest_days: 0 })).toBe("1 waiting, since today.");
    expect(applicationsLine({ pending: 1, due: 0, late: 0, oldest_days: 1 })).toBe("1 waiting, for 1 day.");
    expect(applicationsLine({ pending: 1, due: 0, late: 0, oldest_days: 3 })).toBe("1 waiting, for 3 days.");
    expect(applicationsLine({ pending: 4, due: 0, late: 0, oldest_days: 0 })).toBe("4 waiting, the oldest since today.");
  });

  it("adds those over a week first, then those nearly a week", () => {
    expect(applicationsLine({ pending: 4, due: 0, late: 1, oldest_days: 8 })).toBe("4 waiting, the oldest for 8 days. 1 over a week.");
    expect(applicationsLine({ pending: 4, due: 2, late: 0, oldest_days: 6 })).toBe("4 waiting, the oldest for 6 days. 2 nearly a week.");
    expect(applicationsLine({ pending: 3, due: 1, late: 1, oldest_days: 8 })).toBe("3 waiting, the oldest for 8 days. 1 over a week. 1 nearly a week.");
  });
});

describe("founding", () => {
  it("says no number has been given yet", () => {
    expect(foundingLine(10000, null)).toBe("No member numbers given yet.");
  });

  it("says it is open, and the last number given, while the cut-off is above it", () => {
    expect(foundingLine(10000, 42)).toBe(
      "Founding is open: members let in now are told they are founding members. Last number given: No. 00042.",
    );
  });

  it("says where it closed once the cut-off is at or below the last number (22_close_founding.sql)", () => {
    expect(foundingLine(153, 153)).toBe("Founding closed at No. 00153.");
    expect(foundingLine(153, 160)).toBe("Founding closed at No. 00153.");
  });
});

describe("circles, the out of invitations and a marking", () => {
  it("says how far a circle is", () => {
    expect(circleProgress({ marked: 34, target: 120 })).toBe("34 of 120");
    expect(circleProgress({ marked: 0, target: 1 })).toBe("0 of 1");
  });

  it("says what a member out of invitations was given and took up, and nothing else about them: not their followers, follows or posts", () => {
    expect(outLine({ used: 5, invite_quota: 5 })).toBe("5 of 5 taken up");
    expect(outLine({ used: 1, invite_quota: 1 })).toBe("1 of 1 taken up");
  });

  it("says when the list holds fewer than have run out, and nothing when it holds them all", () => {
    expect(outCutLine(200, 214)).toBe("The latest 200 of 214.");
    expect(outCutLine(2, 2)).toBeNull();
    expect(outCutLine(0, 0)).toBeNull();
  });

  it("says how many were marked, and hands back the names that are not members'", () => {
    expect(markedLine({ marked: Array.from({ length: 12 }, (_, i) => `m${i}`), not_found: [] })).toBe("12 marked.");
    expect(markedLine({ marked: ["ana"], not_found: ["kim", "lee"] })).toBe("1 marked. Not members, so not marked: kim, lee.");
    expect(markedLine({ marked: [], not_found: ["kim"] })).toBe("Nobody marked. Not members, so not marked: kim.");
  });

  it("puts the first circle on the dashboard, or what the screen holds before there is one", () => {
    expect(launchDashboardLine({ circles: [] })).toBe("Circles, invitations, new members");
    expect(
      launchDashboardLine({
        circles: [
          { id: 1, name: "Circle one", target: 120, marked: 34, members: [] },
          { id: 2, name: "Circle two", target: 80, marked: 0, members: [] },
        ],
      }),
    ).toBe("Circle one: 34 of 120");
  });
});

describe("a new member's first week", () => {
  it("holds the owner's activation: 5 who follow back, 5 from friends, 3 posted", () => {
    expect(SETTLED).toEqual({ mutual: 5, friends: 5, posts: 3 });
  });

  it("counts the day from the first, to seven, then says the week is done", () => {
    const line = (days: number) => newcomerLine({ joined_at: ago(days), mutual: 0, friends_posts: 0, posts: 0 }, NOW).split(" · ")[0];
    expect(line(0)).toBe("Day 1 of 7");
    expect(line(2)).toBe("Day 3 of 7");
    expect(line(6)).toBe("Day 7 of 7");
    expect(line(7)).toBe("First week done");
    expect(line(29)).toBe("First week done");
  });

  it("shows each number against its mark, never past it, and settled in only when all three are met", () => {
    expect(newcomerLine({ joined_at: ago(2), mutual: 2, friends_posts: 7, posts: 1 }, NOW)).toBe(
      "Day 3 of 7 · 2 of 5 follow back · 5 of 5 from friends · 1 of 3 posted",
    );
    expect(newcomerLine({ joined_at: ago(2), mutual: 9, friends_posts: 40, posts: 3 }, NOW)).toBe(
      "Day 3 of 7 · 5 of 5 follow back · 5 of 5 from friends · 3 of 3 posted · settled in",
    );
    expect(newcomerLine({ joined_at: ago(10), mutual: 5, friends_posts: 5, posts: 2 }, NOW)).toBe(
      "First week done · 5 of 5 follow back · 5 of 5 from friends · 2 of 3 posted",
    );
    expect(settledIn({ mutual: 5, friends_posts: 5, posts: 3 })).toBe(true);
    expect(settledIn({ mutual: 4, friends_posts: 5, posts: 3 })).toBe(false);
    expect(settledIn({ mutual: 5, friends_posts: 4, posts: 3 })).toBe(false);
    expect(settledIn({ mutual: 5, friends_posts: 5, posts: 2 })).toBe(false);
  });
});

describe("the words", () => {
  it("have no exclamation mark and never say exclusive", () => {
    const lines = [
      waitingLine(ago(5), NOW).text,
      waitingLine(ago(9), NOW).text,
      applicationsLine({ pending: 3, due: 1, late: 1, oldest_days: 8 }),
      foundingLine(10000, 42),
      foundingLine(42, 42),
      outLine({ used: 5, invite_quota: 5 }),
      outCutLine(200, 214)!,
      newcomerLine({ joined_at: ago(2), mutual: 9, friends_posts: 40, posts: 3 }, NOW),
      markedLine({ marked: ["ana"], not_found: ["kim"] }),
    ];
    for (const line of lines) {
      expect(line).not.toContain("!");
      expect(line).not.toMatch(/exclusive/i);
    }
  });
});
