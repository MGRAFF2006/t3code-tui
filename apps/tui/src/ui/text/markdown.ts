/** Text and Markdown as blocks. An answer that is still arriving costs only its last part. */
import type { Block, Line, Span, Style } from "../types.ts";
import { CodeRows } from "./code-rows.ts";
import { type InlineOptions, parseInline } from "./inline.ts";
import { type Node, parseBlocks } from "./markdown-blocks.ts";
import { tableLines } from "./table.ts";
import { spansWidth, wrap } from "./wrap.ts";

export interface TextOptions {
  /** Cells left of the text (docs/design.md, "Grid"): bar, symbol, space. */
  readonly gutter?: number;
  /** Stands in the second cell of the first row. */
  readonly symbol?: Span;
  /** At the right of the first row, such as the time. The text keeps clear of it in every row. */
  readonly right?: ReadonlyArray<Span>;
  readonly style?: Style;
}

export interface MarkdownOptions extends TextOptions {
  /** A line break in the source stays one, as in messages people type. */
  readonly breaks?: boolean;
  /** Writes addresses behind their links, for terminals that cannot open links. */
  readonly addresses?: boolean;
  /** A formula as text, or null to leave it as it was written. */
  readonly formula?: (tex: string) => string | null;
}

export interface MarkdownBlock extends Block {
  /** The same array every time while the text grows, with new rows at its end. */
  lines(width: number): ReadonlyArray<Line>;
  /** `open` while more text is on its way. Text that only grew is not laid out again. */
  update(text: string, open?: boolean): void;
}

const EMPTY: Line = { spans: [] };
const QUIET: Style = { ink: "quiet" };
const BAR: ReadonlyArray<Span> = [{ text: "│ ", style: QUIET }];

/** Puts cells before rows. `kept` rows are copied with them, for the structure of lists. */
function indent(
  lines: ReadonlyArray<Line>,
  first: ReadonlyArray<Span>,
  rest: ReadonlyArray<Span>,
  kept: boolean,
): Array<Line> {
  const width = spansWidth(rest);
  return lines.map((line, i) => ({
    ...line,
    spans: [...(i === 0 ? first : rest), ...line.spans],
    gutter: kept && !line.wrapped ? 0 : width + (line.gutter ?? 0),
  }));
}

/** Rows of code stay the same objects while more arrives, so each is put in its place once. */
const placed = new WeakMap<Line, { readonly gutter: number; readonly line: Line }>();
function placeOnce(line: Line, gutter: number, make: () => Line): Line {
  const known = placed.get(line);
  if (known?.gutter === gutter) return known.line;
  const made = make();
  placed.set(line, { gutter, line: made });
  return made;
}

function place(
  lines: ReadonlyArray<Line>,
  { gutter = 3, symbol, right }: TextOptions,
  isStart: boolean,
  isCode = false,
): Array<Line> {
  const space: Span = { text: " ".repeat(gutter) };
  const one = (line: Line, isFirst: boolean): Line => {
    const before =
      isFirst && symbol !== undefined
        ? [
            { text: " " },
            symbol,
            { text: " ".repeat(Math.max(0, gutter - 1 - spansWidth([symbol]))) },
          ]
        : gutter > 0
          ? [space]
          : [];
    return {
      ...line,
      spans: [...before, ...line.spans],
      gutter: gutter + (line.gutter ?? 0),
      ...(isFirst && right !== undefined && { right }),
    };
  };
  return lines.map((line, i) => {
    if (line === EMPTY) return line;
    const isFirst = isStart && i === 0;
    return isCode && !isFirst
      ? placeOnce(line, gutter, () => one(line, false))
      : one(line, isFirst);
  });
}

/** The last column stays free, and two cells keep the text away from what stands at the right. */
const roomFor = (width: number, { gutter = 3, right }: TextOptions) =>
  Math.max(4, width - gutter - 1 - (right === undefined ? 0 : spansWidth(right) + 2));

/** Words leave about a fifth of a row empty, and blocks an empty row between them. */
const estimateOf = (text: string, width: number, options: TextOptions) =>
  1 + text.length / (roomFor(width, options) * 0.8);

/** Text as it is: no Markdown, line breaks and spaces kept. */
export function createText(key: string, text: string, options: TextOptions = {}): Block {
  let known: { readonly width: number; readonly lines: ReadonlyArray<Line> } | null = null;
  return {
    key,
    estimate: (width) => estimateOf(text, width, options),
    lines(width) {
      if (known?.width !== width) {
        const { style } = options;
        const spans = [style === undefined ? { text } : { text, style }];
        known = { width, lines: place(wrap(spans, roomFor(width, options)), options, true) };
      }
      return known.lines;
    },
  };
}

interface Context {
  readonly inline: InlineOptions;
  readonly code: (node: Node & { readonly kind: "code" }, width: number) => Array<Line>;
}

const alertName = (alert: string) => alert.charAt(0).toUpperCase() + alert.slice(1);

/** Rows between blocks: always one at the top, inside of lists and quotes only where the source has one. */
const isApart = (before: Node["kind"] | null, node: Node, isTop: boolean) =>
  before !== null && (node.spaced || (isTop && !(before === "item" && node.kind === "item")));

