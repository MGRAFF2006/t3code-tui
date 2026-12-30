/** Find in a terminal, scrollback included. The newest match comes first, because the end is what somebody looked at. */
import { createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import { findRows, type Match } from "./reading.ts";
import type { Shell } from "./shell.ts";

export interface Find {
  readonly line: () => LineState | null;
  readonly change: (line: LineState) => void;
  readonly begin: () => void;
  readonly leave: () => void;
  readonly go: (to: "older" | "newer") => void;
  /** Looks again when the text or the words changed. Call before drawing. */
  readonly look: () => { readonly query: string; readonly matches: ReadonlyArray<Match> };
  readonly current: () => Match | null;
  readonly words: () => string;
}

const NOTHING = { query: "", matches: [] };

export function createFind(shell: () => Shell | null, show: (row: number) => void): Find {
  let line: LineState | null = null;
  let query = "";
  let matches: ReadonlyArray<Match> = [];
  let current = 0;
  let lookedAt = "";

  const go = (index: number) => {
    const match = matches[index];
    if (!match) return;
    current = index;
    show(match.row);
  };
  return {
    line: () => line,
    change: (next) => {
      if (line) line = next;
    },
    begin: () => {
      line = createLine();
      query = "";
      matches = [];
      lookedAt = "";
    },
    leave: () => {
      line = null;
    },
    go: (to) => {
      const step = to === "older" ? -1 : 1;
      if (matches.length > 0) go((current + step + matches.length) % matches.length);
    },
    look: () => {
      const now = shell();
      const emulator = now?.emulator();
      if (!line || !now || !emulator) return NOTHING;
      const wanted = lineText(line);
      const by = `${now.id} ${now.version()} ${wanted}`;
      if (by === lookedAt) return { query, matches };
      const fresh = wanted !== query;
      const before = matches[current];
      lookedAt = by;
      query = wanted;
      matches = findRows(emulator.rows(), wanted);
      if (fresh) go(matches.length - 1);
      else {
        const same = matches.findIndex((each) => each.row === before?.row && each.at === before.at);
        current = Math.max(0, same);
      }
      return { query, matches };
    },
    current: () => (line ? (matches[current] ?? null) : null),
    words: () => {
      if (query.trim() === "") return "";
      return matches.length === 0 ? "nothing" : `${current + 1} of ${matches.length}`;
    },
  };
}
