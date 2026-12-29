/**
 * Selecting text with the mouse. Works on the cells of the screen, so it copies what a person sees, minus decoration.
 * Rows are remembered while they scroll by, and found again by their text, so the selection may be longer than the screen.
 */
import type { MouseEvent } from "../../term/types.ts";
import type { Rect } from "../types.ts";
import { type Grid, glyphText, REST } from "./grid.ts";
import { PAPER, styleNumber } from "./style.ts";

/** What `Surface.line` knows about a row and its cells do not show. Columns of the screen. */
export interface RowInfo {
  readonly y: number;
  readonly x: number;
  readonly gutter: number;
  /** Behind the text, before what stands at the right. */
  readonly end: number;
  readonly wrapped: boolean | "space";
  readonly second?: { readonly at: number; readonly gutter: number; readonly end: number };
}

interface Row {
  /** Text per cell of the area, empty for the second half of a wide character. */
  readonly cells: ReadonlyArray<string>;
  /** Where text begins and ends, for one or two texts side by side. */
  readonly parts: ReadonlyArray<{ readonly from: number; readonly to: number }>;
  /** Where the second text begins, with its decoration. */
  readonly middle: number;
  readonly wrapped: boolean | "space";
}

interface Point {
  readonly row: number;
  readonly column: number;
}

interface Range {
  readonly from: Point;
  /** The column behind the last one. */
  readonly to: Point;
}

