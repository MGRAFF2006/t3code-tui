/** What Ctrl+Z takes back, the last thing first. */
import type { Result } from "../../client/types.ts";

const KEPT = 20;

interface Step {
  readonly run: () => Promise<Result>;
  /** The key of the thread it is about. */
  readonly about: string | undefined;
}

export interface Undo {
  readonly push: (run: () => Promise<Result>, about?: string) => void;
  readonly possible: () => boolean;
  /** Takes the last step off. null when there is nothing to take back. */
  readonly take: () => Step | null;
}

export function createUndo(): Undo {
  let steps: Array<Step> = [];
  return {
    push: (run, about) => {
      steps = [...steps.slice(1 - KEPT), { run, about }];
    },
    possible: () => steps.length > 0,
    take: () => steps.pop() ?? null,
  };
}
