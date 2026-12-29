/**
 * Matching for every pick. Order and results are those of the desktop app, because its own functions do the work.
 * What is added here is the empty query and the letters to mark.
 */
import {
  type ModelPickerSearchableModel,
  rankModelPickerSearch,
} from "@t3tools/client-runtime/model-search";
import {
  foldSearchQuery,
  rankSearchItems,
  scoreSearchTerms,
  type SearchRange,
  splitSearchText,
} from "@t3tools/shared/paletteSearch";
import { foldSearchText } from "@t3tools/shared/path";
import type { Span, Style } from "../types.ts";

export interface Match<T> {
  readonly item: T;
  /** Which part of the name matched, for `markedSpans`. */
  readonly ranges: ReadonlyArray<SearchRange>;
}

const NONE: ReadonlyArray<SearchRange> = [];
const all = <T>(items: ReadonlyArray<T>): ReadonlyArray<Match<T>> =>
  items.map((item) => ({ item, ranges: NONE }));

/**
 * Commands, settings, projects and every other named thing. `termsOf` gives the name first, then words that also find
 * it. Threads have a rule of their own that also looks at use: `scoreThreadSearch` in `@t3tools/shared/paletteSearch`.
 */
export function pick<T>(
  items: ReadonlyArray<T>,
  query: string,
  termsOf: (item: T) => readonly [name: string, ...keywords: ReadonlyArray<string>],
): ReadonlyArray<Match<T>> {
  const folded = foldSearchQuery(query);
  if (folded === "") return all(items);
  return rankSearchItems(items, (item, options) =>
    scoreSearchTerms(folded, termsOf(item), options),
  ).map(({ item, match }) => ({ item, ranges: match.ranges }));
}

export function pickModel<T>(
  items: ReadonlyArray<T>,
  query: string,
  toSearchable: (item: T) => ModelPickerSearchableModel,
): ReadonlyArray<Match<T>> {
  const words = query.split(/\s+/).filter((word) => word !== "");
  return rankModelPickerSearch(items, query, toSearchable).map((item) => {
    const { name } = toSearchable(item);
    const ranges = words
      .flatMap((word) => letters(name, word))
      .toSorted((a, b) => a.start - b.start);
    return { item, ranges };
  });
}

/**
 * The letters of `query` in `name`, for lists that come already ranked, such as files from the server: together where
 * they stand together, the last time for a path, otherwise one after the other. Nothing if they are not all there.
 */
export function letters(name: string, query: string): ReadonlyArray<SearchRange> {
  const wanted = foldSearchText(query);
  if (wanted === "") return NONE;
  let text = "";
  // Folding makes two letters of one ("ß"), so every folded letter remembers where it came from.
  const sources: Array<SearchRange> = [];
  let at = 0;
  for (const letter of name) {
    const folded = foldSearchText(letter);
    text += folded;
    for (let index = 0; index < folded.length; index += 1)
      sources.push({ start: at, end: at + letter.length });
    at += letter.length;
  }
  const range = (start: number, end: number): SearchRange => ({
    start: sources[start]?.start ?? 0,
    end: sources[end - 1]?.end ?? 0,
  });
  const together = text.lastIndexOf(wanted);
  if (together !== -1) return [range(together, together + wanted.length)];
  const found: Array<SearchRange> = [];
  let from = text.length;
  // From the end, so a file is marked in its name rather than in the folders before it.
  for (const letter of [...wanted].toReversed()) {
    const start = from === 0 ? -1 : text.lastIndexOf(letter, from - 1);
    if (start === -1) return NONE;
    found.unshift(range(start, start + letter.length));
    from = start;
  }
  return found;
}

/** The name with its matched letters underlined, on top of the style of the row. */
export const markedSpans = (
  name: string,
  ranges: ReadonlyArray<SearchRange>,
  style: Style = {},
): ReadonlyArray<Span> =>
  splitSearchText(name, ranges).map(({ text, highlighted }) => ({
    text,
    style: highlighted ? { ...style, underline: true } : style,
  }));
