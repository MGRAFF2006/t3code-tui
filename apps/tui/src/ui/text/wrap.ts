/** Breaks styled text into rows by words. Long words are cut, Chinese and Japanese break between any two characters. */
import type { Line, Span, Style } from "../types.ts";
import { measure, step, stepEnd, stepWidth } from "./cells.ts";
import { clean } from "./clean.ts";

export interface WrapOptions {
  /** Drawn before the first row, such as a list marker. */
  readonly first?: ReadonlyArray<Span>;
  /** Drawn before the other rows, as wide as `first`. */
  readonly rest?: ReadonlyArray<Span>;
  /** Cells of `rest` that copying leaves out. All of them if not given. */
  readonly restGutter?: number;
  /** Cells of `first` that copying leaves out. None if not given. */
  readonly firstGutter?: number;
}

const NONE: ReadonlyArray<Span> = [];
/** Whether there is any Chinese or Japanese, which has no spaces. Korean has. */
function isUnspaced(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x2e80) continue;
    if (code < 0xa4d0 || (code >= 0xd840 && code < 0xd880)) return true;
    if ((code >= 0xf900 && code < 0xfb00) || (code >= 0xff00 && code < 0xfff0)) return true;
  }
  return false;
}
const lastOf = (text: string) =>
  text.slice((text.charCodeAt(text.length - 1) & 0xfc00) === 0xdc00 ? -2 : -1);
const NEVER_FIRST =
  /^[\u{3001}\u{3002}\u{3009}\u{300b}\u{300d}\u{300f}\u{3011}\u{3015}\u{30fc}\u{ff01}\u{ff09}\u{ff0c}\u{ff0e}\u{ff1a}\u{ff1b}\u{ff1f}\u{ffe3}!),.:;?]/u;
const NEVER_LAST = /[\u{3008}\u{300a}\u{300c}\u{300e}\u{3010}\u{3014}\u{ff08}(]$/u;

export const spansWidth = (spans: ReadonlyArray<Span>) => {
  let width = 0;
  for (const span of spans) width += measure(span.text);
  return width;
};

interface Piece {
  text: string;
  readonly style: Style | undefined;
}

/** A "\n" in the text starts a new row. `width` includes the prefixes. */
export function wrap(
  spans: ReadonlyArray<Span>,
  width: number,
  options: WrapOptions = {},
): Array<Line> {
  const { first = NONE, rest = first === NONE ? NONE : [{ text: " ".repeat(spansWidth(first)) }] } =
    options;
  const firstRoom = Math.max(1, width - spansWidth(first));
  const restWidth = spansWidth(rest);
  const restRoom = Math.max(1, width - restWidth);
  const restGutter = options.restGutter ?? restWidth;
  const firstGutter = options.firstGutter ?? 0;

  const lines: Array<Line> = [];
  let row: Array<Piece> = [];
  let used = 0;
  let room = firstRoom;
  let joint: boolean | "space" = false;
  /** The word being collected. It may change its style in the middle. */
  let word: Array<Piece> = [];
  let wordWidth = 0;
  let spaces = 0;
  let spaceStyle: Style | undefined;

  const add = (to: Array<Piece>, text: string, style: Style | undefined) => {
    const last = to.at(-1);
    if (last !== undefined && last.style === style) last.text += text;
    else to.push({ text, style });
  };
  const flush = (next: boolean | "space") => {
    const isFirst = lines.length === 0;
    const gutter = isFirst ? firstGutter : restGutter;
    lines.push({
      spans: [
        ...(isFirst ? first : rest),
        ...row.map(({ text, style }) => (style === undefined ? { text } : { text, style })),
      ],
      ...(gutter > 0 && { gutter }),
      ...(joint !== false && { wrapped: joint }),
    });
    row = [];
    used = 0;
    room = restRoom;
    joint = next;
  };
  const cutWord = () => {
    const pieces = word;
    word = [];
    for (const piece of pieces) {
      const { text } = piece;
      let from = 0;
      for (let at = 0; at < text.length; at = stepEnd) {
        step(text, at);
        if (used + stepWidth > room && used > 0) {
          if (at > from) add(row, text.slice(from, at), piece.style);
          from = at;
          flush(true);
        }
        used += stepWidth;
      }
      if (from < text.length) add(row, text.slice(from), piece.style);
    }
    wordWidth = 0;
  };
  const endWord = () => {
    if (word.length === 0) return;
    if (used + spaces + wordWidth > room && used > 0) {
      flush(spaces > 0 ? "space" : true);
      spaces = 0;
    }
    if (spaces > 0) {
      add(row, " ".repeat(Math.min(spaces, room - used)), spaceStyle);
      used = Math.min(room, used + spaces);
      spaces = 0;
    }
    if (used + wordWidth > room) {
      cutWord();
      return;
    }
    for (const piece of word) add(row, piece.text, piece.style);
    used += wordWidth;
    word = [];
    wordWidth = 0;
  };

  for (const span of spans) {
    for (const part of span.text.includes("\n") ? span.text.split(/(\n)/) : [span.text]) {
      if (part === "") continue;
      if (part === "\n") {
        endWord();
        spaces = 0;
        flush(false);
        continue;
      }
      const text = clean(part);
      const plain = !isUnspaced(text);
      for (const token of text.match(/ +|[^ ]+/g) ?? []) {
        if (token.startsWith(" ")) {
          endWord();
          spaces += token.length;
          spaceStyle = span.style;
          continue;
        }
        if (plain || !isUnspaced(token)) {
          add(word, token, span.style);
          wordWidth += measure(token);
          continue;
        }
        for (let at = 0; at < token.length; at = stepEnd) {
          step(token, at);
          const cluster = token.slice(at, stepEnd);
          const cells = stepWidth;
          const end = stepEnd;
          const before = word.at(-1)?.text ?? "";
          if (
            before !== "" &&
            (isUnspaced(cluster) || isUnspaced(lastOf(before))) &&
            !NEVER_FIRST.test(cluster) &&
            !NEVER_LAST.test(before)
          )
            endWord();
          add(word, cluster, span.style);
          wordWidth += cells;
          // Ending a word may have measured another one.
          if (stepEnd !== end) step(token, at);
        }
      }
    }
  }
  endWord();
  flush(false);
  return lines;
}
