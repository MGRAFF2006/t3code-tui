/** Where words stand in what is drawn, also when they reach over the end of a row. */
import type { Line } from "../../ui/types.ts";
import type { ItemPart } from "./parts.ts";

export interface Place {
  readonly key: string;
  /** Row of the block where the words begin. */
  readonly line: number;
  /** Which one it is within its block. */
  readonly nth: number;
}

/** One stretch of a match in one row, in letters of the row. */
export interface Stretch {
  readonly line: number;
  readonly from: number;
  readonly to: number;
}

const textOf = (line: Line) => line.spans.map((span) => span.text).join("");

function flatten(lines: ReadonlyArray<Line>) {
  let text = "";
  const rows = lines.map((line) => {
    const row = textOf(line);
    // Decoration is one letter per cell, so cells and letters agree there.
    const gutter = Math.min(row.length, line.gutter ?? 0);
    if (text !== "") text += line.wrapped === "space" ? " " : line.wrapped ? "" : "\n";
    const start = text.length;
    text += row.slice(gutter);
    return { start, gutter, end: text.length };
  });
  return { text: text.toLowerCase(), length: text.length, rows };
}

export function stretchesIn(
  lines: ReadonlyArray<Line>,
  query: string,
): ReadonlyArray<ReadonlyArray<Stretch>> {
  const wanted = query.trim().toLowerCase();
  if (wanted === "") return [];
  const { text, length, rows } = flatten(lines);
  // Letters that change their length in lower case would move everything after them.
  if (text.length !== length) return [];
  const found: Array<ReadonlyArray<Stretch>> = [];
  for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length)) {
    const end = at + wanted.length;
    found.push(
      rows.flatMap((row, line) =>
        row.start < end && row.end > at
          ? [
              {
                line,
                from: Math.max(at, row.start) - row.start + row.gutter,
                to: Math.min(end, row.end) - row.start + row.gutter,
              },
            ]
          : [],
      ),
    );
  }
  return found;
}

export const placesIn = (
  parts: ReadonlyArray<ItemPart>,
  width: number,
  query: string,
): ReadonlyArray<Place> =>
  query.trim() === ""
    ? []
    : parts.flatMap((part) =>
        part.markable === false
          ? []
          : stretchesIn(part.block.lines(width), query).map((stretches, nth) => ({
              key: part.block.key,
              line: stretches[0]?.line ?? 0,
              nth,
            })),
      );
