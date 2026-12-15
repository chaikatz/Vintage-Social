import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { code, root } from "./helpers/screenSource";

/**
 * The door in 1.3: the application asks who you know inside, a waitlisted
 * applicant is told "Not yet" (never a no), and Invitations says each one
 * is for someone you know, with no allowance written into the app. Read
 * from the source where only a phone could show it.
 */

describe("the application", () => {
  const apply = code("app/(gate)/apply.tsx");

  it("asks who you know inside, with a hint, where it asked who sent you", () => {
    expect(apply).toMatch(
      /<GateField\s+label="Who do you know inside\?"\s+value=\{inviter\}\s+onChangeText=\{setInviter\}\s+autoCapitalize="none"\s+autoCorrect=\{false\}\s+placeholder="Optional"\s+hint="Their usernames, if you know them\."\s+\/>/,
    );
    expect(apply).not.toMatch(/Who sent you/);
    // The state and what is sent keep their names (applications.inviter).
    expect(apply).toContain('const [inviter, setInviter] = useState("");');
    expect(apply).toMatch(/await submitApplication\(\{[^}]*\binviter,/);
  });

  it("still links the two documents exactly twice, and still asks 18 or over right before Submit", () => {
    expect(apply.match(/router\.push\("\/legal\/(terms|privacy)"\)/g)).toHaveLength(2);
    expect(apply).toMatch(
      /<GateCheck checked=\{adult\} onChange=\{setAdult\} label="I am 18 or over\." error=\{errors\.adult\} \/>\s*<GateButton title="Submit application"/,
    );
    // Still true, and still said.
    expect(apply).toMatch(/Applications are read by people, not machines\. Nothing here is scored, ranked, or decided\s+automatically\./);
  });
});

describe("the waiting room", () => {
  const pending = code("app/(gate)/pending.tsx");
  const copy = (status: string) => {
    const m = pending.match(new RegExp(`\\n  ${status}: \\{\\s*title: "([^"]*)",\\s*body: "([^"]*)",\\s*\\}`));
    expect(m, status).toBeTruthy();
    return { title: m![1], body: m![2] };
  };

  it("tells a waitlisted applicant Not yet, in the owner's sentence", () => {
    const { title, body } = copy("waitlisted");
    expect(title).toBe("Not yet");
    expect(body).toBe("VINTAGE opens one circle at a time, and yours isn’t open yet.");
    expect(`${title}. ${body}`).toBe("Not yet. VINTAGE opens one circle at a time, and yours isn’t open yet.");
    expect(`${title} ${body}`).not.toMatch(/!|exclusive/i);
  });

  it("leaves the other answers as they were: Not yet is never said to a rejected or suspended account", () => {
    expect(copy("applied")).toEqual({
      title: "APPLICATION RECEIVED",
      body: "Membership is currently limited.\\nWe’ll be in touch if a place becomes available.",
    });
    expect(copy("rejected")).toEqual({
      title: "Not this time",
      body: "Your application wasn’t accepted. Thank you for your interest in VINTAGE.",
    });
    expect(copy("suspended")).toEqual({
      title: "Account suspended",
      body: "Your membership is currently suspended. If you believe this is a mistake, write to us.",
    });
    expect(copy("none").title).toBe("NO APPLICATION YET");
    expect(pending.match(/Not yet/g)).toHaveLength(1);
    expect(pending.match(/circle at a time/g)).toHaveLength(1);
  });

  it("still offers a waitlisted applicant an invitation, Check status and Tell me when I’m in", () => {
    expect(pending).toContain("Already know a member?");
    expect(pending).toContain('title="Check status"');
    expect(pending).toContain('title="Tell me when I’m in"');
    const room = readFileSync(path.join(root, "src/components/gate/waitingRoom.ts"), "utf8");
    expect(room).toMatch(/waitlisted/);
  });
});

describe("Invitations", () => {
  const invites = code("app/invites.tsx");

  it("says each one is for someone you know, never as many people as you like", () => {
    expect(invites).toContain(
      '"Each invitation lets one person in. Make one for someone you know, and send it to them. One nobody uses lapses after 30 days."',
    );
    expect(invites).not.toMatch(/as many people as you like|whoever they like/);
    expect(readFileSync(path.join(root, "app/invites.tsx"), "utf8")).not.toMatch(/whoever they like/);
  });

  it("writes no allowance into the app: how many is the server's setting", () => {
    const files = (dir: string): string[] =>
      (readdirSync(path.join(root, dir), { recursive: true }) as string[])
        .filter((f) => /\.tsx?$/.test(f))
        .map((f) => `${dir}/${f.split(path.sep).join("/")}`);
    const app = [...files("app"), ...files("src")].filter((f) => !f.startsWith("src/demo/"));
    expect(app.length).toBeGreaterThan(100);
    for (const file of app) expect(code(file), file).not.toMatch(/\b\d+ invitations?\b/);
  });
});

describe("app.json for 1.3", () => {
  // 1.3.1 was the TestFlight build after 1.3.0: 1.3 with Movie and Year in
  // Film, and the bounded wait on the share sheet (Share outside,
  // Invitations and the tag sheet: src/utils/shareSheet.ts,
  // src/utils/inviteSheet.ts). 1.4.0 follows it: Movie as a documentary,
  // Search's arrow only while a search is under way, and the modals over
  // full screen.
  it("is version 1.4.0", () => {
    const expo = JSON.parse(readFileSync(path.join(root, "app.json"), "utf8")).expo;
    expect(expo.version).toBe("1.4.0");
  });
});
