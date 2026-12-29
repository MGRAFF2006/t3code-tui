/** Styles as single numbers, so that cells compare and copy fast. The meaning stays; colours come later. */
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
const LINKS_MAX = 0x7ffff;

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

/** `style` on top of `base`: what it does not say, the base decides. */
export function styleNumber(style: Style | undefined, base = 0): number {
  if (style === undefined) return base;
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

export const meaningOf = (value: number): Meaning => ({
  ink: INKS[value & INK]!,
  paper: PAPERS[(value & PAPER) >> 5]!,
  bold: (value & BOLD) !== 0,
  italic: (value & ITALIC) !== 0,
  strike: (value & STRIKE) !== 0,
  underline: (value & UNDERLINE) !== 0,
  link: links[value >>> LINK_SHIFT] || null,
});
