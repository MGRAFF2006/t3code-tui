/**
 * Colours for the code in a patch. A row is read when it is drawn first, never for one that nobody sees, and the old and
 * the new side each for itself: a comment that only one of them has must not colour the other.
 */
import type { Span } from "../types.ts";
import { expandTabs } from "./code-rows.ts";
import { openAbove, stateAfter } from "./code-above.ts";
import { clean } from "./clean.ts";
import { type CodeState, highlight } from "./code.ts";
import type { DiffItem } from "./diff.ts";

/** A run of lines that follow each other in the file. */
export interface Hunk {
  /** Its first item. */
  readonly from: number;
  /** The file begins here, so nothing can be open above. */
  readonly isStart: boolean;
  readonly language: string;
}
export type Side = "before" | "after";

const isOn = (item: DiffItem, side: Side) =>
  item.kind === "same" || item.kind === (side === "before" ? "removed" : "added");

interface Read {
  /** What is open before each item that was read, from the first of the hunk on. undefined: colours could be wrong. */
  readonly states: Array<CodeState | null | undefined>;
}

export function createDiffCode(items: ReadonlyArray<DiffItem>, hunks: ReadonlyArray<Hunk>) {
  const read = { before: new Map<number, Read>(), after: new Map<number, Read>() };
  const hunkOf = (index: number): number => {
    let low = 0;
    let high = hunks.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (hunks[middle]!.from <= index) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  function* linesOf(from: number, to: number, side: Side) {
    for (let index = from; index < to; index += 1)
      if (isOn(items[index]!, side)) yield items[index]!.text;
  }
  const stateBefore = (index: number, at: number, side: Side) => {
    const { from, isStart, language } = hunks[at]!;
    let known = read[side].get(at);
    if (known === undefined) {
      const to = hunks[at + 1]?.from ?? items.length;
      known = { states: [isStart ? null : openAbove(linesOf(from, to, side), language)] };
      read[side].set(at, known);
    }
    const { states } = known;
    for (let next = states.length; next <= index - from; next += 1) {
      const state = states[next - 1];
      const item = items[from + next - 1]!;
      states.push(
        state === undefined || !isOn(item, side) ? state : stateAfter(item.text, language, state),
      );
    }
    return states[index - from];
  };
  /** The text of an item as `cut` gives it, in parts of one colour each. */
  return (index: number, side: Side): ReadonlyArray<Span> => {
    const text = clean(expandTabs(items[index]!.text));
    const at = hunkOf(index);
    const language = hunks[at]?.language ?? "";
    if (language === "") return [{ text }];
    const state = stateBefore(index, at, side);
    return state === undefined ? [{ text }] : highlight(text, language, state).spans;
  };
}
