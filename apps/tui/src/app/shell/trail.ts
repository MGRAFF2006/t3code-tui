/** The threads and pages somebody was at, one after the other, to go back and forward through them. Pure. */
import type { ThreadRef } from "../../client/types.ts";

/** How to get there again. A page without an action of its own is no place to come back to. */
export interface Visit {
  /** The key of the page. */
  readonly key: string;
  /** The page is this thread, or stands over it. */
  readonly thread: ThreadRef | null;
  /** What opened the page. null: it is the thread itself. */
  readonly action: string | null;
}

export interface Trail {
  /** Called with each frame. `null`: only the list is there. */
  readonly at: (visit: Visit | null) => void;
  readonly next: (by: 1 | -1) => Visit | null;
  /** Steps to what `next` said. */
  readonly step: (by: 1 | -1) => Visit | null;
}

const MOST = 50;

/** `exists`: false once a visit leads nowhere, such as to a machine that was removed. */
export function createTrail(exists: (visit: Visit) => boolean): Trail {
  let visits: ReadonlyArray<Visit> = [];
  let index = -1;
  let here: string | null = null;
  const find = (by: 1 | -1): number => {
    // From the list alone, back leads to what was open last.
    let to = by < 0 && here === null ? index : index + by;
    while (visits[to] && (visits[to]!.key === here || !exists(visits[to]!))) to += by;
    return to;
  };
  const next = (by: 1 | -1) => visits[find(by)] ?? null;
  return {
    at: (visit) => {
      const key = visit?.key ?? null;
      if (key === here) return;
      here = key;
      if (visit === null || visits[index]?.key === key) return;
      visits = [...visits.slice(0, index + 1), visit].slice(-MOST);
      index = visits.length - 1;
    },
    next,
    step: (by) => {
      const to = find(by);
      const visit = visits[to];
      if (!visit) return null;
      index = to;
      return visit;
    },
  };
}
