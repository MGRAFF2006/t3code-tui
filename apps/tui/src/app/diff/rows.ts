/** All files of a diff as one column of rows, and the steps through it. Pure. */
import { paragraph, QUIET } from "../../ui/blocks/text.ts";
import { measure } from "../../ui/text/cells.ts";
import { createText } from "../../ui/text/markdown.ts";
import { type DiffBlock, fileLine, underDiff } from "../../ui/text/diff.ts";
import type { Line, Span } from "../../ui/types.ts";
import type { DiffFile } from "../../client/areas/diffs/types.ts";
import { wordsOf } from "./begun.ts";
import type { Comment } from "./comments.ts";

/** What the bar stands at: a file's own row, a line of its patch, or a comment under that line. */
export interface Mark {
  readonly file: string;
  readonly item: number | null;
  readonly comment: number | null;
}
export interface Row extends Mark {
  readonly line: Line;
  /** Nothing to stand on: empty rows and words of ours. */
  readonly passed?: boolean;
}

export interface FileView {
  readonly file: DiffFile;
  readonly open: boolean;
  readonly block: DiffBlock | null;
  /** In place of the lines: loading, or why there are none. */
  readonly words: string | null;
  readonly comments: ReadonlyMap<number, ReadonlyArray<Comment>>;
  /** Taken out of the commit. */
  readonly out: boolean;
}

const COMMENT_INDENT = 8;

function heading({ file, open, out }: FileView, width: number): Line {
  // Two repositories can have a file of the same name.
  const path = file.repository ? `${file.repository}/${file.path}` : file.path;
  const line = fileLine({ ...file, path, open }, width);
  const tag =
    file.change === "added"
      ? "new  "
      : file.change === "deleted"
        ? "deleted  "
        : file.change === "renamed" && file.additions + file.deletions === 0
          ? "renamed  "
          : "";
  const words = `${out ? "not in the commit  " : ""}${tag}`;
  // The name comes first. The word about it needs room of its own.
  const used = line.spans.reduce((sum, span) => sum + measure(span.text), 0);
  const right = line.right ?? [];
  const taken = right.reduce((sum, span) => sum + measure(span.text), 0);
  const fits = used + taken + measure(words) + 3 <= width;
  const spans: ReadonlyArray<Span> = out
    ? line.spans.map((span, index) => (index === 3 ? { ...span, style: QUIET } : span))
    : line.spans;
  return {
    ...line,
    spans,
    right: words !== "" && (fits || out) ? [{ text: words, style: QUIET }, ...right] : right,
  };
}

function commentLines(comment: Comment, width: number): ReadonlyArray<Line> {
  const inner = createText("", comment.text, { gutter: 0 });
  return underDiff([
    { spans: [{ text: wordsOf(comment), style: { ink: "woke" } }] },
    ...inner.lines(Math.max(10, width - COMMENT_INDENT)),
  ]);
}

export function rowsOfFile(view: FileView, width: number): ReadonlyArray<Row> {
  const { file, open, block, words, comments } = view;
  const at = { file: file.id, item: null, comment: null };
  const rows: Array<Row> = [{ ...at, line: heading(view, width) }];
  if (!open) return rows;
  if (words !== null || block === null) {
    const lines = createText("", words ?? "Loading", { gutter: 8, style: QUIET }).lines(width);
    return [...rows, ...lines.map((line) => ({ ...at, line, passed: true }))];
  }
  const drawn = block.rows(width);
  if (comments.size === 0) {
    for (const { line, item } of drawn) rows.push({ file: file.id, item, comment: null, line });
    return rows;
  }
  drawn.forEach(({ line, item }, index) => {
    rows.push({ file: file.id, item, comment: null, line });
    if (drawn[index + 1]?.item === item) return;
    comments.get(item)?.forEach((comment, number) => {
      for (const each of commentLines(comment, width))
        rows.push({ file: file.id, item, comment: number, line: each });
    });
  });
  return rows;
}

const EMPTY: Line = { spans: [] };

/** Folded files stand close together; an open one has air around it. */
export function joinFiles(
  files: ReadonlyArray<{ readonly view: FileView; readonly rows: ReadonlyArray<Row> }>,
  notes: ReadonlyArray<string>,
  width: number,
): ReadonlyArray<Row> {
  const all: Array<Row> = [];
  for (const note of notes)
    for (const line of paragraph(note, width, { style: { ink: "woke" } }))
      all.push({ file: "", item: null, comment: null, line, passed: true });
  if (notes.length > 0)
    all.push({ file: "", item: null, comment: null, line: EMPTY, passed: true });
  files.forEach(({ view, rows }, index) => {
    if (index > 0 && (view.open || files[index - 1]!.view.open))
      all.push({ file: view.file.id, item: null, comment: null, line: EMPTY, passed: true });
    // One by one: a file can have more rows than a call takes arguments.
    for (const row of rows) all.push(row);
  });
  return all;
}

