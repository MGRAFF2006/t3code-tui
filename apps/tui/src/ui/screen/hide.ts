/** Cells that the terminal shows as dots. Whoever draws, selects or copies keeps the real ones. */
import { type Grid, isCluster, REST } from "./grid.ts";

const DOT = 0x2022;
/** Stands for the second cell of a wide character and for what has no single code unit. */
const NO_LETTER = "\u{fffc}";

export interface HiddenCells {
  readonly x: number;
  readonly y: number;
  readonly width: number;
}
/** Gets the rows of a frame, one UTF-16 unit for each cell, so that an index is a cell. */
export type Hide = (rows: ReadonlyArray<string>) => ReadonlyArray<HiddenCells>;

export function rowTexts({ glyphs, width, height }: Grid): ReadonlyArray<string> {
  const rows: Array<string> = [];
  for (let y = 0; y < height; y++) {
    let text = "";
    for (let i = y * width; i < (y + 1) * width; i++) {
      const glyph = glyphs[i]!;
      text +=
        glyph === REST || glyph > 0xffff || isCluster(glyph)
          ? NO_LETTER
          : String.fromCharCode(glyph);
    }
    rows.push(text);
  }
  return rows;
}

/** `to` becomes `from` with those cells as dots, in the style they have. Never half of a wide character. */
export function hideCells(from: Grid, to: Grid, hide: Hide): void {
  const { width, height } = from;
  to.glyphs.set(from.glyphs);
  to.styles.set(from.styles);
  for (const cells of hide(rowTexts(from))) {
    if (cells.y < 0 || cells.y >= height) continue;
    const row = cells.y * width;
    let start = Math.max(0, cells.x);
    let end = Math.min(width, cells.x + cells.width);
    if (start >= end) continue;
    if (from.glyphs[row + start] === REST) start -= 1;
    if (end < width && from.glyphs[row + end] === REST) end += 1;
    to.glyphs.fill(DOT, row + start, row + end);
  }
}
