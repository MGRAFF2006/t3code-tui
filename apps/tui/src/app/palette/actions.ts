/** Ctrl+K and `m`: everything by its name. */
import type { Action, App } from "../types.ts";
import { openPalette } from "./palette.ts";

function openMenu(app: App) {
  const kinds = app.page().marked?.() ?? [];
  const target = app.target();
  app.open({
    kind: "pick",
    title: kinds[0] === "thread" && target ? `Actions for ${target.title}` : "Actions",
    placeholder: "Type to filter",
    enter: "run",
    rows: (query) =>
      app.table.all
        .filter((action) => action.on !== undefined && kinds.includes(action.on))
        .map((action) => ({ action, possible: app.table.possible(action) }))
        .filter(
          ({ action, possible }) =>
            possible !== false &&
            app.table.nameOf(action).toLowerCase().includes(query.trim().toLowerCase()),
        )
        .map(({ action, possible }) => ({
          key: action.id,
          title: app.table.nameOf(action),
          right: app.table.keyOf(action),
          disabled: possible === true ? null : (possible as string),
          run: () => action.run(app),
        })),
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
    where: ["list", "read"],
    when: (app) => (app.page().marked?.() ?? []).length > 0,
    run: openMenu,
  },
];