export interface Place {
  readonly mark: Mark | null;
  readonly top: number;
  /** The other end of several marked lines, in the same file. */
  readonly from: number | null;
}
export const TOP: Place = { mark: null, top: 0, from: null };

const same = (row: Mark, mark: Mark | null) =>
  mark !== null && row.file === mark.file && row.item === mark.item && row.comment === mark.comment;

export const markOf = ({ file, item, comment }: Mark): Mark => ({ file, item, comment });
export const findMark = (rows: ReadonlyArray<Row>, mark: Mark | null): number =>
  rows.findIndex((row) => !row.passed && same(row, mark));

export const clampTop = (top: number, rows: number, height: number) =>
  Math.max(0, Math.min(top, rows - height));

/** The first row of the marked thing and how many it has. */
function extent(rows: ReadonlyArray<Row>, at: number): readonly [start: number, end: number] {
  let end = at + 1;
  while (end < rows.length && !rows[end]!.passed && same(rows[end]!, rows[at]!)) end += 1;
  return [at, end];
}

/** Marks the row and shows it, with a little of what is around it when that needs scrolling. */
export function goTo(
  place: Place,
  rows: ReadonlyArray<Row>,
  height: number,
  at: number,
  show: "near" | "top" = "near",
): Place {
  const row = rows[at];
  if (!row) return place;
  const [start, end] = extent(rows, at);
  const top =
    show === "top" ? start : Math.min(Math.max(place.top, Math.min(start, end - height)), start);
  return { ...place, mark: markOf(row), top: clampTop(top, rows.length, height), from: null };
}

export function step(place: Place, rows: ReadonlyArray<Row>, height: number, by: 1 | -1): Place {
  const now = findMark(rows, place.mark);
  if (now < 0) {
    const first = rows.findIndex((row, index) => index >= place.top && !row.passed);
    return goTo(place, rows, height, Math.max(0, first));
  }
  const [start, end] = extent(rows, now);
  // A line longer than the screen scrolls first.
  if (by > 0 && end > place.top + height && end - start > height)
    return { ...place, top: place.top + 1 };
  if (by < 0 && start < place.top && end - start > height) return { ...place, top: place.top - 1 };
  for (let at = by > 0 ? end : start - 1; at >= 0 && at < rows.length; at += by) {
    const row = rows[at]!;
    if (row.passed) continue;
    // From below, a wrapped line is entered at its first row.
    let first = at;
    while (first > 0 && !rows[first - 1]!.passed && same(rows[first - 1]!, row)) first -= 1;
    return goTo(place, rows, height, first);
  }
  return { ...place, top: by > 0 ? clampTop(Infinity, rows.length, height) : 0 };
}

/** The wheel moves the view and takes the mark along at the edge. */
export function scroll(place: Place, rows: ReadonlyArray<Row>, height: number, by: number): Place {
  const top = clampTop(place.top + by, rows.length, height);
  const now = findMark(rows, place.mark);
  if (now < 0) return { ...place, top };
  const [start, end] = extent(rows, now);
  if (end > top && start < top + height) return { ...place, top };
  const inSight = (row: Row, at: number) => !row.passed && at >= top && at < top + height;
  const row = rows[by > 0 ? rows.findIndex(inSight) : rows.findLastIndex(inSight)];
  return row ? { mark: markOf(row), top, from: null } : { ...place, top };
}

export function turn(place: Place, rows: ReadonlyArray<Row>, height: number, by: 1 | -1): Place {
  const top = clampTop(place.top + by * Math.max(1, height - 2), rows.length, height);
  const inSight = (row: Row, at: number) => !row.passed && at >= top && at < top + height;
  const at =
    top === place.top
      ? by > 0
        ? rows.findLastIndex(inSight)
        : rows.findIndex(inSight)
      : by > 0
        ? rows.findIndex(inSight)
        : rows.findLastIndex(inSight);
  const row = rows[at];
  return row ? { mark: markOf(row), top, from: null } : { ...place, top };
}

/** The next row of a kind, in either direction. */
export function seek(
  rows: ReadonlyArray<Row>,
  from: number,
  by: 1 | -1,
  wanted: (row: Row, at: number) => boolean,
): number {
  for (let at = from + by; at >= 0 && at < rows.length; at += by)
    if (!rows[at]!.passed && wanted(rows[at]!, at)) return at;
  return -1;
}
