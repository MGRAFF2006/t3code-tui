/**
 * Keeps Enter and the letters that act on a row from meeting one that came under the bar by itself. A machine can take rows away while
 * somebody is about to press a key, and that key was meant for what stood there before.
 */
import type { TerminalEvent } from "../../term/types.ts";
import type { Marked } from "../../ui/blocks/marks.ts";

/** Long enough to see that the bar is on something else. */
const REST_MS = 500;
/** What a letter did to its row can take this long to come back from the machine. */
const OWN_MS = 2_000;

export interface SteadyMark {
  /** After each frame: the page or sheet with the keys, and the row its bar is on. */
  readonly drawn: (place: object, marked: Marked | null) => void;
  /** Before a key is used. False: it does nothing. */
  readonly takes: (
    place: object,
    event: TerminalEvent,
    how: {
      /** Letters are text. */
      readonly typing: boolean;
      /** This key does something to the marked row. Others, such as `f` for the filter, always work. */
      readonly acts: () => boolean;
      /** This key does nothing here. */
      readonly idle: () => boolean;
    },
  ) => boolean;
}

export function createSteadyMark(now: () => number): SteadyMark {
  const last = new WeakMap<object, string | null>();
  let resting: { readonly place: object; readonly until: number; readonly word: boolean } | null =
    null;
  /** What came in since the last frame. Enter and the mouse act on a row, but do not choose another one by it. */
  let touched: "none" | "acted" | "moved" = "none";
  /** The row a letter was pressed on, or any row while somebody types what they look for. */
  let own: { readonly place: object; readonly key: string | null; readonly at: number } | null =
    null;

  /** The last letter that did nothing, such as one of a word that somebody types too soon. */
  let early: { readonly place: object; readonly at: number } | null = null;

  const isOwn = (place: object, before: string) =>
    own !== null &&
    own.place === place &&
    now() - own.at < OWN_MS &&
    (own.key === null || own.key === before);

  return {
    drawn: (place, marked) => {
      const before = last.get(place) ?? null;
      const how = touched;
      touched = "none";
      last.set(place, marked?.key ?? null);
      const isEarly = early?.place === place && now() - early.at < REST_MS;
      if (marked === null || marked.key === before || (before === null && !isEarly)) return;
      if (how === "moved") {
        // Moving or typing is a choice of its own, made after the change.
        resting = null;
        return;
      }
      if (before !== null && isOwn(place, before)) return;
      if (before !== null && how === "acted" && marked.has(before)) return;
      resting = { place, until: now() + REST_MS, word: isEarly };
    },
    takes: (place, event, { typing, acts, idle }) => {
      if (event.type === "mouse") {
        if (event.action !== "move") touched = touched === "moved" ? "moved" : "acted";
        return true;
      }
      if (event.type !== "key" && event.type !== "paste") return true;
      const isEnter = event.type === "key" && event.key === "enter";
      const isLetter =
        event.type === "key" && !event.ctrl && !event.alt && [...event.key].length === 1;
      if (resting?.place === place && now() < resting.until) {
        if (isEnter) return false;
        // Once a letter is left out, those that follow may be the rest of a word and must not act either.
        if (isLetter && !typing && (resting.word || acts())) {
          resting = { place, until: now() + REST_MS, word: true };
          return false;
        }
      }
      if (isLetter && !typing && idle()) {
        early = { place, at: now() };
        return true;
      }
      if (isEnter) touched = touched === "moved" ? "moved" : "acted";
      else {
        touched = "moved";
        own = { place, key: typing ? null : (last.get(place) ?? null), at: now() };
      }
      return true;
    },
  };
}
