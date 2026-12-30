/**
 * The reading page: a column of parts to scroll through. It keeps its place while something is added below or changes
 * above, and follows the end while it is there. Pure state; `drawReading` draws it.
 */
import { icon } from "../icons.ts";
import type { Block, Line, Surface } from "../types.ts";

export interface Part {
  readonly block: Block;
  /** Without the empty row before it. For lines that belong to the part above. */
  readonly tight?: boolean;
  /** False for what cannot be marked. */
  readonly markable?: boolean;
  /** `n` and `p` stop here. */
  readonly stop?: boolean;
  readonly onClick?: () => void;
}

export interface ReadingState {
  readonly mark: string | null;
  /** Shows the end and stays there when something is added. */
  readonly follow: boolean;
  /** The part at the top of the screen and how many of its rows are above it. The empty row before it is -1. */
  readonly anchor: { readonly key: string; readonly offset: number } | null;
}
export const AT_END: ReadingState = { mark: null, follow: true, anchor: null };
export const AT_START: ReadingState = { mark: null, follow: false, anchor: null };

const WHEEL_ROWS = 3;

/** Blocks keep their own rows for a width, so asking again costs nothing. */
const linesOf = (block: Block, width: number): ReadonlyArray<Line> => block.lines(width);

export interface Measured {
  readonly parts: ReadonlyArray<Part>;
  /** The first row of each part, and where the last one ends. */
  readonly starts: ReadonlyArray<number>;
  readonly heights: ReadonlyArray<number>;
  readonly total: number;
  readonly width: number;
  readonly height: number;
}

export function measureParts(parts: ReadonlyArray<Part>, width: number, height: number): Measured {
  const starts: Array<number> = [];
  const heights: Array<number> = [];
  let total = 0;
  parts.forEach((part, index) => {
    const { length } = linesOf(part.block, width);
    if (index > 0 && !part.tight && length > 0) total += 1;
    starts.push(total);
    heights.push(length);
    total += length;
  });
  return { parts, starts, heights, total, width, height: Math.max(1, height) };
}

const lastTop = (all: Measured) => Math.max(0, all.total - all.height);
const indexOf = (all: Measured, key: string | null | undefined) =>
  key == null ? -1 : all.parts.findIndex((part) => part.block.key === key);

export function topOf(state: ReadingState, all: Measured): number {
  if (state.follow) return lastTop(all);
  const index = indexOf(all, state.anchor?.key);
  const top = index < 0 ? 0 : all.starts[index]! + (state.anchor?.offset ?? 0);
  return Math.max(0, Math.min(top, lastTop(all)));
}

/** The state with this row at the top. At the end it follows again, but only by a step of the person. */
export function scrollTo(state: ReadingState, all: Measured, wanted: number): ReadingState {
  const top = Math.max(0, Math.min(wanted, lastTop(all)));
  let index = all.starts.findLastIndex((start) => start <= top);
  if (index < 0) index = 0;
  const part = all.parts[index];
  return {
    ...state,
    follow: top >= lastTop(all),
    anchor: part ? { key: part.block.key, offset: top - all.starts[index]! } : null,
  };
}

const canMark = (part: Part | undefined) => part !== undefined && part.markable !== false;

/** The marked part, or the last one in sight when the marked one is gone. */
export function markedIndex(state: ReadingState, all: Measured): number {
  const index = indexOf(all, state.mark);
  if (index >= 0) return index;
  const bottom = topOf(state, all) + all.height;
  return all.parts.findLastIndex((part, at) => canMark(part) && all.starts[at]! < bottom);
}

/** The wheel moves the view and takes the mark along at the edge. */
export function scrollBy(state: ReadingState, all: Measured, by: number): ReadingState {
  const moved = scrollTo(state, all, topOf(state, all) + by);
  const marked = indexOf(all, state.mark);
  if (marked < 0) return moved;
  const top = topOf(moved, all);
  const inSight = (part: Part | undefined, at: number) =>
    canMark(part) && all.starts[at]! + all.heights[at]! > top && all.starts[at]! < top + all.height;
  if (inSight(all.parts[marked], marked)) return moved;
  const next = by > 0 ? all.parts.findIndex(inSight) : all.parts.findLastIndex(inSight);
  return next < 0 ? moved : { ...moved, mark: all.parts[next]!.block.key };
}

/** Marks a part and scrolls no further than needed to show it, its beginning first. */
export function markPart(state: ReadingState, all: Measured, index: number): ReadingState {
  const part = all.parts[index];
  if (!part) return state;
  const top = topOf(state, all);
  const start = all.starts[index]!;
  const end = start + all.heights[index]!;
  const marked = { ...state, mark: part.block.key };
  if (start < top) return scrollTo(marked, all, start);
  if (end <= top + all.height) return marked;
  return scrollTo(marked, all, Math.min(start, end - all.height));
}

