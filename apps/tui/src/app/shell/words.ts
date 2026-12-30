/**
 * Words typed where letters are commands (docs/design.md, "A word does nothing"). A letter that changes something waits
 * a moment. When another one follows, a word has begun: nothing is done, and the words are kept for the box.
 */
import type { KeyEvent } from "../../term/types.ts";
import { shorten } from "../../ui/text/cells.ts";
import { nameOf, types } from "../keys.ts";
import type { Action, App, Clock, Page } from "../types.ts";
import type { Feedback } from "./feedback.ts";

/** So long a letter that changes something waits. Nobody knows yet how fast people type, so this is to be tried. */
export const WAIT_MS = 250;
/** After a word nothing is done until no key came for so long. */
const REST_MS = 1_000;
/** So much of the words stands in the last row. */
const SHOWN = 24;

/** Actions with one of these as their usual key only move or show something, or open a line where what follows is text. */
const AT_ONCE: ReadonlySet<string> = new Set([
  ..."jknpga?f/imo",
  "shift+g",
  "shift+n",
  "shift+p",
  "space",
]);
const LETTER = /^\p{L}$/u;
/** Behind a letter that waits these mean it: the next row, or the same once more. */
const MOVES: ReadonlySet<string> = new Set(["j"]);

const textOf = ({ key, text }: KeyEvent) => (key === "space" ? " " : (text ?? ""));
export const isLetter = (event: KeyEvent) => types(event) && LETTER.test(textOf(event));
/** Keys of one's own are as quick as the usual ones of their action. */
export const waits = (event: KeyEvent, { keys = [], asksAtOnce = false }: Action) =>
  (isLetter(event) || /^[+-]$/u.test(event.key)) &&
  (asksAtOnce || !keys.some((key) => AT_ONCE.has(key)));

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
  let words: { readonly text: string; readonly at: number; readonly page: Page } | null = null;

  const target = (page: Page) => page.words?.() ?? null;
  const show = () => {
    const mine = words;
    if (mine === null) return;
    const to = target(mine.page);
    const start = "Letters are commands here, nothing was done.";
    const text = mine.text.trim();
    feedback.show({
      kind: "armed",
      text: to === null ? start : `${start} ${to.says(`“${shorten(text, SHOWN)}”`)}`,
      key: to?.key ?? "",
      stays: true,
      // The line for the next letter takes the place of this one.
      dropped: () => {
        if (words === mine) words = null;
      },
    });
  };
  const start = (text: string) => {
    const now = clock.now();
    const isOne = now - before.at < WAIT_MS;
    words = { text: `${isOne ? before.text : ""}${text}`, at: now, page: app.page() };
    before = { text: "", at: -Infinity };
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
    const { page, text, at } = words;
    if (page !== app.page()) {
      drop();
      return false;
    }
    if (name === "ctrl+c") {
      drop();
      return true;
    }
    const to = target(page);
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
    words = { text: next, at: clock.now(), page };
    show();
    return true;
  };

  return {
    waiting: () => held?.name ?? null,
    settle,
    take: (event) => {
      const name = nameOf(event);
      if (goesOn(event, name)) return true;
      if (held === null) return false;
      const isMeant = types(event)
        ? !held.asks &&
          (name === held.name || MOVES.has(name) || (held.name === "v" && name === "k"))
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
      held = { name: nameOf(event), text: textOf(event), page: app.page(), run, asks, stop };
      redraw();
    },
    acted: (event) => {
      const now = clock.now();
      const isOne = types(event) && now - before.at < WAIT_MS;
      before = { text: `${isOne ? before.text : ""}${types(event) ? textOf(event) : ""}`, at: now };
    },
    begin: (event) => start(textOf(event)),
  };
}
