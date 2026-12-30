/**
 * Sheets ask for one thing directly above the line. Four forms: choose, pick, form and confirm. Pure state and the rows
 * to draw; what the answers do is up to the page that opens one.
 */
import { icon } from "../icons.ts";
import { measure } from "../text/cells.ts";
import type { Span, Style, Surface } from "../types.ts";
import { spansWidth } from "../text/wrap.ts";
import { INDENT, padded, QUIET } from "./text.ts";

export interface SheetRow {
  readonly key: string;
  readonly icon?: Span | undefined;
  /** Quiet words of a fixed width before the title: a group, or the key of an answer. */
  readonly before?: ReadonlyArray<Span>;
  readonly title: string;
  readonly note?: string | undefined;
  /** The title is a path. Without room its beginning gives way, not the name at its end. */
  readonly path?: boolean;
  readonly right?: string | undefined;
  readonly bold?: boolean;
  /** Set when it cannot be chosen now. The reason stands at the right. */
  readonly disabled?: string | null | undefined;
}

export interface PickState {
  readonly mark: number | null;
  readonly top: number;
  /** Rows the sheet had when it opened. It keeps them while you type. */
  readonly height: number;
}
export const PICK_START: PickState = { mark: 0, top: 0, height: 0 };
/** No answer is marked, so a stray Enter gives none. */
export const CHOOSE_START: PickState = { mark: null, top: 0, height: 0 };

/** A sheet is never higher than two thirds of the screen, its rule included. */
export const mostRows = (screen: number) => Math.max(1, Math.floor((screen * 2) / 3) - 1);

export function sizedPick(state: PickState, count: number, most: number): PickState {
  const height = Math.min(most, Math.max(state.height, count, 1));
  const mark = state.mark === null ? null : Math.max(0, Math.min(state.mark, count - 1));
  const at = mark ?? 0;
  const visible = count > height ? height - 1 : height;
  const top = Math.max(0, Math.min(Math.max(state.top, at - visible + 1), at, count - visible));
  return height === state.height && mark === state.mark && top === state.top
    ? state
    : { height, mark, top };
}

export const movePick = (state: PickState, count: number, by: number): PickState => {
  if (count === 0) return state;
  const from = state.mark ?? (by > 0 ? -1 : count);
  return { ...state, mark: Math.max(0, Math.min(count - 1, from + by)) };
};
export const clickedRow = (state: PickState, index: number): PickState => ({
  ...state,
  mark: index,
});
/** New text: the best match is marked again. */
export const restartPick = (state: PickState): PickState => ({ ...state, mark: 0, top: 0 });

/** `…/clock/useMatchClock.ts`: whole folders go first, and what is left keeps its end. */
export function shortenPath(path: string, width: number): string {
  if (measure(path) <= width) return path;
  let rest = path;
  while (measure(rest) + 2 > width) {
    const next = rest.indexOf("/", 1);
    if (next < 0 || next === rest.length - 1) break;
    rest = rest.slice(next + 1);
  }
  return `…/${rest}`;
}

export function drawRows(
  surface: Surface,
  state: PickState,
  rows: ReadonlyArray<SheetRow>,
  options: {
    readonly focused: boolean;
    readonly empty: string;
    readonly onClick: (index: number) => void;
    readonly onWheel: (rows: number) => void;
  },
): void {
  const { width, height } = surface;
  const { focused, empty, onClick, onWheel } = options;
  if (rows.length === 0) surface.text(INDENT, 0, empty, QUIET, width - INDENT - 1);
  const visible = rows.length > height ? height - 1 : height;
  surface.hit({ x: 0, y: 0, width, height }, (event) => {
    if (event.action === "wheel-up") onWheel(-1);
    else if (event.action === "wheel-down") onWheel(1);
    return true;
  });
  rows.slice(state.top, state.top + visible).forEach((row, y) => {
    const index = state.top + y;
    const marked = focused && index === state.mark;
    const off = row.disabled != null;
    if (marked) {
      surface.paint({ x: 0, y, width, height: 1 }, { paper: "marked" });
      surface.text(0, y, [icon("bar")]);
    }
    if (row.icon) surface.text(1, y, [row.icon]);
    const right = row.disabled ?? row.right ?? "";
    const cells = measure(right);
    // The title comes first. A long reason or note gives way to it.
    const before = row.before ?? [];
    const wanted = INDENT + spansWidth(before) + measure(row.title) + 2;
    const rightRoom = Math.min(cells, Math.max(Math.min(cells, 5), width - 1 - wanted));
    const edge = width - 1 - (cells > 0 ? rightRoom + 1 : 0);
    const style: Style = off ? QUIET : row.bold || marked ? { bold: true } : {};
    const title = row.path ? shortenPath(row.title, edge - INDENT - spansWidth(before)) : row.title;
    const spans: Array<Span> = [...before, { text: title, style }];
    if (row.note) spans.push({ text: `  ${row.note}`, style: QUIET });
    surface.text(INDENT, y, spans, undefined, edge - INDENT);
    if (cells > 0) surface.text(width - 1 - rightRoom, y, right, QUIET, rightRoom);
    surface.hit({ x: 0, y, width, height: 1 }, (event) => {
      if (event.action !== "press" || event.button !== "left") return false;
      onClick(index);
      return true;
    });
  });
  if (rows.length > height)
    surface.text(
      INDENT,
      height - 1,
      state.top + visible < rows.length
        ? `↓ ${rows.length - state.top - visible} more`
        : `↑ ${state.top} above`,
      QUIET,
    );
}

/** Rows of a form: name, value, and what the value means. */
export const formRow = (
  key: string,
  name: string,
  value: string,
  note?: string,
  names = 16,
): SheetRow => ({
  key,
  before: [{ text: padded(name, names), style: QUIET }],
  title: value,
  note,
});
/** The last row of a form is what it does, in words. */
export const formAction = (key: string, words: string): SheetRow => ({
  key,
  title: words,
  bold: true,
});
/** An answer with its key in front. */
export const answerRow = (key: string, words: string, note?: string): SheetRow => ({
  key,
  before: [{ text: `${key}  `, style: { bold: true } }],
  title: words,
  note,
});
