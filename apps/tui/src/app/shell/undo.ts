/** What Ctrl+Z takes back, the last thing first. */
import type { Result } from "../../client/types.ts";

const KEPT = 20;

export interface Undo {
  readonly push: (run: () => Promise<Result>) => void;
  readonly possible: () => boolean;
  /** null when there is nothing to take back. */
  readonly run: () => Promise<Result> | null;
}

export function createUndo(): Undo {
  let steps: Array<() => Promise<Result>> = [];
  return {
    push: (run) => {
      steps = [...steps.slice(1 - KEPT), run];
    },
    possible: () => steps.length > 0,
    run: () => {
      const step = steps.pop();
      return step ? step() : null;
    },
  };
}
