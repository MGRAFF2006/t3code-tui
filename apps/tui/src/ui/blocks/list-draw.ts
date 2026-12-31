import { icon } from "../icons.ts";
import { measure } from "../text/cells.ts";
import type { Span, Style, Surface } from "../types.ts";
import {
  type Arranged,
  type Fold,
  type Item,
  type ListState,
  markable,
  pinnedHeight,
  type Row,
  visibleRows,
} from "./list.ts";
import { noteMark } from "./marks.ts";
import { INDENT, quiet, QUIET } from "./text.ts";

export interface ColumnSpec {
  /** Without a width the column is as wide as its longest text, and right-aligned. */
  readonly width?: number;
  /** Goes after the others when space runs out. */
  readonly stays?: boolean;
}

const GAP = 2;
/** A title keeps this much before a column has to go. */
const TITLE = 29;
const WHEEL_ROWS = 3;

interface Placed {
  readonly index: number;
  readonly x: number;
  readonly width: number;
  readonly right: boolean;
}

/** Columns from the right edge. When space runs out they go from the left, never the last one, and those that stay late. */
function placeColumns(
  width: number,
  specs: ReadonlyArray<ColumnSpec>,
  rows: ReadonlyArray<Item | null>,
): { readonly columns: ReadonlyArray<Placed>; readonly title: number } {
  const cellsOf = specs.map((spec, index) => {
    // One that says nothing in any row takes no room.
    const isEmpty =
      spec.width === undefined &&
      rows.every((row) => row?.kind !== "row" || (row.columns[index]?.text ?? "") === "");
    if (isEmpty) return null;
    let cells = spec.width ?? 3;
    if (spec.width === undefined)
      for (const row of rows)
        if (row?.kind === "row") cells = Math.max(cells, measure(row.columns[index]?.text ?? ""));
    return cells;
  });
  let kept = specs.flatMap((_, index) => (cellsOf[index] === null ? [] : [index]));
  const titleOf = () =>
    kept.reduce((left, index) => left - cellsOf[index]! - GAP, width - 1) - INDENT;
  while (kept.length > 1 && titleOf() < TITLE) {
    const gone = kept.slice(0, -1).find((index) => specs[index]!.stays !== true) ?? kept[0]!;
    kept = kept.filter((index) => index !== gone);
  }
  const columns: Array<Placed> = [];
  let end = width - 1;
  for (const index of kept.toReversed()) {
    const cells = cellsOf[index]!;
    const x = end - cells;
    columns.push({ index, x, width: cells, right: specs[index]!.width === undefined });
    end = x - GAP;
  }
  return { columns, title: end - INDENT };
}

export interface DrawList {
  readonly list: Arranged;
  readonly state: ListState;
  readonly columns: ReadonlyArray<ColumnSpec>;
  /** The keys go here, so the mark is shown. */
  readonly focused: boolean;
  /** The row whose page is open beside the list, or that a sheet over it is about. */
  readonly open?: string | null;
  readonly onClick: (key: string) => void;
  readonly onWheel: (rows: number) => void;
  /** `1 needs you` for the rows out of sight that call. */
  readonly callingWords: (rows: number) => string;
}

export interface Hidden {
  readonly above: number;
  /** Of those above, the rows that call. */
  readonly calling: number;
}

const count = (items: ReadonlyArray<Item | null>) => ({
  lines: items.filter((item) => item !== null).length,
  calling: items.filter((item) => item?.kind === "row" && item.calls).length,
});

/** Returns what is hidden above. What is hidden below the list says itself. */
export function drawList(surface: Surface, options: DrawList): Hidden {
  const { list, state, focused, onClick, onWheel } = options;
  const calls = (rows: number): ReadonlyArray<Span> =>
    rows === 0
      ? []
      : [quiet(", "), { text: options.callingWords(rows), style: { ink: "needs", bold: true } }];
  const { width, height } = surface;
  if (focused) noteMark(state.mark, () => markable(list));
  const visible = visibleRows(list, height);
  const shown = list.body.slice(state.top, state.top + visible);
  const { columns, title } = placeColumns(width, options.columns, list.body);
  surface.hit({ x: 0, y: 0, width, height }, (event) => {
    if (event.action === "wheel-up") onWheel(-WHEEL_ROWS);
    else if (event.action === "wheel-down") onWheel(WHEEL_ROWS);
    else return false;
    return true;
  });
  const clickable = (key: string, x: number, y: number, cells: number) =>
    surface.hit({ x, y, width: cells, height: 1 }, (event) => {
      if (event.action !== "press" || event.button !== "left") return false;
      onClick(key);
      return true;
    });

  const drawFold = (fold: Fold, x: number, y: number, cells: number) => {
    const marked = focused && fold.key === state.mark;
    if (marked) surface.paint({ x, y, width: cells, height: 1 }, { paper: "marked" });
    if (marked) surface.text(x, y, [icon("bar")]);
    else if (fold.key === options.open) surface.text(x, y, [icon("bar", QUIET)]);
    surface.text(fold.inner ? INDENT : x + 1, y, [
      icon(fold.open ? "open" : "closed"),
      { text: ` ${fold.label}`, style: fold.ink ? { ink: fold.ink } : marked ? {} : QUIET },
      ...(fold.words ?? []),
    ]);
    clickable(fold.key, x, y, cells);
  };
  const drawRow = (row: Row, y: number) => {
    const marked = focused && row.key === state.mark;
    const open = row.key === options.open;
    if (marked) surface.paint({ x: 0, y, width, height: 1 }, { paper: "marked" });
    if (marked) surface.text(0, y, [icon("bar")]);
    else if (open && !focused) surface.text(0, y, [icon("bar", QUIET)]);
    if (row.icon) surface.text(1, y, [row.icon]);
    const style: Style =
      row.tone === "loud" ? { bold: true } : row.tone === "quiet" && !marked && !open ? QUIET : {};
    surface.text(
      INDENT,
      y,
      [{ text: row.title, style }, ...(row.note ? [quiet(`  ${row.note}`)] : [])],
      undefined,
      title,
    );
    for (const column of columns) {
      const span: Span = row.columns[column.index] ?? { text: "" };
      const x = column.right ? column.x + column.width - measure(span.text) : column.x;
      surface.text(x, y, [span], undefined, column.width);
    }
    clickable(row.key, 0, y, width);
  };

  shown.forEach((item, y) => {
    if (item === null) return;
    if (item.kind === "row") drawRow(item, y);
    else if (item.kind === "fold") drawFold(item, 0, y, width);
    else surface.text(INDENT, y, item.text, QUIET);
  });
  const below = count(list.body.slice(state.top + visible));
  if (below.lines > 0)
    surface.text(INDENT, shown.length, [quiet(`↓ ${below.lines} more`), ...calls(below.calling)]);
  const pinned = pinnedHeight(list, height);
  if (pinned > 0) {
    let x = 0;
    for (const fold of list.pinned) {
      const cells = INDENT + measure(fold.label) + 1;
      drawFold(fold, x, shown.length + pinned - 1, cells);
      x += cells + 1;
    }
  }
  const above = count(list.body.slice(0, state.top));
  return { above: above.lines, calling: above.calling };
}
