/** The other folders a project works in: repositories inside it that T3 finds, and those that were added. */
import type { Repository } from "../../client/areas/repositories/types.ts";
import type { Project } from "../../client/types.ts";
import { shortFolder } from "../terminal/list.ts";
import { whenBack } from "../back.ts";
import type { App, PickRow } from "../types.ts";
import { pickFolder } from "./add.ts";

const STATES: Readonly<Record<Repository["state"], string>> = {
  repository: "",
  plain: "no Git",
  missing: "not on the disk",
};

export function openFolders(app: App, project: Project): void {
  const { environmentId, id, title } = project;
  const { client } = app;
  let all: ReadonlyArray<Repository> = [];
  let words = "Loading";
  const load = () =>
    void client.repositories({ environmentId, projectId: id }).then((found) => {
      if (found.ok) all = found.repositories;
      words = found.ok ? "" : found.message;
      app.redraw("data");
    });
  load();
  const stop = whenBack(app, environmentId, load);
  const remove = ({ name, path }: Repository) =>
    app.open({
      kind: "choose",
      title: `Take ${name} out of ${title}?`,
      text: "The folder stays on the disk. New threads no longer work in it.",
      answers: [
        {
          key: "y",
          label: "Take it out",
          run: () =>
            void app.act(() => client.removeRepository(environmentId, id, path), {
              say: `${name} is no longer part of ${title}. ^Z undoes`,
              undo: () => client.addRepository(environmentId, id, path),
            }),
        },
        { key: "n", label: "Leave it", run: () => {} },
      ],
    });
  const add = () =>
    pickFolder(app, environmentId, `Add a folder to ${title}`, (path) => {
      const isHere = app.here();
      void app
        .act(() => client.addRepository(environmentId, id, path), {
          say: `${title} works in it from the next thread on.`,
        })
        .then((done) => done && isHere() && openFolders(app, project));
    });
  app.open({
    kind: "pick",
    title: `Repositories of ${title}`,
    closed: stop,
    placeholder: "Type to filter",
    enter: "change",
    rows: (query): ReadonlyArray<PickRow> => [
      ...all
        .filter(({ name, path }) =>
          `${name} ${path}`.toLowerCase().includes(query.trim().toLowerCase()),
        )
        .map((repository) => ({
          key: repository.path,
          title: repository.name,
          note: shortFolder(repository.path),
          right: STATES[repository.state] || (repository.found ? "found in the project" : "added"),
          run: () =>
            repository.found
              ? app.fail("T3 found it inside the project, so it always belongs to it.")
              : remove(repository),
        })),
      { key: "add", title: "Add a folder", note: words, run: add },
    ],
  });
}
