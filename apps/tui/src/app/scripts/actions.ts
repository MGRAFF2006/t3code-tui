import { projectPage, targetProject } from "../projects/target.ts";
import type { Action, App } from "../types.ts";
import { createScriptsPage, type ScriptsPage } from "./page.ts";

const pageOf = (app: App): ScriptsPage | null => {
  const page = app.page();
  return page.places().includes("scripts") ? (page as ScriptsPage) : null;
};
const HERE = ["scripts"];
/** Dim with what the page says about its rights. */
const unlocked = (app: App, possible: boolean) =>
  possible && (pageOf(app)?.scripts.get().locked ?? true);
const move = (id: string, by: 1 | -1): Action => ({
  id: `script.${id}`,
  name: `Move ${id}`,
  keys: [by < 0 ? "shift+up" : "shift+down"],
  shown: by < 0 ? "Shift+↑" : "Shift+↓",
  where: HERE,
  on: "script",
  ...(by < 0 && { help: "change the order", helpKeys: "Shift+↑↓" }),
  when: (app) => unlocked(app, pageOf(app)?.canMove(by) === true),
  run: (app) => pageOf(app)?.shift(by),
});

export const scriptActions: ReadonlyArray<Action> = [
  {
    id: "scripts.open",
    name: (app) => {
      const project = targetProject(app);
      return project && !projectPage(app) ? `Project scripts: ${project.title}` : "Project scripts";
    },
    terms: ["take over", "actions", "commands", "t3.json", "import", "setup script", "run"],
    on: "project",
    when: (app) => pageOf(app) === null && targetProject(app) !== null,
    run: (app) => {
      const project = targetProject(app);
      if (project) app.push(createScriptsPage(app, project));
    },
  },
  {
    id: "script.new",
    name: "New script",
    on: "scripts",
    where: HERE,
    when: (app) => unlocked(app, pageOf(app) !== null),
    run: (app) => pageOf(app)?.create(),
  },
  {
    id: "script.remove",
    name: "Remove script",
    keys: ["x"],
    where: HERE,
    on: "script",
    danger: true,
    hint: "remove",
    help: "remove the script",
    when: (app) => unlocked(app, pageOf(app)?.script() != null),
    run: (app) => pageOf(app)?.remove(),
  },
  move("up", -1),
  move("down", 1),
  {
    id: "script.copy",
    name: "Copy its command",
    keys: ["c"],
    where: HERE,
    on: "script",
    help: "copy the command",
    when: (app) => pageOf(app) !== null,
    run: (app) => pageOf(app)?.moves?.copy?.(),
  },
  {
    id: "scripts.machine",
    name: "Use the scripts of the machine",
    terms: ["inherit", "default", "reset"],
    on: "scripts",
    where: HERE,
    when: (app) => unlocked(app, pageOf(app)?.scripts.get().own === true),
    run: (app) => pageOf(app)?.useMachines(),
  },
];
