/** Undo and redo as a chain of changes. A change holds only what it took out and put in, never the whole text. */
import { type Document, join, splice } from "./document.ts";

export interface Caret {
  readonly at: number;
  /** The other end of the selection. Equal to `at` when nothing is selected. */
  readonly anchor: number;
  readonly rowEnd: boolean;
}

export type Group = "type" | "back" | "forward";

export interface Change {
  readonly at: number;
  readonly removed: Document;
  readonly inserted: Document;
  readonly before: Caret;
  readonly after: Caret;
}

export interface Chain {
  readonly change: Change;
  readonly rest: Chain | null;
}

const SPACE = /\s/;
const startsWord = (previous: string | undefined, next: string | undefined) =>
  previous !== undefined && next !== undefined && SPACE.test(previous) && !SPACE.test(next);

/** One change out of two when a person would undo them together: letters up to the end of a word. */
export function merge(last: Change, next: Change, group: Group): Change | null {
  const { inserted, removed } = last;
  if (group === "type") {
    const follows = last.at + inserted.text.length === next.at && next.removed.text === "";
    if (!follows || startsWord(inserted.text.at(-1), next.inserted.text[0])) return null;
    return { ...last, inserted: join(inserted, next.inserted), after: next.after };
  }
  if (inserted.text !== "") return null;
  if (group === "back") {
    const follows = next.at + next.removed.text.length === last.at;
    if (!follows || startsWord(next.removed.text.at(-1), removed.text[0])) return null;
    return { ...next, removed: join(next.removed, removed), before: last.before };
  }
  if (next.at !== last.at || startsWord(removed.text.at(-1), next.removed.text[0])) return null;
  return { ...last, removed: join(removed, next.removed), after: next.after };
}

export const undone = (document: Document, { at, inserted, removed }: Change) =>
  splice(document, at, at + inserted.text.length, removed);
export const redone = (document: Document, { at, inserted, removed }: Change) =>
  splice(document, at, at + removed.text.length, inserted);
