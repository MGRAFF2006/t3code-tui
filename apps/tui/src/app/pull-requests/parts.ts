/** What the reading pages of pull requests and issues are made of. */
import type { PullRequestReactionContent } from "@t3tools/contracts/pullRequest";
import type { Part } from "../../ui/blocks/reading.ts";
import { bold, INDENT, quiet, QUIET } from "../../ui/blocks/text.ts";
import { shorten } from "../../ui/text/cells.ts";
import { createMarkdown } from "../../ui/text/markdown.ts";
import { spansWidth, wrap } from "../../ui/text/wrap.ts";
import type { Block, Line, Span } from "../../ui/types.ts";
import type { Reaction } from "../../client/areas/pulls/types.ts";
import { block, folded, row } from "../conversation/rows.ts";
import { age } from "../format.ts";

/** A part of the page and what it is about, for Enter, `m` and the keys. */
export interface Piece<About> {
  readonly part: Part;
  readonly about: About;
}

export const REACTIONS: ReadonlyArray<{
  readonly content: PullRequestReactionContent;
  readonly sign: string;
  readonly name: string;
}> = [
  { content: "thumbs-up", sign: "👍", name: "Thumbs up" },
  { content: "thumbs-down", sign: "👎", name: "Thumbs down" },
  { content: "laugh", sign: "😄", name: "Laugh" },
  { content: "hooray", sign: "🎉", name: "Hooray" },
  { content: "confused", sign: "😕", name: "Confused" },
  { content: "heart", sign: "💙", name: "Heart" },
  { content: "rocket", sign: "🚀", name: "Rocket" },
  { content: "eyes", sign: "👀", name: "Eyes" },
];

/** What people wrote for the forge's own page and nobody should read here. */
const readable = (text: string) => text.replace(/<!--[\s\S]*?-->/gu, "").trim();

export function markdownLines(text: string, width: number, gutter = INDENT): ReadonlyArray<Line> {
  const drawn = createMarkdown("", { gutter, breaks: true });
  drawn.update(readable(text));
  return drawn.lines(width);
}

const LONG_ROWS = 16;
const SHOWN_ROWS = 10;
const ROW = 72;
/** What would push everything below it out of sight. It begins closed, whatever the width of the page. */
export const isLong = (text: string): boolean =>
  readable(text)
    .split("\n")
    .reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / ROW)), 0) > LONG_ROWS;

/** Its beginning, and a row that says how much more there is. */
function shownLines(
  text: string,
  width: number,
  gutter: number,
  open: boolean,
): ReadonlyArray<Line> {
  const lines = markdownLines(text, width, gutter);
  if (open || !isLong(text)) return lines;
  const start = lines.slice(0, SHOWN_ROWS);
  while (start.at(-1)?.spans.length === 0) start.pop();
  const left = lines.length - start.length;
  if (left <= 1) return lines;
  const words = [folded(false), quiet(` ${left} more lines`)];
  return [...start, { spans: [{ text: " ".repeat(gutter) }, ...words], gutter: gutter + 2 }];
}

const reactionSpans = (reactions: ReadonlyArray<Reaction>): ReadonlyArray<Span> =>
  reactions.flatMap(({ content, count, mine }, index) => {
    const sign = REACTIONS.find((each) => each.content === content)?.sign ?? content;
    const text = `${index > 0 ? "   " : ""}${sign} ${count}`;
    // Bold: you are one of them.
    return count > 0 ? [mine ? bold(text) : quiet(text)] : [];
  });
export function reactionLines(
  reactions: ReadonlyArray<Reaction>,
  gutter = INDENT,
): ReadonlyArray<Line> {
  const spans = reactionSpans(reactions);
  return spans.length === 0 ? [] : [{ spans: [{ text: " ".repeat(gutter) }, ...spans], gutter }];
}

/** The description. */
export const textBlock = (
  key: string,
  text: string,
  reactions: ReadonlyArray<Reaction>,
  open: boolean,
): Block =>
  block(key, (width) => [
    ...(readable(text) === ""
      ? [row(null, [quiet("No description.")])]
      : shownLines(text, width, INDENT, open)),
    ...(reactions.length > 0 ? [{ spans: [] }, ...reactionLines(reactions)] : []),
  ]);

export interface Said {
  readonly author: string | null;
  /** Behind the name: what it is about, or what was done with it. */
  readonly what?: ReadonlyArray<Span>;
  readonly at: number;
  readonly text: string;
  readonly reactions: ReadonlyArray<Reaction>;
}

export function saidLines(
  { author, what = [], at, text, reactions }: Said,
  width: number,
  now: number,
  /** Set for an answer, which stands in another column and has no symbol. */
  indent?: number,
  open = true,
): ReadonlyArray<Line> {
  const gutter = indent ?? INDENT;
  const right = [quiet(age(at, now))];
  const name = author ?? "Somebody";
  const room = width - gutter - 3 - spansWidth(right);
  const words = [bold(shorten(name, room)), ...what];
  // The second line of a long heading is only there when it has something to say.
  const heading = wrap(words, Math.max(12, width - 4 - spansWidth(right)), {
    first:
      indent === undefined
        ? [{ text: " " }, { text: "❯", style: QUIET }, { text: " " }]
        : [{ text: " ".repeat(gutter) }],
    rest: [{ text: " ".repeat(gutter) }],
    firstGutter: gutter,
  });
  return [
    ...heading.map((line, index) => (index === 0 ? { ...line, right } : line)),
    ...(readable(text) === "" ? [] : shownLines(text, width, gutter, open)),
    ...reactionLines(reactions, gutter),
  ];
}

/** One line that opens or closes what is below it. */
export const foldLine = (
  open: boolean,
  words: ReadonlyArray<Span>,
  right?: ReadonlyArray<Span>,
  indent?: number,
): Line =>
  indent === undefined
    ? row(folded(open), words, right)
    : {
        spans: [{ text: " ".repeat(indent) }, folded(open), { text: " " }, ...words],
        gutter: indent + 2,
        ...(right && { right }),
      };

/** `Thread  Golden score timer drifts …` */
export const linkPiece = <About>(
  key: string,
  symbol: Span | null,
  name: string,
  title: string,
  note: string,
  about: About,
  tight: boolean,
): Piece<About> => ({
  about,
  part: {
    tight,
    block: block(key, (width) => {
      const right = note === "" ? [] : [quiet(note)];
      const room = width - INDENT - name.length - 5 - spansWidth(right);
      return [
        row(symbol, [quiet(`${name}  `), { text: shorten(title, Math.max(8, room)) }], right),
      ];
    }),
  },
});

/** Threads that belong to a pull request or an issue. */
export const threadPieces = <About>(
  threads: ReadonlyArray<{ readonly title: string; readonly settled: boolean }>,
  about: (index: number) => About,
): ReadonlyArray<Piece<About>> =>
  threads.map(({ title, settled }, index) =>
    linkPiece(
      `thread:${index}`,
      null,
      "Thread",
      title,
      settled ? "settled" : "",
      about(index),
      index > 0,
    ),
  );
