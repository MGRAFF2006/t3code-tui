/** Broadcast mode: what nobody who only looks on should see. It knows patterns, not every secret. */
import type { HiddenCells } from "../ui/screen/hide.ts";

export interface Hidden extends HiddenCells {
  /** The rest of what is hidden in the row above. */
  readonly goesOn: boolean;
}

/** The first two are ours, for what a column cut off. The others are those of T3's web app (`apps/web/src/hooks/useBroadcastMode.ts`): mail, network addresses, keys, tokens and amounts of money. */
const SENSITIVE = new RegExp(
  [
    /[\w.+%-]{1,64}@[\w.-]*…/,
    /\b\d{1,3}(?:\.\d{1,3}){1,2}\.?…/,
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
/** How the next row begins where a long word was cut: with nothing, a margin, or our sign for it. */
const MARGIN = /^\s*(?:↪\s*)?/u;
/** A page keeps so many empty cells at its edge. */
const EDGE = 4;
const INSIDE = /^[\w.+%@:/=~-]$/u;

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

interface Part {
  readonly x: number;
  readonly y: number;
  readonly to: number;
  readonly text: string;
}

/** Rows below each other that may be one long word, cut by the width: ours, or cut by a program in a shell. */
function chainsOf(rows: ReadonlyArray<string>): ReadonlyArray<ReadonlyArray<Part>> {
  const chains: Array<Array<Part>> = [];
  let open: ReadonlyArray<Array<Part>> = [];
  rows.forEach((row, y) => {
    const next: Array<Array<Part>> = [];
    let from = 0;
    for (const part of row.split(DIVIDER)) {
      const to = from + part.length;
      const text = part.trimEnd();
      const margin = MARGIN.exec(text)![0].length;
      const before = open.find((chain) => chain[0]!.x <= from + margin && chain.at(-1)!.to === to);
      const isRest = before !== undefined && INSIDE.test(text[margin] ?? "");
      const chain = isRest ? before : [];
      chain.push(
        isRest ? { x: from + margin, y, to, text: text.slice(margin) } : { x: from, y, to, text },
      );
      if (!isRest) chains.push(chain);
      if (text.length >= part.length - EDGE && INSIDE.test(text.at(-1) ?? "")) next.push(chain);
      from = to + 1;
    }
    open = next;
  });
  return chains;
}

/** Many frames only move the cursor or belong to another page. */
let last: { readonly rows: ReadonlyArray<string>; readonly found: ReadonlyArray<Hidden> } = {
  rows: [],
  found: [],
};

/** Where something stands in a finished frame: one string for each row, one unit for each cell. */
export function hiddenIn(rows: ReadonlyArray<string>): ReadonlyArray<Hidden> {
  if (rows.length === last.rows.length && rows.every((row, y) => row === last.rows[y]))
    return last.found;
  const all: Array<Hidden> = [];
  for (const chain of chainsOf(rows)) {
    const ends: Array<number> = [];
    let length = 0;
    for (const { text } of chain) ends.push((length += text.length));
    // A word that ends exactly at the edge is joined with the next one, so each row counts by itself too.
    const alone =
      chain.length === 1
        ? []
        : chain.flatMap(({ text }, index) =>
            matches(text).map(
              ([from, to]) =>
                [from + ends[index]! - text.length, to + ends[index]! - text.length] as const,
            ),
          );
    const together = matches(chain.map(({ text }) => text).join(""));
    const extra = alone.filter(([from, to]) => !together.some(([a, b]) => a <= from && b >= to));
    for (const [from, to] of [...together, ...extra])
      chain.forEach(({ x, y, text }, index) => {
        const start = ends[index]! - text.length;
        const first = Math.max(from, start);
        const end = Math.min(to, ends[index]!);
        if (first < end)
          all.push({ x: x + first - start, y, width: end - first, goesOn: first > from });
      });
  }
  last = { rows, found: all.toSorted((a, b) => a.y - b.y || a.x - b.x) };
  return last.found;
}
