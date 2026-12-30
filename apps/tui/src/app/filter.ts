/** `f` on a page with a list: a line whose words the rows have to have. */
import { lineAgain, type LineState, lineText } from "../ui/blocks/line.ts";
import type { App, HintEntry, Moves, PageLine } from "./types.ts";

export interface Filter {
  readonly query: () => string;
  readonly fits: (text: string) => boolean;
  readonly typing: () => boolean;
  /** Enter acts on the row, and letters are keys again. */
  readonly settle: () => void;
  readonly line: () => PageLine | null;
  readonly moves: () => Moves;
  /** While somebody types. */
  readonly hints: (enter: string) => ReadonlyArray<HintEntry>;
  /** False: there was none. */
  readonly back: () => boolean;
}

export function createFilter(app: App, placeholder: string): Filter {
  let state: LineState | null = null;
  let typing = false;
  const query = () => (state ? lineText(state).trim().toLowerCase() : "");
  const open = () => {
    state = lineAgain(state);
    typing = true;
    app.redraw();
  };
  const settle = () => {
    typing = false;
    app.redraw();
  };
  return {
    query,
    fits: (text) => {
      const lower = text.toLowerCase();
      return query()
        .split(/\s+/u)
        .every((word) => lower.includes(word));
    },
    typing: () => typing,
    settle,
    line: () =>
      typing && state
        ? {
            state,
            placeholder,
            focused: true,
            focus: () => {},
            change: (next) => {
              state = next;
            },
          }
        : null,
    moves: () => ({ filter: open, find: open, ...(typing && { other: settle }) }),
    hints: (enter) => [
      { id: "page.enter", label: enter },
      { id: "page.other", label: "keep the filter" },
      { keys: "↑↓", label: "move" },
      { id: "page.back", label: "clear" },
    ],
    back: () => {
      if (state === null) return false;
      state = null;
      typing = false;
      return true;
    },
  };
}
