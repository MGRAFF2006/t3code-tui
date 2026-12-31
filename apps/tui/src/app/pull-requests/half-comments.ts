/** Comments on lines of a pull request that somebody began and did not finish. */
import type { LineComment, PullRequestRef } from "../../client/areas/pulls/types.ts";
import type { HalfRow } from "../half-list.ts";
import { halfThings, halfWritten, type TextStore } from "../half-written.ts";
import type { App } from "../types.ts";
import { nameOf } from "./writing.ts";

export interface HalfComment {
  readonly key: string;
  readonly comment: LineComment;
  /** It changes a comment that waits to be submitted. */
  readonly isAgain: boolean;
}

export const scopeOf = ({ host, repository, number }: PullRequestRef) =>
  `${host}/${repository}#${number}`;
const lineOf = (position: LineComment["position"]) =>
  position.kind === "deleted" ? position.oldLine : position.newLine;

/** The key of the line it is written in. */
export const lineKey = ({ path, position }: Omit<LineComment, "text">, isAgain: boolean) =>
  `line:${path}:${position.kind}:${lineOf(position)}${isAgain ? ":again" : ""}`;
const KEY = /^line:(.*):(added|deleted|context):(\d+)(:again)?$/su;

function read(key: string, text: string): HalfComment | null {
  const [, path, kind, number, again] = KEY.exec(key) ?? [];
  if (path === undefined) return null;
  const line = Number(number);
  const position: LineComment["position"] =
    kind === "deleted"
      ? { kind, oldLine: line }
      : kind === "added"
        ? { kind, newLine: line }
        : { kind: "context", oldLine: line, newLine: line, side: "right" };
  return { key, comment: { path, position, text }, isAgain: again !== undefined };
}

export interface HalfComments {
  /** The same list as long as nothing changed. `but`: the key of the one that is written now. */
  readonly get: (but?: string | null) => ReadonlyArray<HalfComment>;
  readonly store: (key: string) => TextStore;
  readonly subscribe: (listener: () => void) => () => void;
}

/** For the list of all that were begun. */
export interface BegunPart {
  readonly rows: () => ReadonlyArray<HalfRow>;
  readonly go: (key: string) => Promise<boolean> | null;
}
export const rowsOf = (half: HalfComments): ReadonlyArray<HalfRow> =>
  half.get().map(({ key, comment: { path, position, text } }) => ({
    name: key,
    text,
    path,
    range: `line ${lineOf(position)}`,
    store: half.store(key),
  }));

export function halfComments(app: App, ref: PullRequestRef): HalfComments {
  const scope = scopeOf(ref);
  const start = nameOf(scope, "");
  const all = halfThings(app, ref.environmentId, nameOf(scope, "line:"), (name, text) =>
    read(name.slice(start.length), text),
  );
  return {
    subscribe: all.subscribe,
    get: (but = null) => all.get(but === null ? null : nameOf(scope, but)),
    store: (key) => halfWritten(app, ref.environmentId, nameOf(scope, key)),
  };
}
