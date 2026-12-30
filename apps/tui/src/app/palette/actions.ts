/** Ctrl+K and `m`: everything by its name. */
import type { Action, App, Possible } from "../types.ts";
import { matching } from "../matching.ts";
import { count } from "../format.ts";
import { ticked } from "../threads/many.ts";
import { openPalette } from "./palette.ts";
import { openSearches, recentSearches } from "./searches.ts";

const copies = ({ keys = [] }: Action) => keys.includes("c");

function openMenu(app: App) {
  /** What was looked for keeps the order in which it fits. */
  const rank = (
    { action, possible }: { readonly action: Action; readonly possible: Possible },
    query: string,
  ) => {
    if (possible !== true) return 2;
    return query.trim() === "" && action.leads?.(app) === true ? 0 : 1;
  };
  const kinds = app.page().marked?.() ?? [];
  const target = app.target();
  const together = ticked(app).length;
  app.open({
    kind: "pick",
    title:
      together > 0
        ? `Actions for ${count(together, "thread")}`
        : kinds[0] === "thread" && target
          ? `Actions for ${target.title}`
          : "Actions",
    placeholder: "Type to filter",
    enter: "run",
    rows: (query) => {
      const known = kinds.flatMap((kind) => app.table.all.filter((action) => action.on === kind));
      // The hints name `c` on every page that can copy, so its menu has it too, unless the page says it in its own words.
      const copy = app.table.find("page.copy");
      if (copy && together === 0 && app.page().moves?.copy && !known.some(copies)) known.push(copy);
      const listed = known.flatMap((action) => {
        const possible =
          together > 1 && action.many !== true
            ? app.table.possible(action) !== false && "only for one thread at a time"
            : app.table.possible(action);
        const name = action === copy ? "Copy" : app.table.nameOf(action);
        return possible === false || name === "" ? [] : [{ action, possible, name }];
      });
      return matching(listed, query.trim(), ({ action, name }) => [name, ...(action.terms ?? [])])
        .toSorted((a, b) => rank(a, query) - rank(b, query))
        .map(({ action, possible, name }) => ({
          key: action.id,
          title: name,
          right: app.table.keyOf(action),
          disabled: possible === true ? null : possible,
          ...(action.danger && { danger: true }),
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
    run: (app) => openPalette(app),
  },
  {
    id: "app.searches",
    name: "Recent searches",
    terms: ["history", "again"],
    when: (app) => recentSearches(app).length > 0,
    run: (app) => openSearches(app, (query) => openPalette(app, query)),
  },
  {
    id: "app.menu",
    keys: ["m"],
    asksAtOnce: true,
    hint: "actions",
    help: "all its actions",
    when: (app) => (app.page().marked?.() ?? []).length > 0,
    run: openMenu,
  },
];
