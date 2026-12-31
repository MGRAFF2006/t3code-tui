/**
 * The reading page: a column of parts to scroll through. It keeps its place while something is added below or changes
 * above, and follows the end while it is there. Pure state; `drawReading` draws it.
 */
import { icon } from "../icons.ts";
import type { Block, Surface } from "../types.ts";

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

/**
 * Where the parts are. Only those near the screen are laid out; the others have a height we expect. Everything about
 * rows goes through `settle` first, so what is on screen and a screen around it is always exact.
 */
export interface Measured {
  readonly parts: ReadonlyArray<Part>;
  /** The first row of each part. Far from the screen it is an estimate and may change. */
  readonly starts: ReadonlyArray<number>;
  readonly heights: ReadonlyArray<number>;
  readonly total: number;
  readonly width: number;
  readonly height: number;
}

interface Rows extends Measured {
  readonly starts: Array<number>;
  readonly heights: Array<number>;
  readonly exact: Uint8Array;
  total: number;
}

const GUESS = 3;
const FEW = 50;
/** The height a block had last, in any width. */
const seen = new WeakMap<Block, { readonly width: number; readonly height: number }>();

function expected(block: Block, width: number): number {
  const known = seen.get(block);
  if (known === undefined) return Math.max(1, Math.round(block.estimate?.(width) ?? GUESS));
  if (known.width === width) return known.height;
  return known.height === 0 ? 0 : Math.max(1, Math.round((known.height * known.width) / width));
}

function place(all: Rows): void {
  let total = 0;
  all.parts.forEach((part, index) => {
    const height = all.heights[index]!;
    if (index > 0 && !part.tight && height > 0) total += 1;
    all.starts[index] = total;
    total += height;
  });
  all.total = total;
}

/** Lays out one part. True if it is higher or lower than expected. */
function learn(all: Rows, index: number): boolean {
  if (all.exact[index] === 1) return false;
  all.exact[index] = 1;
  const { block } = all.parts[index]!;
  const { length: height } = block.lines(all.width);
  seen.set(block, { width: all.width, height });
  if (all.heights[index] === height) return false;
  all.heights[index] = height;
  return true;
}

/** Lays out a part and those around it, until this many rows above its start and below it are exact. */
function settle(measured: Measured, index: number, above: number, below: number): void {
  // `measureParts` is the only place that makes one.
  const all = measured as Rows;
  if (index < 0 || index >= all.parts.length) return;
  let changed = false;
  for (let at = index, rows = 0; at < all.parts.length && rows < below; at += 1) {
    changed = learn(all, at) || changed;
    rows += all.heights[at]!;
  }
  for (let at = index - 1, rows = 0; at >= 0 && rows < above; at -= 1) {
    changed = learn(all, at) || changed;
    rows += all.heights[at]!;
  }
  if (changed) place(all);
}

export function measureParts(parts: ReadonlyArray<Part>, width: number, height: number): Measured {
  const all: Rows = {
    parts,
    starts: [],
    heights: parts.map(({ block }) => expected(block, width)),
    exact: new Uint8Array(parts.length),
    total: 0,
    width,
    height: Math.max(1, height),
  };
  place(all);
  // Laid out in no time, and then the numbers in the rules are right.
  if (parts.length <= FEW) settle(all, 0, 0, Number.POSITIVE_INFINITY);
  return all;
}

const lastTop = (all: Measured) => Math.max(0, all.total - all.height);
const indexOf = (all: Measured, key: string | null | undefined) =>
  key == null ? -1 : all.parts.findIndex((part) => part.block.key === key);

export function topOf(state: ReadingState, all: Measured): number {
  const margin = all.height;
  if (state.follow) {
    settle(all, all.parts.length - 1, margin * 2, 1);
    return lastTop(all);
  }
  const index = indexOf(all, state.anchor?.key);
  const offset = state.anchor?.offset ?? 0;
  settle(all, Math.max(0, index), margin, Math.max(0, offset) + margin * 2);
  // Near the end the last screen decides how far down the top can be, so it has to reach back a full screen.
  if ((all.starts[Math.max(0, index)] ?? 0) + offset > lastTop(all) - margin)
    settle(all, all.parts.length - 1, margin * 2, 1);
  const top = index < 0 ? 0 : all.starts[index]! + offset;
  return Math.max(0, Math.min(top, lastTop(all)));
}

