/** `?`: the keys of the place you are in, made from the action table. */
import { padded, QUIET } from "../../ui/blocks/text.ts";
import { measure, shorten } from "../../ui/text/cells.ts";
import type { Line, Span } from "../../ui/types.ts";
import { OPEN_ALREADY } from "../open-already.ts";
import type { Action, App } from "../types.ts";
import { createKeysPage, giveAllBack, isKeysPage } from "./page.ts";

const COLUMN = 36;
const KEY = 8;

interface Entry {
  readonly keys: string;
  readonly words: string;
  /** False: it cannot work right now, so it is dim. */
  readonly works: boolean;
}

const NAMES: Readonly<Record<string, string>> = {
  list: "Threads",
  read: "Reading",
  write: "Writing",
  diff: "Diff",
  terminal: "Terminal",
};

/** Every key of the place, also one that cannot work on the marked row. What is only for other places is left out. */
function entries(app: App, actions: ReadonlyArray<Action>): ReadonlyArray<Entry> {
  return actions.flatMap((action): ReadonlyArray<Entry> => {
    const possible = app.table.possible(action);
    // It lost its key to another one.
    if (action.keys !== undefined && firstKey(app, action) === undefined) return [];
    if (action.help === undefined || (possible === false && action.where === undefined)) return [];
    return [
      {
        keys: action.helpKeys ?? app.table.keyOf(action),
        words: typeof action.help === "function" ? action.help(app) : action.help,
        works: possible === true,
      },
    ];
  });
}

const firstKey = (app: App, action: Action) => app.table.keysOf(action)[0];
const isGlobal = (app: App) => (action: Action) =>
  action.where === undefined && (firstKey(app, action)?.startsWith("ctrl+") ?? false);
/** The daily ones first. */
const ORDER = "gkndofcqptzr";
const orderOf = (app: App, action: Action) => ORDER.indexOf(firstKey(app, action)?.at(-1) ?? "");

const cell = ({ keys, words, works }: Entry): ReadonlyArray<Span> => [
  { text: padded(keys, Math.max(KEY, measure(keys) + 1)), style: works ? { bold: true } : QUIET },
  { text: words, ...(!works && { style: QUIET }) },
];

/** One after the other down the columns. A heading (text) stands above its keys, not alone at the end of a column. */
export function intoColumns<A extends object>(all: ReadonlyArray<A | string>, columns: number) {
  const flow = (rows: number) => {
    const placed: Array<A | string | undefined> = [];
    for (const entry of all) {
      if (typeof entry === "string" && rows > 1 && placed.length % rows === rows - 1)
        placed.push(undefined);
      placed.push(entry);
    }
    return placed;
  };
  let rows = Math.ceil(all.length / columns);
  while (flow(rows).length > rows * columns) rows += 1;
  return { rows, placed: flow(rows) };
}

export function openKeys(app: App): void {
  const places = app.page().places();
  const place = Object.keys(NAMES).find((name) => places.includes(name)) ?? "read";
  /** Two actions can share a key and take turns. Then the one it does now is the one to say. */
  const oncePerKey = (actions: ReadonlyArray<Action>) => {
    const works = (action: Action) => app.table.possible(action) === true;
    return actions.filter((action) => {
      const key = firstKey(app, action);
      const place = action.where?.[0];
      if (key === undefined || place === undefined || action.help === undefined) return true;
      const rivals = actions.filter(
        (each) =>
          each.help !== undefined && firstKey(app, each) === key && each.where?.[0] === place,
      );
      return (rivals.find(works) ?? rivals[0]) === action;
    });
  };
  const everywhere = entries(
    app,
    app.table.all.filter(isGlobal(app)).toSorted((a, b) => orderOf(app, a) - orderOf(app, b)),
  );
  const rank = ({ where }: Action) => {
    const at = where ? places.findIndex((name) => where.includes(name)) : -1;
    return at < 0 ? places.length : at;
  };
  const here = entries(
    app,
    oncePerKey(app.table.all)
      .filter(
        (action) =>
          !isGlobal(app)(action) &&
          (action.where === undefined || action.where.some((name) => places.includes(name))),
      )
      .toSorted((a, b) => rank(a) - rank(b)),
  );
  const all: ReadonlyArray<Entry | string> = [NAMES[place]!, ...here, "Everywhere", ...everywhere];
  const spans = (entry: Entry | string | undefined, width: number): ReadonlyArray<Span> => {
    if (entry === undefined) return [];
    if (typeof entry === "string") return [{ text: entry, style: QUIET }];
    const words = shorten(entry.words, width - Math.max(KEY, measure(entry.keys) + 1));
    return cell({ ...entry, words });
  };
  const lines = (width: number): ReadonlyArray<Line> => {
    const start: Span = { text: "   " };
    // One list that flows into as many columns as there is room for, the keys of the page first.
    const columns = Math.max(1, Math.min(3, Math.floor((width - 4) / COLUMN)));
    const { rows, placed } = intoColumns(all, columns);
    return Array.from({ length: rows }, (_, row) => ({
      spans: [
        start,
        ...Array.from({ length: columns }, (__, column) => placed[column * rows + row]).flatMap(
          (entry, column) => {
            const last = column === columns - 1;
            const room = last ? width - 4 - column * COLUMN : COLUMN - 1;
            const part = spans(entry, room);
            const used = part.reduce((sum, { text }) => sum + measure(text), 0);
            return last ? part : [...part, { text: " ".repeat(COLUMN - used) }];
          },
        ),
      ],
    }));
  };
  app.open({
    kind: "text",
    title: "Keys",
    status: "^ means Ctrl",
    keys: [
      {
        key: "c",
        label: "change them",
        run: () => {
          app.closeSheets();
          app.table.run("page.keys");
        },
      },
    ],
    foot: (width) =>
      width < 72
        ? "Without a cursor, letters are commands."
        : "See the cursor: letters are text. No cursor: letters are commands.",
    hints: [
      { keys: "^K", label: "find any command by name", run: () => app.table.run("app.commands") },
    ],
    lines,
  });
}

export const keysActions: ReadonlyArray<Action> = [
  {
    id: "app.keys",
    name: "All keys",
    terms: ["help", "shortcuts", "keyboard"],
    keys: ["?", "f1"],
    atOnce: true,
    hint: "all keys",
    run: openKeys,
  },
  {
    id: "page.keys",
    name: "Change keys",
    terms: ["keybindings", "shortcuts", "rebind", "keyboard", "edit"],
    when: (app) => !isKeysPage(app.page()) || OPEN_ALREADY,
    run: (app) => app.push(createKeysPage(app)),
  },
  {
    id: "keys.reset",
    name: "Give the usual key back",
    keys: ["x"],
    where: ["keys"],
    on: "keys",
    hint: "usual key",
    when: (app) => {
      const page = app.page();
      const action = isKeysPage(page) ? page.action() : null;
      return (
        action !== null && (app.settings().keys[action.id] !== undefined || "It is the usual one.")
      );
    },
    run: (app) => {
      const page = app.page();
      if (isKeysPage(page)) page.giveBack();
    },
  },
  {
    id: "keys.resetAll",
    name: "Give all usual keys back",
    terms: ["reset", "keyboard", "shortcuts", "default"],
    on: "keys",
    when: (app) =>
      Object.keys(app.settings().keys).length > 0 ||
      (isKeysPage(app.page()) && "All of them are the usual ones."),
    run: giveAllBack,
  },
];
