/** What waits for a frame to be drawn: work for a screen without sheets, news for a free bottom row, and Enter for its rows. */
import type { TerminalEvent } from "../../term/types.ts";
import type { Page } from "../types.ts";

/** What can be had by `^R`. */
export interface Offer {
  readonly does: string;
  readonly run: () => void;
  /** Nobody took it. */
  readonly dropped: () => void;
}

export interface AfterFrame {
  readonly whenFree: (run: () => void) => () => void;
  readonly whenQuiet: (text: string, offer?: Offer | undefined) => void;
  /** A key or a paste. It may run only after the next frame. */
  readonly take: (event: TerminalEvent) => void;
  readonly drawn: () => void;
}

export function createAfterFrame(host: {
  /** No sheet is open. */
  readonly isFree: () => boolean;
  /** Enter waits for the rows of its words, so what comes behind it is for the place it leads to. */
  readonly isEntering: () => boolean;
  /** Something is said in the bottom row. */
  readonly isSaying: () => boolean;
  readonly say: (text: string, offer?: Offer | undefined) => void;
  readonly page: () => Page;
  readonly run: (event: TerminalEvent) => void;
}): AfterFrame {
  const waiting = new Set<() => void>();
  let wasFree = true;
  const news: Array<readonly [text: string, offer: Offer | undefined]> = [];
  /** Somebody typed into the filter of a page, and the rows for it were not drawn yet. */
  let isTyped = false;
  let held: ReadonlyArray<TerminalEvent> = [];

  /** Words and Enter can arrive in one piece. Enter means the first row for these words, so it waits for that frame. */
  const take = (event: TerminalEvent) => {
    const page = host.page();
    const line = host.isFree() ? page.line?.() : null;
    const isFilter = line?.focused === true && !line.state.options.multiline;
    const isEnter = event.type === "key" && event.key === "enter";
    const isEscape = event.type === "key" && event.key === "escape";
    if (host.isEntering() && !isEscape) {
      held = [...held, event];
      return;
    }
    if (isEscape) held = [];
    if (held.length > 0 || (isEnter && isFilter && isTyped && page.moves?.enter)) {
      held = [...held, event];
      return;
    }
    if (isFilter) isTyped = true;
    host.run(event);
  };

  return {
    whenFree: (run) => {
      waiting.add(run);
      return () => waiting.delete(run);
    },
    whenQuiet: (text, offer) => void news.push([text, offer]),
    take,
    drawn: () => {
      const isFree = host.isFree();
      if (isFree && !wasFree) for (const run of waiting) queueMicrotask(run);
      wasFree = isFree;
      if (isFree && news.length > 0 && !host.isSaying()) host.say(...news.shift()!);
      isTyped = false;
      if (held.length === 0) return;
      const due = held;
      held = [];
      queueMicrotask(() => due.forEach(take));
    },
  };
}
