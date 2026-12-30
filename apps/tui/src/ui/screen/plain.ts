/** A frame as plain text for screen readers. Whoever draws, selects or clicks keeps the real cells. */
import type { Cursor } from "../../term/types.ts";
import { clean } from "../text/clean.ts";
import { type Grid, glyphText, REST } from "./grid.ts";

type Place = Pick<Cursor, "x" | "y">;

/** Turns a finished frame into what is read out. */
export type Plain = (frame: {
  /** The text of each cell, row by row. The second cell of a wide character is empty, and so index is column. */
  readonly rows: ReadonlyArray<ReadonlyArray<string>>;
  readonly cursor: Place | null;
}) => {
  /** Text without a style, cut at the width of the screen. Missing rows are empty. */
  readonly rows: ReadonlyArray<string>;
  /** In cells of the new rows. */
  readonly cursor: Place | null;
};

export function cellTexts({ glyphs, width, height }: Grid): ReadonlyArray<ReadonlyArray<string>> {
  return Array.from({ length: height }, (_, y) =>
    Array.from(glyphs.subarray(y * width, (y + 1) * width), (glyph) =>
      glyph === REST ? "" : glyphText(glyph),
    ),
  );
}

/** Puts what `plain` makes of `from` into `to`, and says where the cursor is there. */
export function drawPlain(
  from: Grid,
  cursor: Cursor | null,
  to: Grid,
  plain: Plain,
): Cursor | null {
  const { width, height } = to;
  const made = plain({ rows: cellTexts(from), cursor });
  to.clear();
  made.rows.slice(0, height).forEach((text, y) => to.put(0, y, clean(text), 0, 0, width));
  if (made.cursor === null) return null;
  const within = (value: number, size: number) => Math.max(0, Math.min(size - 1, value));
  return {
    x: within(made.cursor.x, width),
    y: within(made.cursor.y, height),
    ...(cursor?.shape !== undefined && { shape: cursor.shape }),
  };
}
