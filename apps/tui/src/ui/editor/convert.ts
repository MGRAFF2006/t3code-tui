/** The way to $EDITOR and back, and from stored or sent text back to pieces. Running the editor is the owner's job. */
import { collectComposerInlineTokens } from "@t3tools/shared/composerInlineTokens";
import { PIECE, snap } from "./cells.ts";
import { cleanText, type Document, type Piece, piecesBefore, slice } from "./document.ts";
import { edit, type EditorState } from "./state.ts";

/** Pieces stand in the file as their label. */
export const toFile = ({ text, pieces }: Document): string =>
  text.split(PIECE).reduce((file, part, index) => file + (pieces[index - 1]?.label ?? "") + part);

function commonEnds(before: string, after: string): { start: number; end: number } {
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < most - start && before.at(-1 - end) === after.at(-1 - end)) end += 1;
  return { start, end };
}

/** Where a piece's label stood in the file, and its place in the text. */
function outline({ text, pieces }: Document) {
  let shift = 0;
  let at = -1;
  return pieces.map((piece) => {
    at = text.indexOf(PIECE, at + 1);
    const start = at + shift;
    shift += piece.label.length - 1;
    return { piece, at, start, end: start + piece.label.length };
  });
}

/** Finds the labels of `pieces` again, each at most as often as it was there. */
function findPieces(text: string, pieces: ReadonlyArray<Piece>): Document {
  const left = [...pieces];
  const found: Array<Piece> = [];
  let result = "";
  for (let at = 0; ;) {
    let first = -1;
    let which = -1;
    left.forEach(({ label }, index) => {
      const position = label === "" ? -1 : text.indexOf(label, at);
      if (position === -1 || (first !== -1 && position >= first)) return;
      first = position;
      which = index;
    });
    const piece = left[which];
    if (piece === undefined) return { text: result + text.slice(at), pieces: found };
    left.splice(which, 1);
    found.push(piece);
    result += text.slice(at, first) + PIECE;
    at = first + piece.label.length;
  }
}

/** What the file became, as one undo step. A piece whose label was deleted is gone, a moved one moves. */
export function fromFile(state: EditorState, file: string): EditorState {
  const { document } = state;
  const before = toFile(document);
  const cleaned = cleanText(file);
  // Editors end a file with a line break nobody typed.
  const after = cleaned.endsWith("\n") && !before.endsWith("\n") ? cleaned.slice(0, -1) : cleaned;
  if (after === before) return state;
  const same = commonEnds(before, after);
  // Everything outside the changed part keeps its pieces for certain; only inside it labels are looked up.
  const placed = outline(document);
  let from = same.start;
  let to = before.length - same.end;
  for (const { start, end } of placed) if (start < from && end > from) from = start;
  for (const { start, end } of placed.toReversed()) if (start < to && end > to) to = end;
  const inText = (offset: number) =>
    placed.reduce(
      (at, { piece, end }) => (end <= offset ? at - piece.label.length + 1 : at),
      offset,
    );
  const range = { start: inText(from), end: inText(to) };
  const inside = slice(document, range.start, range.end).pieces;
  const changed = after.slice(from, after.length - (before.length - to));
  return edit(state, range, findPieces(changed, inside));
}

export const filePiece = (path: string, source: string): Piece => ({
  id: `file:${path}`,
  kind: "file",
  label: `@${path}`,
  text: source,
  data: { path },
});
export const skillPiece = (name: string, source = `$${name}`): Piece => ({
  id: `skill:${name}`,
  kind: "skill",
  label: `$${name}`,
  text: source,
  data: { name },
});

/** File links and skills in a stored draft or a sent message become pieces, by the rule of T3's other composers. */
export function fromMessage(raw: string): Document {
  const text = cleanText(raw);
  let at = 0;
  let result = "";
  const pieces: Array<Piece> = [];
  // The rule wants something after a name to be sure that it ended.
  for (const { type, value, source, start, end } of collectComposerInlineTokens(`${text}\n`)) {
    if (start < at || end > text.length || snap(text, start) !== start) continue;
    result += text.slice(at, start) + PIECE;
    pieces.push(type === "skill" ? skillPiece(value, source) : filePiece(value, source));
    at = end;
  }
  return pieces.length === 0 ? { text, pieces } : { text: result + text.slice(at), pieces };
}

export const pieceCount = (document: Document) => piecesBefore(document.text, document.text.length);
