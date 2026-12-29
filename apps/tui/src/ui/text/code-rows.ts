/** Code as rows: indented by two, coloured, cut at the edge without losing a space. Keeps what did not change. */
import { SYMBOLS } from "../icons.ts";
import type { Line, Span } from "../types.ts";
import { measure, step, stepEnd, stepWidth } from "./cells.ts";
import { clean } from "./clean.ts";
import { type CodeState, highlight } from "./code.ts";

const TAB = 4;
const INDENT: Span = { text: "  " };
const GOES_ON: Span = { text: `${SYMBOLS.wrapped} `, style: { ink: "quiet" } };

export const expandTabs = (text: string) => {
  if (!text.includes("\t")) return text;
  let out = "";
  let column = 0;
  for (const part of text.split(/(\t)/)) {
    const next = part === "\t" ? " ".repeat(TAB - (column % TAB)) : part;
    out += next;
    column += measure(next);
  }
  return out;
};

/** Cuts spans every `width` cells. Always at least one part. */
export function cut(spans: ReadonlyArray<Span>, width: number): Array<Array<Span>> {
  const parts: Array<Array<Span>> = [[]];
  let left = Math.max(2, width);
  const room = left;
  for (const span of spans) {
    const text = clean(span.text);
    const cells = measure(text);
    if (cells <= left) {
      parts.at(-1)!.push(text === span.text ? span : { ...span, text });
      left -= cells;
      continue;
    }
    let from = 0;
    for (let at = 0; at < text.length; at = stepEnd) {
      step(text, at);
      if (stepWidth > left) {
        if (at > from) parts.at(-1)!.push({ ...span, text: text.slice(from, at) });
        parts.push([]);
        from = at;
        left = room;
      }
      left -= stepWidth;
    }
    parts.at(-1)!.push({ ...span, text: text.slice(from) });
  }
  return parts;
}

export class CodeRows {
  private readonly kept: Array<{
    readonly text: string;
    readonly state: CodeState | null;
    readonly lines: ReadonlyArray<Line>;
  }> = [];
  private readonly language: string;
  private readonly width: number;

  constructor(language: string, width: number) {
    this.language = language;
    this.width = width;
  }

  /** `source` may differ from last time; everything before the first difference is reused. */
  render(source: ReadonlyArray<string>): Array<Line> {
    const { kept } = this;
    let same = 0;
    while (same < source.length && kept[same]?.text === source[same]) same++;
    kept.length = same;
    for (const text of source.slice(same)) {
      const result = highlight(expandTabs(text), this.language, kept.at(-1)?.state ?? null);
      const lines = cut(result.spans, this.width - 2).map((spans, i): Line => ({
        spans: [i === 0 ? INDENT : GOES_ON, ...spans],
        gutter: 2,
        ...(i > 0 && { wrapped: true }),
      }));
      kept.push({ text, state: result.state, lines });
    }
    return kept.flatMap((row) => row.lines);
  }
}
