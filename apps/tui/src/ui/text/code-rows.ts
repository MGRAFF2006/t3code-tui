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

/** Where to cut the text so that every part fits. Between words if that costs less than a third of the row. */
function cuts(text: string, width: number): Array<number> {
  const found: Array<number> = [];
  let used = 0;
  let good = 0;
  let goodUsed = 0;
  for (let at = 0; at < text.length; at = stepEnd) {
    step(text, at);
    if (used + stepWidth > width) {
      const between = goodUsed > (width * 2) / 3;
      found.push(between ? good : at);
      used = between ? used - goodUsed : 0;
      goodUsed = 0;
    }
    used += stepWidth;
    if (/[\s,;(){}[\]/|&=+]/.test(text[stepEnd - 1]!)) {
      good = stepEnd;
      goodUsed = used;
    }
  }
  return found;
}

/** Cuts spans into parts of at most `width` cells. Always at least one part, and no character is lost. */
export function cut(spans: ReadonlyArray<Span>, width: number): Array<Array<Span>> {
  const safe = spans.map((span) => {
    const text = clean(span.text);
    return text === span.text ? span : { ...span, text };
  });
  const text = safe.map((span) => span.text).join("");
  if (measure(text) <= width) return [safe];
  const parts: Array<Array<Span>> = [[]];
  const ends = cuts(text, Math.max(2, width));
  let offset = 0;
  for (const span of safe) {
    let from = 0;
    while (ends.length > 0 && ends[0]! < offset + span.text.length) {
      const end = ends.shift()! - offset;
      if (end > from) parts.at(-1)!.push({ ...span, text: span.text.slice(from, end) });
      parts.push([]);
      from = end;
    }
    if (from < span.text.length)
      parts.at(-1)!.push(from === 0 ? span : { ...span, text: span.text.slice(from) });
    offset += span.text.length;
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
