/** What people wrote on the lines of a pull request, put under those lines. */
import type { PullRequestReviewPosition } from "@t3tools/contracts/pullRequest";
import type { LineComment } from "../../client/areas/pulls/types.ts";
import { type DiffItem, underDiff } from "../../ui/text/diff.ts";
import { inked } from "../../ui/blocks/text.ts";
import type { DiffFile } from "../../client/areas/diffs/types.ts";
import type { Row } from "../diff/rows.ts";
import { markdownLines } from "./parts.ts";
import { type DiscussedThread, threadKey, threadLines } from "./pull-parts.ts";

/** Something under a line: yours that waits, or a discussion. */
export type Note =
  | { readonly kind: "mine"; readonly comment: LineComment }
  | { readonly kind: "thread"; readonly thread: DiscussedThread };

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
const holds = (item: DiffItem, { line, side }: DiscussedThread): boolean =>
  side === "left"
    ? item.before === line && item.kind !== "added"
    : item.after === line && item.kind !== "removed";

/** The notes of a file by the item they stand under. Those whose line is not shown are only on the page before. */
export function placeNotes(
  file: Pick<DiffFile, "path">,
  items: ReadonlyArray<DiffItem>,
  notes: ReadonlyArray<Note>,
): ReadonlyMap<number, ReadonlyArray<Note>> {
  const placed = new Map<number, Array<Note>>();
  for (const note of notes) {
    const path = note.kind === "mine" ? note.comment.path : note.thread.path;
    if (path !== file.path) continue;
    const at = items.findIndex(
      (item) =>
        item.kind !== "hunk" &&
        item.kind !== "note" &&
        (note.kind === "mine" ? isAt(item, note.comment.position) : holds(item, note.thread)),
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

export function noteLines(note: Note, { width, now, isOpen }: NoteLook) {
  const room = Math.max(12, width - NOTE_INDENT);
  return underDiff(
    note.kind === "mine"
      ? [
          { spans: [inked("You, not submitted yet", "woke")] },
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
    notesOf(file)
      .get(item)
      ?.forEach((note, comment) => {
        for (const line of noteLines(note, look)) all.push({ file, item, comment, line });
      });
  });
  return all;
}
