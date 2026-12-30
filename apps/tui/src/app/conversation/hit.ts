/** Opens a thread at the message a search found, with the words in it marked. */
import type { ThreadHandle } from "../../client/types.ts";
import type { ConversationOptions } from "./types.ts";

/** Several words need not stand together in the message, so the longest one that does is looked for. */
const wordsIn = (message: string, query: string): string => {
  const text = message.toLowerCase();
  if (text.includes(query.trim().toLowerCase())) return query.trim();
  return (
    query
      .split(/\s+/u)
      .filter((word) => word !== "" && text.includes(word.toLowerCase()))
      .toSorted((a, b) => b.length - a.length)[0] ?? query.trim()
  );
};

/** `show` gets the message once it is loaded. Returns how to stop waiting for it. */
export function openHit(
  handle: ThreadHandle,
  { text, messageId }: NonNullable<ConversationOptions["find"]>,
  host: {
    readonly show: (key: string | null, words: string) => void;
    readonly fail: (reason: string) => void;
  },
): () => void {
  if (messageId === null) {
    host.show(null, text);
    return () => {};
  }
  let stop = () => {};
  let stopped = false;
  const here = () =>
    handle.get().entries.find((entry) => entry.kind === "message" && entry.id === messageId);
  const look = () => {
    const { loading, entries } = handle.get();
    // Nothing older can be asked for before the newest part is there.
    if (loading && entries.length === 0) return;
    stop();
    void handle.reveal(messageId).then((found) => {
      if (stopped) return;
      const entry = here();
      if (entry?.kind === "message") host.show(entry.key, wordsIn(entry.text, text));
      else {
        host.show(null, text);
        host.fail(found.ok ? "This message is not shown in the conversation." : found.message);
      }
    });
  };
  stop = handle.subscribe(look);
  look();
  return () => {
    stopped = true;
    stop();
  };
}
