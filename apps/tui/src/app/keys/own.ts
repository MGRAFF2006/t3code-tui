/** The keys an action has here and now: those of the table, unless a setting gave it others. */
import type { Settings } from "../settings.ts";
import type { Action } from "../types.ts";
import { whyFixed, whyNot } from "./rules.ts";

const NONE: ReadonlyArray<string> = [];
/** Enter writes on, so what it did is on Ctrl+S, and what that did is left to Ctrl+K. */
const WITH_LINES: Readonly<Record<string, ReadonlyArray<string>>> = {
  "box.send": ["ctrl+s"],
  "new.start": ["ctrl+s"],
  "box.other": NONE,
  "new.another": NONE,
  "box.enterLine": ["enter"],
};

const checked = new Map<string, boolean>();
/** The file can be written by hand, and must not take away a way out. Asked for each key, so it is remembered. */
export function isUsable(action: Action, key: string): boolean {
  const name = `${action.id} ${key}`;
  let usable = checked.get(name);
  if (usable === undefined) {
    usable = whyFixed(action) === null && whyNot(action, key) === null;
    checked.set(name, usable);
  }
  return usable;
}

/** Without keys of one's own. */
export const usualKeysOf = (
  { id, keys = NONE }: Action,
  settings: Settings,
): ReadonlyArray<string> => (settings.enterInBox === "line" ? (WITH_LINES[id] ?? keys) : keys);

export function keysOf(action: Action, settings: Settings): ReadonlyArray<string> {
  const own = settings.keys[action.id];
  return own !== undefined && !settings.keysRest && isUsable(action, own)
    ? [own]
    : usualKeysOf(action, settings);
}
