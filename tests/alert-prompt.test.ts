import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * showPrompt (src/utils/alert.ts) on each platform. Its callers pass the
 * text the field should open with: a member's current allowance, the
 * suggested username on a removal request, the invitation that was
 * brought. On iOS, the only platform the app ships on, that text goes in
 * the field, as the browser's prompt has it.
 */

const rn = vi.hoisted(() => ({ Platform: { OS: "ios" }, Alert: { alert: vi.fn(), prompt: vi.fn() } }));
vi.mock("react-native", () => rn);

type PromptCall = [string, string | undefined, (value?: string) => void, string | undefined, string | undefined];

afterEach(() => {
  rn.Platform.OS = "ios";
  rn.Alert.prompt.mockReset();
  rn.Alert.alert.mockReset();
  vi.unstubAllGlobals();
});

describe("showPrompt on iOS", () => {
  it("opens a plain text field holding the default", async () => {
    const { showPrompt } = await import("@/utils/alert");
    showPrompt("Invitations", "How many can this member send?", () => {}, "5");
    const calls = rn.Alert.prompt.mock.calls as PromptCall[];
    expect(calls).toHaveLength(1);
    const [title, message, , type, value] = calls[0];
    expect([title, message, type, value]).toEqual(["Invitations", "How many can this member send?", "plain-text", "5"]);
  });

  it("opens an empty field when there is no default", async () => {
    const { showPrompt } = await import("@/utils/alert");
    showPrompt("Whose photograph?", undefined, () => {});
    const [, , , type, value] = (rn.Alert.prompt.mock.calls as PromptCall[])[0];
    expect(type).toBe("plain-text");
    expect(value).toBeUndefined();
  });

  it("hands back what was typed, trimmed, and nothing for an empty field", async () => {
    const { showPrompt } = await import("@/utils/alert");
    const got: string[] = [];
    showPrompt("Invitations", undefined, (v) => void got.push(v), "5");
    const submit = (rn.Alert.prompt.mock.calls as PromptCall[])[0][2];
    submit("  7 ");
    submit("   ");
    submit(undefined);
    expect(got).toEqual(["7"]);
  });
});

describe("showPrompt elsewhere", () => {
  it("fills the browser's prompt with the default", async () => {
    rn.Platform.OS = "web";
    const asked: [string, string | undefined][] = [];
    vi.stubGlobal("window", {
      prompt: (text: string, value?: string) => {
        asked.push([text, value]);
        return " 9 ";
      },
    });
    const { showPrompt } = await import("@/utils/alert");
    const got: string[] = [];
    showPrompt("Invitations", "How many?", (v) => void got.push(v), "5");
    expect(asked).toEqual([["Invitations\n\nHow many?", "5"]]);
    expect(got).toEqual(["9"]);
    expect(rn.Alert.prompt).not.toHaveBeenCalled();
  });

  it("on Android, where there is no prompt, offers to send the default as it is", async () => {
    rn.Platform.OS = "android";
    const { showPrompt } = await import("@/utils/alert");
    const got: string[] = [];
    showPrompt("Invitations", "How many?", (v) => void got.push(v), "5");
    expect(rn.Alert.prompt).not.toHaveBeenCalled();
    const [title, message, buttons] = rn.Alert.alert.mock.calls[0] as [string, string, { text: string; onPress?: () => void }[]];
    expect([title, message]).toEqual(["Invitations", "How many?\n\n“5”"]);
    buttons.find((b) => b.text === "Send")?.onPress?.();
    expect(got).toEqual(["5"]);
  });
});
