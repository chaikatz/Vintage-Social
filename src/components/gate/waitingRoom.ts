import type { ApplicationStatus, MembershipStatus } from "@/types/db";
import { describeSlugProblem, slugFromInput } from "@/utils/inviteLink";
import type { NoticeStatus } from "@/utils/push";

/**
 * What the waiting room says, from the member's profile and their own
 * latest application.
 *
 * The profile alone does not say it all. The database writes the profile
 * only when an application is approved (decide_application since 0011), so
 * a rejected applicant's profile still reads "applied", and they were told
 * their application had been received and that someone would be in touch.
 * And an account with no application at all (an invitation refused after
 * the account was made, or an application that never reached the admins)
 * was told the same, about an application it never sent.
 *
 * Until the application has been read (or when it could not be), the
 * profile is taken at its word, as it always was.
 */
export type WaitingRoomState = MembershipStatus | "none";

export function waitingRoomState(
  profileStatus: MembershipStatus | null | undefined,
  application: { status: ApplicationStatus } | null | undefined,
): WaitingRoomState {
  const status = profileStatus ?? "applied";
  if (status !== "applied" || application === undefined) return status;
  if (application === null) return "none";
  if (application.status === "rejected" || application.status === "waitlisted") return application.status;
  return status;
}

/**
 * Whether the waiting room takes an invitation: from anyone not suspended.
 * The database lets a rejected applicant in by invitation too.
 */
export function takesInvitation(state: WaitingRoomState): boolean {
  return state === "applied" || state === "waitlisted" || state === "rejected" || state === "none";
}

/**
 * The invitation brought here through the door (door.ts, a link tapped by
 * someone waiting), to offer as the room opens: a code the database could
 * take, to an account that takes one. Null when there is none to offer.
 */
export function invitationToOffer(
  brought: string | null | undefined,
  profileStatus: MembershipStatus | null | undefined,
): string | null {
  const slug = slugFromInput(brought ?? "");
  if (!slug || describeSlugProblem(slug)) return null;
  return takesInvitation(waitingRoomState(profileStatus, undefined)) ? slug : null;
}

/** Whether there is anything to look for with Check status: a decision still to come. */
export function awaitsDecision(state: WaitingRoomState): boolean {
  return state === "applied" || state === "waitlisted" || state === "none";
}

/**
 * "Tell me when I’m in", in the waiting room, while a decision is still to
 * come: what it shows. The button, only on a phone that can be pushed to
 * and has not been asked about notices yet (and may still be: iOS asks
 * once). Once asked: on a yes, the line that says a notice will come (no
 * longer once notices are turned off in Settings); on a no, nothing, for
 * good. The applicant files no token otherwise (the tabs file it, for
 * members), so without this the approval's welcome was never heard.
 */
export function waitingNotice(
  supported: boolean,
  read: { status: NoticeStatus; canAskAgain: boolean } | null,
  answer: NoticeStatus | null,
): "ask" | "told" | null {
  if (!supported) return null;
  if (answer === "granted") return read?.status === "denied" ? null : "told";
  if (answer === "denied" || answer === "unsupported") return null;
  return read?.status === "undetermined" && read.canAskAgain ? "ask" : null;
}
