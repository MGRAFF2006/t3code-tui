/** What this run remembers of the files of each thread: which ones were read, and edits that could not be saved. */
import type { ThreadRef } from "../../client/types.ts";

const MOST = 8;
const read = new Map<string, ReadonlyArray<string>>();
const keyOf = (ref: ThreadRef) => `${ref.environmentId}:${ref.threadId}`;

export const filesRead = (ref: ThreadRef): ReadonlyArray<string> => read.get(keyOf(ref)) ?? [];
export function wasRead(ref: ThreadRef, path: string): void {
  read.set(keyOf(ref), [path, ...filesRead(ref).filter((each) => each !== path)].slice(0, MOST));
}

/** Files that were closed, the last one first. */
export interface ClosedFile {
  readonly ref: ThreadRef;
  readonly path: string;
  readonly line: number | null;
}
let closed: ReadonlyArray<ClosedFile> = [];
export const lastClosed = (): ClosedFile | null => closed[0] ?? null;
export function wasClosed(file: ClosedFile): void {
  closed = [file, ...closed.filter((each) => each.path !== file.path)].slice(0, MOST);
}
/** The last one, which is open again then. */
export function takeClosed(): ClosedFile | null {
  const file = lastClosed();
  closed = closed.slice(1);
  return file;
}

/** Text from the editor that has not reached the file yet. */
export interface Unsaved {
  readonly text: string;
  /** The file as it was when the editor opened. */
  readonly base: string;
}
const unsaved = new Map<string, Unsaved>();
export const unsavedOf = (ref: ThreadRef, path: string): Unsaved | null =>
  unsaved.get(`${keyOf(ref)}:${path}`) ?? null;
export function setUnsaved(ref: ThreadRef, path: string, next: Unsaved | null): void {
  if (next === null) unsaved.delete(`${keyOf(ref)}:${path}`);
  else unsaved.set(`${keyOf(ref)}:${path}`, next);
}
