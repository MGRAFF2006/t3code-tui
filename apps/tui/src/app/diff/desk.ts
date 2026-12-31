/** What the parts of the diff page share: the changes that are open, their rows, and where the bar stands. */
import type { Commit, DiffFile, DiffSource } from "../../client/areas/diffs/types.ts";
import type { Repository } from "../../client/areas/repositories/types.ts";
import type { ThreadHandle, ThreadRef } from "../../client/types.ts";
import type { openRepository } from "../git/repository.ts";
import type { App } from "../types.ts";
import { type BegunComments, firstBegun } from "./begun.ts";
import type { Comment } from "./comments.ts";
import type { Files } from "./files.ts";
import { findMark, goTo, type Place, type Row } from "./rows.ts";

export interface Desk {
  readonly app: App;
  readonly ref: ThreadRef;
  readonly handle: ThreadHandle;
  readonly repository: ReturnType<typeof openRepository>;
  readonly source: () => DiffSource;
  readonly show: (source: DiffSource) => void;
  readonly commits: () => ReadonlyArray<Commit>;
  readonly withoutCommits: () => string;
  /** Set when the page is about another repository than the thread's own folder. */
  readonly folder: string | undefined;
  /** The other repositories the thread works in. */
  readonly others: () => ReadonlyArray<Repository>;
  readonly files: () => Files;
  /** The finished ones, which go with the next message. */
  readonly comments: () => ReadonlyArray<Comment>;
  readonly begun: BegunComments;
  readonly place: () => Place;
  readonly set: (place: Place) => void;
  readonly height: () => number;
  /** The rows as they are now, also when something changed since the last frame. */
  readonly rows: () => ReadonlyArray<Row>;
  /** Only one repository of several. */
  readonly only: () => string | null;
  readonly setOnly: (name: string | null) => void;
  readonly out: Set<string>;
  readonly loadCommits: () => void;
  /** Builds the page again after a setting changed. */
  readonly again: () => void;
}

export function fileAt({ files, place, rows }: Desk): DiffFile | null {
  const id = place().mark?.file ?? rows().find((row) => !row.passed)?.file;
  return id === undefined ? null : files().find(id);
}

export function commentAt({ files, place }: Desk): Comment | null {
  const { mark } = place();
  if (!mark || mark.item === null || mark.comment === null) return null;
  return files().comments(mark.file).get(mark.item)?.[mark.comment] ?? null;
}

/** The unfinished comment under the marked line, for an Enter that goes on with it. */
export function begunUnder({ files, place }: Desk): Place["mark"] {
  const { mark, from } = place();
  if (!mark || mark.item === null || mark.comment !== null || from !== null) return null;
  const comment = firstBegun(files().comments(mark.file).get(mark.item));
  return comment < 0 ? null : { ...mark, comment };
}

/** The marked lines, from the first to the last. */
export function rangeAt({ place }: Desk): readonly [from: number, to: number] | null {
  const { mark, from } = place();
  const item = mark?.item;
  if (item == null) return null;
  const other = from ?? item;
  return [Math.min(item, other), Math.max(item, other)];
}

export function goToFile(desk: Desk, id: string): void {
  const rows = desk.rows();
  const row = rows.findIndex((each) => each.file === id && each.item === null && !each.passed);
  desk.set(goTo(desk.place(), rows, desk.height(), row, "top"));
}

export const indexAt = (desk: Desk) => findMark(desk.rows(), desk.place().mark);
