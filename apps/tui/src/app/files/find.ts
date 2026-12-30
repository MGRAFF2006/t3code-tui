/** Find in a file. `:120` goes to a line instead. */
import { createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import { findRows } from "../terminal/reading.ts";

export interface FileFind {
  readonly line: () => LineState | null;
  readonly change: (line: LineState) => void;
  /** `at` is where to look first. */
  readonly begin: (text: string, at: number) => void;
  readonly leave: () => void;
  readonly next: (by: 1 | -1) => void;
  /** Looks again when the words or the lines changed. Call before drawing. Returns what to mark. */
  readonly look: (lines: ReadonlyArray<string>) => string;
  readonly words: () => string;
}

export function createFind(show: (row: number) => void): FileFind {
  let line: LineState | null = null;
  let query = "";
  let known: ReadonlyArray<string> = [];
  /** Lines with a match, each once. */
  let rows: ReadonlyArray<number> = [];
  let current = 0;
  let from = 0;

  const go = (index: number) => {
    const row = rows[index];
    if (row === undefined) return;
    current = index;
    show(row);
  };
  return {
    line: () => line,
    change: (next) => {
      if (line) line = next;
    },
    begin: (text, at) => {
      line = createLine({ text });
      query = "";
      rows = [];
      from = at;
    },
    leave: () => {
      line = null;
    },
    next: (by) => {
      if (rows.length > 0) go((current + by + rows.length) % rows.length);
    },
    look: (lines) => {
      if (!line) return "";
      const wanted = lineText(line);
      const number = /^:(\d+)$/u.exec(wanted);
      if (wanted === query && lines === known) return number ? "" : query;
      const fresh = wanted !== query;
      const before = rows[current];
      query = wanted;
      known = lines;
      if (number) {
        rows = [];
        if (fresh) show(Math.max(0, Math.min(Number(number[1]), lines.length) - 1));
        return "";
      }
      rows = [...new Set(findRows(lines, wanted).map(({ row }) => row))];
      const index = rows.findIndex((row) => row >= (fresh ? from : (before ?? 0)));
      if (fresh) go(Math.max(0, index));
      else current = Math.max(0, index);
      return query;
    },
    words: () => {
      if (query.trim() === "") return "  :120 goes to a line";
      if (query.startsWith(":") && /^:\d*$/u.test(query)) return "";
      return rows.length === 0 ? "  Not found" : `  ${current + 1} of ${rows.length}`;
    },
  };
}
