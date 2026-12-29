/** Text with pieces: parts that behave as one character and carry data. */
import * as NodeUtil from "node:util";
import { PIECE } from "./cells.ts";

export interface Piece {
  readonly id: string;
  /** `image`, `text`, `file`, `skill`, `thread` or whatever the owner needs. */
  readonly kind: string;
  /** What is seen, such as `[Image 1: foto.png]`. */
  readonly label: string;
  /** What is copied and sent in its place. */
  readonly text: string;
  readonly data?: unknown;
}

/** The nth `PIECE` character in `text` is the nth of `pieces`. Plain data, so a draft can be stored as JSON. */
export interface Document {
  readonly text: string;
  readonly pieces: ReadonlyArray<Piece>;
}

export interface PlacedPiece {
  readonly piece: Piece;
  readonly start: number;
  readonly end: number;
}

const NONE: ReadonlyArray<Piece> = [];
export const EMPTY: Document = { text: "", pieces: NONE };

export function piecesBefore(text: string, end: number): number {
  let count = 0;
  for (let at = text.indexOf(PIECE); at !== -1 && at < end; at = text.indexOf(PIECE, at + 1))
    count += 1;
  return count;
}

export const pieceAt = (document: Document, at: number): Piece | null =>
  document.text[at] === PIECE ? (document.pieces[piecesBefore(document.text, at)] ?? null) : null;

export function slice({ text, pieces }: Document, start: number, end: number): Document {
  return {
    text: text.slice(start, end),
    pieces:
      pieces.length === 0 ? NONE : pieces.slice(piecesBefore(text, start), piecesBefore(text, end)),
  };
}

export const join = (...parts: ReadonlyArray<Document>): Document => ({
  text: parts.map(({ text }) => text).join(""),
  pieces: parts.flatMap(({ pieces }) => pieces),
});

export const splice = (
  document: Document,
  start: number,
  end: number,
  insert: Document,
): Document => join(slice(document, 0, start), insert, slice(document, end, document.text.length));

export const ofPiece = (piece: Piece): Document => ({ text: PIECE, pieces: [piece] });
export const isEmpty = (document: Document) => document.text === "";

const LINE_ENDS = /\r\n?|[\u0085\u2028\u2029]/g;
// Kept: tab, line feed and joiners. Direction overrides go, because they make text look like something it is not.
const UNWANTED =
  /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ufeff\ufff9-\ufffc]/g;
const ESCAPES = /[\u001b\u009b]/;

/** What may come in from the keyboard, the clipboard or a file. */
export function cleanText(raw: string): string {
  const visible = ESCAPES.test(raw) ? NodeUtil.stripVTControlCharacters(raw) : raw;
  return visible.replace(LINE_ENDS, "\n").replace(UNWANTED, "").toWellFormed();
}

export const fromText = (raw: string): Document => ({ text: cleanText(raw), pieces: NONE });

/** The text to send, with every piece in full, and where each one stands in it. */
export function toMessage(document: Document): {
  readonly text: string;
  readonly pieces: ReadonlyArray<PlacedPiece>;
} {
  let text = "";
  const pieces: Array<PlacedPiece> = [];
  document.text.split(PIECE).forEach((part, index) => {
    text += part;
    const piece = document.pieces[index];
    if (piece === undefined) return;
    pieces.push({ piece, start: text.length, end: text.length + piece.text.length });
    text += piece.text;
  });
  return { text, pieces };
}

export const plainText = (document: Document) => toMessage(document).text;
