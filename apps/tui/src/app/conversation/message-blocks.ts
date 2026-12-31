/** Messages and the files on them as blocks. */
import { inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { shorten } from "../../ui/text/cells.ts";
import { createMarkdown, type MarkdownBlock } from "../../ui/text/markdown.ts";
import type { Block, Line, Span } from "../../ui/types.ts";
import { clockTime, count } from "../format.ts";
import type { EntryOf, Item } from "./arrange.ts";
import type { BlockContext } from "./block-context.ts";
import { readable } from "./contexts.ts";
import { isLong, LONG } from "./long.ts";
import { block, row } from "./rows.ts";

const sizeOf = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1_000))} kB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;

/** The most of the screen a picture takes: it is only drawn while all of it is in sight. */
const pictureRoom = (width: number, room: number) => ({
  width: Math.max(1, width - 5),
  height: Math.max(1, room - 2),
});

export function attachment(
  { file, number, key }: Extract<Item, { kind: "attachment" }>,
  { pictures, room }: BlockContext,
): Block {
  const picture = pictures.of(file);
  return block(key, (width) => {
    const name =
      number === 0
        ? `[${file.name}]`
        : `[${file.type === "image" ? "Image" : "File"} ${number}: ${file.name}]`;
    const lines: Array<Line> = [
      row(
        null,
        [quiet(shorten(name, width - 14))],
        file.sizeBytes > 0 ? [quiet(sizeOf(file.sizeBytes))] : undefined,
      ),
    ];
    if (picture === null) return lines;
    if (picture === "loading") return [...lines, row(null, [quiet("Loading")])];
    if ("failed" in picture)
      return [...lines, ...paragraph(picture.failed, width, { style: QUIET })];
    const cells = pictures.cells(picture.png, pictureRoom(width, room));
    return [...lines, ...Array.from({ length: cells?.height ?? 0 }, (): Line => ({ spans: [] }))];
  });
}

/** Where the picture of an open file goes, below its name. */
export function pictureIn(item: Item, context: BlockContext, width: number) {
  if (item.kind !== "attachment") return null;
  const picture = context.pictures.of(item.file);
  if (picture === null || picture === "loading" || "failed" in picture) return null;
  const cells = context.pictures.cells(picture.png, pictureRoom(width, context.room));
  return cells && { ...cells, id: item.file.id, png: picture.png };
}

/** Adds rows under a block without laying the block out again. */
const withRows = (above: Block, more: (width: number) => ReadonlyArray<Line>): Block => {
  let known: { of: ReadonlyArray<Line>; length: number; lines: ReadonlyArray<Line> } | null = null;
  return {
    key: above.key,
    lines: (width) => {
      const of = above.lines(width);
      if (known?.of !== of || known.length !== of.length)
        known = { of, length: of.length, lines: [...of, ...more(width)] };
      return known.lines;
    },
  };
};

/** Longer messages, mostly pasted, show their beginning. Everything else on the page stays within reach. */
const BEGINNING = 12;
export const shortened = (whole: Block, opens: boolean): Block => ({
  key: whole.key,
  lines: (width) => {
    const lines = whole.lines(width);
    if (lines.length <= LONG) return lines;
    const words = `… ${count(lines.length - BEGINNING, "more line")}${opens ? ", Enter opens them" : ""}`;
    return [...lines.slice(0, BEGINNING), row(null, [quiet(words)])];
  },
});
/** A message that is only files still says whose it is and how it stands. */
const onlyFiles = (key: string, symbol: Span, state: Span) =>
  block(key, () => [row(symbol, [], [state])]);

/** A block keeps what it was made with, so another setting needs another one. */
const madeWith = new WeakMap<Block, BlockContext["formula"]>();

export function message(
  entry: EntryOf<"message">,
  before: Block | undefined,
  { opens, formula, isPlain, isReading }: BlockContext,
): Block {
  if (entry.from === "agent") {
    const known =
      before && "update" in before && madeWith.get(before) === formula
        ? (before as MarkdownBlock)
        : null;
    const markdown = known ?? createMarkdown(entry.key, formula ? { formula } : {});
    madeWith.set(markdown, formula);
    // A screen reader speaks what changes, so only finished paragraphs come.
    const text =
      isPlain && entry.streaming
        ? entry.text.slice(0, entry.text.lastIndexOf("\n\n") + 1)
        : entry.text;
    markdown.update(text, entry.streaming);
    return markdown;
  }
  const yours = entry.from === "you";
  if (entry.text.trim() === "" && entry.attachments.length > 0)
    return onlyFiles(
      entry.key,
      icon("prompt", yours ? { bold: true } : QUIET),
      quiet(clockTime(entry.at)),
    );
  const text = createMarkdown(entry.key, {
    symbol: icon("prompt", yours ? { bold: true } : QUIET),
    right: [quiet(clockTime(entry.at))],
    breaks: true,
    ...(yours && { style: { bold: true } }),
  });
  text.update(readable(entry.text));
  return opens.level(entry) > 0 ? text : shortened(text, isReading && isLong(entry.text));
}

export function unconfirmed(entry: EntryOf<"unconfirmed">, { machine }: BlockContext): Block {
  const { key, state, problem } = entry;
  const says = {
    sending: quiet("sending"),
    waiting: inked("not sent yet", "woke"),
    uncertain: inked("not confirmed", "woke"),
    refused: inked("not sent", "failed"),
  }[state];
  const symbol = icon("prompt", state === "waiting" ? QUIET : { bold: true });
  const why =
    problem ??
    (state === "uncertain"
      ? `${machine} did not answer. Sending again cannot send it twice.`
      : null);
  const text =
    entry.text.trim() === ""
      ? onlyFiles(key, symbol, says)
      : createMarkdown(key, {
          symbol,
          right: [says],
          style: { bold: true },
          breaks: true,
        });
  if ("update" in text) (text as MarkdownBlock).update(readable(entry.text));
  return withRows(shortened(text, false), (width) =>
    why === null ? [] : paragraph(why, width, { style: QUIET }),
  );
}
