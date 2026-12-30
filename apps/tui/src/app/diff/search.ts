/** Find in the changes. Folded files are searched too, and open when a match in them is shown. */
import { createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import type { Desk } from "./desk.ts";
import { findIn, type Match } from "./find.ts";
import { clampTop, goTo } from "./rows.ts";

export interface Search {
  readonly line: () => LineState | null;
  readonly change: (line: LineState) => void;
  readonly begin: () => void;
  readonly leave: () => void;
  readonly next: (by: 1 | -1) => void;
  /** Looks again when the text or the lines changed. Call before drawing. Returns the text. */
  readonly look: () => string;
  /** `2 of 7` */
  readonly words: () => string;
}

export function createSearch(desk: Desk): Search {
  let line: LineState | null = null;
  let query = "";
  let matches: ReadonlyArray<Match> = [];
  let lookedAt: ReadonlyArray<unknown> = [];
  let current = 0;

  const goToMatch = (index: number) => {
    const match = matches[index];
    if (!match) return;
    current = index;
    const files = desk.files();
    if (match.item !== null && !files.isOpen(match.file)) files.setOpen(match.file, true);
    const rows = desk.rows();
    const row = rows.findIndex(
      (each) =>
        each.file === match.file &&
        each.item === match.item &&
        !each.passed &&
        each.comment === null,
    );
    const height = desk.height();
    const { top } = desk.place();
    // A match out of sight comes with some lines before it, so it is clear where it stands.
    const seen = row >= top && row < top + height;
    const next = goTo(desk.place(), rows, height, row);
    desk.set(
      seen ? next : { ...next, top: clampTop(row - Math.floor(height / 3), rows.length, height) },
    );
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
      lookedAt = [];
      void desk.files().loadAll();
      desk.app.redraw();
    },
    leave: () => {
      line = null;
      desk.app.redraw();
    },
    next: (by) => {
      if (matches.length > 0) goToMatch((current + by + matches.length) % matches.length);
    },
    look: () => {
      if (!line) return "";
      const wanted = lineText(line);
      const files = desk.files();
      const parts = files.list().map(({ id, path }) => ({ id, path, items: files.items(id) }));
      const by = [wanted, ...parts.map(({ items }) => items)];
      if (by.length === lookedAt.length && by.every((value, index) => value === lookedAt[index]))
        return wanted;
      const before = matches[current];
      const fresh = wanted !== query;
      lookedAt = by;
      query = wanted;
      matches = findIn(parts, wanted);
      const same = matches.findIndex(
        (each) => each.file === before?.file && each.item === before.item,
      );
      if (!fresh || same >= 0) current = Math.max(0, same);
      else goToMatch(0);
      return wanted;
    },
    words: () => {
      if (query.trim() === "") return "";
      if (matches.length > 0) return `${current + 1} of ${matches.length}`;
      return desk.files().pending() > 0 ? "Looking" : "Not found";
    },
  };
}
