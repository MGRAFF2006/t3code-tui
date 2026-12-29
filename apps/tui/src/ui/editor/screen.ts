/** Test help: types like a person, and shows what a person would see. */
import type { KeyEvent, MouseEvent, TerminalEvent } from "../../term/types.ts";
import { createTestScreen } from "../testing.ts";
import { nextStop } from "./cells.ts";
import { draw, type EditorState, height, sized, update } from "./index.ts";

/** `ctrl+shift+left`, or a single character. */
export function key(name: string): KeyEvent {
  const parts = name === "+" ? ["+"] : name.split("+");
  const last = parts.at(-1) ?? "";
  const ctrl = parts.includes("ctrl");
  const alt = parts.includes("alt");
  const single = nextStop(last, 0) === last.length;
  const text = ctrl || alt ? null : last === "space" ? " " : single ? last : null;
  return { type: "key", key: last.toLowerCase(), ctrl, alt, shift: parts.includes("shift"), text };
}
export const paste = (text: string): TerminalEvent => ({ type: "paste", text });
export const mouse = (
  action: MouseEvent["action"],
  x: number,
  y: number,
  clicks = 1,
  shift = false,
): MouseEvent => ({ type: "mouse", action, button: "left", x, y, clicks, shift, ctrl: false });

/** `"text"` is typed letter by letter, `<ctrl+left>` is a key; anything else is an event. */
export function play(
  start: EditorState,
  ...steps: ReadonlyArray<string | TerminalEvent>
): EditorState {
  let state = start;
  const send = (event: TerminalEvent) => {
    state = update(state, event).state;
  };
  for (const step of steps) {
    if (typeof step !== "string") {
      send(step);
      continue;
    }
    for (const part of step.split(/(<[a-z0-9+]+>)/)) {
      if (/^<.+>$/.test(part)) send(key(part.slice(1, -1)));
      else
        for (let at = 0; at < part.length;) {
          const end = nextStop(part, at);
          send(key(part.slice(at, end)));
          at = end;
        }
    }
  }
  return state;
}

/** Rows as seen: `|` is the cursor, `‹ ›` the selection. */
export function show(state: EditorState): ReadonlyArray<string> {
  const rows = height(state);
  const screen = createTestScreen({ columns: state.width, rows });
  screen.renderer.setView((surface) => draw(state, surface, true));
  const { cursor } = screen;
  return Array.from({ length: rows }, (_, y) => {
    let line = "";
    let selected = false;
    for (let x = 0; x < state.width; x += 1) {
      const { text, paper } = screen.cell(x, y);
      if ((paper === "selected") !== selected) {
        selected = !selected;
        line += selected ? "‹" : "›";
      }
      if (cursor?.x === x && cursor.y === y) line += "|";
      line += text;
    }
    return `${line}${selected ? "›" : ""}`.trimEnd();
  });
}

export const box = (state: EditorState, width: number, rows = 5) => sized(state, width, rows);
