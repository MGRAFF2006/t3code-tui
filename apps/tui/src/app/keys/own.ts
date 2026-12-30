/** The keys an action has here and now: those of the table, unless a setting gave it others. */
import type { Settings } from "../settings.ts";
import type { Action } from "../types.ts";

const NONE: ReadonlyArray<string> = [];
/** Enter writes on, so what it did is on Ctrl+S, and what that did is left to Ctrl+K. */
const WITH_LINES: Readonly<Record<string, ReadonlyArray<string>>> = {
  "box.send": ["ctrl+s"],
  "new.start": ["ctrl+s"],
  "box.other": NONE,
  "new.another": NONE,
  "box.enterLine": ["enter"],
};

export function keysOf({ id, keys = NONE }: Action, settings: Settings): ReadonlyArray<string> {
  const own = settings.keys[id];
  if (own !== undefined) return [own];
  return settings.enterInBox === "line" ? (WITH_LINES[id] ?? keys) : keys;
}
