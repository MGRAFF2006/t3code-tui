/** What to write so that a terminal showing `front` shows `back`. */
import type { Capabilities, CellStyle, FrameEncoder } from "../../term/types.ts";
import { toAscii } from "../text/ascii.ts";
import type { Theme } from "../theme.ts";
import { BLANK, glyphText, type Grid, isCluster, REST } from "./grid.ts";

/** Unchanged cells between two changes are written again if that is shorter than moving. */
const BRIDGE = 4;
/** Fewer trailing blanks than this are written out. */
const CLEAR_FROM = 6;

/**
 * Terminals disagree about the width of these: emoji, clusters of several code points, wide symbols of the basic plane.
 * We blank their cells first and then say where to go on, so a disagreement never moves the rest of the row.
 */
const isRisky = (glyph: number, wide: boolean) =>
  glyph >= 0x1f000 ? glyph < 0x20000 || isCluster(glyph) : wide && glyph < 0x2e80;

const FLAG = /^[\u{1f1e6}-\u{1f1ff}]{2}$/u;
/** What follows the first picture of a sequence: skin, joined pictures, tags. And the frame around a keycap. */
const EMOJI_PARTS =
  /(?<=.)(?:\u{200d}.*|[\u{e0000}-\u{e007f}]+|[\u{1f3fb}-\u{1f3ff}])|\u{fe0f}?\u{20e3}/gu;

/** For terminals that draw every part of a sequence: the first part, which has the right width everywhere. */
function simpler(cluster: string): string {
  if (FLAG.test(cluster))
    return Array.from(cluster, (letter) =>
      String.fromCodePoint(letter.codePointAt(0)! - 0x1f1e6 + 65),
    ).join("");
  return /[\p{Extended_Pictographic}\u{20e3}]/u.test(cluster)
    ? cluster.replace(EMOJI_PARTS, "")
    : cluster;
}

export interface Look {
  readonly encoder: FrameEncoder;
  readonly style: (number: number) => CellStyle;
  readonly unicode: boolean;
  readonly graphemes: boolean;
  /** Style 0 has a background of ours. */
  readonly painted: boolean;
}

export function createLook(
  encoder: FrameEncoder,
  theme: Theme,
  capabilities: Capabilities,
  painted = false,
): Look {
  const known = new Map<number, CellStyle>();
  return {
    encoder,
    unicode: capabilities.unicode,
    graphemes: capabilities.graphemeWidths,
    painted,
    style: (number) => {
      let style = known.get(number);
      if (style === undefined) known.set(number, (style = theme(number)));
      return style;
    },
  };
}

/** Pass null for `front` if the screen is unknown. Both grids have the same size. */
export function difference(front: Grid | null, back: Grid, look: Look): string {
  const { encoder } = look;
  const { width, height, glyphs, styles } = back;
  const before = front?.glyphs;
  const beforeStyles = front?.styles;
  let out = front ? "" : encoder.clear();
  let current = look.painted ? -1 : 0;
  let shown: CellStyle | null = null;

  const same = (i: number) =>
    before && beforeStyles
      ? glyphs[i] === before[i] && styles[i] === beforeStyles[i]
      : glyphs[i] === BLANK && styles[i] === 0;
  const use = (style: number) => {
    if (style === current) return;
    current = style;
    const next = style === 0 && !look.painted ? null : look.style(style);
    out += encoder.style(next, shown);
    shown = next;
  };

  if (front === null && look.painted) {
    use(0);
    for (let y = 0; y < height; y++) out += encoder.moveTo(0, y) + encoder.clearLine();
  }

  for (let y = 0; y < height; y++) {
    const row = y * width;
    // Behind this column the row is blank.
    let end = width;
    while (end > 0 && glyphs[row + end - 1] === BLANK && styles[row + end - 1] === 0) end--;
    if (width - end < CLEAR_FROM) end = width;
    /** Where the terminal writes next, or -1 if that is unknown. */
    let at = -1;
    /** Cells up to here are written even if unchanged, because something wide may have run over them. */
    let forced = 0;

    for (let x = 0; x < width; x++) {
      const i = row + x;
      if (x >= forced && same(i)) continue;
      if (x >= end) {
        if (at !== x) out += encoder.moveTo(x, y);
        use(0);
        out += encoder.clearLine();
        break;
      }
      const glyph = glyphs[i]!;
      if (glyph === REST) continue;
      if (at !== x) {
        let bridge = at >= 0 && x - at <= BRIDGE;
        for (let k = at; bridge && k < x; k++)
          bridge =
            styles[row + k] === current && glyphs[row + k]! >= BLANK && glyphs[row + k]! < 0x2e80;
        if (bridge) for (let k = at; k < x; k++) out += written(glyphs[row + k]!, 1);
        else out += encoder.moveTo(x, y);
      }
      use(styles[i]!);
      const wide = x + 1 < width && glyphs[i + 1] === REST;
      const cells = wide ? 2 : 1;
      if (isRisky(glyph, wide) && look.unicode) {
        out += " ".repeat(cells) + encoder.moveTo(x, y) + written(glyph, cells);
        at = -1;
        if (glyphText(glyph).length > 2) forced = x + cells + 2;
      } else {
        out += written(glyph, cells);
        // Behind the last column terminals wait to wrap; only a move is safe there.
        at = x + cells < width ? x + cells : -1;
      }
      if (wide) x++;
    }
  }
  return shown === null ? out : out + encoder.style(null, shown);

  function written(glyph: number, cells: number): string {
    if (glyph < 0x7f) return String.fromCharCode(glyph);
    const text = glyphText(glyph);
    if (!look.unicode) return toAscii(text, cells);
    return look.graphemes || !isCluster(glyph) ? text : simpler(text);
  }
}
