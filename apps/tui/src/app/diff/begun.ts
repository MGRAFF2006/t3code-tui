/**
 * Comments somebody began and did not finish. Each is a half-written line of its own, whose name says which lines it is
 * about, so that it stands under them again wherever they went, and can be found when they are gone.
 */
import type { ThreadRef } from "../../client/types.ts";
import type { DiffItem } from "../../ui/text/diff.ts";
import { halfThings, halfWritten, type TextStore } from "../half-written.ts";
import type { App } from "../types.ts";
import { type Comment, quoteOf } from "./comments.ts";

/** What a comment is about. The rest of it is only known once it is finished. */
export type About = Pick<Comment, "path" | "start" | "end" | "range" | "quote"> & {
  /** The finished comment it changes, as it stands in the draft of the thread. */
  readonly instead: string | null;
};
export interface BegunComment extends Comment {
  readonly about: About;
}

/** `where`: `diff` with the folder of the repository, or `file`. Lines of a file are quoted in another form. */
export interface BegunComments {
  /** The same list as long as nothing changed. `but`: the name of the one that is written now. */
  readonly get: (but?: string | null) => ReadonlyArray<BegunComment>;
  readonly store: (about: About) => TextStore;
  readonly nameOf: (about: About) => string;
  readonly subscribe: (listener: () => void) => () => void;
}

const isAbout = (value: Partial<About>): value is About =>
  typeof value.path === "string" &&
  typeof value.quote === "string" &&
  typeof value.start === "number" &&
  typeof value.end === "number";

/** What a name says. */
export function readAbout(name: string): About | null {
  try {
    const value = JSON.parse(name.slice(name.indexOf(':{"path"') + 1)) as Partial<About>;
    return isAbout(value) ? value : null;
  } catch {
    return null;
  }
}

/** Everything begun in a thread, in its changes and its files. */
export const begunIn = (threadId: ThreadRef["threadId"]) => `comment:${threadId}:`;

export function begunComments(
  app: App,
  { environmentId, threadId }: ThreadRef,
  where: string,
): BegunComments {
  const start = `${begunIn(threadId)}${where}:`;
  const nameOf = (about: About) => `${start}${JSON.stringify(about)}`;
  const all = halfThings(app, environmentId, start, (name, text): BegunComment | null => {
    const about = readAbout(name);
    return about && { ...about, about, text, source: name };
  });
  return {
    ...all,
    nameOf,
    store: (about) => halfWritten(app, environmentId, nameOf(about)),
  };
}

export const isBegun = (comment: Comment): comment is BegunComment => "about" in comment;

/** Of those under one line. -1: none is unfinished. */
export const firstBegun = (comments: ReadonlyArray<Comment> | undefined): number =>
  comments?.findIndex(isBegun) ?? -1;

/** What stands above a comment under its lines. */
export function wordsOf(comment: Comment): string {
  if (!isBegun(comment)) return "You, goes with your next message";
  const what = comment.about.instead === null ? "" : ", a change of your comment";
  return `You, not finished${what}`;
}

/** The marked lines of a patch, in the words of a comment. */
export function aboutLines(
  items: ReadonlyArray<DiffItem>,
  path: string,
  from: number,
  to: number,
  instead: Comment | null,
): About {
  const isLine = ({ kind }: DiffItem) => kind !== "hunk" && kind !== "note";
  const count = (end: number) => items.slice(0, end).filter(isLine).length;
  const start = count(from);
  const numberAt = (index: number) => items[index]?.after ?? items[index]?.before ?? "";
  return {
    path,
    start,
    end: Math.max(start, count(to + 1) - 1),
    range: from === to ? `line ${numberAt(to)}` : `lines ${numberAt(from)} to ${numberAt(to)}`,
    quote: quoteOf(items.slice(from, to + 1).filter(isLine)),
    instead: instead?.source ?? null,
  };
}
