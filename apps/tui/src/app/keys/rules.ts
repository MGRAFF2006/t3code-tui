/** Which keys an action can have. What leads out of everything, and what a terminal cannot tell apart, is never given away. */
import type { KeyEvent } from "../../term/types.ts";
import { createLine, updateLine } from "../../ui/blocks/line.ts";
import { nameOf, shownKey } from "../keys.ts";
import type { Action, App } from "../types.ts";

/** There is always a way out, to every command and to the list of keys. `^Z` and `^R` answer what stands in the last row. */
const FIXED = new Set(
  "enter escape tab space up down left right home end pageup pagedown ctrl+c ctrl+k ctrl+z ctrl+r ctrl+j ?".split(
    " ",
  ),
);
/** Ctrl with these letters is the same byte as another key. */
const SAME_BYTE: Readonly<Record<string, string>> = {
  "ctrl+i": "Tab",
  "ctrl+m": "Enter",
  "ctrl+j": "a new line",
  "ctrl+h": "Backspace",
  "ctrl+[": "Esc",
};
/** The one key a shell leaves to this program. */
const WAY_OUT = "terminal.toggle";
export const leadsOut = (app: App, event: KeyEvent): boolean => {
  const action = app.table.find(WAY_OUT);
  return action !== undefined && app.table.keysOf(action).includes(nameOf(event));
};
/** `^T`, or what the person gave it. */
export const wayOut = (app: App): string => {
  const action = app.table.find(WAY_OUT);
  return action ? app.table.keyOf(action) : "";
};
const LETTER = /^(?:shift\+)?.$/u;

const usual = ({ keys = [] }: Action) => keys;

/** Why the key of this action stays as it is. null: it can have another one. */
export function whyFixed(action: Action): string | null {
  const keys = usual(action);
  if (keys.some((key) => FIXED.has(key)))
    return "It is part of what always works, so that there is a way back from everywhere.";
  // The action asks which of them it was.
  if (keys.length > 1 && !keys.every((key) => key === keys[0]) && !keys.includes("f1"))
    return "It has two keys that belong together.";
  return null;
}

/** It works while somebody types, so a letter would only be text. */
const isWhileTyping = (action: Action) => !LETTER.test(usual(action)[0] ?? "");

/** The box takes some Ctrl keys for itself, such as `^A` and `^W`. */
const boxTakes = (letter: string) =>
  updateLine(createLine({ text: "one two", multiline: true }), {
    type: "key",
    key: letter,
    ctrl: true,
    alt: false,
    shift: false,
    text: null,
  }).handled;

export const NO_ALT =
  "Alt cannot be used: in most terminals it arrives as Esc and the letter, which already mean something.";
/** Why this key cannot be used for it. null: it can. */
export function whyNot(action: Action, name: string): string | null {
  const [, ctrl, alt, , key = ""] = /^(ctrl\+)?(alt\+)?(shift\+)?(.*)$/su.exec(name) ?? [];
  if (alt) return NO_ALT;
  const same = SAME_BYTE[name];
  if (same !== undefined)
    return `In a terminal ${shownKey(name)} is ${same}, so it cannot be told apart.`;
  if (FIXED.has(name)) return `${shownKey(name)} always does the same everywhere.`;
  const isFunction = /^f\d{1,2}$/u.test(key);
  if (LETTER.test(name) && !ctrl)
    return isWhileTyping(action)
      ? "This works while you type, where letters are text. It needs Ctrl or an F-key."
      : null;
  if (!ctrl && !isFunction) return "Only letters, Ctrl with a letter and F-keys can be used.";
  if (action.id === WAY_OUT && !ctrl)
    return "This one leads out of a shell, so it has to be a Ctrl key.";
  if (ctrl && !/^[a-z]$/u.test(key)) return "With Ctrl only letters arrive in every terminal.";
  if (isWhileTyping(action) && boxTakes(key))
    return `${shownKey(name)} already does something in the text of the box.`;
  return null;
}

/** Every reading page is `read` and every page with a cursor `write`, whatever else it is. */
const isWide = (place: string) => place === "read" || place === "write";
/** `conversation` also holds while it is `conversation:write`. */
const isWithin = (inner: string, outer: string) =>
  inner === outer || inner.startsWith(`${outer}:`) || isWide(outer);
const overlap = ({ where: some }: Action, { where: others }: Action) =>
  some === undefined ||
  others === undefined ||
  some.some((one) => others.some((other) => isWithin(one, other) || isWithin(other, one)));

/** The other actions that have this key somewhere where this one would need it. */
export const rivalsOf = (app: App, action: Action, key: string): ReadonlyArray<Action> =>
  app.table.all.filter(
    (other) => other !== action && overlap(action, other) && app.table.keysOf(other).includes(key),
  );

/** Why these two cannot swap: the other one, `theirs`, could not be reached with the old key. null: they can. */
export function whyNoSwap(
  app: App,
  action: Action,
  rival: Action,
  old: string,
  theirs: string,
): string | null {
  const fixed = whyFixed(rival);
  if (fixed !== null) return fixed;
  const isTaken = rivalsOf(app, rival, old).some((other) => other !== action);
  return isTaken || whyNot(rival, old) !== null
    ? `“${theirs}” cannot have ${shownKey(old)} for it${isTaken ? ", which something else has there" : isWhileTyping(rival) && !old.includes("+") ? ", because it also works while you type" : ""}. Give it another key first.`
    : null;
}
