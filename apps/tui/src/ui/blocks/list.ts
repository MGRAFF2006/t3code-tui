/** The list page: rows to move through. Pure state; `list-draw.ts` draws it. */
import type { Ink, Span } from "../types.ts";

export interface Row {
  readonly kind: "row";
  readonly key: string;
  readonly icon: Span | null;
  readonly title: string;
  /** Quiet words behind the title, for rows that would look the same otherwise. */
  readonly note?: string | undefined;
  /** Loud: needs you or is new. Quiet: nothing to do here. */
  readonly tone: "loud" | "normal" | "quiet";
  /** From left to right, one for each column of the page. */
  readonly columns: ReadonlyArray<Span>;
  /** Somebody has to come here. Counted when the row is out of sight. */
  readonly calls?: boolean;
  /** An empty row above it, for one that belongs to no part. */
  readonly apart?: boolean;
}
export interface Heading {
  readonly kind: "heading";
  readonly text: string;
}
/** A part of the list behind one line, `▸ 23 settled`. Its rows follow while it is open. */
export interface Fold {
  readonly kind: "fold";
  readonly key: string;
  readonly label: string;
  readonly open: boolean;
  /** Quiet without one. */
  readonly ink?: Ink;
  /** Behind the label, each in its own colour. */
  readonly words?: ReadonlyArray<Span>;
  /** A part of the part above it, such as a group. It stands in from it. */
  readonly inner?: boolean;
  /** Closed it keeps its place among the rows, also at the end. */
  readonly stays?: boolean;
}
export type Item = Row | Heading | Fold;

export interface ListState {
  readonly mark: string | null;
  /** The body line of the mark when it was last seen, so a row that goes leaves the mark in its place. */
  readonly at: number;
  /** First visible body line. */
  readonly top: number;
}
export const LIST_START: ListState = { mark: null, at: 0, top: 0 };

export interface Arranged {
  /** One line each; null is an empty row. */
  readonly body: ReadonlyArray<Item | null>;
  /** Closed folds at the end stay in sight below the rows. */
  readonly pinned: ReadonlyArray<Fold>;
  /** In a low window there are no empty rows. */
  readonly tight?: boolean;
}

export function arrange(items: ReadonlyArray<Item>, tight = false): Arranged {
  let end = items.length;
  const pinned: Array<Fold> = [];
  while (end > 0) {
    const item = items[end - 1]!;
    if (item.kind !== "fold" || item.open || item.stays === true || item.inner === true) break;
    pinned.unshift(item);
    end -= 1;
  }
  const body: Array<Item | null> = [];
  const isShut = (item: Item | null | undefined) =>
    item?.kind === "fold" && item.stays === true && !item.open;
  for (const item of items.slice(0, end)) {
    const begins = item.kind === "row" ? item.apart === true : item.kind !== "fold" || !item.inner;
    const isNext = isShut(item) && isShut(body.at(-1));
    if (!tight && begins && !isNext && body.length > 0) body.push(null);
    body.push(item);
  }
  return { body, pinned, tight };
}

/** The row above them says what is hidden below the body, so it can only go where nothing is. */
export function pinnedHeight({ body, pinned, tight }: Arranged, height: number): number {
  if (pinned.length === 0) return 0;
  return tight === true && body.length < height ? 1 : 2;
}

/** Body lines in sight. One row says how many more there are, unless the row above the pinned folds does. */
export function visibleRows(list: Arranged, height: number): number {
  const room = height - pinnedHeight(list, height);
  return Math.max(1, list.pinned.length > 0 || list.body.length <= room ? room : room - 1);
}

const keyOf = (item: Item | null | undefined) =>
  item && item.kind !== "heading" ? item.key : null;

/** Asked for several times in every frame, also with thousands of rows. */
const marks = new WeakMap<Arranged, ReadonlyArray<{ key: string; at: number | null }>>();

