/** What each key does to the text. Keys that are not here belong to the owner: Enter, Esc, Tab, Ctrl+K and the rest. */
import type { KeyEvent } from "../../term/types.ts";
import { newer, older } from "./browse.ts";
import { nextStop, previousStop } from "./cells.ts";
import { cleanText, plainText, slice } from "./document.ts";
import { columnOf, lineEnd, lineStart, type Place, placeAt, rowAt, rowOf } from "./layout.ts";
import {
  edit,
  type EditorState,
  hasSelection,
  layout,
  place,
  type Range,
  redo,
  selection,
  undo,
} from "./state.ts";
import { deleteWordLeft, deleteWordRight, wordLeft, wordRight } from "./words.ts";

export interface Step {
  readonly state: EditorState;
  /** False: the editor has no use for this event, the owner may take it. */
  readonly handled: boolean;
  /** For the clipboard. */
  readonly copy: string | null;
}

const done = (state: EditorState): Step => ({ state, handled: true, copy: null });
export const ignored = (state: EditorState): Step => ({ state, handled: false, copy: null });

const go = (state: EditorState, to: Place | number, select: boolean, goal: number | null = null) =>
  done(place(state, to, select ? state.caret.anchor : undefined, goal));

function leftOrRight(state: EditorState, key: KeyEvent): Step {
  const { document, caret } = state;
  const left = key.key === "left";
  if (key.ctrl || key.alt)
    return go(state, (left ? wordLeft : wordRight)(document.text, caret.at), key.shift);
  if (hasSelection(state) && !key.shift) {
    const { start, end } = selection(state);
    return go(state, left ? start : end, false);
  }
  return go(state, (left ? previousStop : nextStop)(document.text, caret.at), key.shift);
}

function upOrDown(state: EditorState, key: KeyEvent): Step {
  const { document } = state;
  const up = key.key === "up";
  if (state.landed && !key.shift) return done(up ? older(state) : newer(state));
  const { start, end } = selection(state);
  const from: Place =
    hasSelection(state) && !key.shift ? { at: up ? start : end, rowEnd: false } : state.caret;
  const shown = layout(state);
  const row = rowOf(shown, from) + (up ? -1 : 1);
  if (row >= 0 && row < shown.rows) {
    const goal = state.goal ?? columnOf(document, shown, from);
    return go(state, placeAt(document, shown, row, goal), key.shift, goal);
  }
  const edge = up ? 0 : document.text.length;
  if (state.caret.at !== edge || (hasSelection(state) && !key.shift))
    return go(state, edge, key.shift);
  if (key.shift) return done(state);
  const turned = up ? older(state) : newer(state);
  return turned === state ? ignored(state) : done(turned);
}

function homeOrEnd(state: EditorState, key: KeyEvent, home: boolean): Step {
  const { text } = state.document;
  const { at } = state.caret;
  if (key.ctrl && key.key !== "e") return go(state, home ? 0 : text.length, key.shift);
  const shown = layout(state);
  const row = rowAt(shown, rowOf(shown, state.caret));
  if (home) return go(state, at === row.start ? lineStart(text, at) : row.start, key.shift);
  if (at === row.end) return go(state, lineEnd(text, at), key.shift);
  return go(state, { at: row.end, rowEnd: row.soft }, key.shift);
}

/** Deletes the selection, or else up to where `to` says. */
function remove(
  state: EditorState,
  to: (text: string, at: number) => number,
  group: "back" | "forward" | null,
): Step {
  if (hasSelection(state)) return done(edit(state, selection(state), { text: "", pieces: [] }));
  const { at } = state.caret;
  const other = to(state.document.text, at);
  if (other === at) return done(state);
  const range: Range = { start: Math.min(at, other), end: Math.max(at, other) };
  return done(edit(state, range, { text: "", pieces: [] }, group));
}

const toLineStart = (text: string, at: number) => {
  const start = lineStart(text, at);
  return start === at ? Math.max(0, at - 1) : start;
};

export function copySelection(state: EditorState, cut: boolean): Step {
  if (!hasSelection(state) || state.options.secret) return ignored(state);
  const range = selection(state);
  const document = slice(state.document, range.start, range.end);
  const text = plainText(document);
  const kept = { ...state, copied: { text, document } };
  return {
    state: cut ? edit(kept, range, { text: "", pieces: [] }) : kept,
    handled: true,
    copy: text,
  };
}

const newLine = (state: EditorState): Step =>
  state.options.multiline
    ? done(edit(state, selection(state), { text: "\n", pieces: [] }, "type"))
    : ignored(state);

function withControl(state: EditorState, key: KeyEvent): Step {
  switch (key.key) {
    case "a":
      return done(place(state, state.document.text.length, 0));
    case "e":
      return homeOrEnd(state, key, false);
    case "w":
      return remove(state, deleteWordLeft, null);
    case "u":
      return remove(state, toLineStart, null);
    case "j":
      return newLine(state);
    case "c":
    case "x":
      return copySelection(state, key.key === "x");
    case "z":
      if ((key.shift ? state.redo : state.undo) === null) return ignored(state);
      return done(key.shift ? redo(state) : undo(state));
    case "y":
      return state.redo === null ? ignored(state) : done(redo(state));
    default:
      return ignored(state);
  }
}

function withAlt(state: EditorState, key: KeyEvent): Step {
  const { text } = state.document;
  const { at } = state.caret;
  if (key.key === "b") return go(state, wordLeft(text, at), key.shift);
  if (key.key === "f") return go(state, wordRight(text, at), key.shift);
  return key.key === "d" ? remove(state, deleteWordRight, null) : ignored(state);
}

export function type(state: EditorState, raw: string): Step {
  const cleaned = cleanText(raw);
  const text = state.options.multiline ? cleaned : cleaned.replaceAll("\n", " ");
  if (text === "") return ignored(state);
  return done(edit(state, selection(state), { text, pieces: [] }, "type"));
}

export function press(state: EditorState, key: KeyEvent): Step {
  switch (key.key) {
    case "left":
    case "right":
      return leftOrRight(state, key);
    case "up":
    case "down":
      return key.ctrl || key.alt ? ignored(state) : upOrDown(state, key);
    case "home":
    case "end":
      return homeOrEnd(state, key, key.key === "home");
    case "backspace":
      return key.ctrl || key.alt
        ? remove(state, deleteWordLeft, null)
        : remove(state, previousStop, "back");
    case "delete":
      return key.ctrl || key.alt
        ? remove(state, deleteWordRight, null)
        : remove(state, nextStop, "forward");
    case "enter":
      return key.shift || key.alt ? newLine(state) : ignored(state);
    case "escape":
    case "tab":
      return ignored(state);
  }
  // Both together is AltGr on some systems, and then the key types something.
  if (key.ctrl !== key.alt) return key.ctrl ? withControl(state, key) : withAlt(state, key);
  return key.text === null ? ignored(state) : type(state, key.text);
}