/** Up and down. What is longer than the screen scrolls first. */
export function step(state: ReadingState, all: Measured, by: 1 | -1): ReadingState {
  const index = markedIndex(state, all);
  if (index < 0) return scrollBy(state, all, by);
  const top = topOf(state, all);
  const start = all.starts[index]!;
  const end = start + all.heights[index]!;
  const marked = { ...state, mark: all.parts[index]!.block.key };
  if (start >= top + all.height || end <= top) return markPart(marked, all, index);
  if (by > 0 && end > top + all.height) return scrollTo(marked, all, top + 1);
  if (by < 0 && start < top) return scrollTo(marked, all, top - 1);
  let next = index + by;
  while (next >= 0 && next < all.parts.length && !canMark(all.parts[next])) next += by;
  if (next < 0) return scrollTo(marked, all, 0);
  if (next >= all.parts.length) return scrollTo(marked, all, lastTop(all));
  const target = all.starts[next]!;
  // A long part comes in row by row from the side it is entered.
  if (all.heights[next]! > all.height) {
    const edge = by > 0 ? target : target + all.heights[next]! - all.height;
    return scrollTo({ ...marked, mark: all.parts[next]!.block.key }, all, edge);
  }
  return markPart(marked, all, next);
}

export function turnPage(state: ReadingState, all: Measured, by: 1 | -1): ReadingState {
  const moved = scrollBy(state, all, by * Math.max(1, all.height - 2));
  const top = topOf(moved, all);
  const fits = (part: Part, at: number) =>
    canMark(part) && all.starts[at]! + all.heights[at]! > top && all.starts[at]! < top + all.height;
  const index = by > 0 ? all.parts.findLastIndex(fits) : all.parts.findIndex(fits);
  return index < 0 ? moved : { ...moved, mark: all.parts[index]!.block.key };
}

export const toStart = (state: ReadingState, all: Measured): ReadingState => {
  const first = all.parts.findIndex(canMark);
  return scrollTo({ ...state, mark: all.parts[first]?.block.key ?? null }, all, 0);
};
export const toEnd = (_state: ReadingState, all: Measured): ReadingState => ({
  ...AT_END,
  mark: all.parts.findLast(canMark)?.block.key ?? null,
});

/** The next or previous part that matters, or the same state when there is none. */
export function jump(state: ReadingState, all: Measured, by: 1 | -1): ReadingState {
  const from = markedIndex(state, all);
  const matters = (part: Part, index: number) =>
    part.stop === true && (by > 0 ? index > from : index < from);
  const index = by > 0 ? all.parts.findIndex(matters) : all.parts.findLastIndex(matters);
  if (index < 0) return state;
  return scrollTo({ ...state, mark: all.parts[index]!.block.key }, all, all.starts[index]!);
}

export interface Seen {
  readonly above: number;
  readonly below: number;
}

export function drawReading(
  surface: Surface,
  state: ReadingState,
  all: Measured,
  options: {
    readonly focused: boolean;
    /** A conversation sits on the box below it. Everything else starts at the top. */
    readonly align: "top" | "bottom";
    readonly onWheel: (rows: number) => void;
    readonly onMark: (key: string) => void;
  },
): Seen {
  const { focused, align, onWheel, onMark } = options;
  const { width, height } = surface;
  const top = topOf(state, all);
  const shift = align === "bottom" ? Math.max(0, height - all.total) : 0;
  const marked = focused ? markedIndex(state, all) : -1;
  surface.selectable({ x: 0, y: 0, width, height });
  surface.hit({ x: 0, y: 0, width, height }, (event) => {
    if (event.action === "wheel-up") onWheel(-WHEEL_ROWS);
    else if (event.action === "wheel-down") onWheel(WHEEL_ROWS);
    else return false;
    return true;
  });
  let index = all.starts.findLastIndex((start) => start <= top);
  for (index = Math.max(0, index); index < all.parts.length; index += 1) {
    const start = all.starts[index]! - top + shift;
    if (start >= height) break;
    const part = all.parts[index]!;
    const lines = linesOf(part.block, width);
    for (let at = Math.max(0, -start); at < lines.length && start + at < height; at += 1) {
      surface.line(start + at, lines[at]!);
      if (index === marked) surface.text(0, start + at, [icon("bar")]);
    }
    surface.hit({ x: 0, y: start, width, height: lines.length }, (event) => {
      if (event.action !== "press" || event.button !== "left") return false;
      onMark(part.block.key);
      part.onClick?.();
      return true;
    });
  }
  return { above: top, below: Math.max(0, all.total - top - height) };
}
