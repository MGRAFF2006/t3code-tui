/** The state of one text box and the few operations everything else is made of. */
import { measure } from "../text/cells.ts";
import { snap } from "./cells.ts";
import { type Document, EMPTY, type Piece, slice, splice } from "./document.ts";
import {
  type Caret,
  type Chain,
  type Change,
  type Group,
  merge,
  redone,
  undone,
} from "./history.ts";
import { type Layout, layoutOf, type Place, rowOf } from "./layout.ts";

export interface Options {
  /** False for a filter or a name: no line breaks, a paste stays plain. */
  readonly multiline: boolean;
  readonly placeholder: string;
  /** Shows a star for each letter and never copies them. */
  readonly secret: boolean;
  /** Shows the letters of a secret after all. They are still not copied. */
  readonly revealed: boolean;
  /** Stands quietly before the text, such as `Filter`. */
  readonly label: string;
  /** A paste longer than this becomes one piece. */
  readonly foldFrom: { readonly lines: number; readonly characters: number };
  readonly foldedLabel: (number: number, lines: number, characters: number) => string;
}

/** One text with its own caret and undo: the draft, or a sent message that was brought back. */
export interface Page {
  readonly document: Document;
  readonly caret: Caret;
  readonly undo: Chain | null;
  readonly redo: Chain | null;
}

export interface Browsing {
  /** Newest first, as they were when browsing began. */
  readonly sent: ReadonlyArray<Document>;
  /** 0 is the draft, 1 the message sent last. */
  readonly index: number;
  /** What was left behind on the other pages, changes included. */
  readonly pages: Readonly<Record<number, Page>>;
}

export interface EditorState extends Page {
  readonly options: Options;
  /** Cells of the surface, and the most rows it may have. */
  readonly width: number;
  readonly maxRows: number;
  /** First visible row. */
  readonly top: number;
  /** The column that up and down try to keep. */
  readonly goal: number | null;
  /** What the next letter may still be undone together with. */
  readonly group: Group | null;
  readonly drag: { readonly by: "character" | "word" | "line"; readonly from: Range } | null;
  /** What was copied here last, so pasting it brings its pieces back. */
  readonly copied: { readonly text: string; readonly document: Document } | null;
  readonly sent: ReadonlyArray<Document>;
  readonly browsing: Browsing | null;
  /** A sent message was just brought in and nothing happened to it yet. */
  readonly landed: boolean;
  /** Counts folded pastes, so each gets its own id. */
  readonly folded: number;
}

export interface Range {
  readonly start: number;
  readonly end: number;
}

const DEFAULTS: Options = {
  multiline: true,
  placeholder: "",
  secret: false,
  revealed: false,
  label: "",
  foldFrom: { lines: 10, characters: 1000 },
  foldedLabel: (number, lines, characters) =>
    `[Text ${number}: ${lines === 1 ? `${characters} characters` : `${lines} lines`}]`,
};

const caretAt = (at: number, rowEnd = false): Caret => ({ at, anchor: at, rowEnd });

export const pageOf = (document: Document, at = document.text.length): Page => ({
  document,
  caret: caretAt(at),
  undo: null,
  redo: null,
});

export const createEditor = (
  options: Partial<Options> = {},
  document: Document = EMPTY,
): EditorState => ({
  ...pageOf(document),
  options: { ...DEFAULTS, ...options },
  width: 80,
  maxRows: 1,
  top: 0,
  goal: null,
  group: null,
  drag: null,
  copied: null,
  sent: [],
  browsing: null,
  landed: false,
  folded: Math.max(
    0,
    ...document.pieces.map(({ id }) => Number(/^text-(\d+)$/.exec(id)?.[1] ?? 0)),
  ),
});

/** Cells before the text: the label and a space, unless that would leave too little for the text. */
export function inset({ options, width }: Pick<EditorState, "options" | "width">): number {
  if (options.label === "") return 0;
  const cells = measure(options.label) + 1;
  return cells * 2 <= width ? cells : 0;
}

/** The last column stays free for the cursor at the end of a full row and for the signs that the text continues. */
export const layout = (state: EditorState): Layout =>
  layoutOf(state.document, Math.max(1, state.width - inset(state) - 1));

const visibleRows = (state: EditorState, rows: number) =>
  Math.max(1, Math.min(rows, state.maxRows));

/** Scrolls no further than needed to show the caret. */
export function reveal(state: EditorState): EditorState {
  const shown = layout(state);
  const row = rowOf(shown, state.caret);
  const visible = visibleRows(state, shown.rows);
  const top = Math.min(Math.max(state.top, row - visible + 1), row, shown.rows - visible);
  return top === state.top ? state : { ...state, top };
}

