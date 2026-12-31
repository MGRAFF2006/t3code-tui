/** What a person has already done with the requests of a thread, kept in one draft beside that of its box. Pure. */
import type { Answer } from "../../types.ts";

export interface HalfAnswered {
  /** The request, with when it was asked: some agents count their requests from one again. */
  readonly by: string;
  readonly step: number;
  /** By question id. Never what was typed for a secret. */
  readonly answers: Readonly<Record<string, Answer>>;
  /** The text in the box was begun at this request, so Enter gives it as the answer. */
  readonly words: boolean;
}

/** An answered one is dropped. Those that were answered elsewhere go when newer ones come. */
const KEPT = 5;

export function readHalf(text: string): ReadonlyArray<HalfAnswered> {
  if (text === "") return [];
  try {
    const kept: unknown = JSON.parse(text);
    return Array.isArray(kept) ? (kept as ReadonlyArray<HalfAnswered>) : [];
  } catch {
    return [];
  }
}

const isNothing = ({ step, answers, words }: HalfAnswered) =>
  step === 0 && !words && Object.keys(answers).length === 0;

/** The text with this one changed. "" when nothing is left. */
export function withHalf(text: string, half: HalfAnswered): string {
  const others = readHalf(text).filter(({ by }) => by !== half.by);
  const all = (isNothing(half) ? others : [half, ...others]).slice(0, KEPT);
  return all.length === 0 ? "" : JSON.stringify(all);
}

/** What the person would lose with it, in their own words. */
export const wordsOfHalf = (text: string): string =>
  readHalf(text)
    .flatMap(({ answers }) => Object.values(answers))
    .flatMap((answer) => [answer.text, ...answer.selected])
    .filter(Boolean)
    .join(", ");
