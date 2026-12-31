/**
 * Comments on lines, in T3's own form. They live in the draft of the thread and nowhere else, so they go with the next
 * message, survive a restart, and are gone from the diff once they were sent.
 */
import type { DiffItem } from "../../ui/text/diff.ts";

export interface Comment {
  /** The whole text in the draft that stands for it. */
  readonly source: string;
  readonly path: string;
  /** Lines of the file's patch it is about, counted without headings. */
  readonly start: number;
  readonly end: number;
  readonly range: string;
  readonly text: string;
  /** The lines as they were quoted. */
  readonly quote: string;
}

const BLOCK =
  /<review_comment ([^>]*)>\n([\s\S]*?)\n(`{3,})[^\n]*\n([\s\S]*?)\n\3\n<\/review_comment>/gu;
const unescape = (value: string) =>
  value
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
const attribute = (attributes: string, name: string) =>
  unescape(new RegExp(`(?:^| )${name}="([^"]*)"`, "u").exec(attributes)?.[1] ?? "");

export const readComments = (draft: string): ReadonlyArray<Comment> =>
  draft.includes("<review_comment ")
    ? [...draft.matchAll(BLOCK)].map(([source, attributes = "", text = "", , quote = ""]) => ({
        source,
        path: attribute(attributes, "filePath"),
        start: Number(attribute(attributes, "startIndex")),
        end: Number(attribute(attributes, "endIndex")),
        range: attribute(attributes, "rangeLabel"),
        text,
        quote,
      }))
    : [];

/** The draft with the comment put at its end, or in the place of the one it changes. */
export function withComment(draft: string, source: string, instead: Comment | null): string {
  if (instead !== null && draft.includes(instead.source))
    return draft.replace(instead.source, () => source);
  return draft.trim() === "" ? `${source}\n` : `${draft.trimEnd()}\n\n${source}\n`;
}

export const withoutComment = (draft: string, { source }: Comment): string => {
  const at = draft.indexOf(source);
  if (at < 0) return draft;
  const before = draft.slice(0, at).trimEnd();
  const after = draft.slice(at + source.length).trimStart();
  return before !== "" && after !== "" ? `${before}\n\n${after}` : before + after;
};

const isLine = ({ kind }: DiffItem) => kind !== "hunk" && kind !== "note";
const SIGNS = { same: " ", added: "+", removed: "-", hunk: "", note: "" } as const;

/** The lines as a comment quotes them. */
export const quoteOf = (items: ReadonlyArray<DiffItem>): string =>
  items.map(({ kind, text }) => `${SIGNS[kind]}${text}`).join("\n");

/** The item each comment stands under. It follows its lines when the file changed; without them it has no place. */
export function placeComments(
  items: ReadonlyArray<DiffItem>,
  comments: ReadonlyArray<Comment>,
): ReadonlyMap<number, ReadonlyArray<Comment>> {
  const places = new Map<number, Array<Comment>>();
  if (comments.length === 0) return places;
  const lines = items.flatMap((item, index) => (isLine(item) ? [{ item, index }] : []));
  for (const comment of comments) {
    const quoted = comment.quote.split("\n").filter((line) => !line.startsWith("@@"));
    const matches = (at: number) =>
      quoted.every((text, offset) => {
        const item = lines[at + offset]?.item;
        return item !== undefined && `${SIGNS[item.kind]}${item.text}` === text;
      });
    const found = [comment.start, ...lines.map((_, at) => at)].find(matches);
    if (found === undefined) continue;
    const { index } = lines[found + quoted.length - 1]!;
    places.set(index, [...(places.get(index) ?? []), comment]);
  }
  return places;
}

/** What T3's formatter wants to know about the commented lines. */
export function commentTarget(input: {
  readonly items: ReadonlyArray<DiffItem>;
  readonly path: string;
  readonly from: number;
  readonly to: number;
  readonly section: { readonly id: string; readonly title: string };
}) {
  const { items, path, from, to, section } = input;
  const lines: Array<{
    readonly change: "context" | "add" | "delete";
    readonly oldLineNumber: number | null;
    readonly newLineNumber: number | null;
    readonly oldPosition: number;
    readonly newPosition: number;
    readonly content: string;
  }> = [];
  let start = 0;
  let end = 0;
  let oldPosition = 1;
  let newPosition = 1;
  items.forEach((item, index) => {
    if (!isLine(item)) return;
    if (index <= from) start = lines.length;
    if (index <= to) end = lines.length;
    oldPosition = item.before ?? oldPosition;
    newPosition = item.after ?? newPosition;
    lines.push({
      change: item.kind === "added" ? "add" : item.kind === "removed" ? "delete" : "context",
      oldLineNumber: item.before,
      newLineNumber: item.after,
      oldPosition,
      newPosition,
      content: item.text,
    });
    if (item.before !== null) oldPosition += 1;
    if (item.after !== null) newPosition += 1;
  });
  return {
    sectionId: section.id,
    sectionTitle: section.title,
    filePath: path,
    lines,
    startIndex: start,
    endIndex: Math.max(start, end),
  };
}
