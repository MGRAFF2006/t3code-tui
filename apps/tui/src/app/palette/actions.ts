/** Ctrl+K and `m`: everything by its name. */
import type { Action, App } from "../types.ts";
import { matching } from "../matching.ts";
import { openPalette } from "./palette.ts";

function openMenu(app: App) {
  const kinds = app.page().marked?.() ?? [];
  const target = app.target();
  app.open({
    kind: "pick",
    title: kinds[0] === "thread" && target ? `Actions for ${target.title}` : "Actions",
    placeholder: "Type to filter",
    enter: "run",
    rows: (query) => {
      const known = kinds.flatMap((kind) => app.table.all.filter((action) => action.on === kind));
      const listed = known.flatMap((action) => {
        const possible = app.table.possible(action);
        const name = app.table.nameOf(action);
        return possible === false || name === "" ? [] : [{ action, possible, name }];
      });
      return matching(listed, query.trim(), ({ action, name }) => [name, ...(action.terms ?? [])])
        .toSorted((a, b) => Number(a.possible !== true) - Number(b.possible !== true))
        .map(({ action, possible, name }) => ({
          key: action.id,
          title: name,
          right: app.table.keyOf(action),
          disabled: possible === true ? null : possible,
          run: () => action.run(app),
        }));
    },
  });
}

export const paletteActions: ReadonlyArray<Action> = [
  {
    id: "app.commands",
    keys: ["ctrl+k"],
    hint: "all commands",
    help: "threads and commands",
    run: openPalette,
  },
  {
    id: "app.menu",
    keys: ["m"],
    hint: "actions",
    help: "all actions for the marked one",
    when: (app) => (app.page().marked?.() ?? []).length > 0,
    run: openMenu,
  },
];
