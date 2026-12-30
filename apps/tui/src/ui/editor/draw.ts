/** Draws the visible rows. What it draws follows from the state alone. */
import type { Style, Surface } from "../types.ts";
import { type Cell, cellsOfRow, columnOf, rowAt, rowOf } from "./layout.ts";
import { type EditorState, height, hidden, inset, layout, selection } from "./state.ts";

const QUIET: Style = { ink: "quiet" };
const PLAIN: Style = {};
const SELECTED: Style = { paper: "selected" };
const PIECE_STYLE: Style = { underline: true };
const PIECE_SELECTED: Style = { underline: true, paper: "selected" };

const PLAIN_TEXT = /^[\x20-\x7e]+$/;

/** `focused` puts the one real cursor here. The surface is `state.width` wide and at least `height(state)` high. */
export function draw(state: EditorState, surface: Surface, focused: boolean): void {
  const { document, options, caret, top } = state;
  const drawn = (cell: Cell) =>
    options.secret && !options.revealed
      ? "*".repeat(cell.cells)
      : cell.text === "\t"
        ? " ".repeat(cell.cells)
        : cell.text;
  const shown = layout(state);
  const visible = Math.min(height(state), surface.height);
  const left = inset(state);
  if (left > 0) surface.text(0, 0, options.label, QUIET, left);
  if (document.text === "" && options.placeholder !== "") {
    surface.text(left, 0, options.placeholder, QUIET, surface.width - left);
  }
  const { start: from, end: to } = selection(state);
  const caretRow = rowOf(shown, caret) - top;
  const caretColumn = Math.min(surface.width - 1, left + columnOf(document, shown, caret));

  for (let y = 0; y < visible; y += 1) {
    const row = rowAt(shown, top + y);
    const cells = cellsOfRow(document, shown, row);
    for (let index = 0; index < cells.length;) {
      const cell = cells[index];
      if (cell === undefined) break;
      const selected = cell.start >= from && cell.start < to;
      index += 1;
      if (cell.piece !== null) {
        const style = selected ? PIECE_SELECTED : PIECE_STYLE;
        surface.text(left + cell.column, y, cell.piece.label, style, cell.cells);
        continue;
      }
      let text = drawn(cell);
      // Only plain letters are drawn together. What the drawing layer makes of a joiner or a mark depends on what is
      // next to it, and it must be what was measured.
      let next = cells[index];
      const plain = PLAIN_TEXT.test(text);
      while (plain && next && (next.start >= from && next.start < to) === selected) {
        if (next.piece !== null || !PLAIN_TEXT.test(drawn(next))) break;
        text += drawn(next);
        index += 1;
        next = cells[index];
      }
      surface.text(left + cell.column, y, text, selected ? SELECTED : focused ? PLAIN : QUIET);
    }
    const last = cells.at(-1);
    // A selected line break shows as one cell, so an empty line can be seen to be selected.
    if (!row.soft && row.end >= from && row.end < to)
      surface.text(left + (last ? last.column + last.cells : 0), y, " ", SELECTED);
  }

  const { above, below } = hidden(state);
  const sign = (y: number, text: string) => {
    if (caretRow !== y || caretColumn !== surface.width - 1)
      surface.text(surface.width - 1, y, text, QUIET);
  };
  if (visible === 1 && above > 0 && below > 0) sign(0, "…");
  else {
    if (above > 0) sign(0, "↑");
    if (below > 0) sign(visible - 1, "↓");
  }
  if (focused && caretRow >= 0 && caretRow < visible) surface.cursor(caretColumn, caretRow);
}