export function scroll(state: EditorState, by: number): EditorState {
  const { rows } = layout(state);
  const top = Math.max(0, Math.min(state.top + by, rows - visibleRows(state, rows)));
  return top === state.top ? state : { ...state, top };
}

/** Call with the surface's width and the most rows before asking for the height or drawing. */
export function sized(state: EditorState, width: number, maxRows: number): EditorState {
  const most = Math.max(1, Math.floor(maxRows));
  if (width === state.width && most === state.maxRows) return state;
  return reveal({ ...state, width, maxRows: most, goal: null });
}

export const height = (state: EditorState): number => visibleRows(state, layout(state).rows);

/** Rows that are there but not visible, for `↑ 16 lines` and `↓ 4 more` in the rules. */
export function hidden(state: EditorState): { readonly above: number; readonly below: number } {
  const { rows } = layout(state);
  return { above: state.top, below: Math.max(0, rows - state.top - visibleRows(state, rows)) };
}

export const selection = ({ caret }: Pick<Page, "caret">): Range => ({
  start: Math.min(caret.at, caret.anchor),
  end: Math.max(caret.at, caret.anchor),
});
export const hasSelection = ({ caret }: Pick<Page, "caret">) => caret.at !== caret.anchor;

const still = { goal: null, group: null, landed: false } as const;
/** A drag remembers offsets, which mean nothing in another text. */
const changed = { ...still, drag: null } as const;

/** Moves the caret. `anchor` stays where it is while selecting. */
export function place(
  state: EditorState,
  to: Place | number,
  anchor?: number,
  goal: number | null = null,
): EditorState {
  const target = typeof to === "number" ? { at: to, rowEnd: false } : to;
  const caret = { ...target, anchor: anchor ?? target.at };
  return reveal({ ...state, ...still, caret, goal });
}

/** Replaces a range. With `group`, it may join the change before it. */
export function edit(
  state: EditorState,
  { start, end }: Range,
  insert: Document,
  group: Group | null = null,
): EditorState {
  if (start === end && insert.text === "") return place(state, start);
  const document = splice(state.document, start, end, insert);
  const caret = caretAt(snap(document.text, start + insert.text.length));
  const change: Change = {
    at: start,
    removed: slice(state.document, start, end),
    inserted: insert,
    before: state.caret,
    after: caret,
  };
  const last = state.undo;
  const merged =
    group !== null && group === state.group && last !== null
      ? merge(last.change, change, group)
      : null;
  return reveal({
    ...state,
    ...changed,
    document,
    caret,
    undo:
      merged === null || last === null
        ? { change, rest: last }
        : { change: merged, rest: last.rest },
    redo: null,
    group,
  });
}

export function undo(state: EditorState): EditorState {
  if (state.undo === null) return state;
  const { change, rest } = state.undo;
  return reveal({
    ...state,
    ...changed,
    document: undone(state.document, change),
    caret: change.before,
    undo: rest,
    redo: { change, rest: state.redo },
  });
}

export function redo(state: EditorState): EditorState {
  if (state.redo === null) return state;
  const { change, rest } = state.redo;
  return reveal({
    ...state,
    ...changed,
    document: redone(state.document, change),
    caret: change.after,
    undo: { change, rest: state.undo },
    redo: rest,
  });
}

/** Changes a piece wherever it is, undo included, and is not itself undone. For upload progress and failures. */
export function changePiece(
  state: EditorState,
  id: string,
  change: (piece: Piece) => Piece,
): EditorState {
  const inDocument = (document: Document): Document =>
    document.pieces.some((piece) => piece.id === id)
      ? {
          ...document,
          pieces: document.pieces.map((piece) => (piece.id === id ? change(piece) : piece)),
        }
      : document;
  const inChain = (chain: Chain | null): Chain | null => {
    const changes: Array<Change> = [];
    for (let link = chain; link !== null; link = link.rest) changes.push(link.change);
    return changes.reduceRight<Chain | null>(
      (rest, one) => ({
        change: { ...one, removed: inDocument(one.removed), inserted: inDocument(one.inserted) },
        rest,
      }),
      null,
    );
  };
  const inPage = (page: Page): Page => ({
    document: inDocument(page.document),
    caret: page.caret,
    undo: inChain(page.undo),
    redo: inChain(page.redo),
  });
  const { browsing, copied } = state;
  return reveal({
    ...state,
    ...inPage(state),
    copied: copied && { ...copied, document: inDocument(copied.document) },
    browsing: browsing && {
      ...browsing,
      pages: Object.fromEntries(
        Object.entries(browsing.pages).map(([index, page]) => [index, inPage(page)]),
      ),
    },
  });
}
