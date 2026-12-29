/** Which part of the text stands on which screen row, and which cell belongs to which character. */
import { nextStop, PIECE } from "./cells.ts";
import { type Document, pieceAt, type Piece, piecesBefore } from "./document.ts";
import { cellsAt, wrapLine } from "./wrap.ts";

export interface Layout {
  readonly width: number;
  readonly rows: number;
  /** Per line: text with the labels of its pieces, where it starts, its first screen row, where its rows start. */
  readonly keys: ReadonlyArray<string>;
  readonly lines: ReadonlyArray<string>;
  readonly lineStarts: ReadonlyArray<number>;
  readonly firstRows: ReadonlyArray<number>;
  readonly wraps: ReadonlyArray<ReadonlyArray<number>>;
}

export interface Row {
  readonly start: number;
  readonly end: number;
  /** The line goes on in the next row. */
  readonly soft: boolean;
}

export interface Place {
  readonly at: number;
  /** At a soft wrap: the end of the upper row, not the start of the lower one. */
  readonly rowEnd: boolean;
}

const known = new WeakMap<Document, Layout>();
/** Most layouts differ from the one before in a single line. */
let latest: Layout | null = null;

export function layoutOf(document: Document, width: number): Layout {
  const found = known.get(document);
  if (found?.width === width) return found;
  const lines = document.text.split("\n");
  const keys = document.pieces.length === 0 ? lines : keysOf(lines, document.pieces);
  const old = latest?.width === width ? latest : null;
  let same = 0;
  while (old !== null && same < keys.length && keys[same] === old.keys[same]) same += 1;
  const shift = (old?.keys.length ?? 0) - keys.length;
  let tail = keys.length;
  while (
    old !== null &&
    tail > same &&
    tail + shift > same &&
    keys[tail - 1] === old.keys[tail - 1 + shift]
  )
    tail -= 1;

  const wraps: Array<ReadonlyArray<number>> = [];
  const lineStarts: Array<number> = [];
  const firstRows: Array<number> = [];
  let at = 0;
  let rows = 0;
  let piece = 0;
  lines.forEach((line, index) => {
    const count = document.pieces.length === 0 ? 0 : piecesBefore(line, line.length);
    const reused =
      old === null
        ? undefined
        : index < same
          ? old.wraps[index]
          : index >= tail
            ? old.wraps[index + shift]
            : undefined;
    const wrap = reused ?? wrapLine(line, document.pieces.slice(piece, piece + count), width);
    wraps.push(wrap);
    lineStarts.push(at);
    firstRows.push(rows);
    at += line.length + 1;
    rows += wrap.length;
    piece += count;
  });
  const layout: Layout = { width, rows, keys, lines, lineStarts, firstRows, wraps };
  known.set(document, layout);
  latest = layout;
  return layout;
}

function keysOf(lines: ReadonlyArray<string>, pieces: ReadonlyArray<Piece>) {
  let index = 0;
  return lines.map((line) =>
    line.includes(PIECE)
      ? line.replaceAll(PIECE, () => `${PIECE}${pieces[index++]?.label ?? ""}\n`)
      : line,
  );
}

/** Index of the last value that is not greater. */
function lastUpTo(values: ReadonlyArray<number>, value: number): number {
  let low = 0;
  let high = values.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >>> 1;
    if ((values[middle] ?? 0) <= value) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function rowOf(layout: Layout, { at, rowEnd }: Place): number {
  const line = lastUpTo(layout.lineStarts, at);
  const offset = at - (layout.lineStarts[line] ?? 0);
  const wrap = layout.wraps[line] ?? [0];
  const row = lastUpTo(wrap, offset);
  const first = layout.firstRows[line] ?? 0;
  return first + (rowEnd && row > 0 && wrap[row] === offset ? row - 1 : row);
}

export function rowAt(layout: Layout, row: number): Row {
  const line = lastUpTo(layout.firstRows, row);
  const lineStart = layout.lineStarts[line] ?? 0;
  const wrap = layout.wraps[line] ?? [0];
  const index = row - (layout.firstRows[line] ?? 0);
  const next = wrap[index + 1];
  return {
    start: lineStart + (wrap[index] ?? 0),
    end: lineStart + (next ?? layout.lines[line]?.length ?? 0),
    soft: next !== undefined,
  };
}

export const lineStart = (text: string, at: number) =>
  at === 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1;
export const lineEnd = (text: string, at: number) => {
  const end = text.indexOf("\n", at);
  return end === -1 ? text.length : end;
};

export interface Cell {
  readonly start: number;
  readonly end: number;
  readonly column: number;
  readonly cells: number;
  readonly text: string;
  readonly piece: Piece | null;
}

/** The characters of a row that can be seen. Spaces hanging over the edge are left out. */
export function cellsOfRow(document: Document, layout: Layout, row: Row): ReadonlyArray<Cell> {
  const found: Array<Cell> = [];
  let column = 0;
  for (let start = row.start; start < row.end && column < layout.width;) {
    const end = nextStop(document.text, start);
    const text = document.text.slice(start, end);
    const piece = text === PIECE ? pieceAt(document, start) : null;
    const cells = Math.min(
      layout.width - column,
      cellsAt(text, piece ?? undefined, column, layout.width),
    );
    found.push({ start, end, column, cells, text, piece });
    column += cells;
    start = end;
  }
  return found;
}

export function columnOf(document: Document, layout: Layout, place: Place): number {
  const row = rowAt(layout, rowOf(layout, place));
  let column = 0;
  for (const cell of cellsOfRow(document, layout, row)) {
    if (cell.start >= place.at) return cell.column;
    column = cell.column + cell.cells;
  }
  return column;
}

/** The place a cell belongs to: its character, for a piece the nearer side, and the end of the row past the text. */
export function placeAt(document: Document, layout: Layout, row: number, column: number): Place {
  const range = rowAt(layout, row);
  for (const cell of cellsOfRow(document, layout, range)) {
    if (column >= cell.column + cell.cells) continue;
    const far = cell.piece !== null && column - cell.column >= cell.cells / 2;
    if (!far) return { at: cell.start, rowEnd: false };
    return { at: cell.end, rowEnd: range.soft && cell.end === range.end };
  }
  return { at: range.end, rowEnd: range.soft };
}
