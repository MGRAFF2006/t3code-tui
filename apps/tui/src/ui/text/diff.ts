/** The changes of one file as rows, from a unified patch. Above 160 columns old and new stand side by side. */
import { icon, SYMBOLS } from "../icons.ts";
import type { Block, Line, Paper, Span, Style } from "../types.ts";
import { measure, shorten } from "./cells.ts";
import { cut, expandTabs } from "./code-rows.ts";

/** One line of the patch. `before` and `after` are its numbers in the old and the new file. */
export interface DiffItem {
  readonly kind: "hunk" | "same" | "added" | "removed" | "note";
  readonly text: string;
  readonly before: number | null;
  readonly after: number | null;
}

export interface DiffRow {
  readonly line: Line;
  /** Which item the row shows, for marking, comments and jumps. Side by side, the one at the right or, alone, left. */
  readonly item: number;
}

export interface DiffBlock extends Block {
  readonly items: ReadonlyArray<DiffItem>;
  rows(width: number): ReadonlyArray<DiffRow>;
}

export const SPLIT_FROM = 160;
const QUIET: Style = { ink: "quiet" };
const HEADING: Style = { ink: "quiet", italic: true };
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

export function parsePatch(patch: string): ReadonlyArray<DiffItem> {
  const items: Array<DiffItem> = [];
  let before = 0;
  let after = 0;
  let oldLeft = 0;
  let newLeft = 0;
  const note = (text: string) => items.push({ kind: "note", text, before: null, after: null });
  for (const line of patch.split("\n")) {
    // Counts that promise too much must not swallow the next part.
    if ((oldLeft > 0 || newLeft > 0) && !/^(?:@@ -|diff --git )/.test(line)) {
      const text = line.slice(1).replace(/\r$/, "");
      if (line.startsWith("+")) {
        items.push({ kind: "added", text, before: null, after: after++ });
        newLeft--;
      } else if (line.startsWith("-")) {
        items.push({ kind: "removed", text, before: before++, after: null });
        oldLeft--;
      } else if (line.startsWith("\\")) note("No line break at the end of the file");
      else {
        items.push({ kind: "same", text, before: before++, after: after++ });
        oldLeft--;
        newLeft--;
      }
      continue;
    }
    oldLeft = 0;
    newLeft = 0;
    const hunk = HUNK.exec(line);
    if (hunk !== null) {
      before = Number(hunk[1]);
      after = Number(hunk[3]);
      oldLeft = Number(hunk[2] ?? 1);
      newLeft = Number(hunk[4] ?? 1);
      // The first lines of a file need no word about where they are.
      if (hunk[5] !== "" || Math.max(before, after) > 1)
        items.push({ kind: "hunk", text: hunk[5] || SYMBOLS.more, before, after });
    } else if (line.startsWith("\\")) note("No line break at the end of the file");
    else if (/^(?:Binary files |GIT binary patch)/.test(line)) note("Not a text file");
  }
  return items;
}

const SIGNS = { same: " ", added: "+", removed: "-" } as const;

interface CodeRow {
  readonly spans: ReadonlyArray<Span>;
  readonly padding: number;
}

const emptyRow = (width: number): CodeRow => ({
  spans: [{ text: " ".repeat(width) }],
  padding: width,
});

/** Number, sign and code of one line in `width` cells, one more row for each `width` it is too long. */
function codeRows(
  item: DiffItem | null,
  digits: number,
  width: number,
  side: "before" | "after" = "after",
): Array<CodeRow> {
  const kind = item?.kind;
  if (item === null || (kind !== "same" && kind !== "added" && kind !== "removed"))
    return [emptyRow(width)];
  const paper: Paper | undefined = kind === "same" ? undefined : kind;
  const on: Style = paper === undefined ? {} : { paper };
  const room = Math.max(2, width - digits - 4);
  const number = String(item[side] ?? item.before);
  return cut([{ text: expandTabs(item.text), style: on }], room).map((spans, i) => {
    const padding = room - spans.reduce((sum, span) => sum + measure(span.text), 0);
    return {
      padding,
      spans: [
        { text: ` ${(i === 0 ? number : "").padStart(digits)} `, style: QUIET },
        i === 0
          ? { text: `${SIGNS[kind]} `, style: { ...on, ink: paper ?? "quiet" } }
          : { text: `${SYMBOLS.wrapped} `, style: { ...on, ink: "quiet" } },
        ...spans,
        ...(padding > 0 ? [{ text: " ".repeat(padding), style: on }] : []),
      ],
    };
  });
}

const plainRow = (item: DiffItem, index: number, digits: number, width: number): DiffRow => ({
  item: index,
  line: {
    spans: [
      { text: " ".repeat(digits + 4) },
      {
        text: shorten(item.text, width - digits - 6),
        style: item.kind === "hunk" ? HEADING : QUIET,
      },
    ],
    gutter: digits + 4,
  },
});

