/**
 * What is left in a comment or message field once the words sent from it
 * have landed.
 *
 * The field stays open while they are on their way, and with no signal the
 * send waits for one, so a member can go on typing. Emptying the whole
 * field when the send landed threw that away. Only the words that were
 * sent leave it: whatever was typed after them stays. A field whose sent
 * words were themselves changed meanwhile is left as it is, since what
 * was sent can no longer be told apart from the rest, and the member's
 * words are never thrown away.
 */
export function unsentDraft(draft: string, sent: string): string {
  if (!draft.startsWith(sent)) return draft;
  return draft.slice(sent.length).trimStart();
}
