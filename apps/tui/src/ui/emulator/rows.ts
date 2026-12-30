/** The cells of another program as our lines. Its colours stay; what it leaves to the terminal is left to ours. */
import type { GhosttyColor, GhosttyRow } from "@t3tools/terminal-ghostty/core";

import { paletteColor } from "../../term/color.ts";
import type { Capabilities, Rgb } from "../../term/types.ts";
import { measure } from "../text/cells.ts";
import type { Line, Span, Style } from "../types.ts";

/** The empty cell behind a wide character, which says nothing about itself. */
const SPACER_TAIL = 2;

const keyOf = ({ r, g, b }: GhosttyColor) => (r << 16) | (g << 8) | b;
export const colorOf = ([r, g, b]: Rgb): GhosttyColor => ({ r, g, b });

export const paletteOf = ({ palette }: Capabilities) =>
  Array.from({ length: 16 }, (_, i) => colorOf(paletteColor(i, palette)));

/** Text that takes exactly the cells the program counted with. */
function fitting(text: string, cells: number): string {
  const width = measure(text);
  if (width === cells) return text;
  if (width < cells) return text + " ".repeat(cells - width);
  const first = String.fromCodePoint(text.codePointAt(0)!);
  return measure(first) === cells ? first : "?".padEnd(cells);
}

export function createRowReader(
  foreground: GhosttyColor,
  background: GhosttyColor,
  capabilities: Capabilities,
): (row: GhosttyRow) => Line {
  const text = keyOf(foreground);
  const ground = keyOf(background);
  const indexes = new Map(paletteOf(capabilities).map((color, i) => [keyOf(color), i]));
  const lines = new WeakMap<GhosttyRow, Line>();
  let styles = new Map<string, Style | undefined>();

  const exact = (color: GhosttyColor, own: number) => {
    const key = keyOf(color);
    return key === own ? null : (indexes.get(key) ?? ([color.r, color.g, color.b] as const));
  };
  const styleOf = (cell: GhosttyRow["cells"][number]): Style | undefined => {
    const front = keyOf(cell.foreground);
    const back = keyOf(cell.background);
    const flags =
      (cell.bold ? 1 : 0) |
      (cell.italic ? 2 : 0) |
      (cell.underline ? 4 : 0) |
      (cell.strikethrough ? 8 : 0);
    const key = `${front},${back},${flags}`;
    if (styles.has(key)) return styles.get(key);
    if (styles.size > 20_000) styles = new Map();
    // Swapped defaults stay swapped, whatever they are in the terminal.
    const reverse = front === ground && back === text && text !== ground;
    const style: Style | undefined =
      front === text && back === ground && flags === 0
        ? undefined
        : {
            exact: reverse
              ? { fg: null, bg: null, reverse }
              : { fg: exact(cell.foreground, text), bg: exact(cell.background, ground) },
            ...(cell.bold && { bold: true }),
            ...(cell.italic && { italic: true }),
            ...(cell.underline && { underline: true }),
            ...(cell.strikethrough && { strike: true }),
          };
    styles.set(key, style);
    return style;
  };

  return (row) => {
    const known = lines.get(row);
    if (known !== undefined) return known;
    const spans: Array<Span> = [];
    let part = "";
    let current: Style | undefined;
    const flush = () => {
      if (part !== "")
        spans.push(current === undefined ? { text: part } : { text: part, style: current });
      part = "";
    };
    row.cells.forEach((cell, i) => {
      if (cell.wide === SPACER_TAIL) return;
      const style = styleOf(cell);
      if (style !== current) {
        flush();
        current = style;
      }
      const cells = row.cells[i + 1]?.wide === SPACER_TAIL ? 2 : 1;
      const shown = cell.invisible || cell.text === "" ? " " : cell.text;
      part += cells === 1 && shown.length === 1 && shown < "\x7f" ? shown : fitting(shown, cells);
    });
    if (current === undefined) part = part.trimEnd();
    flush();
    const line: Line = { spans, full: true, wrapped: row.isWrapContinuation };
    lines.set(row, line);
    return line;
  };
}
