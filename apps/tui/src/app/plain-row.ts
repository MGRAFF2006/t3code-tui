/** A drawn row as a sentence, for plain mode: no rules, bars or columns, and symbols as words. */
import { SYMBOLS } from "../ui/icons.ts";
import { measure } from "../ui/text/cells.ts";

const WORDS: Readonly<Record<string, string>> = {
  [SYMBOLS.working]: "Working",
  [SYMBOLS.done]: "Done",
  [SYMBOLS.input]: "Awaiting Input",
  [SYMBOLS.approval]: "Pending Approval",
  [SYMBOLS.woke]: "Woke",
  [SYMBOLS.running]: "Command",
  [SYMBOLS.failed]: "Failed",
  [SYMBOLS.waiting]: "Waiting",
  [SYMBOLS.limited]: "Careful",
  [SYMBOLS.plan]: "Plan Ready",
  [SYMBOLS.draft]: "Draft",
  [SYMBOLS.offline]: "Offline",
  [SYMBOLS.changed]: "Changed",
  [SYMBOLS.prompt]: "You",
  "+": "Ticked",
};
/** The words T3 has for a state. Where they stand in the row, they stand first and in place of the symbol's. */
const STATES = new Set([
  "Running command",
  "Not sent",
  "Not sent yet",
  "Paused",
  "Rate limited",
  ...Object.values(WORDS),
]);
const FOLDS: Readonly<Record<string, string>> = {
  [SYMBOLS.closed]: "closed",
  [SYMBOLS.open]: "open",
};
export const LINES = new Set(["─", "━", "│"]);
/** So many blanks stand between two columns. In code they can belong to the text. */
const GAP = 2;
const GAP_IN_CODE = 4;
/** Where the text of a page begins. What stands further in keeps its distance, as code does. */
const MARGIN = 3;
/** `^Q` would be spoken as a caret and a letter. */
const KEY = /(^|\s)\^([A-Z])(?=\s|$)/gu;
const WRAPPED = /^↪\s*/u;

export interface Said {
  readonly text: string;
  /** The column of the new row where a cell of the old one went. */
  readonly at: (x: number) => number;
  readonly isMarked: boolean;
}

interface Segment {
  readonly start: number;
  readonly cells: ReadonlyArray<string>;
}

function segmentsOf(cells: ReadonlyArray<string>): ReadonlyArray<Segment> {
  const found: Array<Segment> = [];
  let start = -1;
  let end = -1;
  const close = () => {
    if (start >= 0) found.push({ start, cells: cells.slice(start, end) });
    start = -1;
  };
  cells.forEach((cell, x) => {
    if (LINES.has(cell)) close();
    else if (cell.trim() !== "") {
      const isCode = (found[0]?.start ?? start) > MARGIN;
      if (start >= 0 && x - end >= (isCode ? GAP_IN_CODE : GAP)) close();
      if (start < 0) start = x;
      end = x + 1;
      // The second cell of a wide character belongs to it.
      while (cells[end] === "") end += 1;
    }
  });
  close();
  return found;
}

/** One row. `isBox`: it is where somebody writes, so `❯` is only the edge of it. */
export function sayRow(cells: ReadonlyArray<string>, isBox = false): Said {
  const isMarked = cells[0] === SYMBOLS.bar;
  const row = isMarked ? [" ", ...cells.slice(1)] : cells;
  const places: Array<readonly [from: number, to: number]> = [];
  let text = "";
  const segments = segmentsOf(row);
  const wordsOf = ({ cells: own }: Segment) => own.join("").trim();
  const named = segments.slice(1).find((segment) => STATES.has(wordsOf(segment))) ?? null;
  let hasState = false;
  segments.forEach((segment, index) => {
    const { start, cells: own } = segment;
    const [first = ""] = own;
    const isAlone = own.length > 1 && own[1] === " ";
    const word = isAlone && start < MARGIN * 2 ? WORDS[first] : undefined;
    const fold = isAlone ? FOLDS[first] : undefined;
    const skipped = word !== undefined || fold !== undefined ? 2 : 0;
    const words = own.slice(skipped).join("").trim();
    if (hasState && segment === named) return;
    if (text !== "") text += ", ";
    else if (index === 0 && start > MARGIN && start < 24) text = " ".repeat(start - MARGIN);
    if (word !== undefined && !(isBox && first === SYMBOLS.prompt)) {
      hasState = true;
      // `! Pending Approval` says it in words already.
      if (!STATES.has(words) && !words.startsWith(word))
        text += `${named === null ? word : wordsOf(named)}: `;
    }
    places.push([start + skipped, measure(text)]);
    text += words.replaceAll("^C^C", "Ctrl+C twice").replace(KEY, "$1Ctrl+$2").replace(WRAPPED, "");
    if (fold !== undefined) text += `, ${fold}`;
  });
  return {
    text,
    isMarked,
    at: (x) => {
      const place = places.findLast(([from]) => from <= x);
      return place ? place[1] + x - place[0] : 0;
    },
  };
}
