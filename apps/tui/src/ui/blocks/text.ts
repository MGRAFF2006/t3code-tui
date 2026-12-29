/** Small helpers for spans, and the grid every page keeps: bar, symbol, an empty column, text from column 4. */
import { measure } from "../text/cells.ts";
import { spansWidth, wrap } from "../text/wrap.ts";
import type { Ink, Line, Span, Style } from "../types.ts";

export const QUIET: Style = { ink: "quiet" };
export const BOLD: Style = { bold: true };

export const quiet = (text: string): Span => ({ text, style: QUIET });
export const bold = (text: string): Span => ({ text, style: BOLD });
export const inked = (text: string, ink: Ink, more: Style = {}): Span => ({
  text,
  style: { ink, ...more },
});

/** `text` followed by blanks up to `width` cells. */
export const padded = (text: string, width: number) =>
  text + " ".repeat(Math.max(0, width - measure(text)));

export const INDENT = 3;
const EMPTY_START: Span = { text: " ".repeat(INDENT) };

/** Text as rows from column 4, with a free column at the right. `symbol` stands in column 2, `right` in the first row. */
export function paragraph(
  text: string | ReadonlyArray<Span>,
  width: number,
  options: {
    readonly style?: Style;
    readonly symbol?: Span | undefined;
    readonly right?: ReadonlyArray<Span> | undefined;
  } = {},
): ReadonlyArray<Line> {
  const { style, symbol, right } = options;
  const spans = typeof text === "string" ? [{ text, ...(style && { style }) }] : text;
  const lines = wrap(spans, width - 1 - (right ? spansWidth(right) + 2 : 0), {
    first: symbol ? [{ text: " " }, symbol, { text: " " }] : [EMPTY_START],
    rest: [EMPTY_START],
    firstGutter: INDENT,
  });
  return right ? lines.map((line, index) => (index === 0 ? { ...line, right } : line)) : lines;
}
