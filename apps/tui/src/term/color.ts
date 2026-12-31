import type { Rgb } from "./types.ts";

/** xterm's own sixteen, used until the terminal has told us its palette. */
const XTERM_16: ReadonlyArray<Rgb> = [
  [0, 0, 0],
  [205, 0, 0],
  [0, 205, 0],
  [205, 205, 0],
  [0, 0, 238],
  [205, 0, 205],
  [0, 205, 205],
  [229, 229, 229],
  [127, 127, 127],
  [255, 0, 0],
  [0, 255, 0],
  [255, 255, 0],
  [92, 92, 255],
  [255, 0, 255],
  [0, 255, 255],
  [255, 255, 255],
];

const CUBE = [0, 95, 135, 175, 215, 255];

/** Colours 16 to 255 are the same in every terminal. */
const FIXED: ReadonlyArray<Rgb> = Array.from({ length: 240 }, (_, index): Rgb => {
  if (index >= 216) {
    const grey = 8 + (index - 216) * 10;
    return [grey, grey, grey];
  }
  return [CUBE[Math.floor(index / 36)]!, CUBE[Math.floor(index / 6) % 6]!, CUBE[index % 6]!];
});

type Lab = readonly [number, number, number];

const linear = (channel: number) => {
  const part = channel / 255;
  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
};

/** OKLab, where equal distances look about equally different. */
function lab([r, g, b]: Rgb): Lab {
  const [red, green, blue] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function nearest(color: Rgb, candidates: ReadonlyArray<Lab>): number {
  const wanted = lab(color);
  let best = 0;
  let distance = Infinity;
  for (const [index, candidate] of candidates.entries()) {
    const now =
      (wanted[0] - candidate[0]) ** 2 +
      (wanted[1] - candidate[1]) ** 2 +
      (wanted[2] - candidate[2]) ** 2;
    if (now < distance) {
      best = index;
      distance = now;
    }
  }
  return best;
}

const FIXED_LAB = FIXED.map(lab);
const CUBE_LAB = FIXED_LAB.slice(0, 216);

/** The closest of the colours 16 to 255. The first sixteen are the user's own and could be anything. */
export const to256 = (color: Rgb): number => 16 + nearest(color, FIXED_LAB);

/** The closest of the 216 with a hue of their own. A pale colour would become one of the greys otherwise. */
export const toCube = (color: Rgb): Rgb => FIXED[nearest(color, CUBE_LAB)]!;

/** The closest of the sixteen, by the terminal's real palette when it is known. */
export const to16 = (color: Rgb, palette: ReadonlyArray<Rgb> | null): number =>
  nearest(color, (palette ?? XTERM_16).map(lab));

/** What a palette number looks like. */
export const paletteColor = (index: number, palette: ReadonlyArray<Rgb> | null): Rgb =>
  (index < 16 ? (palette ?? XTERM_16)[index] : FIXED[index - 16]) ?? [0, 0, 0];
