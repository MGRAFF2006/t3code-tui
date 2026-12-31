import { newLine } from "../../ui/blocks/line.ts";
import { projectPage } from "../projects/target.ts";
import type { Action, App } from "../types.ts";
import { isLooking, notFound } from "../connect/looking.ts";
import { createConnectPage } from "../connect/page.ts";
import { createFirstProject } from "./first-project.ts";
import { createNewThread, type NewThreadPage } from "./page.ts";
import { openPlacement } from "./placement.ts";
import { projectOf } from "./project.ts";
import { isFinding } from "./unplaced.ts";

const newPage = (app: App): NewThreadPage | null =>
  app.page().key === "new-thread" ? (app.page() as NewThreadPage) : null;

/** From a text that has no project: to a machine, or to a project on it. The text is kept for the page that follows. */
const leadOn = (app: App, folder: string | null) => {
  if (app.overview().hosts.some(({ phase }) => phase === "connected")) {
    app.leave(app.page());
    app.push(createFirstProject(app, folder));
  } else app.push(createConnectPage(app, notFound(app)));
};

export const newThreadActions = (folder: () => string | null): ReadonlyArray<Action> => [
  {
    id: "app.new",
    name: "New thread",
    terms: ["start", "create"],
    keys: ["ctrl+n"],
    hint: "new thread",
    help: "new thread",
    when: (app) =>
      app.overview().hosts.length > 0 ||
      isLooking(app) ||
      "Connect to a machine first. ^K “Connect” does it.",
    run: (app) => {
      if (["new-thread", "first-project"].includes(app.page().key)) return;
      const hasProject = app
        .overview()
        .projects.some(({ scratch, archived }) => !scratch && !archived);
      app.push(
        hasProject || isFinding(app)
          ? createNewThread(app, {
              folder: folder(),
              project: projectPage(app)?.project() ?? null,
              leadOn: () => leadOn(app, folder()),
            })
          : createFirstProject(app, folder()),
      );
    },
  },
  {
    id: "new.placement",
    name: "Where new threads start",
    terms: ["load balancing", "machine", "environment", "automatic", "prefer"],
    when: (app) => app.client.placement.get().machines.length > 1,
    run: openPlacement,
  },
  {
    id: "new.onBranch",
    name: (app) => {
      const branch = app.target()?.branch;
      return branch ? `New thread on ${branch}` : "";
    },
    terms: ["branch", "worktree", "same", "beside"],
    on: "thread",
    when: (app) => newPage(app) === null && app.target()?.branch != null,
    run: (app) => {
      const row = app.target();
      if (!row) return;
      app.push(
        createNewThread(app, {
          folder: folder(),
          project: projectOf(app, row),
          workspace:
            row.worktree === null
              ? null
              : { kind: "existing", path: row.worktree, branch: row.branch },
        }),
      );
    },
  },
  {
    id: "new.several",
    name: "Send to several models",
    terms: ["multiple", "compare", "models"],
    when: (app) => newPage(app) !== null,
    run: (app) => newPage(app)?.chooseSeveral(),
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
    name: (app) =>
      newPage(app) && app.settings().enterInBox === "line" ? "Start it and write the next one" : "",
    keys: ["ctrl+s"],
    where: ["new-thread"],
    hint: "start, next one",
    help: "start, then write another",
    // In an empty box the key brings back what was put aside, as in a thread.
    when: (app) =>
      newPage(app)?.stashBox()?.isEmpty() !== true || app.client.stash.get().length === 0,
    run: (app) => newPage(app)?.startAnother(),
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
  {
    // It only has a key, Enter, when a setting gives it to new lines.
    id: "box.enterLine",
    keys: [],
    where: ["conversation:write", "new-thread"],
    run: (app) => {
      const line = app.page().line?.();
      if (line) line.change(newLine(line.state));
    },
  },
];
