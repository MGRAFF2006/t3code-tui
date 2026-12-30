/** The keys of all actions, to give them others. */
import type { TerminalEvent } from "../../term/types.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import { nameOf, shownKey, types } from "../keys.ts";
import { createFilter } from "../filter.ts";
import { createList } from "../list.ts";
import type { Action, App, Page } from "../types.ts";
import { isUsable, usualKeysOf } from "./own.ts";
import { NO_ALT, rivalsOf, whyFixed, whyNoSwap, whyNot } from "./rules.ts";

/** Nobody presses two keys this fast. */
const AT_ONCE_MS = 40;
const PARTS: ReadonlyArray<readonly [name: string, title: string]> = [
  ["", "Everywhere"],
  ["list", "Threads"],
  ["write", "Writing"],
  ["read", "Reading"],
];
const titleOf = (place: string) =>
  `${place[0]!.toUpperCase()}${place.slice(1).replaceAll("-", " ")}`;

const put = (app: App, keys: Readonly<Record<string, string>>, say: string) => {
  const before = app.settings().keys;
  app.change({ keys, keysRest: false });
  app.undo.push(async () => {
    app.change({ keys: before });
    return { ok: true };
  });
  app.say(`${say} ^Z undoes`);
};
export const giveAllBack = (app: App) => put(app, {}, "All keys are the usual ones again.");

export interface KeysPage extends Page {
  readonly action: () => Action | null;
  /** Gives the marked action its usual key back. */
  readonly giveBack: () => void;
}

export const isKeysPage = (page: Page): page is KeysPage => page.places().includes("keys");

