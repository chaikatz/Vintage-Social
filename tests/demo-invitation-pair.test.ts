import { beforeEach, describe, expect, it } from "vitest";
import {
  demoCurrentProfile,
  demoFetchActivity,
  demoFetchFeedPage,
  demoFollowState,
  demoJoinWithInvite,
  demoPendingRequests,
  demoRedeemInviteLink,
  demoReset,
  demoSubmitApplication,
} from "@/demo/store";
import { DEMO_IDS } from "@/demo/fixtures";

/**
 * The demo takes up an invitation as the database does from 1.2
 * (0044_invitations_make_a_pair.sql): the inviter and the new member follow
 * each other, a private inviter gets a request rather than a follower, and
 * each note names the other. The browser-review build is what App Review
 * may open, so it says what the app says.
 */

/** Every member's link defaults to their username with dots as hyphens. */
const MARGOT_LINK = "margot-dubois"; // public
const ELENA_LINK = "elena-marchetti"; // private

const INVITER_NOTE = /^\S+ joined VINTAGE on your invitation\b/;

function welcomeOf(userId: string) {
  return demoFetchActivity(userId).find((a) => a.type === "moderation" && a.message?.startsWith("Welcome to VINTAGE"));
}

function inviterNoteOf(userId: string, actorId: string) {
  return demoFetchActivity(userId).find(
    (a) => a.type === "moderation" && a.actor_id === actorId && /joined VINTAGE on your invitation/.test(a.message ?? ""),
  );
}

describe("an invitation taken up in the demo", () => {
  beforeEach(() => demoReset());

  it("from a public inviter: they follow each other, and each note names the other", () => {
    demoJoinWithInvite({ fullName: "New Member", desiredUsername: "new.member", code: MARGOT_LINK });
    const me = demoCurrentProfile()!;
    expect(me.invited_by).toBe(DEMO_IDS.margot);
    expect(demoFollowState(me.id, DEMO_IDS.margot)).toBe("accepted");
    expect(demoFollowState(DEMO_IDS.margot, me.id)).toBe("accepted");

    expect(welcomeOf(me.id)?.message).toMatch(/^Welcome to VINTAGE\. You are member no\. \d{5}\. You and margot\.dubois follow each other\.$/);
    const note = inviterNoteOf(DEMO_IDS.margot, me.id);
    expect(note?.message).toBe("new.member joined VINTAGE on your invitation. You follow each other now.");
    expect(note?.message).toMatch(INVITER_NOTE);

    // The two follow notices give way to the named notes.
    expect(demoFetchActivity(DEMO_IDS.margot).some((a) => a.type === "follow" && a.actor_id === me.id)).toBe(false);
    expect(demoFetchActivity(me.id).some((a) => a.type === "follow" && a.actor_id === DEMO_IDS.margot)).toBe(false);
    // And nobody is left as "Someone".
    expect(demoFetchActivity(DEMO_IDS.margot).some((a) => a.message === "Someone joined VINTAGE on your invitation.")).toBe(false);
  });

  it("from private Elena: a request only, which she is told of by name, and her follow of the new member", () => {
    demoJoinWithInvite({ fullName: "Quiet Newcomer", desiredUsername: "quiet.newcomer", code: ELENA_LINK });
    const me = demoCurrentProfile()!;
    expect(demoFollowState(me.id, DEMO_IDS.elena)).toBe("pending");
    expect(demoFollowState(DEMO_IDS.elena, me.id)).toBe("accepted");
    expect(demoPendingRequests(DEMO_IDS.elena).map((p) => p.id)).toContain(me.id);

    const note = inviterNoteOf(DEMO_IDS.elena, me.id);
    expect(note?.message).toBe("quiet.newcomer joined VINTAGE on your invitation and asked to follow you.");
    expect(note?.message).toMatch(INVITER_NOTE);
    // The request stays in her Activity (and Requests) as any request does.
    expect(demoFetchActivity(DEMO_IDS.elena).some((a) => a.type === "follow_request" && a.actor_id === me.id)).toBe(true);
    // Not following each other yet: the welcome names nobody.
    expect(welcomeOf(me.id)?.message).toMatch(/^Welcome to VINTAGE\. You are member no\. \d{5}\.$/);
    // Her follow of the new member is told as any follow is.
    expect(demoFetchActivity(me.id).some((a) => a.type === "follow" && a.actor_id === DEMO_IDS.elena)).toBe(true);
  });

  it("keeps the regulars a demo join follows, so Home is not empty", () => {
    demoJoinWithInvite({ fullName: "Quiet Newcomer", desiredUsername: "quiet.newcomer", code: ELENA_LINK });
    const me = demoCurrentProfile()!;
    for (const regular of [DEMO_IDS.june, DEMO_IDS.sam, DEMO_IDS.tomas, DEMO_IDS.arthur]) {
      expect(demoFollowState(me.id, regular), regular).toBe("accepted");
    }
    expect(demoFetchFeedPage(me.id, null, 10).length).toBeGreaterThan(0);
  });

  it("from the waiting room: the same pair, the same notes", () => {
    demoSubmitApplication({
      fullName: "Waiting One",
      desiredUsername: "waiting.one",
      avatarUri: null,
      socialHandle: "",
      city: "",
      inviter: "",
      reason: "Testing the waiting room's invitation.",
    });
    const me = demoCurrentProfile()!;
    expect(me.status).toBe("applied");
    expect(demoRedeemInviteLink(MARGOT_LINK)).toBe("joined");
    expect(demoCurrentProfile()?.status).toBe("approved");
    expect(demoFollowState(me.id, DEMO_IDS.margot)).toBe("accepted");
    expect(demoFollowState(DEMO_IDS.margot, me.id)).toBe("accepted");
    expect(welcomeOf(me.id)?.message).toMatch(/ You and margot\.dubois follow each other\.$/);
    expect(inviterNoteOf(DEMO_IDS.margot, me.id)?.message).toBe("waiting.one joined VINTAGE on your invitation. You follow each other now.");
  });

  it("from the waiting room on a private inviter's link: a request, named as one", () => {
    demoSubmitApplication({
      fullName: "Waiting Two",
      desiredUsername: "waiting.two",
      avatarUri: null,
      socialHandle: "",
      city: "",
      inviter: "",
      reason: "Testing the waiting room's invitation.",
    });
    const me = demoCurrentProfile()!;
    expect(demoRedeemInviteLink(ELENA_LINK)).toBe("joined");
    expect(demoFollowState(me.id, DEMO_IDS.elena)).toBe("pending");
    expect(inviterNoteOf(DEMO_IDS.elena, me.id)?.message).toBe("waiting.two joined VINTAGE on your invitation and asked to follow you.");
  });
});
