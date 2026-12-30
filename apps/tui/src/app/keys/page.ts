/** The keys of all actions, to give them others. */
import type { TerminalEvent } from "../../term/types.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import { nameOf, shownKey } from "../keys.ts";
import { createList } from "../list.ts";
import type { Action, App, Page } from "../types.ts";
import { rivalOf, whyFixed, whyNot } from "./rules.ts";

const PARTS: ReadonlyArray<readonly [name: string, title: string]> = [
  ["", "Everywhere"],
  ["list", "Threads"],
  ["write", "Writing"],
  ["read", "Reading"],
];
const titleOf = (place: string) =>
  `${place[0]!.toUpperCase()}${place.slice(1).replaceAll("-", " ")}`;

export interface KeysPage extends Page {
  readonly action: () => Action | null;
  readonly giveBack: (which: "marked" | "all") => void;
}

export const isKeysPage = (page: Page): page is KeysPage => page.places().includes("keys");

export function createKeysPage(app: App): KeysPage {
  /** The action that waits for its key. */
  let waiting: Action | null = null;

  const nameOfAction = (action: Action): string => {
    const words = typeof action.help === "function" ? action.help(app) : action.help;
    // Some names depend on the marked row, and say something general without one.
    const own = typeof action.name === "function" ? action.name(app) : action.name;
    const name = own || words || "";
    return name === "" ? "" : `${name[0]!.toUpperCase()}${name.slice(1)}`;
  };
  const listed = () =>
    app.table.all.filter((action) => (action.keys?.length ?? 0) > 0 && nameOfAction(action) !== "");
  const partOf = ({ where }: Action) => {
    const place = where?.[0]?.replace(/:.*$/u, "") ?? "";
    return PARTS.find(([name]) => name === place)?.[1] ?? titleOf(place);
  };
  const order = (part: string) => {
    const at = PARTS.findIndex(([, title]) => title === part);
    return at < 0 ? PARTS.length : at;
  };
  const isOwn = (action: Action) => app.settings().keys[action.id] !== undefined;
  const items = (): ReadonlyArray<Item> => {
    const parts = [...Map.groupBy(listed(), partOf)].toSorted(([a], [b]) => order(a) - order(b));
    return parts.flatMap(([part, actions]): ReadonlyArray<Item> => [
      { kind: "heading", text: part },
      ...actions.map((action) => ({
        kind: "row" as const,
        key: action.id,
        icon: null,
        title: nameOfAction(action),
        tone: whyFixed(action) === null ? ("normal" as const) : ("quiet" as const),
        columns: [
          quiet(isOwn(action) ? "yours" : ""),
          waiting === action
            ? inked("press a key", "accent", { bold: true })
            : { text: app.table.keyOf(action) || "none" },
        ],
      })),
    ]);
  };
  const list = createList(app, { id: "keys", items, empty: () => "", enter: () => ask() });
  const marked = () => listed().find(({ id }) => id === list.mark()) ?? null;

  const put = (keys: Readonly<Record<string, string>>, say: string) => {
    const before = app.settings().keys;
    app.change({ keys });
    app.undo.push(async () => {
      app.change({ keys: before });
      return { ok: true };
    });
    app.say(`${say} ^Z undoes`);
  };
  const ask = () => {
    const action = marked();
    if (!action) return;
    const why = whyFixed(action);
    if (why !== null) app.fail(why);
    else waiting = action;
    app.redraw();
  };
  const give = (action: Action, key: string) => {
    const { keys } = app.settings();
    const name = nameOfAction(action);
    // Its usual key needs no line of its own.
    const without = Object.fromEntries(Object.entries(keys).filter(([id]) => id !== action.id));
    const next = action.keys?.[0] === key ? without : { ...without, [action.id]: key };
    const rival = rivalOf(app, action, key);
    if (!rival) {
      put(next, `${name}: ${shownKey(key)}.`);
      return;
    }
    const old = app.table.keysOf(action)[0];
    const fixed = whyFixed(rival);
    const theirs = nameOfAction(rival) || rival.id;
    app.open({
      kind: "choose",
      title: `${shownKey(key)} already is “${theirs}”`,
      text: fixed ?? "Both work in the same place, so only one of them can have it.",
      answers: [
        { key: "n", label: "Leave it", run: () => {} },
        ...(fixed === null && old !== undefined
          ? [
              {
                key: "1",
                label: `Swap: “${theirs}” gets ${shownKey(old)}`,
                run: () =>
                  put(
                    { ...next, [rival.id]: old },
                    `${name}: ${shownKey(key)}. ${theirs}: ${shownKey(old)}.`,
                  ),
              },
            ]
          : []),
      ],
    });
  };

  return {
    key: "keys",
    action: marked,
    giveBack: (which) => {
      const { keys } = app.settings();
      const action = marked();
      if (which === "all") put({}, "All keys are the usual ones again.");
      else if (action && isOwn(action))
        put(
          Object.fromEntries(Object.entries(keys).filter(([id]) => id !== action.id)),
          `${nameOfAction(action)}: ${shownKey(action.keys![0]!)} again.`,
        );
    },
    title: () => ({ text: "Keys", where: "This terminal" }),
    places: () => ["keys", "read"],
    marked: () => ["keys"],
    hints: () =>
      waiting
        ? [{ keys: "Esc", label: "leave it as it is" }]
        : [
            "page.step",
            { id: "page.enter", label: "give another key" },
            "keys.reset",
            "app.menu",
            "page.back",
          ],
    status: () => {
      const own = Object.keys(app.settings().keys).length;
      return {
        left: own === 0 ? [] : [quiet(`${own} of your own`)],
        right: [quiet(`${listed().length} keys`)],
      };
    },
    foot: () => {
      const action = marked();
      if (!action) return [];
      if (waiting) return [quiet(`The next key is for “${nameOfAction(waiting)}”. Esc leaves it.`)];
      const why = whyFixed(action);
      if (why !== null) return [quiet(why)];
      return isOwn(action)
        ? [quiet(`Usually ${shownKey(action.keys![0]!)}. x gives it back.`)]
        : [quiet("Enter waits for another key.")];
    },
    before: (event: TerminalEvent) => {
      if (waiting === null || event.type !== "key") return false;
      const action = waiting;
      if (event.key === "escape") {
        waiting = null;
        app.redraw();
        return true;
      }
      const why = whyNot(action, event);
      // It goes on waiting, so that the next key can be a better one.
      if (why !== null) app.fail(why);
      else {
        waiting = null;
        give(action, nameOf(event));
      }
      app.redraw();
      return true;
    },
    body: list.body,
    moves: list.moves,
  };
}
