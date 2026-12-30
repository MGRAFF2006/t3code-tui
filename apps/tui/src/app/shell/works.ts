/**
 * What a key or a click began, for as long as it goes on. What it opens after waiting for something may only stand in front of
 * somebody who is still where they were. Every continuation carries its beginning along, so no page has to ask for that.
 */
import * as NodeAsyncHooks from "node:async_hooks";

interface Work {
  isHere: () => boolean;
}

export interface Works {
  /** Runs what a key or a click does. */
  readonly begin: (run: () => void) => void;
  /** Whether what runs now may open something. What no key began always may. */
  readonly may: () => boolean;
  /** Something of the work's own that changes where the person is. The next one counts from there, unless they had gone on. */
  readonly step: (change: () => void) => void;
  /** The same work, for what is called back by somebody who knows nothing of it. */
  readonly keep: (run: () => void) => () => void;
  /** For what has looked itself, or has to be asked whatever the person does. */
  readonly anyway: (run: () => void) => void;
}

export function createWorks(here: () => () => boolean): Works {
  const storage = new NodeAsyncHooks.AsyncLocalStorage<Work | null>();
  const settle = (work: Work | null | undefined) => {
    if (work) work.isHere = here();
  };
  const may = () => storage.getStore()?.isHere() ?? true;
  return {
    begin: (run) => {
      const work: Work = { isHere: () => true };
      try {
        storage.run(work, run);
      } finally {
        settle(work);
      }
    },
    may,
    step: (change) => {
      const wasHere = may();
      change();
      if (wasHere) settle(storage.getStore());
    },
    keep: (run) => {
      const work = storage.getStore() ?? null;
      return () => storage.run(work, run);
    },
    anyway: (run) => storage.run(null, run),
  };
}
