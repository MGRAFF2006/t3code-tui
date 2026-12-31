/** A text file as numbered rows. Only the lines somebody looks at are laid out, so its size does not matter. */
import { cut, expandTabs } from "../../ui/text/code-rows.ts";
import { stateAfter } from "../../ui/text/code-above.ts";
import { type CodeState, highlight, languageOf } from "../../ui/text/code.ts";
import { SYMBOLS } from "../../ui/icons.ts";
import type { Line } from "../../ui/types.ts";
import { count } from "../format.ts";

/** Longer lines are data. Laying them out would stop the keyboard, and nobody reads them to the end. */
const LONGEST = 4_000;
const KEPT = 2_000;

export interface TextRows {
  readonly lines: ReadonlyArray<string>;
  readonly rows: (index: number, width: number) => ReadonlyArray<Line>;
  /** Cells before the code. */
  readonly gutter: number;
}

export function splitLines(text: string): ReadonlyArray<string> {
  const lines = text.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
  if (lines.length > 1 && lines.at(-1) === "") lines.pop();
  return lines;
}

export function createTextRows(text: string, path: string): TextRows {
  const lines = splitLines(text);
  const language = languageOf(path);
  const digits = Math.max(3, String(lines.length).length);
  const gutter = digits + 4;
  /** What is open at the end of each line, such as a comment. */
  const states: Array<CodeState | null> = [];
  const kept = new Map<number, ReadonlyArray<Line>>();
  let keptWidth = 0;

  const codeOf = (index: number) => {
    const line = lines[index]!;
    return expandTabs(line.length > LONGEST ? line.slice(0, LONGEST) : line);
  };
  const stateBefore = (index: number) => {
    while (states.length < index)
      states.push(stateAfter(codeOf(states.length), language, states.at(-1) ?? null));
    return states[index - 1] ?? null;
  };
  return {
    lines,
    gutter,
    rows: (index, width) => {
      if (keptWidth !== width || kept.size > KEPT) kept.clear();
      keptWidth = width;
      const known = kept.get(index);
      if (known) return known;
      const { spans } = highlight(codeOf(index), language, stateBefore(index));
      const rest = lines[index]!.length - LONGEST;
      const all =
        rest > 0
          ? [
              ...spans,
              { text: ` … ${count(rest, "more character")}`, style: { ink: "quiet" as const } },
            ]
          : spans;
      const rows = cut(all, Math.max(4, width - gutter - 1)).map((part, row): Line => ({
        spans: [
          {
            text:
              row === 0 ? ` ${String(index + 1).padStart(digits + 1)}  ` : " ".repeat(gutter - 2),
            style: { ink: "quiet" },
          },
          ...(row === 0 ? [] : [{ text: `${SYMBOLS.wrapped} `, style: { ink: "quiet" as const } }]),
          ...part,
        ],
        gutter,
        ...(row > 0 && { wrapped: true }),
      }));
      kept.set(index, rows);
      return rows;
    },
  };
}

/** Where a line of the old text is in the new one. Lines that are gone give the nearest place. */
export function follow(
  before: ReadonlyArray<string>,
  after: ReadonlyArray<string>,
): (index: number) => number {
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end])
    end += 1;
  return (index) => {
    if (index < start) return index;
    if (index >= before.length - end) return index + after.length - before.length;
    const same = after.indexOf(before[index]!, start);
    return same >= 0 && same < after.length - end && before[index]!.trim() !== ""
      ? same
      : Math.max(0, Math.min(index, after.length - 1));
  };
}