export function createKeysPage(app: App): KeysPage {
  /** The action that waits for its key. */
  let waiting: Action | null = null;
  /** When Esc ended that. */
  let ended = -Infinity;
  const filter = createFilter(app, "Name or key");

  const nameOfAction = (action: Action): string => {
    const words = typeof action.help === "function" ? action.help(app) : action.help;
    // Some names depend on the marked row, and say something general without one.
    const own = typeof action.name === "function" ? action.name(app) : action.name;
    const name = own || words || "";
    return name === "" ? "" : `${name[0]!.toUpperCase()}${name.slice(1)}`;
  };
  const listed = () =>
    app.table.all.filter(
      (action) =>
        ((action.keys?.length ?? 0) > 0 || action.needsKey === true) && nameOfAction(action) !== "",
    );
  const found = () =>
    listed().filter((action) =>
      filter.fits(
        [nameOfAction(action), partOf(action), app.table.keyOf(action), stateOf(action)].join(" "),
      ),
    );
  const partOf = ({ where }: Action) => {
    const place = where?.[0]?.replace(/:.*$/u, "") ?? "";
    return PARTS.find(([name]) => name === place)?.[1] ?? titleOf(place);
  };
  const order = (part: string) => {
    const at = PARTS.findIndex(([, title]) => title === part);
    return at < 0 ? PARTS.length : at;
  };
  const ownOf = (action: Action) => app.settings().keys[action.id];
  const isOwn = (action: Action) => ownOf(action) !== undefined;
  const stateOf = (action: Action) => {
    const own = ownOf(action);
    if (own === undefined) return "";
    if (!isUsable(action, own)) return "not usable";
    return app.settings().keysRest ? `yours, ${shownKey(own)}, rests` : "yours";
  };
  const usual = (action: Action) => usualKeysOf(action, app.settings())[0] ?? "";
  const items = (): ReadonlyArray<Item> => {
    const parts = [...Map.groupBy(found(), partOf)].toSorted(([a], [b]) => order(a) - order(b));
    return parts.flatMap(([part, actions]): ReadonlyArray<Item> => [
      { kind: "heading", text: part },
      ...actions.map((action) => ({
        kind: "row" as const,
        key: action.id,
        icon: null,
        title: nameOfAction(action),
        tone: whyFixed(action) === null ? ("normal" as const) : ("quiet" as const),
        columns: [
          quiet(stateOf(action)),
          waiting === action
            ? inked("press a key", "accent", { bold: true })
            : { text: app.table.keyOf(action) || "none" },
        ],
      })),
    ]);
  };
  const list = createList(app, {
    id: "keys",
    items,
    empty: () => "No action has this name or key.",
    enter: () => {
      ask();
      // Its key may be what was looked for, and it is about to change.
      const key = list.mark();
      if (filter.back() && key !== null) list.show(key);
    },
  });
  const marked = () => found().find(({ id }) => id === list.mark()) ?? null;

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
    if (app.table.keysOf(action).includes(key)) return;
    // Its usual key needs no line of its own.
    const without = Object.fromEntries(Object.entries(keys).filter(([id]) => id !== action.id));
    const next = usual(action) === key ? without : { ...without, [action.id]: key };
    const [rival, ...more] = rivalsOf(app, action, key);
    if (!rival) {
      put(app, next, `${name}: ${shownKey(key)}.`);
      return;
    }
    const old = app.table.keysOf(action)[0];
    const theirs = nameOfAction(rival) || rival.id;
    const others = more.length === 1 ? "another one" : `${more.length} others`;
    const why =
      more.length > 0
        ? "Give those another key first."
        : old === undefined
          ? "This one has no key to give for it."
          : whyNoSwap(app, action, rival, old, theirs);
    app.open({
      kind: "choose",
      title: `${shownKey(key)} already is “${theirs}”${more.length > 0 ? ` and ${others}` : ""}`,
      text: why ?? "Both work in the same place, so only one of them can have it.",
      answers: [
        { key: "n", label: "Leave it", run: () => {} },
        ...(why === null && old !== undefined
          ? [
              {
                key: "1",
                label: `Swap: “${theirs}” gets ${shownKey(old)}`,
                run: () =>
                  put(
                    app,
                    { ...next, [rival.id]: old },
                    `${name}: ${shownKey(key)}. ${theirs}: ${shownKey(old)}.`,
                  ),
              },
            ]
          : []),
      ],
    });
  };
  /** Whoever has the usual key of this one by now gives it back too, so that no key does two things. */
  const giveUsual = (action: Action) => {
    const keys = { ...app.settings().keys };
    const back = [action];
    for (const each of back) {
      delete keys[each.id];
      for (const rival of usual(each) === "" ? [] : rivalsOf(app, each, usual(each)))
        if (keys[rival.id] !== undefined && !back.includes(rival)) back.push(rival);
    }
    const said = back.map((each) => `${nameOfAction(each)}: ${shownKey(usual(each)) || "no key"}`);
    put(app, keys, `${said.join(". ")} again.`);
  };

  return {
    key: "keys",
    action: marked,
    giveBack: () => {
      const action = marked();
      if (action && isOwn(action)) giveUsual(action);
    },
    title: () => ({ text: "Keys", where: "This terminal" }),
    places: () => (filter.typing() ? ["keys:write", "keys", "write"] : ["keys", "read"]),
    marked: () => ["keys"],
    hints: () =>
      waiting
        ? [{ keys: "Esc", label: "leave it as it is" }]
        : filter.typing()
          ? filter.hints("give another key")
          : [
              "page.step",
              { id: "page.enter", label: "give another key" },
              "keys.reset",
              "page.filter",
              "app.menu",
              "page.back",
            ],
    status: () => {
      const own = Object.keys(app.settings().keys).length;
      return {
        left: own === 0 ? [] : [quiet(`${own} of your own`)],
        right: [
          quiet(
            filter.query() === ""
              ? `${listed().length} keys`
              : `${found().length} of ${listed().length}`,
          ),
        ],
      };
    },
    foot: () => {
      const action = marked();
      if (!action) return [];
      if (waiting) return [quiet(`The next key is for “${nameOfAction(waiting)}”. Esc leaves it.`)];
      const why = whyFixed(action);
      if (why !== null) return [quiet(why)];
      const own = ownOf(action);
      if (own === undefined) return [quiet("Enter waits for another key.")];
      const back = `Usually ${shownKey(usual(action)) || "none"}. x gives it back.`;
      if (!isUsable(action, own))
        return [quiet(`The file gives it “${own}”, which cannot be used. ${back}`)];
      if (app.settings().keysRest)
        return [quiet(`It rests because of --usual-keys. The next change here ends that.`)];
      const rival = rivalsOf(app, action, own)[0];
      return [quiet(rival ? `“${nameOfAction(rival)}” has this key too. ${back}` : back)];
    },
    wantsKey: () => waiting !== null,
    before: (event: TerminalEvent) => {
      if (event.type !== "key") return false;
      // In most terminals Alt with a letter is Esc and that letter at once, and `x` would do something here.
      if (waiting === null && types(event) && app.clock.now() - ended < AT_ONCE_MS) {
        app.fail(NO_ALT);
        return true;
      }
      if (waiting === null) return false;
      const action = waiting;
      if (event.key === "escape") {
        waiting = null;
        ended = app.clock.now();
        app.redraw();
        return true;
      }
      const why = whyNot(action, nameOf(event));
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
    line: filter.line,
    back: filter.back,
    get moves() {
      return { ...list.moves, ...filter.moves() };
    },
  };
}
