/**
 * A line that a letter opened, and in which Enter sends or posts something. The letter can have been the first one of a
 * sentence that was meant for elsewhere: "i think so" and Enter would post "think so" for everybody to read.
 */
import type { App, Clock } from "../types.ts";

/** Whoever means the line pauses once while they write. */
const PAUSE_MS = 1_000;

export interface Opened {
  /** Runs what a letter does, and sees whether it led into such a line. */
  readonly by: (run: () => boolean) => boolean;
  /** Before a key is used. True: it was an Enter that does nothing yet. */
  readonly holds: (name: string) => boolean;
}

export function createOpened(host: {
  readonly app: App;
  readonly clock: Clock;
  /** The page whose line has the cursor, and what Enter does with the text: `posts this`. */
  readonly line: () => { readonly owner: object; readonly sends: string } | null;
}): Opened {
  const { app, clock, line } = host;
  let opened: { readonly owner: object; readonly at: number; readonly hasPaused: boolean } | null =
    null;
  return {
    by: (run) => {
      const before = line();
      const isDone = run();
      const now = line();
      if (now !== null && now.owner !== before?.owner)
        opened = { owner: now.owner, at: clock.now(), hasPaused: false };
      return isDone;
    },
    holds: (name) => {
      if (opened === null) return false;
      const now = line();
      if (now?.owner !== opened.owner) {
        opened = null;
        return false;
      }
      const at = clock.now();
      const hasPaused = opened.hasPaused || at - opened.at >= PAUSE_MS;
      opened = name === "enter" ? null : { owner: opened.owner, at, hasPaused };
      if (name !== "enter" || hasPaused) return false;
      app.say(`Enter again ${now!.sends}.`);
      return true;
    },
  };
}
