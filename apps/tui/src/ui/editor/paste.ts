/** Paste, long pastes as one piece, and the way back to plain text. */
import { PIECE } from "./cells.ts";
import { cleanText, type Document, ofPiece, type Piece, piecesBefore } from "./document.ts";
import { edit, type EditorState, selection } from "./state.ts";

const TEXT = "text";

export const insert = (state: EditorState, document: Document) =>
  edit(state, selection(state), document);

function countLines(text: string): number {
  let lines = text.endsWith("\n") ? 0 : 1;
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) lines += 1;
  return lines;
}

const numberOf = ({ kind, data }: Piece): number =>
  kind === TEXT && typeof data === "object" && data !== null && "number" in data
    ? Number(data.number)
    : 0;

/** Undoing a folded paste first brings its plain text, then takes that away too. */
export function paste(state: EditorState, raw: string): EditorState {
  const { multiline, foldFrom, foldedLabel } = state.options;
  const text = cleanText(raw);
  if (!multiline) {
    const line = text.trim().replace(/\s*\n\s*/g, " ");
    return line === "" ? state : insert(state, { text: line, pieces: [] });
  }
  if (text === "") return state;
  if (text === state.copied?.text) return insert(state, state.copied.document);
  const plain = insert(state, { text, pieces: [] });
  const lines = countLines(text);
  if (lines <= foldFrom.lines && text.length <= foldFrom.characters) return plain;
  const start = selection(state).start;
  const folded = state.folded + 1;
  const number = 1 + Math.max(0, ...plain.document.pieces.map(numberOf));
  const piece: Piece = {
    id: `${TEXT}-${folded}`,
    kind: TEXT,
    label: foldedLabel(number, lines, text.length),
    text,
    data: { number },
  };
  return { ...edit(plain, { start, end: start + text.length }, ofPiece(piece)), folded };
}

/** The folded text that is selected, or stands right before or after the caret. */
function foldedAt(state: EditorState): { piece: Piece; at: number } | null {
  const { text, pieces } = state.document;
  const { start, end } = selection(state);
  for (const at of end > start + 1 ? [] : [start, start - 1]) {
    const piece = text[at] === PIECE ? pieces[piecesBefore(text, at)] : undefined;
    if (piece?.kind === TEXT) return { piece, at };
  }
  return null;
}

export const canUnfold = (state: EditorState) => foldedAt(state) !== null;

export function unfold(state: EditorState): EditorState {
  const found = foldedAt(state);
  if (found === null) return state;
  const { piece, at } = found;
  return edit(state, { start: at, end: at + 1 }, { text: piece.text, pieces: [] });
}
