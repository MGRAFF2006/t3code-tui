/** The mark in a terminal while its keys are commands. Rows count from the start of the scrollback. Pure. */
import type { Emulator } from "../../ui/emulator/emulator.ts";

export interface Mark {
  readonly row: number;
  /** The other end when several rows are marked. */
  readonly from: number | null;
}

export type Scroll = Pick<Emulator, "scroll" | "scrolled">;

export const topRow = (screen: Scroll) => screen.scrolled().above;
const totalRows = (screen: Scroll, rows: number) => {
  const { above, below } = screen.scrolled();
  return above + rows + below;
};

/** Scrolls no further than needed to have this row in sight. */
export function reveal(screen: Scroll, rows: number, row: number): void {
  const top = topRow(screen);
  if (row < top) screen.scroll(row - top);
  else if (row >= top + rows) screen.scroll(row - top - rows + 1);
}

export function moveTo(screen: Scroll, rows: number, mark: Mark, wanted: number): Mark {
  const row = Math.max(0, Math.min(wanted, totalRows(screen, rows) - 1));
  reveal(screen, rows, row);
  return { ...mark, row };
}

/** Moves the view. The mark goes along at the edge, so that no letter acts on a row nobody sees. */
export function scrollBy(screen: Scroll, rows: number, mark: Mark, by: number): Mark {
  screen.scroll(by);
  const top = topRow(screen);
  return { ...mark, row: Math.max(top, Math.min(mark.row, top + rows - 1)) };
}

export const rangeOf = ({ row, from }: Mark): readonly [first: number, last: number] => [
  Math.min(row, from ?? row),
  Math.max(row, from ?? row),
];

export interface Match {
  readonly row: number;
  /** In letters of the row. */
  readonly at: number;
}

/** Capitals only count when the person typed one. */
export function findRows(rows: ReadonlyArray<string>, query: string): ReadonlyArray<Match> {
  if (query.trim() === "") return [];
  const fold = query === query.toLowerCase();
  const found: Array<Match> = [];
  rows.forEach((text, row) => {
    const line = fold ? text.toLowerCase() : text;
    // A few letters change their length in lower case. Then the places would be wrong.
    if (line.length !== text.length) return;
    for (let at = line.indexOf(query); at >= 0; at = line.indexOf(query, at + query.length))
      found.push({ row, at });
  });
  return found;
}
