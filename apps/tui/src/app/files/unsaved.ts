/**
 * Text from the editor that has not reached its file. It is on the disk of this client before anybody is told that it is
 * kept, so it outlives the program and every window finds it. Another window's text for the same file stays beside it.
 */
// oxlint-disable effecttsgo/crypto-random-uuid -- no Effect in this layer
import type { ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";

export interface Unsaved {
  readonly id: string;
  readonly text: string;
  /** The file as it was when the editor opened. */
  readonly base: string;
}

export interface UnsavedTexts {
  /** The newest text for this file, read again from the disk. */
  readonly look: (path: string) => Unsaved | null;
  /** Whether there was one at the last look. Costs nothing, for a page that draws. */
  readonly has: (path: string) => boolean;
  /** Says what became of it, and never that it is kept when it is not. */
  readonly keep: (path: string, text: string, base: string) => string;
  /** It reached the file, or is not wanted any more. */
  readonly drop: (path: string) => void;
}

const MOST = 20_000_000;

interface Known {
  /** Which of the texts on the disk is the one worked on here. */
  readonly held: Map<string, string>;
  readonly has: Map<string, boolean>;
  /** What the disk did not take. */
  readonly loose: Map<string, Unsaved>;
}
const known = new WeakMap<App, Known>();

/** Threads that work in the same folder have the same files. */
export const unsavedTexts = (app: App, ref: ThreadRef): UnsavedTexts =>
  textsNamed(app, "e", (path) => {
    const row = app.rowOf(ref);
    const folder = row ? [row.projectId, row.worktree ?? ""] : ["thread", ref.threadId];
    return `edit:${JSON.stringify([ref.environmentId, ...folder, path])}`;
  });

/** The same for files that belong to no thread. `key` is what goes on with a text that is kept. */
export function textsNamed(app: App, key: string, nameOf: (path: string) => string): UnsavedTexts {
  const { kept } = app;
  const { held, has, loose } =
    known.get(app) ?? ({ held: new Map(), has: new Map(), loose: new Map() } satisfies Known);
  known.set(app, { held, has, loose });
  const read = (name: string): ReadonlyArray<Unsaved> => {
    try {
      const all: unknown = JSON.parse(kept.read(name) ?? "[]");
      return Array.isArray(all)
        ? (all as ReadonlyArray<Unsaved>).filter(
            (each) => typeof each?.text === "string" && typeof each.base === "string",
          )
        : [];
    } catch {
      return [];
    }
  };
  return {
    look: (path) => {
      const name = nameOf(path);
      const found = loose.get(name) ?? read(name).at(-1) ?? null;
      if (found === null) held.delete(name);
      else held.set(name, found.id);
      has.set(name, found !== null);
      return found;
    },
    has: (path) => {
      const name = nameOf(path);
      if (!has.has(name)) has.set(name, loose.has(name) || read(name).length > 0);
      return has.get(name) === true;
    },
    keep: (path, text, base) => {
      const name = nameOf(path);
      const mine: Unsaved = { id: held.get(name) ?? crypto.randomUUID(), text, base };
      held.set(name, mine.id);
      has.set(name, true);
      const all = JSON.stringify([...read(name).filter(({ id }) => id !== mine.id), mine]);
      const problem =
        all.length > MOST ? "It is too large to be kept on the disk." : kept.write(name, all);
      if (problem === null) {
        loose.delete(name);
        return `Your text is kept. ${key} goes on with it`;
      }
      loose.set(name, mine);
      return `${problem} Your text is only in this window and gone when you quit. ${key} goes on with it`;
    },
    drop: (path) => {
      const name = nameOf(path);
      const id = held.get(name);
      loose.delete(name);
      held.delete(name);
      const before = read(name);
      const left = before.filter((each) => each.id !== id);
      if (left.length !== before.length)
        kept.write(name, left.length === 0 ? null : JSON.stringify(left));
      has.set(name, left.length > 0);
    },
  };
}
