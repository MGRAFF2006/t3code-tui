/**
 * Pictures for terminals without the Kitty protocol. The terminal layer owns escape codes; these two belong there and
 * live here only because nothing else needs them.
 */
import type { CellStyle, FrameEncoder, Rgb } from "../../term/types.ts";
import type { Pixels } from "./png.ts";

const ESCAPE = String.fromCharCode(27);

/** iTerm2 takes the file itself and fits it into the cells. */
export const iterm2 = (png: Uint8Array, columns: number, rows: number) =>
  `${ESCAPE}]1337;File=inline=1;size=${png.length};width=${columns};height=${rows};preserveAspectRatio=0;doNotMoveCursor=1:${Buffer.from(png.buffer, png.byteOffset, png.byteLength).toString("base64")}${ESCAPE}\\`;

/** As many colours as every sixel terminal has room for. */
const MOST_COLORS = 250;
/** 32 steps of red, green and blue. */
const binOf = (data: Uint8Array, at: number) =>
  ((data[at]! >> 3) << 10) | ((data[at + 1]! >> 3) << 5) | (data[at + 2]! >> 3);

/** The most common colours, each the mean of what it stands for, and which of them each of the 32768 steps becomes. */
function reduce(data: Uint8Array) {
  const count = new Uint32Array(1 << 15);
  const sums = [0, 1, 2].map(() => new Float64Array(1 << 15));
  for (let at = 0; at < data.length; at += 4) {
    const bin = binOf(data, at);
    count[bin]!++;
    for (let c = 0; c < 3; c++) sums[c]![bin]! += data[at + c]!;
  }
  const used = Array.from(count.keys()).filter((bin) => count[bin]! > 0);
  used.sort((one, other) => count[other]! - count[one]!);
  const mean = (bin: number): Rgb => [
    sums[0]![bin]! / count[bin]!,
    sums[1]![bin]! / count[bin]!,
    sums[2]![bin]! / count[bin]!,
  ];
  const palette = used.slice(0, MOST_COLORS).map(mean);
  const colorOf = new Uint8Array(1 << 15);
  used.forEach((bin, i) => {
    if (i < MOST_COLORS) {
      colorOf[bin] = i;
      return;
    }
    const [red, green, blue] = mean(bin);
    let least = Number.POSITIVE_INFINITY;
    palette.forEach((color, k) => {
      const far =
        2 * (color[0] - red) ** 2 + 4 * (color[1] - green) ** 2 + 3 * (color[2] - blue) ** 2;
      if (far < least) [least, colorOf[bin]] = [far, k];
    });
  });
  return { palette, colorOf };
}

/** Sixel: bands of six rows, each a layer per colour. */
export function sixel({ width, height, data }: Pixels): string {
  const { palette, colorOf } = reduce(data);
  const percent = (value: number) => Math.round((value * 100) / 255);
  let out = `${ESCAPE}P0;1q"1;1;${width};${height}`;
  const named = new Set<number>();
  for (let top = 0; top < height; top += 6) {
    const layers = new Map<number, Uint8Array>();
    for (let y = top; y < Math.min(height, top + 6); y++)
      for (let x = 0; x < width; x++) {
        const color = colorOf[binOf(data, (y * width + x) * 4)]!;
        let layer = layers.get(color);
        if (layer === undefined) layers.set(color, (layer = new Uint8Array(width)));
        layer[x]! |= 1 << (y - top);
      }
    for (const [color, layer] of layers) {
      if (!named.has(color)) {
        named.add(color);
        out += `#${color};2;${palette[color]!.map(percent).join(";")}`;
      }
      // Naming a colour does not choose it everywhere.
      out += `#${color}`;
      for (let x = 0; x < width;) {
        let end = x + 1;
        while (end < width && layer[end] === layer[x]) end++;
        if (end === width && layer[x] === 0) break;
        const char = String.fromCharCode(63 + layer[x]!);
        out += end - x > 3 ? `!${end - x}${char}` : char.repeat(end - x);
        x = end;
      }
      out += "$";
    }
    out += "-";
  }
  return `${out}${ESCAPE}\\`;
}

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
