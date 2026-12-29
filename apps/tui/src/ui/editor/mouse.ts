/** Click, drag, double and triple click, wheel. Positions are cells of the editor's own surface. */
import type { MouseEvent } from "../../term/types.ts";
import { ignored, type Step } from "./keys.ts";
import { lineEnd, lineStart, type Place, placeAt } from "./layout.ts";
import { type EditorState, inset, layout, place, type Range, scroll } from "./state.ts";
import { wordAround } from "./words.ts";

const WHEEL_ROWS = 3;

function pointed(state: EditorState, { x, y }: MouseEvent): Place {
  const shown = layout(state);
  const row = Math.max(0, Math.min(state.top + y, shown.rows - 1));
  return placeAt(state.document, shown, row, Math.max(0, x - inset(state)));
}

function unitAt(text: string, at: number, by: "character" | "word" | "line"): Range {
  if (by === "word") return wordAround(text, at);
  return by === "line"
    ? { start: lineStart(text, at), end: lineEnd(text, at) }
    : { start: at, end: at };
}

export function point(state: EditorState, event: MouseEvent): Step {
  const { text } = state.document;
  const done = (next: EditorState): Step => ({ state: next, handled: true, copy: null });
  if (event.action === "wheel-up" || event.action === "wheel-down") {
    const next = scroll(state, event.action === "wheel-up" ? -WHEEL_ROWS : WHEEL_ROWS);
    return next === state ? ignored(state) : done(next);
  }
  if (event.action === "release") {
    return state.drag === null ? ignored(state) : done({ ...state, drag: null });
  }
  if (event.button !== "left") return ignored(state);
  const target = pointed(state, event);
  if (event.action === "press") {
    if (event.shift) {
      const { anchor } = state.caret;
      const from = { start: anchor, end: anchor };
      return done({ ...place(state, target, anchor), drag: { by: "character", from } });
    }
    const by = event.clicks >= 3 ? "line" : event.clicks === 2 ? "word" : "character";
    const from = unitAt(text, target.at, by);
    const next = by === "character" ? place(state, target) : place(state, from.end, from.start);
    return done({ ...next, drag: { by, from } });
  }
  if (event.action !== "drag" || state.drag === null) return ignored(state);
  const { by, from } = state.drag;
  const now = unitAt(text, target.at, by);
  if (now.start < from.start) return done(place(state, now.start, from.end));
  return done(place(state, by === "character" ? target : Math.max(now.end, from.end), from.start));
}
