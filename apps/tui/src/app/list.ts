/** A list of rows that opens again on the row somebody left it at. */
import { drawList } from "../ui/blocks/list-draw.ts";
import {
  type Arranged,
  arrange,
  type Item,
  LIST_START,
  type ListState,
  markKey,
  move,
  page as turnList,
  reconcile,
  scroll,
} from "../ui/blocks/list.ts";
import { paragraph, QUIET } from "../ui/blocks/text.ts";
import type { App, Moves, Page } from "./types.ts";

export interface RowList {
  readonly mark: () => string | null;
  /** Marks a row as soon as it is there. */
  readonly show: (key: string) => void;
  /** Something else is listed from now on, so the bar begins at the first row again. */
  readonly anew: () => void;
  readonly body: Page["body"];
  readonly moves: Moves;
}

const left = new WeakMap<App, Map<string, string>>();

export function createList(
  app: App,
  options: {
    readonly id: string;
    /** A list of headings alone says why there are no rows. Then each has room for all of its words. */
    readonly items: () => ReadonlyArray<Item>;
    /** When there is nothing at all. */
    readonly empty: () => string;
    readonly enter: () => void;
    /** How many a row has at its right. */
    readonly columns?: number;
    /** Enter on the marked row changes something without a page or a question. A click then only marks it at first. */
    readonly atOnce?: () => boolean;
    /** What is looked for. Other words lead back to the first row. */
    readonly query?: () => string;
  },
): RowList {
  const marks = left.get(app) ?? new Map<string, string>();
  left.set(app, marks);
  let state: ListState = LIST_START;
  let list: Arranged = { body: [], pinned: [] };
  let height = 10;
  let wanted: string | null = marks.get(options.id) ?? null;
  /** Until somebody moves the bar it is on the first row, also when better ones arrive a moment later. */
  let touched = false;
  let looked = "";
  const set = (next: ListState) => {
    state = next;
    touched = true;
    wanted = null;
    if (state.mark !== null) marks.set(options.id, state.mark);
    app.redraw();
  };
  return {
    mark: () => state.mark,
    show: (key) => {
      wanted = key;
      app.redraw();
    },
    anew: () => {
      state = LIST_START;
      touched = false;
      wanted = null;
    },
    body: (surface, view) => {
      height = surface.height;
      const shown = options.items();
      const query = options.query?.() ?? "";
      if (query !== looked) {
        looked = query;
        // Without words again, the bar stays on what was found.
        if (query !== "") touched = false;
        else if (state.mark !== null) touched = true;
      }
      const words =
        shown.length === 0
          ? [options.empty()]
          : shown.flatMap((item) => (item.kind === "heading" ? [item.text] : []));
      if (words.length >= shown.length) {
        words
          .flatMap((text) => paragraph(text, surface.width, { style: QUIET }))
          .slice(0, surface.height)
          .forEach((line, y) => surface.line(y, line));
        list = arrange([]);
        state = LIST_START;
        return { above: 0, below: 0 };
      }
      list = arrange(shown);
      state = reconcile(touched ? state : LIST_START, list, height);
      if (wanted !== null) {
        const marked = markKey(state, list, height, wanted);
        if (marked.mark === wanted) {
          state = marked;
          touched = true;
          wanted = null;
        }
      }
      const { above } = drawList(surface, {
        list,
        state,
        columns: Array.from({ length: options.columns ?? 2 }, () => ({})),
        focused: view.active,
        callingWords: () => "",
        onClick: (clicked) => {
          const wasMarked = view.active && state.mark === clicked;
          app.focusPage();
          set(markKey(state, list, height, clicked));
          if (wasMarked || options.atOnce?.() !== true) options.enter();
        },
        onWheel: (by) => set(scroll(state, list, height, by)),
      });
      return { above, below: 0 };
    },
    moves: {
      step: (by) => set(move(state, list, height, by)),
      turn: (by) => set(turnList(state, list, height, by)),
      edge: (to) => set(move(state, list, height, to === "start" ? -Infinity : Infinity)),
      enter: options.enter,
    },
  };
}
