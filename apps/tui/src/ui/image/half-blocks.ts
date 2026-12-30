import type { Pixels } from "../../term/pictures.ts";
import type { CellStyle, FrameEncoder, Rgb } from "../../term/types.ts";

const PLAIN: CellStyle = {
  fg: null,
  bg: null,
  bold: false,
  dim: false,
  italic: false,
  reverse: false,
  strike: false,
  underline: "none",
  link: null,
};

/** Two pixels in every cell: the text colour above, the paper below. For every terminal with enough colours. */
export function halfBlocks(pixels: Pixels, x: number, y: number, encode: FrameEncoder): string {
  const at = (column: number, row: number): Rgb => {
    const from = (row * pixels.width + column) * 4;
    return [pixels.data[from]!, pixels.data[from + 1]!, pixels.data[from + 2]!];
  };
  let out = "";
  let style: CellStyle | null = null;
  for (let row = 0; row < pixels.height; row += 2) {
    out += encode.moveTo(x, y + row / 2);
    for (let column = 0; column < pixels.width; column++) {
      const next: CellStyle = { ...PLAIN, fg: at(column, row), bg: at(column, row + 1) };
      out += `${encode.style(next, style)}▀`;
      style = next;
    }
  }
  return out + encode.style(null, style);
}
