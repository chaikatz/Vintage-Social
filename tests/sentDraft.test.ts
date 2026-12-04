import { describe, expect, it } from "vitest";
import { code } from "./helpers/screenSource";
import { unsentDraft } from "@/utils/sentDraft";

/**
 * Words typed while a comment or message is still sending stay in the
 * field when it lands (src/utils/sentDraft.ts). Only the words that were
 * sent leave it.
 */

describe("what is left in the field when a send lands", () => {
  it("is nothing when nothing was typed meanwhile", () => {
    expect(unsentDraft("Lovely light", "Lovely light")).toBe("");
  });

  it("is what was typed after the words sent, without the space between", () => {
    expect(unsentDraft("Lovely light and the grain too", "Lovely light")).toBe("and the grain too");
    expect(unsentDraft("Lovely light\nSee you Sunday", "Lovely light")).toBe("See you Sunday");
    expect(unsentDraft("Lovely light ", "Lovely light ")).toBe("");
  });

  it("is the whole field when the words sent were themselves changed meanwhile", () => {
    expect(unsentDraft("Lovely lights", "Lovely light.")).toBe("Lovely lights");
    expect(unsentDraft("", "Lovely light")).toBe("");
  });
});

describe("the comment and message fields", () => {
  it("clear only what was sent, in Comments", () => {
    const comments = code("app/comments.tsx");
    const composer = comments.slice(comments.indexOf("function Composer("));
    expect(composer).toMatch(/mutationFn: \(body: string\) => addComment\(userId, postId, body\),/);
    expect(composer).toMatch(
      /onSuccess: \(_done, sent\) => \{\s*const rest = unsentDraft\(latest\.current, sent\);\s*field\.setCaret\(rest\.length\);\s*setDraft\(rest\);\s*onPosted\(\);\s*\},/,
    );
    expect(composer).not.toMatch(/setDraft\(""\)/);
    // What it reads is the field as last drawn, kept above the send.
    expect(composer.indexOf("latest.current = draft;")).toBeLessThan(composer.indexOf("const send = useMutation("));
  });

  it("clear only what was sent, in a conversation", () => {
    const thread = code("app/messages/[id].tsx");
    const send = thread.slice(thread.indexOf("const send = useMutation("), thread.indexOf("return ("));
    expect(send).toMatch(/mutationFn: \(body: string\) => sendMessage\(id \?\? "", userId, body\),/);
    expect(send).toMatch(/onSuccess: \(_done, sent\) => \{\s*setDraft\(\(now\) => unsentDraft\(now, sent\)\);/);
    expect(thread).not.toMatch(/setDraft\(""\)/);
    expect(thread).toMatch(/onPress=\{\(\) => send\.mutate\(draft\)\}/);
  });
});
