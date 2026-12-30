import type { App } from "../types.ts";

/** Ctrl+R reads a page again. A machine that wants a sign-in comes before that. */
export const readAgain = (app: App, problem: boolean, run: () => void) =>
  problem || !app.overview().hosts.some((host) => host.signIn)
    ? { words: "read again", run }
    : null;

const STALE_MS = 60_000;
const AGAIN_MS = 2 * 60_000;

export interface Fresh {
  readonly shown: () => void;
  readonly hidden: () => void;
  /** It was read for another reason just now. */
  readonly wasRead: () => void;
}

/**
 * Forges do not say when something changes. What somebody looks at is read again now and then, and when they come back.
 * `isReading`: it is on its way already. What is there at once is from the last time.
 */
export function keepFresh(app: App, refresh: () => void, isReading: boolean): Fresh {
  let read = isReading ? app.clock.now() : 0;
  let stop: (() => void) | null = null;
  const again = () => {
    read = app.clock.now();
    refresh();
  };
  const wait = () => {
    stop = app.clock.later(AGAIN_MS, () => {
      again();
      wait();
    });
  };
  const hidden = () => {
    stop?.();
    stop = null;
  };
  return {
    shown: () => {
      hidden();
      if (app.clock.now() - read > STALE_MS) again();
      wait();
    },
    hidden,
    wasRead: () => {
      read = app.clock.now();
    },
  };
}
