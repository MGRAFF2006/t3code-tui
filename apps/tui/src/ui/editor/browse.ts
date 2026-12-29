/** Sent messages on Up at the very start. Every page keeps its text, caret and undo, so nothing typed is lost. */
import { type Document, EMPTY } from "./document.ts";
import { type EditorState, type Page, pageOf, reveal } from "./state.ts";

const pageIn = ({ document, caret, undo, redo }: EditorState): Page => ({
  document,
  caret,
  undo,
  redo,
});

/** The messages Up brings back, oldest first. Takes effect the next time browsing begins. */
export const withSent = (state: EditorState, sent: ReadonlyArray<Document>): EditorState => ({
  ...state,
  sent: sent.toReversed(),
});

function turnTo(state: EditorState, index: number): EditorState {
  const { sent, pages, index: from } = state.browsing ?? { sent: state.sent, pages: {}, index: 0 };
  const target = pages[index] ?? (sent[index - 1] && pageOf(sent[index - 1] as Document, 0));
  if (target === undefined) return state;
  const left = { ...pages, [from]: pageIn(state) };
  const changed = Object.entries(left).some(([key, page]) => key !== "0" && page.undo !== null);
  return reveal({
    ...state,
    ...target,
    goal: null,
    group: null,
    drag: null,
    landed: index > 0,
    top: 0,
    browsing: index === 0 && !changed ? null : { sent, index, pages: left },
  });
}

export const older = (state: EditorState) => turnTo(state, (state.browsing?.index ?? 0) + 1);
export const newer = (state: EditorState) =>
  state.browsing === null || state.browsing.index === 0
    ? state
    : turnTo(state, state.browsing.index - 1);

/** After sending: an empty box, or the draft that waited while an older message was brought back. */
export function cleared(state: EditorState): EditorState {
  const waiting = state.browsing?.index ? state.browsing.pages[0] : undefined;
  const draft = waiting ?? pageOf(EMPTY);
  return reveal({
    ...state,
    ...draft,
    goal: null,
    group: null,
    drag: null,
    landed: false,
    top: 0,
    browsing: null,
  });
}