function nodesLines(nodes: ReadonlyArray<Node>, width: number, context: Context): Array<Line> {
  const closed = { ...context, inline: { ...context.inline, open: false } };
  let before: Node["kind"] | null = null;
  return nodes.flatMap((node, i) => {
    const lines = nodeLines(node, width, i === nodes.length - 1 ? context : closed);
    const apart = isApart(before, node, false);
    before = node.kind;
    return apart ? [EMPTY, ...lines] : lines;
  });
}

function nodeLines(node: Node, width: number, context: Context): Array<Line> {
  const { inline } = context;
  switch (node.kind) {
    case "paragraph":
      return wrap(parseInline(node.text, inline), width);
    case "heading":
      return wrap(
        parseInline(node.text, { ...inline, style: { ...inline.style, bold: true } }),
        width,
      );
    case "rule":
      return [{ spans: [{ text: "─".repeat(width), style: { ink: "rule" } }] }];
    case "code":
      return context.code(node, width);
    case "formula": {
      const shown = inline.formula?.(node.tex) ?? node.lines.join("\n");
      return wrap(
        [inline.style === undefined ? { text: shown } : { text: shown, style: inline.style }],
        width,
      );
    }
    case "table": {
      const cell = (text: string) =>
        parseInline(text, inline).map((span) =>
          span.text.includes("\n") ? { ...span, text: span.text.replaceAll("\n", " ") } : span,
        );
      return tableLines(
        {
          head: node.head.map(cell),
          align: node.align,
          rows: node.rows.map((row) => row.map(cell)),
        },
        width,
      );
    }
    case "quote": {
      const title: Array<Line> =
        node.alert === null
          ? []
          : [{ spans: [{ text: alertName(node.alert), style: { bold: true } }] }];
      const lines = nodesLines(node.children, Math.max(4, width - 2), context);
      return indent([...title, ...lines], BAR, BAR, false);
    }
    case "item": {
      const marker = [{ text: `${node.marker} `, style: QUIET }];
      const cells = node.marker.length + 1;
      const lines = nodesLines(node.children, Math.max(4, width - cells), context);
      return indent(
        lines.length === 0 ? [{ spans: [] }] : lines,
        marker,
        [{ text: " ".repeat(cells) }],
        true,
      );
    }
  }
}

export function createMarkdown(key: string, options: MarkdownOptions = {}): MarkdownBlock {
  let source = "";
  let open = false;
  let width = 0;
  let stale = true;
  /** All rows. Those before `done` belong to blocks that can no longer change. */
  const rows: Array<Line> = [];
  let done = 0;
  /** Where in the source the first block begins that may still change, and what is known about its surroundings. */
  let tail = 0;
  let tailSpaced = false;
  let beforeTail: Node["kind"] | null = null;
  let references = new Map<string, string>();
  let code: { readonly at: number; readonly language: string; readonly rows: CodeRows } | null =
    null;

  const restart = () => {
    stale = true;
    rows.length = 0;
    done = 0;
    tail = 0;
    tailSpaced = false;
    beforeTail = null;
    code = null;
  };

  function layout(): void {
    rows.length = done;
    const lines = source.slice(tail).split(/\r?\n/);
    if (tail === 0) lines[0] = lines[0]!.replace(/^\u{feff}/u, "");
    const known = references.size;
    const nodes = parseBlocks(lines, { open, references });
    if (references.size > known && tail > 0) {
      // Earlier blocks may use an address that only came now.
      restart();
      layout();
      return;
    }
    const room = roomFor(width, options);
    // A block is final once the next one has begun for certain, which its first two lines decide.
    const final = open ? nodes.findLastIndex((node) => node.line <= lines.length - 3) : -1;
    let before = beforeTail;
    let offset = tail;
    let line = 0;
    nodes.forEach((parsed, i) => {
      const node = i === 0 && tailSpaced ? { ...parsed, spaced: true } : parsed;
      for (; line < node.line; line++) offset = source.indexOf("\n", offset) + 1;
      const at = offset;
      if (i === final && i > 0) {
        done = rows.length;
        tail = at;
        tailSpaced = node.spaced;
        beforeTail = before;
      }
      if (isApart(before, node, true)) rows.push(EMPTY);
      const isLast = i === nodes.length - 1;
      const own = nodeLines(node, room, {
        inline: { ...options, references, open: open && isLast },
        code: (block, codeWidth) => {
          if (block !== node) return new CodeRows(block.language, codeWidth).render(block.lines);
          if (code?.at !== at || code.language !== block.language)
            code = { at, language: block.language, rows: new CodeRows(block.language, codeWidth) };
          return code.rows.render(block.lines);
        },
      });
      for (const each of place(own, options, rows.length === 0, node.kind === "code"))
        rows.push(each);
      before = node.kind;
    });
  }

  return {
    key,
    estimate: (wanted) => estimateOf(source, wanted, options),
    update(text, isOpen = false) {
      if (text === source && isOpen === open) return;
      if (!text.startsWith(source)) {
        restart();
        references = new Map();
      }
      source = text;
      open = isOpen;
      stale = true;
    },
    lines(nextWidth) {
      if (nextWidth !== width) {
        restart();
        width = nextWidth;
      }
      if (stale) layout();
      stale = false;
      return rows;
    },
  };
}
