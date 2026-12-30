/** Where the keys are in an open thread, and what the page remembers about how they got there. */
import type { Where } from "./types.ts";

export interface Place {
  where: Where;
  /** The text in the box was there before the request, so Enter keeps what it meant. */
  begunBefore: boolean;
  /** When words typed at a request came into the box by themselves. */
  movedAt: number;
  /** The thread has been seen with its entries. */
  hasEntries: boolean;
  wentAway: boolean;
  /** A key was pressed since the thread was opened. */
  touched: boolean;
  /** A request came or went since the last key, so the hint that somebody read may name another way for Tab. */
  requestTurned: { readonly to: "asked" | "free"; readonly at: number } | null;
  /** Tab left the field of a secret for the box, so an empty box is meant. */
  leftSecret: boolean;
  /** There is no room for a rule under the title. */
  isSmall: boolean;
}

export const createPlace = (): Place => ({
  where: "write",
  begunBefore: false,
  movedAt: -Infinity,
  hasEntries: false,
  wentAway: false,
  touched: false,
  requestTurned: null,
  leftSecret: false,
  isSmall: false,
});
