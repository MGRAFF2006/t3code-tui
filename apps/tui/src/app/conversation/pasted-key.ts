/** Notices a key that was pasted into the box, by T3's own rules. A warning is no wall: Enter still sends it. */
import type { Box } from "./box.ts";

/** The shortest key T3 knows is longer, so ordinary pastes cost nothing. */
const SHORTEST = 20;

export interface PastedKey {
  /** As it stands in the box. */
  readonly text: string;
  readonly value: string;
  /** `OPENAI_API_KEY`, from the paste itself or from the shape of the key. */
  readonly name: string;
}
export interface KeyWatch {
  readonly look: (pasted: string) => void;
  /** null once it is no longer in the box. */
  readonly found: () => PastedKey | null;
}

export function createKeyWatch(box: Box, changed: () => void): KeyWatch {
  let key: PastedKey | null = null;
  return {
    look: (pasted) => {
      if (pasted.trim().length < SHORTEST) return;
      // T3's rules load a good part of T3, so only when there is something to look at.
      void import("@t3tools/client-runtime/secret-request").then(({ detectPastedSecrets }) => {
        const [first] = detectPastedSecrets(pasted)?.secrets ?? [];
        if (!first) return;
        key = { text: first.text.trim(), value: first.value, name: first.name };
        changed();
      });
    },
    found: () => {
      if (key !== null && !box.text().includes(key.text)) key = null;
      return key;
    },
  };
}
