/** The keys that mean the same on every page (docs/design-areas.md, "Rules for all pages"). */
import type { Action, App, Moves } from "../types.ts";

const has = (move: keyof Moves) => (app: App) => app.page().moves?.[move] !== undefined;

export const moveActions: ReadonlyArray<Action> = [
  {
    id: "page.step",
    keys: ["up", "down", "k", "j"],
    atOnce: true,
    shown: "↑↓",
    hint: "move",
    help: "move (also j k)",
    when: has("step"),
    run: (app, key) => app.page().moves?.step?.(key === "up" || key === "k" ? -1 : 1),
  },
  {
    id: "page.enter",
    keys: ["enter"],
    hint: "open",
    help: "open or close",
    when: has("enter"),
    run: (app) => app.page().moves?.enter?.(),
  },
  {
    id: "page.jump",
    keys: ["n", "p"],
    atOnce: true,
    shown: "n p",
    hint: "next, previous",
    help: "next, previous that matters",
    when: has("jump"),
    run: (app, key) => app.page().moves?.jump?.(key === "p" ? -1 : 1),
  },
  {
    id: "page.turn",
    keys: ["pageup", "pagedown", "space"],
    atOnce: true,
    shown: "Space",
    help: "page (also PgUp PgDn)",
    when: has("turn"),
    run: (app, key) => app.page().moves?.turn?.(key === "pageup" ? -1 : 1),
  },
  {
    id: "page.edge",
    keys: ["g", "shift+g", "home", "end", "ctrl+home", "ctrl+end"],
    atOnce: true,
    shown: "g G",
    help: "start, end",
    when: has("edge"),
    run: (app, key) =>
      app.page().moves?.edge?.(key === "g" || key?.endsWith("home") ? "start" : "end"),
  },
  {
    id: "page.other",
    keys: ["tab"],
    hint: "write",
    help: (app) =>
      app.page().places().includes("list") ? "to the open page" : "write, and back to reading",
    when: has("other"),
    run: (app) => app.page().moves?.other?.(),
  },
  {
    id: "page.copy",
    keys: ["c"],
    hint: "copy",
    help: "copy",
    when: has("copy"),
    run: (app) => app.page().moves?.copy?.(),
  },
  {
    id: "page.filter",
    keys: ["f"],
    atOnce: true,
    hint: "filter",
    help: "filter the rows",
    when: has("filter"),
    run: (app) => app.page().moves?.filter?.(),
  },
  {
    id: "page.find",
    name: "Find in this page",
    keys: ["ctrl+f", "/"],
    atOnce: true,
    hint: "find",
    help: "find (also /)",
    // Whoever types a word after `/` must have a cursor for it, so without anything to find in, everything is searched.
    run: (app) => {
      const { find, filter } = app.page().moves ?? {};
      if (find) find();
      else if (filter) filter();
      else app.table.run("app.commands");
    },
  },
  {
    id: "page.back",
    keys: ["escape"],
    hint: "back",
    help: "one place back",
    run: (app) => app.back(),
  },
];
