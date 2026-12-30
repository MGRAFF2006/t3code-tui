/** Styles as single numbers, so that cells compare and copy fast. The meaning stays; colours come later. */
import type { CellStyle } from "../../term/types.ts";
import type { Ink, Paper, Style } from "../types.ts";

export const INKS = [
  "text",
  "quiet",
  "rule",
  "accent",
  "needs",
  "failed",
  "woke",
  "done",
  "working",
  "running",
  "added",
  "removed",
  "code",
  "keyword",
  "string",
  "comment",
  "number",
  "type",
  "function",
] as const satisfies ReadonlyArray<Ink>;
export const PAPERS = [
  null,
  "marked",
  "selected",
  "added",
  "removed",
] as const satisfies ReadonlyArray<Paper | null>;

const INK_NUMBER = Object.fromEntries(INKS.map((ink, i) => [ink, i])) as Record<Ink, number>;
const PAPER_NUMBER = Object.fromEntries(PAPERS.map((paper, i) => [paper, i << 5])) as Record<
  Paper,
  number
>;

const INK = 0x1f;
export const PAPER = 0xe0;
const BOLD = 0x100;
const ITALIC = 0x200;
const STRIKE = 0x400;
const UNDERLINE = 0x800;
/** Only while drawing: the text is one of our symbols and may be swapped. Never stored in a cell. */
export const ICON = 0x1000;
const LINK_SHIFT = 13;
const LINKS_MAX = 0x3ffff;
/** Colours of another program, on a paper of ours where it leaves the background to the terminal. */
export type ExactStyle = CellStyle & { readonly paper: Paper | null };
/** A style with exact colours: the rest of the number is its place in a table. */
const EXACT = 0x80000000;
const EXACT_MAX = 50_000;

const links: Array<string> = [""];
const linkNumbers = new Map<string, number>();
function linkNumber(link: string): number {
  const known = linkNumbers.get(link);
  if (known !== undefined) return known;
  if (links.length > LINKS_MAX) return 0;
  links.push(link);
  linkNumbers.set(link, links.length - 1);
  return links.length - 1;
}

let exact: Array<ExactStyle> = [];
const exactNumbers = new Map<string, number>();
const exactKnown = new WeakMap<Style, { readonly from: number; readonly number: number }>();
/** Goes up when the table was emptied. Numbers from before mean nothing then, and the screen has to be drawn again. */
export let exactGeneration = 0;

function exactNumber(cell: ExactStyle): number {
  const key = JSON.stringify(cell);
  const known = exactNumbers.get(key);
  if (known !== undefined) return known;
  if (exact.length >= EXACT_MAX) {
    exact = [];
    exactNumbers.clear();
    exactGeneration++;
  }
  const number = (EXACT | exact.length) >>> 0;
  exact.push(cell);
  exactNumbers.set(key, number);
  return number;
}

function exactStyle(
  style: Style,
  { fg, bg, reverse = false }: NonNullable<Style["exact"]>,
): number {
  const known = exactKnown.get(style);
  if (known?.from === exactGeneration) return known.number;
  const number = exactNumber({
    fg,
    bg,
    bold: style.bold === true,
    dim: false,
    italic: style.italic === true,
    reverse,
    strike: style.strike === true,
    underline: style.underline === true ? "single" : "none",
    link: style.link ?? null,
    paper: style.paper ?? null,
  });
  exactKnown.set(style, { from: exactGeneration, number });
  return number;
}

export const isExact = (value: number) => value >= EXACT;
export const exactOf = (value: number): ExactStyle | undefined =>
  value >= EXACT ? exact[value - EXACT] : undefined;

const SELECTED = PAPER_NUMBER.selected;

/** Exact text that comes to stand on a paper. */
export function exactOnPaper(value: number, below: number): number {
  const cell = exactOf(value);
  const paper = exactOf(below)?.paper ?? PAPERS[isExact(below) ? 0 : (below & PAPER) >> 5]!;
  if (cell === undefined || cell.paper !== null || paper === null) return value;
  return exactNumber({ ...cell, paper });
}

/** The same text, selected. Exact colours are swapped instead. */
export function selectedStyle(value: number): number {
  const cell = exactOf(value);
  if (cell === undefined) return (value & ~PAPER) | SELECTED;
  return exactNumber({ ...cell, reverse: !cell.reverse });
}

/** `style` on top of `base`: what it does not say, the base decides. */
export function styleNumber(style: Style | undefined, base = 0): number {
  if (style === undefined) return base;
  if (style.exact !== undefined) return exactStyle(style, style.exact);
  let value = base;
  if (style.ink !== undefined) value = (value & ~INK) | INK_NUMBER[style.ink];
  if (style.paper !== undefined) value = (value & ~PAPER) | PAPER_NUMBER[style.paper];
  if (style.bold !== undefined) value = style.bold ? value | BOLD : value & ~BOLD;
  if (style.italic !== undefined) value = style.italic ? value | ITALIC : value & ~ITALIC;
  if (style.strike !== undefined) value = style.strike ? value | STRIKE : value & ~STRIKE;
  if (style.underline !== undefined)
    value = style.underline ? value | UNDERLINE : value & ~UNDERLINE;
  if (style.icon === true) value |= ICON;
  if (style.link !== undefined)
    value = ((value & 0x1fff) | (linkNumber(style.link) << LINK_SHIFT)) >>> 0;
  return value;
}

export interface Meaning {
  readonly ink: Ink;
  readonly paper: Paper | null;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly strike: boolean;
  readonly underline: boolean;
  readonly link: string | null;
}

export function meaningOf(value: number): Meaning {
  const cell = exactOf(value);
  if (cell !== undefined) {
    const { bold, italic, strike, underline, link, paper } = cell;
    return {
      ink: "text",
      paper,
      bold,
      italic,
      strike,
      underline: underline !== "none",
      link,
    };
  }
  return {
    ink: INKS[value & INK]!,
    paper: PAPERS[(value & PAPER) >> 5]!,
    bold: (value & BOLD) !== 0,
    italic: (value & ITALIC) !== 0,
    strike: (value & STRIKE) !== 0,
    underline: (value & UNDERLINE) !== 0,
    link: links[value >>> LINK_SHIFT] || null,
  };
}
