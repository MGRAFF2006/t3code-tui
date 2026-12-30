/**
 * Words typed where letters are commands (docs/design.md, "A word does nothing"). A letter that changes something waits
 * a moment. When another one follows, a word has begun: nothing is done, and the words are kept for the box.
 */
import type { KeyEvent } from "../../term/types.ts";
import { measure, shorten } from "../../ui/text/cells.ts";
import { nameOf, types } from "../keys.ts";
import type { Action, App, Clock, Page } from "../types.ts";
import type { Feedback } from "./feedback.ts";

/** So long a letter that changes something waits. Half of all people need more than 0.24 s from one letter to the next. */
export const WAIT_MS = 400;
/** After a word nothing is done until no key came for so long. */
const REST_MS = 1_000;
/** So much of the words stands in the last row even when it does not fit into one then. */
const LEAST = 6;

const LETTER = /^\p{L}$/u;
/** Behind a letter that waits these mean it: the next row, or the same once more. */
const MOVES: ReadonlySet<string> = new Set(["j"]);

const textOf = ({ key, text }: KeyEvent) => (key === "space" ? " " : (text ?? ""));
export const isLetter = (event: KeyEvent) => types(event) && LETTER.test(textOf(event));
export const waits = (event: KeyEvent, { atOnce }: Action) =>
  atOnce !== true && (isLetter(event) || /^[+-]$/u.test(event.key));

export interface Words {
  /** Before anything else sees a key without a cursor. True: it belongs to a word. */
  readonly take: (event: KeyEvent) => boolean;
  /** The key of an action that changes something. It runs in a moment, or never. `asks`: Enter would answer what it opens. */
  readonly hold: (event: KeyEvent, run: () => void, asks?: boolean) => void;
  /** A key that did something at once. If a word follows, it was its beginning. */
  readonly acted: (event: KeyEvent) => void;
  /** A letter that means nothing here begins a word, however slowly it is typed. */
  readonly begin: (event: KeyEvent) => void;
  /** What waits is meant, because something else is done now. */
  readonly settle: () => void;
  /** After every key, with whatever it did. `isCommand`: there was no cursor and nothing was asked. */
  readonly passed: (event: KeyEvent, isCommand: boolean) => void;
  /** The key that waits, for its hint. */
  readonly waiting: () => string | null;
}

export function createWords(host: {
  readonly app: App;
  readonly clock: Clock;
  readonly feedback: Feedback;
  readonly redraw: () => void;
}): Words {
  const { app, clock, feedback, redraw } = host;
  let held: {
    readonly name: string;
    readonly text: string;
    readonly page: Page;
    readonly run: () => void;
    readonly asks: boolean;
    readonly stop: () => void;
  } | null = null;
  /** Letters that came quickly after each other and did something at once. */
  let before = { text: "", at: -Infinity };
  let words: {
    readonly text: string;
    readonly at: number;
    readonly page: Page;
    /** The page they were meant for has gone, so they fit nowhere. */
    readonly isLate: boolean;
  } | null = null;
  /** Where the last key left somebody. A letter can lead to another thread a moment later. */
  let last: { readonly at: number; readonly page: Page; readonly isCommand: boolean } | null = null;

  const target = ({ page, isLate }: NonNullable<typeof words>) =>
    isLate ? null : (page.words?.() ?? null);
  const show = () => {
    const mine = words;
    if (mine === null) return;
    const to = target(mine);
    const start = mine.isLate
      ? "This is another page now, so what was typed on did nothing."
      : "Nothing done: letters are commands.";
    const typed = mine.text.trim();
    const line = (quoted: string) => (to === null ? start : `${start} ${to.says(quoted)}`);
    const fits = (room: number) =>
      line(`“${shorten(typed, Math.max(LEAST, room - measure(line("“”"))))}”`);
    feedback.show({
      kind: "armed",
      text: fits(0),
      fits,
      key: to?.key ?? "",
      stays: true,
      // The line for the next letter takes the place of this one.
      dropped: () => {
        if (words === mine) words = null;
      },
    });
  };
  /** With the letters that came quickly before it and only moved: "k" of "kannst du". */
  const withBefore = (event: KeyEvent): string => {
    const isOne = clock.now() - before.at < WAIT_MS;
    const text = `${isOne ? before.text : ""}${textOf(event)}`;
    before = { text: "", at: -Infinity };
    return text;
  };
  const start = (text: string) => {
    words = { text, at: clock.now(), page: app.page(), isLate: false };
    show();
  };
  const drop = () => {
    words = null;
    feedback.clear();
    redraw();
  };
  const settle = () => {
    const now = held;
    if (now === null) return;
    held = null;
    now.stop();
    if (app.page() === now.page && app.isFree()) now.run();
    redraw();
  };

  /** True as long as the key belongs to the words that were begun. */
  const goesOn = (event: KeyEvent, name: string): boolean => {
    if (words === null) return false;
    const { text, at } = words;
    // What was under way when they began has led away since. They were not meant for what stands here now.
    const page = app.page();
    const isLate = words.isLate || page !== words.page;
    if (name === "ctrl+c") {
      drop();
      return true;
    }
    const to = target({ ...words, isLate });
    const taker = [to, to?.also].find((each) => each?.key === name);
    if (taker) {
      drop();
      taker.take(text.trimEnd());
      return true;
    }
    const isWord = types(event) || name === "enter" || name === "backspace";
    if (!isWord || clock.now() - at >= REST_MS) {
      drop();
      return false;
    }
    const next = name === "backspace" ? text.slice(0, -1) : `${text}${textOf(event)}`;
    words = { text: next, at: clock.now(), page, isLate };
    show();
    return true;
  };

  /**
   * Somebody types slowly, and the first letter was taken for a command that led to another thread. The next ones would
   * answer or write there, and Enter would send it.
   */
  const isLed = (event: KeyEvent, name: string): boolean =>
    last !== null &&
    last.isCommand &&
    last.page !== app.page() &&
    clock.now() - last.at < REST_MS &&
    (types(event) || name === "enter");

  return {
    waiting: () => held?.name ?? null,
    settle,
    take: (event) => {
      const name = nameOf(event);
      if (goesOn(event, name)) return true;
      if (isLed(event, name)) {
        words = { text: textOf(event), at: clock.now(), page: app.page(), isLate: true };
        show();
        return true;
      }
      if (held === null) return false;
      const isMeant = types(event)
        ? !held.asks &&
          (name === held.name ||
            MOVES.has(name) ||
            (held.name === "v" && (name === "k" || name === "space")))
        : !(held.asks && name === "enter");
      if (isMeant) {
        settle();
        return false;
      }
      const { text, stop } = held;
      held = null;
      stop();
      start(`${text}${textOf(event)}`);
      return true;
    },
    hold: (event, run, asks = false) => {
      const isHere = app.here();
      const stop = clock.later(WAIT_MS, () => {
        if (held?.stop !== stop) return;
        // The row under the bar can have gone by itself, or something opened.
        if (isHere()) settle();
        else held = null;
        redraw();
      });
      held = { name: nameOf(event), text: withBefore(event), page: app.page(), run, asks, stop };
      redraw();
    },
    acted: (event) => {
      const now = clock.now();
      const isOne = types(event) && now - before.at < WAIT_MS;
      before = { text: `${isOne ? before.text : ""}${types(event) ? textOf(event) : ""}`, at: now };
    },
    begin: (event) => start(withBefore(event)),
    passed: (event, isCommand) => {
      last = { at: clock.now(), page: app.page(), isCommand: isCommand && types(event) };
    },
  };
}
