/** Stands in place of the new thread while there is no project, because an agent needs a folder to work in. */
import * as NodeOS from "node:os";
import type { Project } from "../../client/types.ts";
import { addFolder, openAdd } from "../projects/add.ts";
import { awaited, isWaiting, silence } from "../connect/silent.ts";
import { type Choice, createChoices } from "../shell/choices.ts";
import { shortFolder } from "../terminal/list.ts";
import type { App, Page } from "../types.ts";
import { createNewThread } from "./page.ts";
import { scratchProject } from "./project.ts";

const another = (app: App): Choice => ({
  label: "Another machine",
  note: "if your work is there",
  run: () => app.table.run("connect.machine"),
});

export function createFirstProject(app: App, folder: string | null): Page {
  let stop = () => {};
  let isDone = false;
  const before = new Set(app.overview().hosts.map(({ environmentId }) => environmentId));
  const connected = () => app.overview().hosts.filter(({ phase }) => phase === "connected");
  /** On to the thread itself. A project can also come from another app meanwhile. */
  const goOn = (project: Project) => {
    if (isDone) return;
    isDone = true;
    const isInFront = app.page() === page;
    app.leave(page);
    if (isInFront) app.push(createNewThread(app, { folder, project }));
  };

  const choices = (): ReadonlyArray<Choice> => {
    const hosts = connected();
    const first = hosts[0];
    const silent = silence(app);
    if (silent)
      return [
        { label: silent.more, note: "what is known about it", run: silent.look },
        another(app),
      ];
    if (!first || app.overview().freshness !== "live") return [];
    const here = hosts.find(({ local }) => local);
    // Everything a person has is no project.
    const isOne = folder !== null && folder !== "/" && folder !== NodeOS.homedir();
    return [
      ...(here && isOne
        ? [
            {
              label: `Use ${shortFolder(folder)}`,
              note: "the folder you started in",
              run: () => addFolder(app, here.environmentId, folder, goOn),
            },
          ]
        : []),
      {
        label: "Add another one",
        note: "a folder, a new one, or a repository to clone",
        run: () => openAdd(app, goOn),
      },
      {
        label: "Go without",
        note: "T3 makes a folder for the thread",
        run: () =>
          void scratchProject(app, (here ?? first).environmentId).then(
            (project) => project && goOn(project),
          ),
      },
      another(app),
    ];
  };

  const page: Page = {
    ...createChoices(app, {
      key: "first-project",
      title: "New thread",
      heading: () => silence(app)?.heading ?? "Add a project first",
      text: () => {
        const { freshness } = app.overview();
        const silent = silence(app);
        if (silent) return silent.text;
        if (connected().length === 0)
          return `Connecting to ${awaited(app)?.label ?? "your machine"}`;
        return freshness === "live"
          ? "A project is a folder on your machine that the agent works in."
          : "Looking for your projects";
      },
      choices,
    }),
    takesProject: goOn,
    ticking: () => isWaiting(app),
    close: () => {
      isDone = true;
      stop();
    },
  };
  stop = app.client.overview.subscribe(() => {
    const project = app.overview().projects.find(({ scratch, archived }) => !scratch && !archived);
    // Whoever connected another machine from here has their work in the list.
    if (project && !before.has(project.environmentId)) app.leave(page);
    else if (project && app.isFree()) app.anyway(() => goOn(project));
    else app.redraw("data");
  });
  return page;
}
