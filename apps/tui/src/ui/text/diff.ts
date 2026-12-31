/** The changes of one file as rows, from a unified patch. Above 160 columns old and new stand side by side. */
import { icon, SYMBOLS } from "../icons.ts";
import type { Block, Line, Paper, Span, Style } from "../types.ts";
import { measure, shorten } from "./cells.ts";
import { cut, expandTabs } from "./code-rows.ts";
import { languageOf } from "./code.ts";
import { createDiffCode, type Hunk, type Side } from "./diff-code.ts";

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

/** The name in `+++ b/src/timer.ts`, without what some programs write behind it. */
const NAMED = /^(?:\+\+\+|---) (?:"?[abciow]\/)?([^\t"]+)/;

export const parsePatch = (patch: string): ReadonlyArray<DiffItem> => readPatch(patch).items;

/** `path` is the file, where the patch does not name it. */
function readPatch(
  patch: string,
  path = "",
): { readonly items: ReadonlyArray<DiffItem>; readonly hunks: ReadonlyArray<Hunk> } {
  const items: Array<DiffItem> = [];
  const hunks: Array<Hunk> = [];
  let language = languageOf(path);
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
      hunks.push({ from: items.length, isStart: Math.max(before, after) <= 1, language });
    } else if (line.startsWith("\\")) note("No line break at the end of the file");
    else if (/^(?:Binary files |GIT binary patch)/.test(line)) note("Not a text file");
    else if (path === "") {
      const name = NAMED.exec(line)?.[1];
      if (name !== undefined && name !== "/dev/null") language = languageOf(name);
    }
  }
  return { items, hunks };
}

const SIGNS = { same: " ", added: "+", removed: "-" } as const;

interface Code {
  readonly items: ReadonlyArray<DiffItem>;
  readonly codeOf: ReturnType<typeof createDiffCode>;
}

interface CodeRow {
  /** Read when the row is drawn: colours for rows that nobody sees would only cost time. */
  readonly spans: () => ReadonlyArray<Span>;
  readonly padding: number;
}

const emptyRow = (width: number): CodeRow => ({
  spans: () => [{ text: " ".repeat(width) }],
  padding: width,
});

/** Number, sign and code of one line in `width` cells, one more row for each `width` it is too long. */
function codeRows(
  { items, codeOf }: Code,
  index: number | null,
  digits: number,
  width: number,
  side: Side,
): Array<CodeRow> {
  const item = index === null ? undefined : items[index];
  const kind = item?.kind;
  if (item === undefined || (kind !== "same" && kind !== "added" && kind !== "removed"))
    return [emptyRow(width)];
  const paper: Paper | undefined = kind === "same" ? undefined : kind;
  const on: Style = paper === undefined ? {} : { paper };
  const room = Math.max(2, width - digits - 4);
  const number = String(item[side] ?? item.before);
  // Where a line is cut depends on its text alone, so the parts are the same with colours.
  const parts = cut([{ text: expandTabs(item.text) }], room);
  let coloured: ReadonlyArray<ReadonlyArray<Span>> | null = null;
  const colour = () => {
    const spans = codeOf(index!, kind === "removed" ? "before" : side).map(
      ({ text, style }): Span => ({ text, style: style === undefined ? on : { ...on, ...style } }),
    );
    return parts.length === 1 ? [spans] : cut(spans, room);
  };
  return parts.map((plain, i) => {
    const padding = room - plain.reduce((sum, span) => sum + measure(span.text), 0);
    return {
      padding,
      spans: () => {
        coloured ??= colour();
        return [
          { text: ` ${(i === 0 ? number : "").padStart(digits)} `, style: QUIET },
          i === 0
            ? { text: `${SIGNS[kind]} `, style: { ...on, ink: paper ?? "quiet" } }
            : { text: `${SYMBOLS.wrapped} `, style: { ...on, ink: "quiet" } },
          ...coloured[i]!,
          ...(padding > 0 ? [{ text: " ".repeat(padding), style: on }] : []),
        ];
      },
    };
  });
}

/** A line whose text is made when somebody asks for it, once. */
function lazily(line: Omit<Line, "spans">, make: () => ReadonlyArray<Span>): Line {
  let spans: ReadonlyArray<Span> | null = null;
  return {
    ...line,
    get spans() {
      return (spans ??= make());
    },
  };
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

function unified(code: Code, digits: number, width: number): Array<DiffRow> {
  return code.items.flatMap((item, index) => {
    if (item.kind === "hunk" || item.kind === "note") return [plainRow(item, index, digits, width)];
    return codeRows(code, index, digits, width - 1, "after").map(
      ({ spans, padding }, i): DiffRow => ({
        item: index,
        line: lazily({ padding, gutter: digits + 4, ...(i > 0 && { wrapped: true }) }, spans),
      }),
    );
  });
}

function split(code: Code, digits: number, width: number): Array<DiffRow> {
  const { items } = code;
  const half = Math.floor((width - 2) / 2);
  const rows: Array<DiffRow> = [];
  const pair = (left: number | null, right: number | null) => {
    const one = codeRows(code, left, digits, half, "before");
    const two = codeRows(code, right, digits, half, "after");
    for (let i = 0; i < Math.max(one.length, two.length); i++) {
      const first = one[i] ?? emptyRow(half);
      const second = two[i] ?? emptyRow(half);
      rows.push({
        item: right ?? left!,
        line: lazily(
          {
            gutter: digits + 4,
            padding: second.padding,
            second: { at: half + 1, gutter: digits + 4, firstEnd: half - first.padding },
            ...(i > 0 && { wrapped: true }),
          },
          () => [...first.spans(), { text: "│", style: { ink: "rule" } }, ...second.spans()],
        ),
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
  options: {
    readonly split?: boolean;
    /** The file, for its colours, where the patch does not name it. */
    readonly path?: string;
  } = {},
): DiffBlock {
  const { items, hunks } = readPatch(patch, options.path);
  const code = { items, codeOf: createDiffCode(items, hunks) };
  const most = items.reduce((max, item) => Math.max(max, item.before ?? 0, item.after ?? 0), 0);
  const digits = Math.max(4, String(most).length);
  let known: { readonly width: number; readonly rows: ReadonlyArray<DiffRow> } | null = null;
  const rows = (width: number) => {
    if (known?.width !== width) {
      const build = (options.split ?? width >= SPLIT_FROM) ? split : unified;
      known = { width, rows: build(code, digits, width) };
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
