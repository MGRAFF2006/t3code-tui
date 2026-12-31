/**
 * Sheets ask for one thing directly above the line. Four forms: choose, pick, form and confirm. Pure state and the rows
 * to draw; what the answers do is up to the page that opens one.
 */
import { icon } from "../icons.ts";
import { measure } from "../text/cells.ts";
import type { Span, Style, Surface } from "../types.ts";
import { spansWidth } from "../text/wrap.ts";
import { noteMark } from "./marks.ts";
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
  /** What is chosen now. It is bold, and the mark stands on it until somebody types or moves it. */
  readonly on?: boolean;
  /** Set when it cannot be chosen now. The reason stands at the right. */
  readonly disabled?: string | null | undefined;
  /** It takes something away. It stands last, apart from the others, and is only marked by a key of the person. */
  readonly danger?: boolean;
  /** It does what the form is for. The mark does not come to it by itself. */
  readonly acts?: boolean;
  /** It cannot be chosen, but it is what was asked for, so it has the bar and says why. */
  readonly meant?: boolean;
  /** The empty row before those. It cannot be marked. */
  readonly gap?: boolean;
}

export interface PickState {
  readonly mark: number | null;
  /** The row the mark is on, so that it stays there when others come and go. Unset: nobody chose one yet. */
  readonly key?: string | undefined;
  /** Its row went away without anybody moving the mark. When it comes back, so does the mark. */
  readonly gone?: string | undefined;
  /** The person put it there. */
  readonly moved?: boolean;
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
    : { ...state, height, mark, top };
}

export const movePick = (state: PickState, count: number, by: number): PickState => {
  if (count === 0) return state;
  // The first key marks the first row, whichever way it goes: the last one may be the one that deletes.
  const mark = state.mark === null ? 0 : Math.max(0, Math.min(count - 1, state.mark + by));
  return { ...state, mark };
};
const GAP: SheetRow = { key: "gap", title: "", gap: true };
/** Rows that take something away go to the end, behind an empty one. */
export function dangerLast<A extends SheetRow>(
  rows: ReadonlyArray<A>,
): ReadonlyArray<A | SheetRow> {
  const danger = rows.filter((row) => row.danger === true);
  if (danger.length === 0 || danger.length === rows.length) return rows;
  return [...rows.filter((row) => row.danger !== true), GAP, ...danger];
}

const isHarmless = (row: SheetRow | undefined) =>
  row !== undefined &&
  !row.danger &&
  !row.acts &&
  !row.gap &&
  (row.disabled == null || row.meant === true);
const orNull = (index: number) => (index < 0 ? null : index);

/** Where the mark is before anybody moved it. `asked`: the person typed words for what is listed. */
function firstMark(rows: ReadonlyArray<SheetRow>, asked: boolean): number | null {
  // Enter right after it opened changes nothing then.
  const chosen = asked ? -1 : rows.findIndex((row) => row.on === true);
  if (chosen >= 0) return chosen;
  const harmless = rows.findIndex(isHarmless);
  if (harmless >= 0) return harmless;
  return orNull(rows.findIndex((row) => !row.gap && (asked || !row.danger)));
}

/**
 * Fits the mark to new rows. It stays on its row, and that one where it was on the screen. When the row is gone the
 * nearest one that does no harm has the mark, or none.
 */
export function followPick(
  state: PickState,
  rows: ReadonlyArray<SheetRow>,
  asked = false,
): PickState {
  const { mark, key, top } = state;
  if (rows.length === 0) return key === undefined ? state : { ...state, key: undefined };
  // Nobody moved it, so it goes along when another one is chosen.
  const isStray = !asked && state.moved !== true && rows[mark ?? -1]?.on !== true;
  if (key === undefined || mark === null || (isStray && rows.some((row) => row.on === true))) {
    const first = firstMark(rows, asked);
    return { ...state, mark: first, key: first === null ? undefined : rows[first]!.key };
  }
  const back = state.gone === undefined ? -1 : rows.findIndex((row) => row.key === state.gone);
  if (back >= 0)
    return {
      ...state,
      mark: back,
      key: state.gone,
      gone: undefined,
      top: Math.max(0, top + back - mark),
    };
  if (rows[mark]?.key === key) return state;
  const found = rows.findIndex((row) => row.key === key);
  if (found >= 0) return { ...state, mark: found, top: Math.max(0, top + found - mark) };
  // Next to a row that went away nobody has chosen one. What is chosen already changes nothing.
  const hasChosen = !asked && rows.some((row) => row.on === true);
  for (let far = 0; far < rows.length + mark; far += 1)
    for (const index of [mark - far, mark + far])
      if (hasChosen ? rows[index]?.on === true : isHarmless(rows[index]))
        return { ...state, mark: index, key: rows[index]!.key, gone: state.gone ?? key };
  return { ...state, mark: null, key: undefined };
}

/** Moves the mark, over the empty row before the last ones. */
export function stepPick(state: PickState, rows: ReadonlyArray<SheetRow>, by: number): PickState {
  let { mark } = movePick(state, rows.length, by);
  if (mark !== null && rows[mark]?.gap) mark += Math.sign(by);
  return {
    ...state,
    mark,
    key: mark === null ? undefined : rows[mark]?.key,
    gone: undefined,
    moved: true,
  };
}

export const clickedRow = (state: PickState, index: number): PickState => ({
  ...state,
  mark: index,
  key: undefined,
  gone: undefined,
});
/** New text: the best match is marked again. */
export const restartPick = (state: PickState): PickState => ({
  ...state,
  mark: 0,
  key: undefined,
  gone: undefined,
  moved: false,
  top: 0,
});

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
  if (focused) noteMark(state.mark === null ? null : (rows[state.mark]?.key ?? null), () => rows);
  if (rows.length === 0) surface.text(INDENT, 0, empty, QUIET, width - INDENT - 1);
  const visible = rows.length > height ? height - 1 : height;
  surface.hit({ x: 0, y: 0, width, height }, (event) => {
    if (event.action === "wheel-up") onWheel(-1);
    else if (event.action === "wheel-down") onWheel(1);
    return true;
  });
  rows.slice(state.top, state.top + visible).forEach((row, y) => {
    if (row.gap) return;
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
    const style: Style = off ? QUIET : row.bold || row.on || marked ? { bold: true } : {};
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
  // A name as long as its column must not run into the value.
  before: [{ text: padded(`${name} `, names), style: QUIET }],
  title: value,
  note,
});
/** The last row of a form is what it does, in words. */
export const formAction = (key: string, words: string): SheetRow => ({
  key,
  title: words,
  bold: true,
  acts: true,
});
/** An answer with its key in front. */
export const answerRow = (key: string, words: string, note?: string): SheetRow => ({
  key,
  before: [{ text: `${key}  `, style: { bold: true } }],
  title: words,
  note,
});
