/**
 * What is thrown while a key, a click, a timer or a promise does its work is a mistake of this client. It must not take the program
 * with it: the person reads a sentence, and the page they were on is still there.
 */
import type { Clock, Page } from "../types.ts";

/** Writes down what happened and says where, or null when it could not be written. */
export type Note = (cause: unknown) => string | null;

export interface Guard {
  readonly broke: (cause: unknown) => void;
  readonly run: (work: () => void) => void;
  /** A page that cannot be drawn is left again. The list below all of them has nothing to go back to. */
  readonly draws: (page: Page, isLast: boolean, draw: () => void) => boolean;
}

export function createGuard(host: {
  readonly note: Note | undefined;
  readonly fail: (text: string) => void;
  readonly leave: (page: Page) => void;
}): Guard {
  const broke = (cause: unknown) => {
    const file = host.note?.(cause) ?? null;
    host.fail(
      `This did not work because of a mistake in this client.${file === null ? "" : ` Why stands in ${file}`}`,
    );
  };
  return {
    broke,
    run: (work) => {
      try {
        work();
      } catch (cause) {
        broke(cause);
      }
    },
    draws: (page, isLast, draw) => {
      try {
        draw();
        return true;
      } catch (cause) {
        if (isLast) throw cause;
        // Not while the frame is made.
        queueMicrotask(() => {
          host.leave(page);
          broke(cause);
        });
        return false;
      }
    },
  };
}

/** `around` is asked when a timer is set, and what it returns runs when it is due. */
export const guardedClock = (clock: Clock, around: (run: () => void) => () => void): Clock => ({
  now: clock.now,
  later: (milliseconds, run) => clock.later(milliseconds, around(run)),
});
