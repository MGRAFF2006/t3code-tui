/** What people wrote on the lines of a pull request, put under those lines. */
import type { PullRequestReviewPosition } from "@t3tools/contracts/pullRequest";
import type { HalfComment } from "./half-comments.ts";
import type { GuideNote } from "../../client/areas/guide/types.ts";
import type { LineComment } from "../../client/areas/pulls/types.ts";
import { type DiffItem, underDiff } from "../../ui/text/diff.ts";
import { bold, inked, quiet } from "../../ui/blocks/text.ts";
import type { DiffFile } from "../../client/areas/diffs/types.ts";
import type { Line } from "../../ui/types.ts";
import type { Row } from "../diff/rows.ts";
import { age } from "../format.ts";
import { markdownLines } from "./parts.ts";
import { type DiscussedThread, threadKey, threadLines } from "./pull-parts.ts";

/** Something under a line: yours that waits, a discussion, or what the review guide says. */
export type Note =
  | {
      readonly kind: "mine";
      readonly comment: LineComment;
      /** It was begun and not finished. */
      readonly half?: HalfComment;
    }
  | { readonly kind: "thread"; readonly thread: DiscussedThread }
  | { readonly kind: "guide"; readonly note: GuideNote };

/** Cells left of a note: the numbers, the bar and a space. */
const NOTE_INDENT = 8;

/** The line in the forge's words. null for headings and notes. */
export function positionOf(item: DiffItem | null): PullRequestReviewPosition | null {
  if (item?.kind === "added" && item.after !== null) return { kind: "added", newLine: item.after };
  if (item?.kind === "removed" && item.before !== null)
    return { kind: "deleted", oldLine: item.before };
  if (item?.kind === "same" && item.before !== null && item.after !== null)
    return { kind: "context", oldLine: item.before, newLine: item.after, side: "right" };
  return null;
}

const isAt = (item: DiffItem, position: PullRequestReviewPosition): boolean => {
  if (position.kind === "added") return item.kind === "added" && item.after === position.newLine;
  if (position.kind === "deleted")
    return item.kind === "removed" && item.before === position.oldLine;
  return position.side === "left"
    ? item.before === position.oldLine
    : item.after === position.newLine && item.kind !== "removed";
};
const holds = (item: DiffItem, { line, side }: Pick<DiscussedThread, "line" | "side">): boolean =>
  side === "left"
    ? item.before === line && item.kind !== "added"
    : item.after === line && item.kind !== "removed";

const pathOf = (note: Note) =>
  note.kind === "mine"
    ? note.comment.path
    : note.kind === "thread"
      ? note.thread.path
      : note.note.path;

export function groupNotes(notes: ReadonlyArray<Note>): ReadonlyMap<string, ReadonlyArray<Note>> {
  const byPath = new Map<string, Array<Note>>();
  for (const note of notes) {
    const path = pathOf(note);
    if (path === null) continue;
    const known = byPath.get(path);
    if (known) known.push(note);
    else byPath.set(path, [note]);
  }
  return byPath;
}

/** The notes of a file by the item they stand under. Those whose line is not shown are only on the page before. */
export function placeNotes(
  file: Pick<DiffFile, "path">,
  items: ReadonlyArray<DiffItem>,
  notes: ReadonlyArray<Note>,
): ReadonlyMap<number, ReadonlyArray<Note>> {
  const placed = new Map<number, Array<Note>>();
  for (const note of notes) {
    if (pathOf(note) !== file.path) continue;
    const at = items.findIndex(
      (item) =>
        item.kind !== "hunk" &&
        item.kind !== "note" &&
        (note.kind === "mine"
          ? isAt(item, note.comment.position)
          : note.kind === "thread"
            ? holds(item, note.thread)
            : holds(item, { ...note.note, side: "right" })),
    );
    if (at >= 0) placed.set(at, [...(placed.get(at) ?? []), note]);
  }
  return placed;
}

export const noteKey = (note: Note) => (note.kind === "thread" ? threadKey(note.thread) : "");

export interface NoteLook {
  readonly width: number;
  readonly now: number;
  readonly isOpen: (note: Note) => boolean;
}

/** What was drawn for a note. Its text is Markdown, and most frames change none of it. */
const drawn = new WeakMap<Note, { readonly key: string; readonly lines: ReadonlyArray<Line> }>();

export function noteLines(note: Note, look: NoteLook): ReadonlyArray<Line> {
  const ages =
    note.kind === "thread" ? note.thread.remarks.map(({ at }) => age(at, look.now)).join() : "";
  const key = `${look.width} ${look.isOpen(note)} ${ages}`;
  const known = drawn.get(note);
  if (known?.key === key) return known.lines;
  const lines = linesOf(note, look);
  drawn.set(note, { key, lines });
  return lines;
}

function linesOf(note: Note, { width, now, isOpen }: NoteLook): ReadonlyArray<Line> {
  const room = Math.max(12, width - NOTE_INDENT);
  if (note.kind === "guide")
    return underDiff([
      { spans: [quiet(`${note.note.mark}  `), bold(note.note.title)] },
      ...markdownLines(note.note.text, room, 0).map((line) => ({
        ...line,
        spans: line.spans.map((span) => ({
          ...span,
          style: { ink: "quiet" as const, ...span.style },
        })),
      })),
    ]);
  return underDiff(
    note.kind === "mine"
      ? [
          {
            spans: [
              inked(
                note.half === undefined
                  ? "You, not submitted yet"
                  : `You, not finished${note.half.isAgain ? ", a change of your comment" : ""}. Enter goes on`,
                "woke",
              ),
            ],
          },
          ...markdownLines(note.comment.text, room, 0),
        ]
      : threadLines(note.thread, room, now, { open: isOpen(note), place: false, indent: 0 }),
  );
}

/** The rows of all files with the notes between them. */
export function withNotes(
  rows: ReadonlyArray<Row>,
  notesOf: (file: string) => ReadonlyMap<number, ReadonlyArray<Note>>,
  look: NoteLook,
  tag: (file: string) => string,
): ReadonlyArray<Row> {
  const all: Array<Row> = [];
  let at: string | null = null;
  let notes: ReadonlyMap<number, ReadonlyArray<Note>> = new Map();
  rows.forEach((row, index) => {
    const isHeading = row.item === null && !row.passed && row.file !== "";
    const words = isHeading ? tag(row.file) : "";
    all.push(
      words === ""
        ? row
        : {
            ...row,
            line: {
              ...row.line,
              right: [{ text: `${words}  `, style: { ink: "quiet" } }, ...(row.line.right ?? [])],
            },
          },
    );
    const { file, item } = row;
    const next = rows[index + 1];
    if (item === null || (next?.file === file && next.item === item)) return;
    // Asked once for each file: a large one has thousands of rows.
    if (at !== file) {
      at = file;
      notes = notesOf(file);
    }
    notes.get(item)?.forEach((note, comment) => {
      for (const line of noteLines(note, look)) all.push({ file, item, comment, line });
    });
  });
  return all;
}
