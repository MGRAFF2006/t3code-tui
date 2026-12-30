/** Finds keys in the text that would be sent, by T3's own rules. A warning is no wall: Enter still sends it. */
import type { Box } from "./box.ts";

type Rules = typeof import("@t3tools/client-runtime/secret-request");

/** Anything as long as the shortest key T3 knows, with the name in front of it if there is one. */
const LIKE =
  /(?<![\w.-])(?:(?:export[ \t]+)?[A-Za-z_]\w{0,63}[ \t]*=[ \t]*(["']?)[\w.-]{20,}\1|[\w.-]{20,})/gu;

export interface PastedKey {
  /** As it stands in the message, with `NAME=` if it has one. */
  readonly text: string;
  readonly value: string;
  /** `OPENAI_API_KEY`, from the message itself or from the shape of the key. */
  readonly name: string;
}
export interface KeyWatch {
  /** The first in the message, read from the text itself, so it is found however it came there. */
  readonly found: () => PastedKey | null;
  readonly isKey: (text: string) => Promise<boolean>;
}

const firstIn = (text: string, rules: Rules): PastedKey | null => {
  for (const [like] of text.matchAll(LIKE)) {
    // The dot after a key ends the sentence.
    const word = like.replace(/(?<!\.)\.+$/u, "");
    const secret = rules.detectPastedSecret(word);
    if (secret) return { text: word, ...secret };
  }
  return null;
};

export function createKeyWatch(box: Box, changed: () => void): KeyWatch {
  let rules: Rules | null = null;
  let loading: Promise<Rules> | null = null;
  let last: { readonly text: string; readonly key: PastedKey | null } = { text: "", key: null };
  // The rules load a good part of T3, so only when there is something to look at.
  const load = () =>
    (loading ??= import("@t3tools/client-runtime/secret-request").then((loaded) => {
      rules = loaded;
      changed();
      return loaded;
    }));
  return {
    found: () => {
      if (box.mode()?.kind === "find") return null;
      const text = box.text();
      if (text === last.text) return last.key;
      if (rules === null) {
        if (text.search(LIKE) >= 0) void load();
        return null;
      }
      last = { text, key: firstIn(text, rules) };
      return last.key;
    },
    isKey: async (text) => text.search(LIKE) >= 0 && firstIn(text, await load()) !== null,
  };
}
