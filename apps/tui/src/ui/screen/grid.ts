/** The cells of one frame. A glyph is a code point, or a number above all code points for longer clusters. */
import { step, stepEnd, stepWidth } from "../text/cells.ts";
import { exactOnPaper, ICON, isExact, PAPER } from "./style.ts";

export const BLANK = 32;
/** The second cell of a wide character. */
export const REST = 0;

const FIRST_CLUSTER = 0x110000;
const clusterTexts: Array<string> = [];
const clusterGlyphs = new Map<string, number>();

function glyphOf(cluster: string): number {
  const code = cluster.codePointAt(0)!;
  if (cluster.length === (code > 0xffff ? 2 : 1)) return code;
  let glyph = clusterGlyphs.get(cluster);
  if (glyph === undefined) {
    glyph = FIRST_CLUSTER + clusterTexts.length;
    clusterTexts.push(cluster);
    clusterGlyphs.set(cluster, glyph);
  }
  return glyph;
}

/** A blank that the text layer leaves alone, because a picture is in front of it. */
export function imageGlyph(id: string): number {
  const key = `\0${id}`;
  let glyph = clusterGlyphs.get(key);
  if (glyph === undefined) {
    glyph = FIRST_CLUSTER + clusterTexts.length;
    clusterTexts.push(" ");
    clusterGlyphs.set(key, glyph);
  }
  return glyph;
}

export const isCluster = (glyph: number) => glyph >= FIRST_CLUSTER;
export const glyphText = (glyph: number) =>
  glyph >= FIRST_CLUSTER ? clusterTexts[glyph - FIRST_CLUSTER]! : String.fromCodePoint(glyph);

export class Grid {
  readonly glyphs: Uint32Array;
  readonly styles: Uint32Array;
  readonly width: number;
  readonly height: number;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.glyphs = new Uint32Array(width * height).fill(BLANK);
    this.styles = new Uint32Array(width * height);
  }

  clear(): void {
    this.glyphs.fill(BLANK);
    this.styles.fill(0);
  }

  /** Overwriting half of a wide character leaves a blank in the other half, never half a character. */
  private set(at: number, glyph: number, wide: boolean, style: number): void {
    const { glyphs, styles } = this;
    if (glyphs[at] === REST) glyphs[at - 1] = BLANK;
    const last = wide ? at + 1 : at;
    if (glyphs[last + 1] === REST) glyphs[last + 1] = BLANK;
    // Text on a marked row stays on the marked row.
    if (isExact(style)) styles[at] = exactOnPaper(style, styles[at]!);
    else if ((style & PAPER) === 0 && !isExact(styles[at]!))
      styles[at] = style | (styles[at]! & PAPER);
    else styles[at] = style;
    glyphs[at] = glyph;
    if (!wide) return;
    styles[last] = styles[at]!;
    glyphs[last] = REST;
  }

  /**
   * Puts clean text at x and stops before `limit`, both in cells of the grid. Cells left of `from` are skipped.
   * Returns the x behind the last character, also when it was skipped.
   */
  put(x: number, y: number, text: string, style: number, from: number, limit: number): number {
    const value = isExact(style) ? style : style & ~ICON;
    const row = y * this.width;
    let at = 0;
    while (at < text.length) {
      const code = text.charCodeAt(at);
      let width = 1;
      let glyph = code;
      if (code < 0x7f && !(text.charCodeAt(at + 1) >= 0x300)) at++;
      else {
        step(text, at);
        glyph = glyphOf(text.slice(at, stepEnd));
        width = stepWidth;
        at = stepEnd;
        if (width === 0) continue;
      }
      if (x + width > limit) return x;
      if (x >= from) this.set(row + x, glyph, width === 2, value);
      x += width;
    }
    return x;
  }

  /** Blank cells with a style. Existing text under it goes. */
  fill(x: number, y: number, width: number, height: number, style: number): void {
    for (let row = y; row < y + height; row++)
      for (let column = x; column < x + width; column++)
        this.set(row * this.width + column, BLANK, false, style);
  }
}
