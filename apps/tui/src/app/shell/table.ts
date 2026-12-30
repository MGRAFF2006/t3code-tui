/** Looks things up in the action table. Keys, hints, `?`, `m` and Ctrl+K all come from here. */
import type { Hint } from "../../ui/blocks/bars.ts";
import { shownKey } from "../keys.ts";
import { keysOf } from "../keys/own.ts";
import type { Action, ActionTable, App, Area, HintEntry, Possible } from "../types.ts";

export const possible = (app: App, action: Action): Possible => action.when?.(app) ?? true;

export const nameOf = (app: App, { name }: Action): string =>
  typeof name === "function" ? name(app) : (name ?? "");

export const keyOf = (app: App, action: Action): string => {
  const keys = keysOf(action, app.settings());
  // How it is written belongs to the keys of the table.
  return (keys === action.keys ? action.shown : undefined) ?? shownKey(keys[0] ?? "");
};

const LETTER = /^(shift\+)?.$/u;

/** The action for a key in these places. The most specific place wins, among equals the one that can run, then one with its usual key. */
export function actionFor(
  app: App,
  actions: ReadonlyArray<Action>,
  key: string,
  places: ReadonlyArray<string>,
  typing: boolean,
): { readonly action: Action; readonly possible: true | string } | null {
  if (typing && (LETTER.test(key) || key === "space")) return null;
  let best: { action: Action; possible: true | string; rank: number } | null = null;
  for (const action of actions) {
    if (!keysOf(action, app.settings()).includes(key)) continue;
    const at = action.where ? places.findIndex((place) => action.where!.includes(place)) : 99;
    if (at < 0) continue;
    const now = possible(app, action);
    if (now === false) continue;
    const isOwn = app.settings().keys[action.id] !== undefined;
    const rank = at * 4 + (now === true ? 0 : 2) + (isOwn ? 1 : 0);
    if (best === null || rank < best.rank) best = { action, possible: now, rank };
  }
  return best;
}

/** The key is a command here, though perhaps not for the marked row. */
export const isKnown = (app: App, key: string, places: ReadonlyArray<string>): boolean =>
  app.table.all.some(
    (action) =>
      keysOf(action, app.settings()).includes(key) &&
      (action.where === undefined || action.where.some((where) => places.includes(where))),
  );

export function createTable(app: () => App, areas: ReadonlyArray<Area>): ActionTable {
  const actions = areas.flatMap((area) => area.actions);
  const byId = new Map(actions.map((action) => [action.id, action]));
  if (byId.size !== actions.length) {
    const twice = actions.find((action) => byId.get(action.id) !== action);
    throw new Error(`Two actions are called ${twice?.id}.`);
  }
  return {
    all: actions,
    more: () => areas.flatMap((area) => area.more?.(app()) ?? []),
    find: (id) => byId.get(id),
    nameOf: (action) => nameOf(app(), action),
    keyOf: (action) => keyOf(app(), action),
    keysOf: (action) => keysOf(action, app().settings()),
    possible: (action) => possible(app(), action),
    run: (id) => {
      const action = byId.get(id);
      if (!action) return;
      const now = possible(app(), action);
      if (now === true) action.run(app());
      else if (now !== false) app().refuse(action, now);
    },
  };
}

/** Hints as the page orders them. A key that only cannot work now stays, so that the row does not jump, and says why. */
export function hintsOf(app: App, entries: ReadonlyArray<HintEntry>): ReadonlyArray<Hint> {
  const hints: Array<Hint> = [];
  for (const entry of entries) {
    if (typeof entry !== "string" && "keys" in entry) {
      hints.push(entry);
      continue;
    }
    const { id, label: words } =
      typeof entry === "string" ? { id: entry, label: undefined } : entry;
    const action = app.table.find(id);
    if (!action || possible(app, action) === false) continue;
    const label = words ?? (typeof action.hint === "function" ? action.hint(app) : action.hint);
    const keys = keyOf(app, action);
    // Without a key it is left to Ctrl+K.
    if (!label || (keys === "" && action.keys !== undefined)) continue;
    hints.push({
      keys,
      label,
      out: action.keys?.includes("escape") === true,
      // Several keys on one hint do several things, so a click could not say which.
      ...(action.shown === undefined && { run: () => app.table.run(action.id) }),
    });
  }
  return hints;
}
