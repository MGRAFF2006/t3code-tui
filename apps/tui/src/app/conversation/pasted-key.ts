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
  /** The first that is still in the box. */
  readonly found: () => PastedKey | null;
}

export function createKeyWatch(box: Box, changed: () => void): KeyWatch {
  let keys: ReadonlyArray<PastedKey> = [];
  return {
    look: (pasted) => {
      if (pasted.trim().length < SHORTEST) return;
      // T3's rules load a good part of T3, so only when there is something to look at.
      void import("@t3tools/client-runtime/secret-request").then(({ detectPastedSecrets }) => {
        const found = detectPastedSecrets(pasted)?.secrets ?? [];
        if (found.length === 0) return;
        keys = [
          ...keys,
          ...found.map(({ text, value, name }) => ({ text: text.trim(), value, name })),
        ];
        changed();
      });
    },
    found: () => {
      if (keys.length === 0) return null;
      const text = box.text();
      keys = keys.filter((key) => text.includes(key.value));
      return keys[0] ?? null;
    },
  };
}
