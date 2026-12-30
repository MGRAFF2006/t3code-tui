/**
 * What a key or a click began, for as long as it goes on (origin.ts). What it opens after waiting for something may only
 * stand in front of somebody who is still where they were, so no page has to ask for that.
 */
import { origin, runAs, type Work } from "../../origin.ts";

export interface Works {
  /** Runs what a key or a click does. */
  readonly begin: (run: () => void) => void;
  /** Whether what runs now may open something. */
  readonly may: () => boolean;
  /** Something of the work's own that changes where the person is. The next one counts from there, unless they had gone on. */
  readonly step: (change: () => void) => void;
  /** For what has looked itself, or has to be asked whatever the person does. */
  readonly anyway: (run: () => void) => void;
}

export function createWorks(
  here: () => () => boolean,
  /** Something opens and nobody said whether it may: it was called back, or lost the key that began it. */
  unsaid: (how: "called back" | "lost") => void,
): Works {
  const isWork = (from: ReturnType<typeof origin>): from is Work => typeof from === "object";
  const settle = (from: ReturnType<typeof origin>) => {
    if (isWork(from)) from.isHere = here();
  };
  const isHere = () => {
    const from = origin();
    return isWork(from) ? from.isHere() : true;
  };
  return {
    begin: (run) => {
      const work: Work = { isHere: () => true };
      try {
        runAs(work, run);
      } finally {
        settle(work);
      }
    },
    may: () => {
      const from = origin();
      if (from === "callback") unsaid("called back");
      else if (from === undefined) unsaid("lost");
      return isHere();
    },
    step: (change) => {
      const wasHere = isHere();
      change();
      if (wasHere) settle(origin());
    },
    anyway: (run) => runAs("anyway", run),
  };
}
