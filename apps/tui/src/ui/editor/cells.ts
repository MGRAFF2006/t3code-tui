/** Where characters begin and end in text that is being edited, by the drawing layer's table. */
import { measure, step, stepEnd } from "../text/cells.ts";

/** Stands in the text for one piece, so a piece is one character everywhere. Never comes in from outside. */
export const PIECE = "￼";

/** Nothing in front of these can hold on to them. Everything else is read together with what precedes it. */
const startsAlone = (code: number) =>
  code < 0x300 || (code >= 0x3400 && code <= 0x9fff) || code === 0xfffc;
/** How far to look back for one of them. Runs of nothing but emoji can be longer, sequences are not. */
const LOOK_BACK = 256;

/** The grapheme that holds the UTF-16 unit at `index`, which must be inside `text`. */
export function clusterAt(text: string, index: number): { start: number; end: number } {
  if (startsAlone(text.charCodeAt(index))) return { start: index, end: nextStop(text, index) };
  const last = Math.max(0, index - LOOK_BACK);
  let start = index;
  while (start > last && !startsAlone(text.charCodeAt(start))) start -= 1;
  if (start > 0 && start === last && (text.charCodeAt(start) & 0xfc00) === 0xdc00) start -= 1;
  for (;;) {
    const end = nextStop(text, start);
    if (end > index) return { start, end };
    start = end;
  }
}

/** The end of the grapheme that starts at `at`. */
export function nextStop(text: string, at: number): number {
  if (at >= text.length) return text.length;
  if (text.charCodeAt(at) < 0x300 && !(text.charCodeAt(at + 1) >= 0x300)) return at + 1;
  if (text[at] === PIECE) return at + 1;
  step(text, at);
  return stepEnd;
}

export const previousStop = (text: string, at: number) =>
  at <= 0 ? 0 : clusterAt(text, at - 1).start;

/** `at`, or the end of the grapheme it is inside of. */
export function snap(text: string, at: number): number {
  if (at <= 0) return 0;
  if (at >= text.length) return text.length;
  const cluster = clusterAt(text, at);
  return cluster.start === at ? at : cluster.end;
}

/** Cells of one grapheme when it is drawn by itself. */
export const cellsOf = (cluster: string): number =>
  cluster.length === 1 && cluster >= " " && cluster <= "~" ? 1 : measure(cluster);
