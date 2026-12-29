/** A table without outer lines. One that is too wide becomes a small list per row. */
import type { Line, Span } from "../types.ts";
import type { Align } from "./markdown-blocks.ts";
import { spansWidth, wrap } from "./wrap.ts";

type Cell = ReadonlyArray<Span>;

export interface Table {
  readonly head: ReadonlyArray<Cell>;
  readonly align: ReadonlyArray<Align>;
  readonly rows: ReadonlyArray<ReadonlyArray<Cell>>;
}

const GAP = 3;

const bold = (cell: Cell): Cell =>
  cell.map((span) => ({ ...span, style: { ...span.style, bold: true } }));

function padded(cell: Cell, width: number, align: Align, isLast: boolean): Array<Span> {
  const free = width - spansWidth(cell);
  const before = align === "right" ? free : align === "center" ? Math.floor(free / 2) : 0;
  const after = isLast ? 0 : free - before + GAP;
  return [
    ...(before > 0 ? [{ text: " ".repeat(before) }] : []),
    ...cell,
    ...(after > 0 ? [{ text: " ".repeat(after) }] : []),
  ];
}

export function tableLines({ head, align, rows }: Table, width: number): Array<Line> {
  const columns = head.map((cell, k) =>
    Math.max(spansWidth(cell), ...rows.map((row) => spansWidth(row[k]!))),
  );
  const total = columns.reduce((sum, column) => sum + column, 0) + GAP * (columns.length - 1);
  if (total <= width) {
    const line = (row: ReadonlyArray<Cell>): Line => ({
      spans: row.flatMap((cell, k) => padded(cell, columns[k]!, align[k]!, k === row.length - 1)),
    });
    return [
      line(head.map(bold)),
      { spans: [{ text: "─".repeat(total), style: { ink: "rule" } }] },
      ...rows.map(line),
    ];
  }
  const names = Math.min(
    Math.floor(width / 3),
    Math.max(0, ...head.slice(1).map((cell) => spansWidth(cell))),
  );
  return rows.flatMap((row) => [
    ...wrap(bold(row[0]!), width),
    ...row.slice(1).flatMap((cell, k) => {
      if (cell.length === 0) return [];
      const name = wrap(
        head[k + 1]!.map((span) => ({ text: span.text, style: { ink: "quiet" } })),
        names,
      );
      const value = wrap(cell, width - names - 4);
      return Array.from({ length: Math.max(name.length, value.length) }, (_, i): Line => {
        const label = name[i]?.spans ?? [];
        return {
          spans: [
            { text: "  " },
            ...label,
            { text: " ".repeat(names - spansWidth(label) + 2) },
            ...(value[i]?.spans ?? []),
          ],
          ...(i > 0 && name[i] === undefined && value[i]?.wrapped
            ? { wrapped: value[i]!.wrapped, gutter: names + 4 }
            : {}),
        };
      });
    }),
  ]);
}