function unified(items: ReadonlyArray<DiffItem>, digits: number, width: number): Array<DiffRow> {
  return items.flatMap((item, index) => {
    if (item.kind === "hunk" || item.kind === "note") return [plainRow(item, index, digits, width)];
    return codeRows(item, digits, width - 1).map(({ spans, padding }, i): DiffRow => ({
      item: index,
      line: { spans, padding, gutter: digits + 4, ...(i > 0 && { wrapped: true }) },
    }));
  });
}

function split(items: ReadonlyArray<DiffItem>, digits: number, width: number): Array<DiffRow> {
  const half = Math.floor((width - 2) / 2);
  const rows: Array<DiffRow> = [];
  const pair = (left: number | null, right: number | null) => {
    const one = codeRows(left === null ? null : items[left]!, digits, half, "before");
    const two = codeRows(right === null ? null : items[right]!, digits, half);
    for (let i = 0; i < Math.max(one.length, two.length); i++) {
      const first = one[i] ?? emptyRow(half);
      const second = two[i] ?? emptyRow(half);
      rows.push({
        item: right ?? left!,
        line: {
          spans: [...first.spans, { text: "│", style: { ink: "rule" } }, ...second.spans],
          gutter: digits + 4,
          padding: second.padding,
          second: { at: half + 1, gutter: digits + 4, firstEnd: half - first.padding },
          ...(i > 0 && { wrapped: true }),
        },
      });
    }
  };
  for (let i = 0; i < items.length;) {
    const item = items[i]!;
    if (item.kind === "hunk" || item.kind === "note") rows.push(plainRow(item, i++, digits, width));
    else if (item.kind === "same") {
      pair(i, i);
      i++;
    } else {
      const removed = i;
      while (items[i]?.kind === "removed") i++;
      const added = i;
      while (items[i]?.kind === "added") i++;
      for (let k = 0; k < Math.max(added - removed, i - added); k++)
        pair(removed + k < added ? removed + k : null, added + k < i ? added + k : null);
    }
  }
  return rows;
}

export function createDiff(
  key: string,
  patch: string,
  options: { readonly split?: boolean } = {},
): DiffBlock {
  const items = parsePatch(patch);
  const most = items.reduce((max, item) => Math.max(max, item.before ?? 0, item.after ?? 0), 0);
  const digits = Math.max(4, String(most).length);
  let known: { readonly width: number; readonly rows: ReadonlyArray<DiffRow> } | null = null;
  const rows = (width: number) => {
    if (known?.width !== width) {
      const build = (options.split ?? width >= SPLIT_FROM) ? split : unified;
      known = { width, rows: build(items, digits, width) };
    }
    return known.rows;
  };
  let lines: { readonly of: ReadonlyArray<DiffRow>; readonly lines: ReadonlyArray<Line> } | null =
    null;
  return {
    key,
    items,
    rows,
    lines(width) {
      const of = rows(width);
      if (lines?.of !== of) lines = { of, lines: of.map((row) => row.line) };
      return lines.lines;
    },
  };
}

/** Cut so that the name of the file stays: `…/clock/useMatchClock.ts`. */
export function shortenPath(path: string, width: number): string {
  if (measure(path) <= width) return path;
  const parts = path.split("/");
  for (let i = 1; i < parts.length; i++) {
    const rest = `…/${parts.slice(i).join("/")}`;
    if (measure(rest) <= width) return rest;
  }
  return shorten(parts.at(-1)!, width);
}

export interface DiffFileLine {
  readonly path: string;
  readonly previousPath?: string | null;
  readonly additions: number;
  readonly deletions: number;
  readonly open: boolean;
}

/** The row above the changes of a file. */
export function fileLine(file: DiffFileLine, width: number): Line {
  const right: ReadonlyArray<Span> = [
    { text: `+${file.additions} `, style: { ink: "added" } },
    { text: `−${file.deletions}`, style: { ink: "removed" } },
  ];
  const room = width - 6 - right.reduce((sum, span) => sum + measure(span.text), 0);
  const path = shortenPath(file.path, room);
  const from = file.previousPath ? `  from ${file.previousPath}` : "";
  return {
    spans: [
      { text: " " },
      icon(file.open ? "open" : "closed"),
      { text: " " },
      { text: path, style: { bold: true } },
      ...(from && measure(path + from) <= room ? [{ text: from, style: QUIET }] : []),
    ],
    right,
    gutter: 3,
  };
}

/** Puts rows, such as a comment, under a line of the diff: past the numbers, behind a bar. */
export function underDiff(lines: ReadonlyArray<Line>, digits = 4): Array<Line> {
  const before: ReadonlyArray<Span> = [
    { text: " ".repeat(digits + 2) },
    { text: "│", style: QUIET },
    { text: " " },
  ];
  return lines.map((line) => ({
    ...line,
    spans: [...before, ...line.spans],
    gutter: digits + 4 + (line.gutter ?? 0),
  }));
}
