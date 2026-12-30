/** Broadcast mode: what nobody who only looks on should see. It knows patterns, not every secret. */
import type { HiddenCells } from "../ui/screen/hide.ts";

export interface Hidden extends HiddenCells {
  /** The rest of what is hidden in the row above. */
  readonly goesOn: boolean;
}

/** Those of T3's web app (`apps/web/src/hooks/useBroadcastMode.ts`): mail, network addresses, keys, tokens and amounts of money. */
const SENSITIVE = new RegExp(
  [
    /[\w.+%-]{1,64}@[\w.-]+\.[a-z]{2,}/,
    /\b(?:\d{1,3}\.){3}\d{1,3}\b/,
    /(?:[\da-f]{0,4}:){3,7}[\da-f]{0,4}|[\da-f]{0,4}::[\da-f]{1,4}\b/,
    /\b(?:sk[-_]|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|AIza|AKIA|npm_|hf_)[\w-]{8,}/,
    /\b(?:bearer\s+|[\w-]{0,64}(?:api[_-]?key|token|password|secret)\b["']?\s*[:=]\s*["']?)[\w.+/%=~-]{6,}/,
    /(?:US\$|[$€£])\s?\d[\d,.  ]*|\b\d[\d,.  ]{0,32}\s?(?:US\$|\$US\b|[$€£]|USD\b)/,
  ]
    .map(({ source }) => source)
    .join("|"),
  "giu",
);
const DOT = "•";
/** Between the list and the page beside it. A text ends there. */
const DIVIDER = "│";
/** What a long key can go on with in the next row. */
const REST = /^\s*[\w.+/%=~-]+/u;

type Found = ReadonlyArray<readonly [from: number, to: number]>;
/** Most rows are the same as in the frame before. */
const looked = new Map<string, Found>();
const MOST_LOOKED = 1_000;
function matches(text: string): Found {
  const known = looked.get(text);
  if (known) return known;
  const found = [...text.matchAll(SENSITIVE)]
    .filter(([words]) => words.trim() !== "")
    .map((match) => [match.index, match.index + match[0].length] as const);
  if (looked.size >= MOST_LOOKED) looked.clear();
  looked.set(text, found);
  return found;
}

/** For a title or a notification. */
export const hide = (text: string): string =>
  text.replace(SENSITIVE, (found) => DOT.repeat(found.length));

/** Where something stands in a finished frame: one string for each row, one unit for each cell. */
export function hiddenIn(rows: ReadonlyArray<string>): ReadonlyArray<Hidden> {
  const all: Array<Hidden> = [];
  /** Parts whose last word was hidden up to their edge, so it may go on in the next row: from which cell to which. */
  let open: ReadonlyArray<readonly [from: number, to: number]> = [];
  rows.forEach((row, y) => {
    const next: Array<readonly [number, number]> = [];
    let from = 0;
    for (const part of row.split(DIVIDER)) {
      const to = from + part.length;
      const text = part.trimEnd();
      const found = [...matches(part)];
      let isRest = false;
      const goesOn = open.some(([start, end]) => start === from && end === to)
        ? REST.exec(part)
        : null;
      if (goesOn) {
        const word = goesOn[0].trimStart().length;
        // A short word is the next one of a sentence. A key that was cut goes on for longer.
        if (word >= 8) {
          found.unshift([goesOn[0].length - word, goesOn[0].length]);
          isRest = true;
        }
      }
      found.forEach(([start, end], index) =>
        all.push({ x: from + start, y, width: end - start, goesOn: isRest && index === 0 }),
      );
      // The page keeps a few empty cells at its edge.
      if (found.some(([, end]) => end === text.length) && text.length >= part.length - 4)
        next.push([from, to]);
      from = to + 1;
    }
    open = next;
  });
  return all;
}
