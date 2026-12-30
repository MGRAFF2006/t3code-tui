/** Find on a reading page: `/` or Ctrl+F, Enter for the next place. */
import type { Measured, Part } from "../../ui/blocks/reading.ts";
import { createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import type { Block, Line } from "../../ui/types.ts";
import { marked } from "../diff/find.ts";

/** A row that has the text: in which part, and which of its rows. */
export interface Place {
  readonly part: number;
  readonly row: number;
}

export interface Find {
  readonly line: () => LineState | null;
  /** True when the text is another one, so the first place is to be shown. */
  readonly change: (line: LineState) => boolean;
  readonly begin: () => void;
  readonly leave: () => void;
  readonly step: (all: Measured, by: 1 | -1) => Place | null;
  /** The first place at or after this part. */
  readonly from: (all: Measured, part: number) => Place | null;
  /** The parts with the text marked in them. */
  readonly shown: (parts: ReadonlyArray<Part>) => ReadonlyArray<Part>;
  readonly words: (all: Measured) => string;
}

const textOf = ({ spans }: Line) => spans.map(({ text }) => text).join("");

export function createFind(): Find {
  let line: LineState | null = null;
  let current: Place | null = null;
  const query = () => (line ? lineText(line) : "");

  const places = ({ parts, width }: Measured): ReadonlyArray<Place> => {
    const wanted = query();
    if (wanted.trim() === "") return [];
    // Capitals only count when the person typed one.
    const fold = wanted === wanted.toLowerCase();
    return parts.flatMap(({ block }, part) =>
      block.lines(width).flatMap((each, row) => {
        const text = textOf(each);
        return (fold ? text.toLowerCase() : text).includes(wanted) ? [{ part, row }] : [];
      }),
    );
  };
  const indexIn = (all: ReadonlyArray<Place>) =>
    all.findIndex(({ part, row }) => part === current?.part && row === current.row);

  return {
    line: () => line,
    change: (next) => {
      // The shell also hands over the size of the line while nobody types in it.
      if (line === null) return false;
      const before = query();
      line = next;
      return before !== query();
    },
    begin: () => {
      line = createLine();
      current = null;
    },
    leave: () => {
      line = null;
    },
    step: (measured, by) => {
      const all = places(measured);
      const at = indexIn(all);
      current = all[(Math.max(at, by > 0 ? -1 : 0) + by + all.length) % all.length] ?? null;
      return current;
    },
    from: (measured, part) => {
      const all = places(measured);
      current = all.find((each) => each.part >= part) ?? all[0] ?? null;
      return current;
    },
    shown: (parts) => {
      const wanted = query();
      if (wanted.trim() === "") return parts;
      return parts.map((part) => {
        const { key, lines } = part.block;
        const block: Block = {
          key,
          lines: (width) => lines(width).map((each) => marked(each, wanted, 0)),
        };
        return { ...part, block };
      });
    },
    words: (measured) => {
      if (query().trim() === "") return "";
      const all = places(measured);
      return all.length === 0 ? "Not found" : `${indexIn(all) + 1} of ${all.length}`;
    },
  };
}
