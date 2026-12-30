/** Which pages were open and what opened them, for "Go back" and "Go forward". */
import type { T3Client } from "../../client/types.ts";
import type { Action, Page } from "../types.ts";
import { createTrail, type Trail, type Visit } from "./trail.ts";

export interface Been extends Pick<Trail, "next" | "step"> {
  /** The same action, but what it opens can be opened by it again. */
  readonly remembered: (action: Action) => Action;
  readonly opened: (page: Page) => void;
  /** Called with each frame: the page on top, or null when only the list is there. */
  readonly at: (page: Page | null) => void;
}

export function createBeen({ overview }: Pick<T3Client, "overview">): Been {
  /** The action that runs right now. */
  let running: string | null = null;
  const openedBy = new WeakMap<Page, string>();
  const visitOf = (page: Page | null): Visit | null => {
    if (!page) return null;
    const { key } = page;
    const thread = page.thread?.() ?? null;
    if (thread && key === `thread:${thread.environmentId}:${thread.threadId}`)
      return { key, thread, action: null };
    const action = openedBy.get(page);
    return action === undefined ? null : { key, thread, action };
  };
  const trail = createTrail(
    ({ thread }) =>
      thread === null ||
      overview.get().hosts.some(({ environmentId }) => environmentId === thread.environmentId),
  );
  return {
    next: trail.next,
    step: trail.step,
    at: (page) => trail.at(visitOf(page)),
    opened: (page) => {
      if (running !== null) openedBy.set(page, running);
    },
    remembered: (action) =>
      // What acts on a marked row, or only somewhere, would open something else the next time.
      action.on !== undefined || action.where !== undefined
        ? action
        : {
            ...action,
            run: (app, key) => {
              const before = running;
              running = action.id;
              try {
                action.run(app, key);
              } finally {
                running = before;
              }
            },
          },
  };
}
