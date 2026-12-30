/**
 * How often an open thread is turned into rows. Nobody can read more than thirty a second, and in a window behind others
 * or a detached tmux nobody reads any.
 */
const FRAME_MS = 33;
/** Still often enough for a window that somebody has beside the one they write in. */
const UNWATCHED_MS = 2_000;

export interface Pace {
  readonly every: () => number;
  readonly set: (isWatched: boolean) => void;
  /** Somebody looks again, and what waited is due. */
  readonly onWatched: (run: () => void) => () => void;
}

export function createPace(): Pace {
  let isWatched = true;
  const waiting = new Set<() => void>();
  return {
    every: () => (isWatched ? FRAME_MS : UNWATCHED_MS),
    set: (next) => {
      if (next === isWatched) return;
      isWatched = next;
      if (isWatched) for (const run of waiting) run();
    },
    onWatched: (run) => {
      waiting.add(run);
      return () => void waiting.delete(run);
    },
  };
}
