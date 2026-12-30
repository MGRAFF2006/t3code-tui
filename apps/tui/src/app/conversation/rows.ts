/** Rows on the grid of the conversation: bar, symbol, an empty column, text from column 4. */
import { icon, type SymbolName } from "../../ui/icons.ts";
import { INDENT, inked, padded, quiet, QUIET } from "../../ui/blocks/text.ts";
import { measure, shorten } from "../../ui/text/cells.ts";
import { expandTabs } from "../../ui/text/code-rows.ts";
import { shortenPath } from "../../ui/text/diff.ts";
import { spansWidth, wrap } from "../../ui/text/wrap.ts";
import type { Block, Line, Span, Style } from "../../ui/types.ts";
import { clockTime, running } from "../format.ts";
import { type Call, took } from "./words.ts";

/** A block that lays itself out once per width. */
export function block(key: string, make: (width: number) => ReadonlyArray<Line>): Block {
  let known: { readonly width: number; readonly lines: ReadonlyArray<Line> } | null = null;
  return {
    key,
    lines: (width) => {
      if (known?.width !== width) known = { width, lines: make(width) };
      return known.lines;
    },
  };
}

/** One row. The left side gives way to what stands at the right. */
export const row = (
  symbol: Span | null,
  text: ReadonlyArray<Span>,
  right?: ReadonlyArray<Span>,
): Line => ({
  spans: symbol ? [{ text: " " }, symbol, { text: " " }, ...text] : [{ text: "   " }, ...text],
  gutter: INDENT,
  ...(right && { right }),
});

export const folded = (open: boolean) => icon(open ? "open" : "closed");

/** Two columns that stand under each other in every row: when, and how long. */
export const timed = (at: number, duration: string): ReadonlyArray<Span> => [
  quiet(duration === "" ? clockTime(at) : `${clockTime(at)}  ${duration.padStart(6)}`),
];
export const lasted = (from: number, to: number | null, now: number) =>
  timed(from, (to ?? now) - from < 1_000 ? took(from, to ?? now) : running(from, to ?? now));

/** The words of the row, cut before they reach what stands at the right. */
export const header = (
  symbol: Span,
  text: string,
  right: ReadonlyArray<Span>,
  width: number,
): Line => row(symbol, [quiet(shorten(text, Math.max(8, width - 6 - spansWidth(right))))], right);

/** Words, then a rule to the edge. */
export const divider = (words: string, width: number, style: Style): Line => ({
  ...row(null, [
    { text: words, style },
    { text: ` ${"─".repeat(Math.max(0, width - 5 - measure(words)))}`, style: { ink: "rule" } },
  ]),
});

const VERBS = 8;
/** `Searched` fills its column, so a group that has one moves the others too. */
export const verbColumn = (verbs: ReadonlyArray<string>) =>
  Math.max(VERBS, ...verbs.map((verb) => measure(verb) + 1));

/** Symbol and verb of a call, then what it was about. */
export function callRow(
  { verb, what, isPath }: Call,
  width: number,
  options: {
    readonly column: number;
    readonly symbol: SymbolName | null;
    readonly right: ReadonlyArray<Span>;
    /** Without a header above it, it stands in the grid itself. */
    readonly alone?: Span | undefined;
  },
): Line {
  const { column, symbol, right, alone } = options;
  const verbs = verb === "" ? 0 : alone ? measure(verb) + 1 : column;
  // The durations keep their column free over the whole height of a group.
  const room = Math.max(8, width - (alone ? 5 : 7) - verbs - Math.max(8, spansWidth(right)));
  const one = what.replace(/\s*\n\s*/gu, " ");
  const text: ReadonlyArray<Span> = [
    ...(verbs > 0 ? [quiet(padded(verb, verbs))] : []),
    { text: isPath ? shortenPath(one, room) : shorten(one, room) },
  ];
  if (alone) return row(alone, text, right);
  return {
    ...row(null, [symbol ? icon(symbol) : { text: " " }, { text: " " }, ...text], right),
    gutter: INDENT + 2,
  };
}

/** Rows under a call. They stand under its words where there is room, else further left. */
export function underCall(
  lines: ReadonlyArray<string>,
  width: number,
  options: { readonly column: number; readonly style: Style; readonly wrapped: boolean },
): Array<Line> {
  const { column, style, wrapped } = options;
  const indent = wrapped && width < 100 ? INDENT + 2 : INDENT + 2 + column;
  const before = [{ text: " ".repeat(indent) }];
  const room = Math.max(10, width - 1);
  return lines.flatMap((line) => {
    const text = expandTabs(line);
    if (!wrapped)
      return [
        { spans: [...before, { text: shorten(text, room - indent), style }], gutter: indent },
      ];
    return wrap([{ text, style }], room, { first: before, rest: before, firstGutter: indent });
  });
}

export const diffStyle = (line: string): Style =>
  line.startsWith("+") ? { ink: "added" } : line.startsWith("-") ? { ink: "removed" } : QUIET;

export const plusMinus = (additions: number, deletions: number): ReadonlyArray<Span> => [
  inked(`+${additions} `, "added"),
  inked(`−${deletions}`, "removed"),
];
