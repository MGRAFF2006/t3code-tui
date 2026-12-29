/** The one text box: messages, filters, comments, names. Pure: `update` for events, `draw` for the screen. */
import type { TerminalEvent } from "../../term/types.ts";
import { ignored, press, type Step } from "./keys.ts";
import { point } from "./mouse.ts";
import { paste } from "./paste.ts";
import type { EditorState } from "./state.ts";

export function update(state: EditorState, event: TerminalEvent): Step {
  switch (event.type) {
    case "key":
      return press(state, event);
    case "mouse":
      return point(state, event);
    case "paste":
      return { state: paste(state, event.text), handled: true, copy: null };
    default:
      return ignored(state);
  }
}

export { cleared, withSent } from "./browse.ts";
export { complete, type Token, tokenAt } from "./complete.ts";
export { filePiece, fromFile, fromMessage, skillPiece, toFile } from "./convert.ts";
export {
  type Document,
  EMPTY,
  fromText,
  isEmpty,
  ofPiece,
  type Piece,
  type PlacedPiece,
  plainText,
  toMessage,
} from "./document.ts";
export { draw } from "./draw.ts";
export { letters, markedSpans, type Match, pick, pickModel } from "./match.ts";
export { copySelection, type Step } from "./keys.ts";
export { canUnfold, insert, unfold } from "./paste.ts";
export {
  changePiece,
  createEditor,
  type EditorState,
  hasSelection,
  height,
  hidden,
  type Options,
  redo,
  selection,
  sized,
  undo,
} from "./state.ts";