const SELECTED = styleNumber({ paper: "selected" });
/** Double click takes everything between these, so that paths and addresses stay whole. */
const SEPARATOR = /[\s"'`()[\]{}<>|│,;:]/u;

const isBefore = (one: Point, other: Point) =>
  one.row < other.row || (one.row === other.row && one.column < other.column);
const clamp = (value: number, least: number, most: number) =>
  Math.max(least, Math.min(most, value));

export const contains = (rect: Rect, x: number, y: number) =>
  x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;

export class Selection {
  private area: Rect;
  private readonly areaIndex: number;
  /** Rows of the page by a number of our own. The row at the top of the area is `base`. */
  private readonly rows = new Map<number, Row>();
  private base = 0;
  private readonly side: number;
  private readonly unit: "cell" | "word" | "line";
  private readonly start: Point;
  private pointer: { readonly x: number; readonly y: number } | null;
  private end: Point;

  constructor(
    grid: Grid,
    infos: ReadonlyArray<RowInfo>,
    areas: ReadonlyArray<Rect>,
    areaIndex: number,
    press: MouseEvent,
  ) {
    this.area = areas[areaIndex]!;
    this.areaIndex = areaIndex;
    this.remember(this.read(grid, infos));
    this.unit = press.clicks === 2 ? "word" : press.clicks >= 3 ? "line" : "cell";
    this.start = this.pointAt(press.x, press.y);
    this.end = this.start;
    this.pointer = null;
    const middle = this.rows.get(this.start.row)?.middle ?? Number.POSITIVE_INFINITY;
    this.side = this.start.column >= middle ? 1 : 0;
  }

  /** The pointer moved with the button held. */
  drag(x: number, y: number): void {
    this.pointer = { x, y };
    this.end = this.pointAt(x, y);
  }

  release(): void {
    this.pointer = null;
  }

  /** -1 or 1 if the pointer is beyond the top or bottom of the text, which should then scroll. */
  scrolls(screenHeight: number): -1 | 0 | 1 {
    const { area, pointer } = this;
    if (pointer === null) return 0;
    if (pointer.y < area.y || (pointer.y === 0 && area.y === 0)) return -1;
    const bottom = area.y + area.height;
    return pointer.y >= bottom || (pointer.y === screenHeight - 1 && bottom === screenHeight)
      ? 1
      : 0;
  }

  /** Marks the selected cells of a new frame. False if its text can no longer be found there. */
  apply(grid: Grid, infos: ReadonlyArray<RowInfo>, areas: ReadonlyArray<Rect>): boolean {
    const area = areas[this.areaIndex];
    if (area === undefined || area.x !== this.area.x || area.width !== this.area.width)
      return false;
    const shown = this.follow(area, this.read(grid, infos, area));
    if (!shown) return false;
    if (this.pointer !== null) this.end = this.pointAt(this.pointer.x, this.pointer.y);
    const range = this.range();
    for (let y = 0; y < area.height; y++) {
      const columns = this.columnsOf(this.base + y, range);
      if (columns === null) continue;
      const at = (area.y + y) * grid.width + area.x;
      for (let x = columns.from; x < columns.to; x++)
        grid.styles[at + x] = (grid.styles[at + x]! & ~PAPER) | SELECTED;
    }
    return true;
  }

  text(): string {
    const range = this.range();
    let out = "";
    let isFirst = true;
    for (let index = range.from.row; index <= range.to.row; index++) {
      const row = this.rows.get(index);
      if (row === undefined) continue;
      const columns = this.columnsOf(index, range);
      const joins = row.wrapped !== false && !isFirst;
      if (columns === null && joins) continue;
      const text = columns === null ? "" : row.cells.slice(columns.from, columns.to).join("");
      // Spaces before a break belong to the text only if the row goes on directly.
      if (!isFirst && !(joins && row.wrapped === true)) out = out.replace(/ +$/, "");
      if (!isFirst) out += joins ? (row.wrapped === "space" ? " " : "") : "\n";
      out += text;
      isFirst = false;
    }
    return out.trimEnd();
  }

  private pointAt(x: number, y: number): Point {
    const { area } = this;
    return {
      row: this.base + clamp(y - area.y, 0, area.height - 1),
      column: clamp(x - area.x, 0, area.width - 1),
    };
  }

  private read(grid: Grid, infos: ReadonlyArray<RowInfo>, area = this.area): Array<Row> {
    const known = new Map<number, RowInfo>();
    for (const info of infos)
      if (contains(area, Math.max(info.x, area.x), info.y) && info.x < area.x + area.width)
        known.set(info.y, info);
    return Array.from({ length: area.height }, (_, i) => {
      const y = area.y + i;
      const cells: Array<string> = [];
      for (let x = area.x; x < area.x + area.width; x++) {
        const glyph = grid.glyphs[y * grid.width + x]!;
        cells.push(glyph === REST ? "" : glyphText(glyph));
      }
      const info = known.get(y);
      const last = cells.findLastIndex((cell) => cell !== " ") + 1;
      const part = (from: number, to: number) => ({
        from: clamp(from - area.x, 0, area.width),
        to: clamp(to - area.x, 0, area.width),
      });
      const parts =
        info === undefined ? [{ from: 0, to: last }] : [part(info.x + info.gutter, info.end)];
      if (info?.second !== undefined)
        parts.push(part(info.x + info.second.at + info.second.gutter, info.second.end));
      const middle =
        info?.second === undefined ? Number.POSITIVE_INFINITY : info.x + info.second.at - area.x;
      return { cells, parts, middle, wrapped: info?.wrapped ?? false };
    });
  }

  private remember(rows: ReadonlyArray<Row>): void {
    rows.forEach((row, i) => this.rows.set(this.base + i, row));
  }

  /** Finds out how far the page has moved: most rows that are still there have to agree. */
  private follow(area: Rect, rows: ReadonlyArray<Row>): boolean {
    const places = new Map<string, Array<number>>();
    const textOf = (row: Row) => row.cells.slice(row.parts[0]!.from).join("").trim();
    for (const [index, row] of this.rows) {
      const text = textOf(row);
      if (text !== "") places.set(text, [...(places.get(text) ?? []), index]);
    }
    const votes = new Map<number, number>();
    let filled = 0;
    rows.forEach((row, i) => {
      const text = textOf(row);
      if (text !== "") filled++;
      for (const index of places.get(text) ?? [])
        votes.set(index - i, (votes.get(index - i) ?? 0) + 1);
    });
    let base = this.base;
    let most = votes.get(base) ?? 0;
    for (const [candidate, count] of votes) if (count > most) [base, most] = [candidate, count];
    if (most === 0 && filled > 0 && places.size > 0) return false;
    this.base = base;
    this.area = area;
    this.remember(rows);
    return true;
  }

  private range(): Range {
    const [first, last] = isBefore(this.end, this.start)
      ? [this.end, this.start]
      : [this.start, this.end];
    if (this.unit === "line")
      return {
        from: { row: this.lineEdge(first.row, -1), column: 0 },
        to: { row: this.lineEdge(last.row, 1), column: this.area.width },
      };
    if (this.unit === "word") return { from: this.wordEdge(first, -1), to: this.wordEdge(last, 1) };
    return { from: first, to: { row: last.row, column: last.column + 1 } };
  }

  /** The first or last row of a line that wraps. */
  private lineEdge(row: number, by: -1 | 1): number {
    const goesOn = (index: number) => {
      const next = this.rows.get(by < 0 ? index : index + 1);
      return next !== undefined && next.wrapped !== false && this.rows.has(index + by);
    };
    let edge = row;
    while (goesOn(edge)) edge += by;
    return edge;
  }

  private wordEdge(point: Point, by: -1 | 1): Point {
    let { row, column } = point;
    const isPart = (cells: ReadonlyArray<string>, at: number) =>
      cells[at] !== undefined && !SEPARATOR.test(cells[at] === "" ? "x" : cells[at]);
    const start = this.rows.get(row);
    const inWord = start !== undefined && isPart(start.cells, column);
    for (;;) {
      const current = this.rows.get(row);
      const part = current?.parts[this.side];
      if (current === undefined || part === undefined || !inWord) break;
      const next = column + by;
      if (next >= part.from && next < part.to) {
        if (!isPart(current.cells, next)) break;
        column = next;
        continue;
      }
      // A long path goes on in the next row.
      const other = this.rows.get(row + by);
      const joint = by < 0 ? current.wrapped : other?.wrapped;
      const there = other?.parts[this.side];
      if (joint !== true || other === undefined || there === undefined) break;
      const at = by < 0 ? there.to - 1 : there.from;
      if (!isPart(other.cells, at)) break;
      row += by;
      column = at;
    }
    return { row, column: by < 0 ? column : column + 1 };
  }

  /** The selected columns of a row without its decoration, or null if there are none. */
  private columnsOf(index: number, { from, to }: Range): { from: number; to: number } | null {
    const row = this.rows.get(index);
    const part = row?.parts[this.side];
    if (row === undefined || part === undefined || index < from.row || index > to.row) return null;
    let first = Math.max(part.from, index === from.row ? from.column : 0);
    let last = Math.min(part.to, index === to.row ? to.column : Number.POSITIVE_INFINITY);
    // Both halves of a wide character, or none.
    if (row.cells[first] === "" && first > part.from) first--;
    if (row.cells[last] === "" && last < part.to) last++;
    return first < last ? { from: first, to: last } : null;
  }
}
