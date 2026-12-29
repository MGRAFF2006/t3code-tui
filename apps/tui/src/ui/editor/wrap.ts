/** Soft wrap by words. Returns where each screen row starts; spaces at the end of a row hang over the edge. */
import { measure } from "../text/cells.ts";
import { cellsOf, nextStop, PIECE } from "./cells.ts";
import type { Piece } from "./document.ts";

const TAB = 4;
const PLAIN = /^[\x20-\x7e]*$/;
const NOT_FIRST = /^[、。，．：；！？）］｝」』】〉》〕ー々…]/;
const NOT_LAST = /^[（［｛「『【〈《〔]/;

/** Cells of the grapheme at `column`; a piece never gets wider than the row. */
export function cellsAt(
  cluster: string,
  piece: Piece | undefined,
  column: number,
  width: number,
): number {
  if (cluster === PIECE) return Math.min(width, Math.max(1, measure(piece?.label ?? "")));
  return cluster === "\t" ? TAB - (column % TAB) : cellsOf(cluster);
}

function wrapPlain(line: string, width: number): Array<number> {
  const starts = [0];
  for (let start = 0; line.length - start > width;) {
    let next = start + width;
    if (line[next] === " ") {
      while (line[next] === " ") next += 1;
      if (next === line.length) break;
    } else {
      // Within the row only: in a text without spaces the search would go back to its beginning every time.
      const space = line.slice(start, next).lastIndexOf(" ");
      if (space !== -1) next = start + space + 1;
    }
    starts.push(next);
    start = next;
  }
  return starts;
}

export function wrapLine(
  line: string,
  pieces: ReadonlyArray<Piece>,
  width: number,
): ReadonlyArray<number> {
  if (PLAIN.test(line)) return wrapPlain(line, width);
  const starts = [0];
  let rowStart = 0;
  let column = 0;
  let breakAt = 0;
  /** Cells since `breakAt`, so going back to it needs no second look. */
  let sinceBreak = 0;
  let pieceIndex = 0;
  let before = "";
  let beforeWide = false;
  for (let at = 0; at < line.length;) {
    const end = nextStop(line, at);
    const cluster = line.slice(at, end);
    const space = cluster === " " || cluster === "\t";
    const piece = cluster === PIECE ? pieces[pieceIndex++] : undefined;
    let cells = cellsAt(cluster, piece, column, width);
    const wide = piece === undefined && cells === 2;
    const canBreak =
      before === " " ||
      before === "\t" ||
      ((wide || beforeWide) && !NOT_FIRST.test(cluster) && !NOT_LAST.test(before));
    if (canBreak) {
      breakAt = at;
      sinceBreak = 0;
    }
    if (!space && column + cells > width && at > rowStart) {
      if (breakAt <= rowStart || sinceBreak + cells > width) {
        breakAt = at;
        sinceBreak = 0;
      }
      rowStart = breakAt;
      starts.push(rowStart);
      column = sinceBreak;
      cells = cellsAt(cluster, piece, column, width);
    }
    column += cells;
    sinceBreak += cells;
    before = cluster;
    beforeWide = wide;
    at = end;
  }
  return starts;
}
