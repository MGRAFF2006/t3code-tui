/** Find in a diff: which rows hold the text, and those rows with the text marked. Pure. */
import type { DiffItem } from "../../ui/text/diff.ts";
import type { Line, Span } from "../../ui/types.ts";

export interface Match {
  readonly file: string;
  /** null: the name of the file. */
  readonly item: number | null;
}

/** Capitals only count when the person typed one. */
const folds = (query: string) => query === query.toLowerCase();

export function findIn(
  files: ReadonlyArray<{
    readonly id: string;
    readonly path: string;
    readonly items: ReadonlyArray<DiffItem>;
  }>,
  query: string,
): ReadonlyArray<Match> {
  if (query.trim() === "") return [];
  const fold = folds(query);
  const has = (text: string) => (fold ? text.toLowerCase() : text).includes(query);
  const found: Array<Match> = [];
  for (const { id, path, items } of files) {
    if (has(path)) found.push({ file: id, item: null });
    items.forEach((item, index) => {
      if (item.kind !== "note" && has(item.text)) found.push({ file: id, item: index });
    });
  }
  return found;
}

/** The line with every place where the text stands marked. A place cut in two by the edge of the row stays plain. */
export function marked(line: Line, query: string, gutter: number): Line {
  if (query.trim() === "") return line;
  const fold = folds(query);
  const spans: Array<Span> = [];
  line.spans.forEach((span, index) => {
    if (index < gutter) {
      spans.push(span);
      return;
    }
    const text = fold ? span.text.toLowerCase() : span.text;
    // A few letters change their length in lower case. Then the places would be wrong.
    if (text.length !== span.text.length) {
      spans.push(span);
      return;
    }
    let from = 0;
    for (let at = text.indexOf(query); at >= 0; at = text.indexOf(query, from)) {
      if (at > from) spans.push({ ...span, text: span.text.slice(from, at) });
      from = at + query.length;
      spans.push({ text: span.text.slice(at, from), style: { ...span.style, paper: "selected" } });
    }
    if (from < span.text.length) spans.push({ ...span, text: span.text.slice(from) });
  });
  return { ...line, spans };
}
