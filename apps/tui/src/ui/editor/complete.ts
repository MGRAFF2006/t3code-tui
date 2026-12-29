/** Suggestions for `@`, `$`, `/` and `#`: what is being typed, and putting the chosen one in. */
import { type ComposerTriggerKind, detectComposerTrigger } from "@t3tools/shared/composerTrigger";
import { PIECE } from "./cells.ts";
import { fromText, join, ofPiece, type Piece } from "./document.ts";
import { edit, type EditorState, hasSelection, type Range } from "./state.ts";

/** Longer than any path; keeps a key press in a huge text cheap. */
const REACH = 4096;

export interface Token extends Range {
  readonly kind: ComposerTriggerKind;
  /** Without the sign in front. */
  readonly query: string;
  /** Nothing but space stands before it. Agents read their commands only there. */
  readonly atStart: boolean;
}

/** What the caret is typing, by T3's own rule, or null. Offsets are those of `state.document.text`. */
export function tokenAt(state: EditorState): Token | null {
  if (hasSelection(state) || state.landed) return null;
  const { text } = state.document;
  const { at } = state.caret;
  const from = Math.max(text.lastIndexOf(PIECE, at - 1) + 1, at - REACH, 0);
  const next = text.indexOf(PIECE, at);
  const near = text.slice(from, Math.min(next === -1 ? text.length : next, at + REACH));
  const trigger = detectComposerTrigger(near, at - from);
  if (trigger === null) return null;
  const start = from + trigger.rangeStart;
  if (trigger.rangeStart === 0 && from > 0 && text[from - 1] !== PIECE) return null;
  return {
    kind: trigger.kind,
    query: trigger.query,
    start,
    end: from + trigger.rangeEnd,
    atStart: text.slice(0, start).trim() === "",
  };
}

/** Puts a suggestion in place of the token. A piece gets a space after it, text goes in as it is. */
export function complete(
  state: EditorState,
  { start, end }: Range,
  chosen: Piece | string,
): EditorState {
  if (typeof chosen === "string") return edit(state, { start, end }, fromText(chosen));
  const next = state.document.text[end];
  const space = next === "\n" || next === "\t" ? "" : " ";
  // A space that is already there is used, so the caret stands after it.
  const range = { start, end: next === " " ? end + 1 : end };
  return edit(state, range, join(ofPiece(chosen), { text: space, pieces: [] }));
}
