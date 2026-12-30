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
const boxTakes = (event: KeyEvent) =>
  updateLine(createLine({ text: "one two", multiline: true }), event).handled;

/** Why this key cannot be used for it. null: it can. */
export function whyNot(action: Action, event: KeyEvent): string | null {
  const name = nameOf(event);
  const { key, ctrl, alt } = event;
  if (alt)
    return "Alt cannot be used: over SSH it arrives as Esc and the letter, which already mean something.";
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
  if (isWhileTyping(action) && boxTakes(event))
    return `${shownKey(name)} already does something in the text of the box.`;
  return null;
}

/** Another action that would no longer be reached with it: in one of the same places, or everywhere. */
export function rivalOf(app: App, action: Action, key: string): Action | null {
  const overlaps = (other: Action) =>
    action.where === undefined ||
    other.where === undefined ||
    other.where.some((place) => action.where!.includes(place));
  return (
    app.table.all.find(
      (other) => other !== action && overlaps(other) && app.table.keysOf(other).includes(key),
    ) ?? null
  );
}
