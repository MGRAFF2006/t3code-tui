/** Comments on lines that were written and not submitted. They are kept for each pull request until they are. */
import type { LineComment, PullRequestRef } from "../../client/areas/pulls/types.ts";
import type { App } from "../types.ts";

export interface ReviewDraft {
  readonly comments: ReadonlyArray<LineComment>;
  readonly summary: string;
  /** The newest commit when the first of them was written. */
  readonly head: string | null;
}
const EMPTY: ReviewDraft = { comments: [], summary: "", head: null };

export interface ReviewDrafts {
  readonly get: () => ReviewDraft;
  readonly set: (next: Partial<ReviewDraft>) => void;
}

const nameOf = ({ host, repository, number }: PullRequestRef) =>
  `review:${host}/${repository}#${number}`;
const open = new WeakMap<App["client"], Map<string, ReviewDraft>>();

function read(app: App, name: string): ReviewDraft {
  try {
    const value = JSON.parse(app.kept.read(name) ?? "null") as Partial<ReviewDraft> | null;
    return value !== null && Array.isArray(value.comments) ? { ...EMPTY, ...value } : EMPTY;
  } catch {
    return EMPTY;
  }
}

/** The page of the pull request and its review show the same ones. */
export function reviewDrafts(app: App, ref: PullRequestRef): ReviewDrafts {
  const all = open.get(app.client) ?? new Map<string, ReviewDraft>();
  open.set(app.client, all);
  const name = nameOf(ref);
  if (!all.has(name)) all.set(name, read(app, name));
  const get = () => all.get(name) ?? EMPTY;
  return {
    get,
    set: (change) => {
      const next = { ...get(), ...change };
      const isEmpty = next.comments.length === 0 && next.summary === "";
      all.set(name, isEmpty ? EMPTY : next);
      const problem = app.kept.write(name, isEmpty ? null : JSON.stringify(next));
      if (problem !== null) app.fail(problem);
      app.redraw();
    },
  };
}