/**
 * The state with this row at the top. At the end it follows again, but only by a step of the person. The row keeps its
 * distance from the marked part when that comes into sight, also if the parts between turn out higher than expected.
 */
export function scrollTo(state: ReadingState, all: Measured, wanted: number): ReadingState {
  const mark = indexOf(all, state.mark);
  settle(all, mark, 0, 1);
  const isNear = (index: number) =>
    index >= 0 &&
    all.starts[index]! + all.heights[index]! > wanted &&
    all.starts[index]! < wanted + all.height;
  const from = isNear(mark)
    ? mark
    : Math.max(
        0,
        all.starts.findLastIndex((start) => start <= wanted),
      );
  const distance = wanted - (all.starts[from] ?? 0);
  settle(all, from, all.height + Math.max(0, -distance), Math.max(0, distance) + all.height * 2);
  const row = (all.starts[from] ?? 0) + distance;
  if (row > lastTop(all) - all.height) settle(all, all.parts.length - 1, all.height * 2, 1);
  const top = Math.max(0, Math.min((all.starts[from] ?? 0) + distance, lastTop(all)));
  const index = Math.max(
    0,
    all.starts.findLastIndex((start) => start <= top),
  );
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
  // The view moves, not the mark, so the mark is no point to measure from.
  const moved = scrollTo({ ...state, mark: null }, all, topOf(state, all) + by);
  const kept = { ...moved, mark: state.mark };
  const marked = indexOf(all, state.mark);
  if (marked < 0) return kept;
  const top = topOf(moved, all);
  const inSight = (part: Part | undefined, at: number) =>
    canMark(part) && all.starts[at]! + all.heights[at]! > top && all.starts[at]! < top + all.height;
  if (inSight(all.parts[marked], marked)) return kept;
  const next = by > 0 ? all.parts.findIndex(inSight) : all.parts.findLastIndex(inSight);
  return next < 0 ? kept : { ...moved, mark: all.parts[next]!.block.key };
}

/** Marks a part and scrolls no further than needed to show it, its beginning first. */
export function markPart(state: ReadingState, all: Measured, index: number): ReadingState {
  const part = all.parts[index];
  if (!part) return state;
  settle(all, index, 0, 1);
  const top = topOf(state, all);
  const start = all.starts[index]!;
  const end = start + all.heights[index]!;
  const marked = { ...state, mark: part.block.key };
  if (start < top) return scrollTo(marked, all, start);
  if (end <= top + all.height) return marked;
  return scrollTo(marked, all, Math.min(start, end - all.height));
}

/**
 * Keys act on what is marked, so that is never out of sight. What came in above can have pushed it away: then the view
 * goes along, or with `stays` the view stays and the nearest part in it is marked.
 */
export function inSight(state: ReadingState, all: Measured, stays: boolean): ReadingState {
  const index = markedIndex(state, all);
  if (index < 0) return state;
  const top = topOf(state, all);
  settle(all, index, 0, 1);
  const isSeen = (_part: Part | undefined, at: number) =>
    all.starts[at]! < top + all.height && all.starts[at]! + all.heights[at]! > top;
  if (isSeen(undefined, index)) return state;
  if (!stays) return markPart(state, all, index);
  const fits = (part: Part, at: number) => canMark(part) && isSeen(part, at);
  const isBelow = all.starts[index]! >= top + all.height;
  const next = isBelow ? all.parts.findLastIndex(fits) : all.parts.findIndex(fits);
  return next < 0 ? state : { ...state, mark: all.parts[next]!.block.key };
}

/** Up and down. What is longer than the screen scrolls first. */
export function step(state: ReadingState, all: Measured, by: 1 | -1): ReadingState {
  const index = markedIndex(state, all);
  if (index < 0) return scrollBy(state, all, by);
  settle(all, index, 0, 1);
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
  settle(all, next, 0, 1);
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
    const lines = part.block.lines(width);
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
