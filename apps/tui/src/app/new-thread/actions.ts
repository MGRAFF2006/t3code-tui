import type { Action } from "../types.ts";
import { createNewThread, startAnother } from "./page.ts";

export const newThreadActions = (folder: () => string | null): ReadonlyArray<Action> => [
  {
    id: "app.new",
    name: "New thread",
    terms: ["start", "create"],
    keys: ["ctrl+n"],
    hint: "new thread",
    help: "new thread",
    when: (app) =>
      app.overview().hosts.length > 0 || "Connect to a machine first. ^K “Connect” does it.",
    run: (app) => {
      if (app.page().key !== "new-thread") app.push(createNewThread(app, { folder: folder() }));
    },
  },
  {
    id: "new.start",
    keys: ["enter"],
    where: ["new-thread"],
    hint: "start",
    help: "start and open it",
    run: (app) => app.page().moves?.enter?.(),
  },
  {
    id: "new.another",
    keys: ["ctrl+s"],
    where: ["new-thread"],
    hint: "start, next one",
    help: "start it and write the next one",
    run: (app) => startAnother.get(app.page())?.(),
  },
  {
    id: "box.newLine",
    keys: ["ctrl+j"],
    where: ["write"],
    hint: "new line",
    help: "new line",
    // The box itself takes this key before anything else sees it.
    run: () => {},
  },
];
