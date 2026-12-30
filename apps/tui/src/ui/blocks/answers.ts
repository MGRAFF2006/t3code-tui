/**
 * Answers with a letter or a number in front, for choose sheets and requests. Some act at once, some only mark their row
 * and Enter confirms. Somebody who types a sentence by mistake locks them, so none of its letters answers. Pure.
 */

export interface AnswerKey {
  /** Empty: it has none and is reached with the arrows. */
  readonly key: string;
  /** The key only marks it. For what lasts longer than this one time. */
  readonly confirm?: boolean;
}

export interface AnswerState {
  readonly mark: number | null;
  /** Until then no key answers. */
  readonly lockedUntil: number;
}

const LOCK_MS = 1_000;

export interface Pressed {
  readonly state: AnswerState;
  /** The answer that was given. */
  readonly chosen: number | null;
  /** The key was no answer, or came while they were locked. Say where the words belong. */
  readonly locked: boolean;
}

/** `key` is what was typed. Enter and the arrows are not for this function. */
export function pressAnswer(
  state: AnswerState,
  answers: ReadonlyArray<AnswerKey>,
  key: string,
  now: number,
): Pressed {
  const locked = { ...state, lockedUntil: now + LOCK_MS };
  // Each further key begins the second again.
  if (now < state.lockedUntil) return { state: locked, chosen: null, locked: true };
  const index = answers.findIndex((answer) => answer.key !== "" && answer.key === key);
  if (index < 0) return { state: locked, chosen: null, locked: true };
  const marked = { ...state, mark: index };
  return answers[index]!.confirm
    ? { state: marked, chosen: null, locked: false }
    : { state: marked, chosen: index, locked: false };
}
