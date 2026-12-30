/** Where the parts of the screen are, by its size (docs/design.md, "Layout"). */
import type { Rect } from "../../ui/types.ts";
import type { Settings } from "../settings.ts";
import { NAME } from "../../name.ts";

const SMALLEST = { columns: 40, rows: 10 };
const SIDE_FROM = 110;
const WIDE_FROM = 160;
const SIDE = 42;
const SIDE_WIDE = 56;
const SIDE_NARROW = 38;
const BESIDE = 74;
const LEAST_LIST = 24;
const LEAST_PAGE = 64;

export interface Layout {
  readonly list: Rect | null;
  /** The page, or the one before it when a wide page stands beside. */
  readonly main: Rect | null;
  readonly beside: Rect | null;
  /** Columns of the upright lines between them. */
  readonly dividers: ReadonlyArray<number>;
}

export const tooSmall = (columns: number, rows: number) =>
  columns < SMALLEST.columns || rows < SMALLEST.rows
    ? `${NAME} needs ${SMALLEST.columns}x${SMALLEST.rows}, this is ${columns}x${rows}`
    : null;

/** Below this many rows the title has no rule under it and sheets have no empty row. */
export const isSmall = (rows: number) => rows < 20;

export const besideFits = (columns: number) => columns >= WIDE_FROM;
export const listFits = (columns: number) => columns >= SIDE_FROM;

export function listWidth(columns: number, wanted: number | null): number {
  const width = wanted ?? (columns >= WIDE_FROM ? SIDE_WIDE : SIDE);
  return Math.max(LEAST_LIST, Math.min(width, columns - LEAST_PAGE));
}

export function layoutOf(
  columns: number,
  rows: number,
  settings: Settings,
  now: {
    /** The keys are in the list. */
    readonly inList: boolean;
    readonly wide: boolean;
    readonly full: boolean;
    /** There is a page before the wide one. */
    readonly before: boolean;
  },
): Layout {
  const height = rows - 1;
  const part = (x: number, width: number): Rect => ({ x, y: 0, width, height });
  const whole = part(0, columns);
  const side = listFits(columns) && !settings.listHidden;
  if (now.full || (now.wide && !now.inList && columns < WIDE_FROM))
    return { list: null, main: whole, beside: null, dividers: [] };
  if (now.wide && columns >= WIDE_FROM && (now.before || side)) {
    const list = side ? SIDE_NARROW : 0;
    const from = list > 0 ? list + 1 : 0;
    const main = now.before ? BESIDE : 0;
    const x = from + main + (main > 0 ? 1 : 0);
    return {
      list: list > 0 ? part(0, list) : null,
      main: main > 0 ? part(from, main) : null,
      beside: part(x, columns - x),
      dividers: [...(list > 0 ? [list] : []), ...(main > 0 ? [from + main] : [])],
    };
  }
  if (!side)
    return now.inList
      ? { list: whole, main: null, beside: null, dividers: [] }
      : { list: null, main: whole, beside: null, dividers: [] };
  const list = listWidth(columns, settings.listWidth);
  return {
    list: part(0, list),
    main: part(list + 1, columns - list - 1),
    beside: null,
    dividers: [list],
  };
}
