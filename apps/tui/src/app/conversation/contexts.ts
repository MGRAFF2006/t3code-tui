/**
 * Terminal output and references inside a message. In the box each is one piece, in the conversation a few words. The
 * output goes along in T3's older form, a block at the end of the text, which every client and every agent can read.
 */
import {
  cleanText,
  type Document,
  fromText,
  join,
  ofPiece,
  type Piece,
  plainText,
} from "../../ui/editor/document.ts";
import { readComments } from "../diff/comments.ts";
import { readableComments } from "./comments.ts";
import { readableReferences, readableSecrets, withCuts } from "./references.ts";

/** Lines of a terminal, counted from the start of what it still has. */
export interface TerminalPart {
  readonly terminal: string;
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

const BLOCK = /\n*<terminal_context>\n([\s\S]*?)\n<\/terminal_context>\s*$/u;
const HEADING = /^- (.+?) lines? (\d+)(?:-(\d+))?:$/u;
/** T3 takes no more of one piece. */
const MOST = 64_000;

const lines = ({ from, to }: TerminalPart) => (from === to ? `${from}` : `${from}-${to}`);
/** Stands where the piece was. The other clients look for exactly this. */
const mark = (part: TerminalPart) =>
  `@${part.terminal.trim().toLowerCase().replace(/\s+/gu, "-")}:${lines(part)}`;
/** "3-5" is not the beginning of "3-50". */
const placeOf = (text: string, part: TerminalPart, from = 0): number => {
  for (let at = text.indexOf(mark(part), from); at >= 0; at = text.indexOf(mark(part), at + 1))
    if (!/^[\d-]/u.test(text.slice(at + mark(part).length))) return at;
  return -1;
};
const words = (part: TerminalPart) =>
  `[${part.terminal}, ${part.from === part.to ? "line" : "lines"} ${lines(part)}]`;

const isPart = (data: unknown): data is TerminalPart =>
  typeof data === "object" && data !== null && "terminal" in data;

export const terminalPiece = (part: TerminalPart): Piece => ({
  id: `terminal:${mark(part)}`,
  kind: "terminal",
  label: words(part),
  text: mark(part),
  data: part,
});

/** What a program printed, ready to be a part: without control characters and not longer than T3 takes. */
export function partOf(terminal: string, rows: ReadonlyArray<string>, from: number): TerminalPart {
  let kept = rows.map((row) => cleanText(row).trimEnd());
  let start = from;
  while (kept.length > 1 && kept.join("\n").length > MOST) {
    kept = kept.slice(1);
    start += 1;
  }
  const text = kept
    .join("\n")
    .slice(-MOST)
    .replaceAll("</terminal_context>", "</terminal-context>");
  return { terminal, from: start, to: start + kept.length - 1, text };
}

/** The text of a box as it is kept and sent. */
export function textOf(document: Document): string {
  const text = plainText(document);
  const parts = document.pieces.map(({ data }) => data).filter(isPart);
  if (parts.length === 0) return text;
  const entries = parts.map((part) => {
    const numbered = part.text.split("\n").map((line, at) => `  ${part.from + at} | ${line}`);
    return [
      `- ${part.terminal} line${part.from === part.to ? "" : "s"} ${lines(part)}:`,
      ...numbered,
    ];
  });
  return `${text}\n\n<terminal_context>\n${entries.flat().join("\n")}\n</terminal_context>`;
}

function readParts(text: string): { readonly body: string; readonly parts: Array<TerminalPart> } {
  const found = text.includes("<terminal_context>") ? BLOCK.exec(text) : null;
  if (!found) return { body: text, parts: [] };
  const parts: Array<TerminalPart> = [];
  for (const line of found[1]!.split("\n")) {
    const heading = HEADING.exec(line);
    const last = parts.at(-1);
    if (heading) {
      const from = Number(heading[2]);
      parts.push({ terminal: heading[1]!, from, to: Number(heading[3] ?? from), text: "" });
    } else if (last) {
      const own = line.replace(/^ {2}(?:\d+ \| ?)?/u, "");
      parts[parts.length - 1] = { ...last, text: last.text === "" ? own : `${last.text}\n${own}` };
    }
  }
  return parts.length === 0 ? { body: text, parts } : { body: text.slice(0, found.index), parts };
}

const LINK = /!?\[([^[\]\n]{0,512})\]\(t3-context:\/\/v1\/([a-z][a-z0-9-]*)\/[\w-]+\)/gu;
const KINDS: Readonly<Record<string, string>> = {
  thread: "Thread: ",
  environment: "Machine: ",
  terminal: "Output: ",
  response: "Quote: ",
  element: "Element: ",
  "preview-annotation": "Page: ",
  "review-comment": "Comment: ",
};
const named = (kind: string, label: string) => `[${KINDS[kind] ?? ""}${label || kind}]`;

const withLinks = (text: string, rest: (text: string) => Document): Document =>
  text.includes("](t3-context:")
    ? withCuts(
        text,
        rest,
        text.matchAll(LINK),
        ({ 0: source, 1: label = "", 2: kind = "", index }) => ({
          start: index,
          piece: {
            id: `context:${index}`,
            kind: "context",
            label: named(kind, label),
            text: source,
          },
        }),
      )
    : rest(text);

/** Splits a stored or sent text at its output and references, and makes the rest with `rest`. */
export function withContexts(text: string, rest: (text: string) => Document): Document {
  const { body, parts } = readParts(text);
  let at = 0;
  const made: Array<Document> = [];
  for (const part of parts) {
    const place = placeOf(body, part, at);
    // Somebody took the mark out of the text. The output still belongs to the message.
    const until = place < 0 ? body.length : place;
    made.push(withLinks(body.slice(at, until), rest), ofPiece(terminalPiece(part)));
    at = place < 0 ? until : place + mark(part).length;
  }
  return join(...made, at < body.length ? withLinks(body.slice(at), rest) : fromText(""));
}

/**
 * One line that names a message where only one fits. A comment begins with a tag, so its own words stand there, and of
 * several how many there are.
 */
export function nameOfMessage(text: string): string {
  const comments = readComments(text);
  const rest = comments.reduce((whole, { source }) => whole.replace(source, ""), text);
  const first = readable(rest).trim().split("\n", 1)[0]!;
  if (first !== "" || comments.length === 0) return first;
  if (comments.length === 1) return comments[0]!.text.trim().split("\n", 1)[0]!;
  const paths = new Set(comments.map(({ path }) => path));
  const [path = ""] = paths;
  const where = paths.size === 1 ? path.slice(path.lastIndexOf("/") + 1) : `${paths.size} files`;
  return `${comments.length} comments on ${where}`;
}

/** A message as Markdown somebody can read. */
export function readable(text: string): string {
  const { body, parts } = readParts(readableReferences(readableSecrets(readableComments(text))));
  return parts
    .reduce((whole, part) => {
      const at = placeOf(whole, part);
      return at < 0
        ? `${whole}\n\n${words(part)}`
        : whole.slice(0, at) + words(part) + whole.slice(at + mark(part).length);
    }, body)
    .replace(LINK, (_, label: string, kind: string) => named(kind, label));
}
