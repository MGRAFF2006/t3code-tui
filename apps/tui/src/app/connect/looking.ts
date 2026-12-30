/** Whether the search for T3 on this computer, with which each start begins, is still on its way. */
import type { App } from "../types.ts";

interface Search {
  readonly done: Promise<void>;
  isOver: boolean;
  /** Why nothing was found. */
  problem: string | null;
}
const searches = new WeakMap<App["client"], Search>();

export function lookFor(app: App, search: () => Promise<string | null>): Promise<void> {
  const own: Search = {
    isOver: false,
    problem: null,
    done: search().then((problem) => {
      own.isOver = true;
      own.problem = problem;
    }),
  };
  searches.set(app.client, own);
  return own.done;
}

export const isLooking = (app: App): boolean => searches.get(app.client)?.isOver === false;
export const notFound = (app: App): string | null => searches.get(app.client)?.problem ?? null;
export const whenLooked = (app: App, run: () => void): void =>
  void searches.get(app.client)?.done.then(run);