/** What can be marked, in order. `at` is null for pinned folds. */
export function markable(list: Arranged): ReadonlyArray<{ key: string; at: number | null }> {
  const known = marks.get(list);
  if (known) return known;
  const found: Array<{ key: string; at: number | null }> = [];
  list.body.forEach((item, at) => {
    const key = keyOf(item);
    if (key !== null) found.push({ key, at });
  });
  for (const { key } of list.pinned) found.push({ key, at: null });
  marks.set(list, found);
  return found;
}

const clampTop = (top: number, list: Arranged, height: number) =>
  Math.max(0, Math.min(top, list.body.length - visibleRows(list, height)));

/** Shows the mark, with the headings that are right above it. */
function reveal(state: ListState, list: Arranged, height: number): ListState {
  if (state.at < 0) return state;
  const visible = visibleRows(list, height);
  let first = state.at;
  while (list.body[first] && list.body[first - 1] && list.body[first - 1]!.kind !== "row")
    first -= 1;
  // With hardly any room the marked row itself is worth more than its headings.
  const least = state.at - visible + 1;
  const top = Math.max(Math.min(Math.max(state.top, least), first), least);
  return { ...state, top: clampTop(top, list, height) };
}

/** Fits the state to new rows: the marked row stays the same and stays where it was on the screen. */
export function reconcile(state: ListState, list: Arranged, height: number): ListState {
  const all = markable(list);
  if (all.length === 0) return state.mark === null ? state : LIST_START;
  const found = all.find(({ key }) => key === state.mark);
  if (found) {
    const at = found.at ?? -1;
    const moved = at >= 0 && state.at >= 0 ? at - state.at : 0;
    const top = clampTop(state.top + moved, list, height);
    // The room can have become smaller, by a notice of two rows or in a smaller window.
    const next = reveal({ ...state, at, top }, list, height);
    return at === state.at && next.top === state.top ? state : next;
  }
  const next =
    // Nobody marked anything yet, and a heading is not what somebody came for.
    (state.mark === null
      ? all.find(({ at }) => at !== null && list.body[at]?.kind === "row")
      : undefined) ??
    all.find(({ at }) => at !== null && at >= Math.max(0, state.at)) ??
    all.findLast(({ at }) => at !== null) ??
    all[0]!;
  return reveal({ ...state, mark: next.key, at: next.at ?? -1 }, list, height);
}

export function markKey(state: ListState, list: Arranged, height: number, key: string): ListState {
  const found = markable(list).find((entry) => entry.key === key);
  return found ? reveal({ ...state, mark: key, at: found.at ?? -1 }, list, height) : state;
}

/** Moves the mark. Stops at the ends. */
export function move(state: ListState, list: Arranged, height: number, by: number): ListState {
  const all = markable(list);
  const from = all.findIndex(({ key }) => key === state.mark);
  const next = all[Math.max(0, Math.min(all.length - 1, from + by))];
  return next ? markKey(state, list, height, next.key) : state;
}

export const page = (state: ListState, list: Arranged, height: number, by: 1 | -1) =>
  move(state, list, height, by * Math.max(1, visibleRows(list, height) - 1));

/** Scrolls until this line and some after it are in sight. */
export function showFrom(
  state: ListState,
  list: Arranged,
  height: number,
  at: number,
  rows: number,
): ListState {
  const visible = visibleRows(list, height);
  const wanted = Math.min(at + rows, list.body.length - 1) - visible + 1;
  return { ...state, top: clampTop(Math.min(at, Math.max(state.top, wanted)), list, height) };
}

/** The wheel moves the view and takes the mark along at the edge, so no letter acts on a row nobody sees. */
export function scroll(state: ListState, list: Arranged, height: number, by: number): ListState {
  const top = clampTop(state.top + by, list, height);
  const last = top + visibleRows(list, height) - 1;
  if (state.at < 0 || (state.at >= top && state.at <= last)) return { ...state, top };
  const inSight = markable(list).filter(({ at }) => at !== null && at >= top && at <= last);
  const next = state.at < top ? inSight[0] : inSight.at(-1);
  return next ? { mark: next.key, at: next.at ?? -1, top } : { ...state, top };
}
