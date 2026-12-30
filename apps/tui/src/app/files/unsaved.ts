/**
 * Text from the editor that has not reached its file. It is on the disk of this client before anybody is told that it is
 * kept, so it outlives the program and every window finds it. Another window's text for the same file stays beside it.
 */
// oxlint-disable effecttsgo/crypto-random-uuid -- no Effect in this layer
import type { ThreadRef } from "../../client/types.ts";
import type { Kept } from "../kept.ts";
import type { App } from "../types.ts";

export interface Unsaved {
  readonly id: string;
  readonly text: string;
  /** The file as it was when the editor opened. */
  readonly base: string;
}

/** Which file of which folder a text belongs to, to find the way back to it. */
export interface UnsavedFile {
  /** What it is kept under. */
  readonly name: string;
  readonly ref: ThreadRef;
  /** Any thread of the same folder leads to the same file. */
  readonly folder: string;
  readonly path: string;
  readonly at: number;
  /** There is no such file yet. */
  readonly isNew: boolean;
  /** It is no file but a message, and `path` is the title of its thread. */
  readonly isMessage?: boolean;
}

/** A text on its way through the editor. With this it can be found when the client did not live to see its end. */
export interface Opened {
  readonly name: string;
  readonly id: string;
  readonly base: string;
  readonly file: UnsavedFile | null;
}

export interface UnsavedTexts {
  /** The newest text for this file, read again from the disk. */
  readonly look: (path: string) => Unsaved | null;
  /** Whether there is one, for a page that draws. */
  readonly has: (path: string) => boolean;
  /** Says what became of it, and never that it is kept when it is not. `base` is null for a file that is not there yet. */
  readonly keep: (path: string, text: string, base: string | null) => string;
  /** It reached the file, or is not wanted any more. */
  readonly drop: (path: string) => void;
  /** For the editor, before it opens. */
  readonly opened: (path: string, base: string | null) => Opened;
}

const MOST = 20_000_000;
const LIST = "unsaved-files";

interface Known {
  /** Which of the texts on the disk is the one worked on here. */
  readonly held: Map<string, string>;
  /** What the disk did not take. */
  readonly loose: Map<string, Unsaved>;
}
const known = new WeakMap<App, Known>();

function listIn<A>(kept: Kept, name: string, fits: (each: A) => boolean): ReadonlyArray<A> {
  try {
    const all: unknown = JSON.parse(kept.read(name) ?? "[]");
    return Array.isArray(all) ? (all as ReadonlyArray<A>).filter(fits) : [];
  } catch {
    return [];
  }
}
const textsIn = (kept: Kept, name: string) =>
  listIn<Unsaved>(
    kept,
    name,
    (each) => typeof each?.text === "string" && typeof each.base === "string",
  );

/** Every file with such a text, the newest first. */
export const unsavedFiles = ({ kept }: Pick<App, "kept">): ReadonlyArray<UnsavedFile> =>
  kept.has(LIST)
    ? listIn<UnsavedFile>(
        kept,
        LIST,
        (each) => typeof each?.path === "string" && kept.has(each.name),
      ).toSorted((one, other) => other.at - one.at)
    : [];

/** Puts a text on the disk, beside those of other windows. Returns a sentence when that did not work. */
export function putUnsaved(kept: Kept, { name, id, base, file }: Opened, text: string) {
  const all = JSON.stringify([
    ...textsIn(kept, name).filter((each) => each.id !== id),
    { id, text, base } satisfies Unsaved,
  ]);
  if (all.length > MOST) return "It is too large to be kept on the disk.";
  const problem = kept.write(name, all);
  if (problem === null && file !== null)
    kept.write(
      LIST,
      JSON.stringify([...unsavedFiles({ kept }).filter((each) => each.name !== name), file]),
    );
  return problem;
}

/** Takes all texts of a name off the disk, the oldest first. */
export function takeTexts(kept: Kept, name: string): ReadonlyArray<Unsaved> {
  const all = textsIn(kept, name);
  kept.write(name, null);
  return all;
}

/** Threads that work in the same folder have the same files. */
export const folderOf = (app: App, ref: ThreadRef): string => {
  const row = app.rowOf(ref);
  return JSON.stringify([
    ref.environmentId,
    ...(row ? [row.projectId, row.worktree ?? ""] : ["thread", ref.threadId]),
  ]);
};

export const unsavedTexts = (app: App, ref: ThreadRef): UnsavedTexts => {
  const folder = folderOf(app, ref);
  const nameOf = (path: string) =>
    `edit:${JSON.stringify([...(JSON.parse(folder) as ReadonlyArray<string>), path])}`;
  return textsNamed(app, "e", nameOf, (path, isNew) => ({
    name: nameOf(path),
    ref,
    folder,
    path,
    at: app.clock.now(),
    isNew,
  }));
};

/** The same for files that belong to no thread. `key` is what goes on with a text that is kept. */
export function textsNamed(
  app: App,
  key: string,
  nameOf: (path: string) => string,
  fileOf: (path: string, isNew: boolean) => UnsavedFile | null = () => null,
): UnsavedTexts {
  const { kept } = app;
  const { held, loose } = known.get(app) ?? ({ held: new Map(), loose: new Map() } satisfies Known);
  known.set(app, { held, loose });
  const opened = (path: string, base: string | null): Opened => {
    const name = nameOf(path);
    const id = held.get(name) ?? crypto.randomUUID();
    held.set(name, id);
    return { name, id, base: base ?? "", file: fileOf(path, base === null) };
  };
  return {
    opened,
    look: (path) => {
      const name = nameOf(path);
      const found = loose.get(name) ?? textsIn(kept, name).at(-1) ?? null;
      if (found === null) held.delete(name);
      else held.set(name, found.id);
      return found;
    },
    has: (path) => {
      const name = nameOf(path);
      return loose.has(name) || kept.has(name);
    },
    keep: (path, text, base) => {
      const mine = opened(path, base);
      const problem = putUnsaved(kept, mine, text);
      if (problem === null) {
        loose.delete(mine.name);
        return `Your text is kept, ${key} goes on`;
      }
      loose.set(mine.name, { id: mine.id, text, base: mine.base });
      return `${problem} Your text is only in this window and gone when you quit, ${key} goes on`;
    },
    drop: (path) => {
      const name = nameOf(path);
      const id = held.get(name);
      loose.delete(name);
      held.delete(name);
      const before = textsIn(kept, name);
      const left = before.filter((each) => each.id !== id);
      if (left.length !== before.length)
        kept.write(name, left.length === 0 ? null : JSON.stringify(left));
    },
  };
}
