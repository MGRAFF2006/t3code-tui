/** `?`: the keys of the place you are in, made from the action table. */
import { padded, QUIET } from "../../ui/blocks/text.ts";
import { measure, shorten } from "../../ui/text/cells.ts";
import type { Line, Span } from "../../ui/types.ts";
import type { Action, App } from "../types.ts";

const COLUMN = 36;
const KEY = 8;

interface Entry {
  readonly keys: string;
  readonly words: string;
  /** Why it cannot work right now. */
  readonly reason: string | null;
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
    if (action.help === undefined || (possible === false && action.where === undefined)) return [];
    return [
      {
        keys: action.helpKeys ?? app.table.keyOf(action),
        words: typeof action.help === "function" ? action.help(app) : action.help,
        reason: possible === true ? null : possible === false ? "not here" : possible,
      },
    ];
  });
}

const isGlobal = ({ keys, where }: Action) =>
  where === undefined && (keys?.[0]?.startsWith("ctrl+") ?? false);
/** The daily ones first. */
const ORDER = "gkndofcqptzr";
const orderOf = ({ keys }: Action) => ORDER.indexOf(keys?.[0]?.at(-1) ?? "");

const cell = (
  { keys, words, reason }: Entry,
  width = Number.POSITIVE_INFINITY,
): ReadonlyArray<Span> => [
  { text: padded(keys, Math.max(KEY, measure(keys) + 1)), style: { bold: reason === null } },
  reason === null
    ? { text: words }
    : { text: shorten(`${words}: ${reason}`, width - KEY), style: QUIET },
];

export function openKeys(app: App): void {
  const places = app.page().places();
  const place = Object.keys(NAMES).find((name) => places.includes(name)) ?? "read";
  const everywhere = entries(
    app,
    app.table.all.filter(isGlobal).toSorted((a, b) => orderOf(a) - orderOf(b)),
  );
  const here = entries(
    app,
    app.table.all.filter(
      (action) =>
        !isGlobal(action) &&
        (action.where === undefined || action.where.some((name) => places.includes(name))),
    ),
  );
  const lines = (width: number): ReadonlyArray<Line> => {
    const groups = [
      { name: "Everywhere", entries: everywhere },
      { name: NAMES[place]!, entries: here },
    ];
    const start: Span = { text: "   " };
    if (width < 3 + 2 * COLUMN - 8)
      return groups
        .toReversed()
        .flatMap(({ name, entries: all }): ReadonlyArray<Line> => [
          { spans: [start, { text: name, style: QUIET }] },
          ...all.map((entry) => ({ spans: [start, ...cell(entry)] })),
        ]);
    const rows = Math.max(everywhere.length, here.length);
    const column = (spans: ReadonlyArray<Span>): ReadonlyArray<Span> => {
      const used = spans.reduce((sum, { text }) => sum + measure(text), 0);
      return [...spans, { text: " ".repeat(Math.max(1, COLUMN - used)) }];
    };
    return [
      {
        spans: [start, ...groups.flatMap(({ name }) => column([{ text: name, style: QUIET }]))],
      },
      ...Array.from({ length: rows }, (_, index) => ({
        spans: [
          start,
          ...groups.flatMap(({ entries: all }, side) => {
            const entry = all[index];
            return column(entry ? cell(entry, side === 0 ? COLUMN - 2 : undefined) : []);
          }),
        ],
      })),
    ];
  };
  app.open({
    kind: "text",
    title: "Keys",
    status: "^ means Ctrl",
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
    hint: "all keys",
    run: openKeys,
  },
];
