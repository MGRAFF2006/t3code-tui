/** What can be done with a project, on its page and for the thread that is open. */
import type { Project, ThreadRow } from "../../client/types.ts";
import { openHere } from "../browse.ts";
import { count } from "../format.ts";
import { createSettingsPage } from "../preferences/page.ts";
import { projectOf } from "../new-thread/project.ts";
import { needing } from "../rights.ts";
import { OPEN_ALREADY } from "../open-already.ts";
import type { Action, App, Possible } from "../types.ts";
import { openAdd } from "./add.ts";
import { cloningOf } from "./clones.ts";
import { openFolders } from "./folders.ts";
import { folderHint } from "./names.ts";
import { createProjects } from "./page.ts";
import { keyOf, projectPage, targetProject } from "./target.ts";
import { openMove } from "./workspace.ts";
import { createWorktrees, type WorktreePage } from "./worktrees.ts";

const HERE = ["projects"];

const worktrees = (app: App): WorktreePage | null => {
  const page = app.page();
  return page.places().includes("worktrees") ? (page as WorktreePage) : null;
};

/** In Ctrl+K the name says which project it is about. On its page the bar does. */
const named = (words: string) => (app: App) => {
  const project = targetProject(app);
  if (project === null || projectPage(app)) return project === null ? "" : words;
  const folder = folderHint(app, project);
  return `${words}: ${project.title}${folder === undefined ? "" : `, ${folder}`}`;
};
const reachable = (app: App): Possible => {
  const project = targetProject(app);
  if (!project) return false;
  const host = app.overview().hosts.find((each) => each.environmentId === project.environmentId);
  return host?.phase === "connected" || `${host?.label ?? "Its machine"} is not connected.`;
};
const withProject = (run: (app: App, project: Project) => void) => (app: App) => {
  const project = targetProject(app);
  if (project) run(app, project);
};
const update = (
  app: App,
  { environmentId, id }: Project,
  change: Parameters<App["client"]["updateProject"]>[2],
) => app.client.updateProject(environmentId, id, change);

function rename(app: App, project: Project): void {
  app.open({
    kind: "ask",
    title: "Rename project",
    placeholder: "The new name",
    text: project.title,
    enter: "rename",
    run: (text) => {
      const title = text.trim();
      if (title === "") return "A name cannot be empty.";
      if (title !== project.title)
        void app.act(() => update(app, project, { title }), {
          say: "Renamed. ^Z undoes",
          undo: () => update(app, project, { title: project.title }),
        });
      return null;
    },
  });
}

function pin(app: App, project: Project): void {
  void app.act(() => update(app, project, { pinned: !project.pinned }), {
    say: project.pinned ? "No longer pinned. ^Z undoes" : "Pinned. ^Z undoes",
    undo: () => update(app, project, { pinned: project.pinned }),
  });
}

function archive(app: App, project: Project): void {
  const { archived, title } = project;
  void app.act(() => update(app, project, { archived: !archived }), {
    say: archived
      ? `${title} is back. ^Z undoes`
      : `${title} is archived. Threads and files stay. ^Z undoes`,
    undo: () => update(app, project, { archived }),
  });
}

function remove(app: App, project: Project): void {
  const { environmentId, id, title, threads, archived } = project;
  const go = (what: "keep" | "delete") =>
    void app.act(() => app.client.removeProject(environmentId, id, { threads: what }), {
      say: `${title} is no longer in T3. Its files are still there.`,
      busy: `Removing ${title}`,
    });
  app.open({
    kind: "choose",
    title: `Remove ${title}?`,
    text:
      threads === 0
        ? "It leaves T3. Its files stay."
        : `T3 deletes ${threads === 1 ? "its thread" : `its ${count(threads, "thread")}`} with it, archived ones too. The files stay. This cannot be undone.`,
    answers: [
      ...(threads > 0 && !archived
        ? [
            {
              key: "a",
              label: "Archive it instead, which keeps the threads",
              run: () => archive(app, project),
            },
          ]
        : []),
      {
        key: "y",
        label: threads === 0 ? "Remove it" : `Remove it and delete ${count(threads, "thread")}`,
        run: () => go(threads === 0 ? "keep" : "delete"),
      },
      { key: "n", label: "Leave it", run: () => {} },
    ],
  });
}

function toProject(app: App, { ref, title }: ThreadRow): void {
  app.open({
    kind: "ask",
    title: "Turn thread into a project",
    about: "Its folder becomes the project. Other threads that work in it come along.",
    placeholder: "The name of the project",
    text: title,
    enter: "make it one",
    run: (text) => {
      const name = text.trim();
      if (name === "") return "A project needs a name.";
      void app
        .busy("Making a project", app.client.projectFromThread(ref, { title: name }))
        .then((made) => {
          if (made.ok) app.say(`${name} is a project now, and this thread belongs to it.`);
          else app.fail(made.message);
        });
      return null;
    },
  });
}

/** Among those of its machine and of its kind: pinned ones stay in front. */
function neighbours(app: App, project: Project): ReadonlyArray<Project> {
  return app
    .overview()
    .projects.filter(
      (each) =>
        !each.scratch &&
        each.environmentId === project.environmentId &&
        each.pinned === project.pinned &&
        each.archived === project.archived,
    );
}
const canMove = (by: 1 | -1) => (app: App) => {
  const project = projectPage(app)?.project();
  if (!project) return false;
  const all = neighbours(app, project);
  return all[all.findIndex(({ id }) => id === project.id) + by] !== undefined;
};
const moveBy = (by: 1 | -1) => (app: App) => {
  const page = projectPage(app);
  const project = page?.project();
  if (!page || !project) return;
  const all = neighbours(app, project);
  const at = all.findIndex(({ id }) => id === project.id);
  const before = by < 0 ? all[at - 1] : all[at + 2];
  // The bar goes along.
  page.mark(keyOf(project));
  void app.act(() => app.client.moveProject(project.environmentId, project.id, before?.id ?? null));
};

export const projectActions: ReadonlyArray<Action> = needing(
  {
    "project.rename": "orchestration:operate",
    "project.pin": "orchestration:operate",
    "project.archive": "orchestration:operate",
    "project.remove": "orchestration:operate",
    "project.folders": "orchestration:operate",
    "thread.workspace": "orchestration:operate",
    "thread.toProject": "orchestration:operate",
    "worktree.remove": "source-control:write",
  },
  [
    {
      id: "page.projects",
      name: "Projects",
      terms: ["folders", "repositories", "list", "archive"],
      when: (app) => projectPage(app) === null || OPEN_ALREADY,
      run: (app) => app.push(createProjects(app, targetProject(app))),
    },
    {
      id: "project.add",
      name: "Add project",
      terms: ["clone", "new project", "folder", "repository", "github", "create"],
      when: (app) =>
        app.overview().hosts.some((host) => host.phase === "connected") ||
        "No machine is connected.",
      run: (app) =>
        openAdd(app, (project) => {
          const page = projectPage(app);
          if (page) page.mark(keyOf(project));
          else if (app.page().takesProject) app.page().takesProject?.(project);
          else app.push(createProjects(app, project));
          app.redraw();
          // While it is cloned the status rule says how far it is.
          if (cloningOf(app, project.environmentId, project.id) === null)
            app.say(`${project.title} is a project now. ^N starts a thread in it.`);
        }),
    },
    {
      id: "project.rename",
      name: named("Rename project"),
      keys: ["r"],
      where: HERE,
      on: "project",
      help: "rename",
      when: reachable,
      run: withProject(rename),
    },
    {
      id: "project.pin",
      name: (app) => named(targetProject(app)?.pinned ? "Unpin project" : "Pin project")(app),
      terms: ["pin", "unpin", "top"],
      on: "project",
      when: reachable,
      run: withProject(pin),
    },
    {
      id: "project.archive",
      name: (app) =>
        named(targetProject(app)?.archived ? "Unarchive project" : "Archive project")(app),
      terms: ["archive", "unarchive", "hide", "restore", "bring back"],
      on: "project",
      when: reachable,
      run: withProject(archive),
    },
    {
      id: "project.settings",
      name: named("Project settings"),
      terms: ["preferences", "defaults", "model", "permissions"],
      on: "project",
      when: reachable,
      run: withProject((app, project) =>
        app.push(createSettingsPage(app, `project:${keyOf(project)}`)),
      ),
    },
    {
      id: "project.worktrees",
      name: named("Worktrees"),
      terms: ["clean", "remove", "branches"],
      on: "project",
      when: (app) => (targetProject(app)?.repository === false ? false : reachable(app)),
      run: withProject((app, project) => app.push(createWorktrees(app, project))),
    },
    {
      id: "worktree.threads",
      name: "Its threads",
      on: "worktree",
      when: (app) => worktrees(app)?.worktree() != null,
      run: (app) => worktrees(app)?.moves?.enter?.(),
    },
    {
      id: "worktree.copyPath",
      name: "Copy path",
      terms: ["folder"],
      on: "worktree",
      when: (app) => worktrees(app)?.worktree() != null,
      run: (app) => worktrees(app)?.moves?.copy?.(),
    },
    {
      id: "worktree.remove",
      name: "Remove worktree",
      danger: true,
      keys: ["x"],
      where: ["worktrees"],
      on: "worktree",
      hint: "remove",
      help: "remove the worktree",
      when: (app) => worktrees(app)?.worktree() != null,
      run: (app) => worktrees(app)?.remove(),
    },
    {
      id: "project.folders",
      name: named("Repositories of the project"),
      terms: ["folders", "submodules", "multi", "several"],
      on: "project",
      when: reachable,
      run: withProject(openFolders),
    },
    {
      id: "thread.workspace",
      name: "Change where this thread works",
      terms: ["move", "worktree", "checkout", "workspace", "local"],
      on: "thread",
      when: (app) => {
        const row = app.target();
        if (!row || targetProject(app) === null || projectPage(app)) return false;
        if (row.runningSince !== null) return "The agent is working. Stop it first with ^C ^C.";
        return reachable(app);
      },
      run: (app) => {
        const row = app.target();
        if (row) openMove(app, row);
      },
    },
    {
      id: "thread.toProject",
      name: "Turn thread into a project",
      terms: ["scratch", "no project", "folder"],
      on: "thread",
      when: (app) => projectOf(app, app.target())?.scratch === true,
      run: (app) => {
        const row = app.target();
        if (row) toProject(app, row);
      },
    },
    {
      id: "project.up",
      name: "Move up",
      keys: ["shift+up"],
      shown: "Shift+↑",
      where: HERE,
      on: "project",
      help: "change the order",
      helpKeys: "Shift+↑↓",
      when: canMove(-1),
      run: moveBy(-1),
    },
    {
      id: "project.down",
      name: "Move down",
      keys: ["shift+down"],
      shown: "Shift+↓",
      where: HERE,
      on: "project",
      when: canMove(1),
      run: moveBy(1),
    },
    {
      id: "project.openFolder",
      name: named("Open the project's folder"),
      terms: ["file manager", "finder", "explorer"],
      on: "project",
      when: (app) => {
        const project = targetProject(app);
        if (!project) return false;
        const host = app
          .overview()
          .hosts.find((each) => each.environmentId === project.environmentId);
        if (!host?.local)
          return "It is on another machine. “Copy the project's path” has its place.";
        return openHere() || "Nothing here can show a folder, such as over SSH.";
      },
      run: withProject((app, { path }) => void openHere(path, app)),
    },
    {
      id: "project.copyPath",
      name: named("Copy the project's path"),
      terms: ["folder"],
      on: "project",
      when: (app) => targetProject(app) !== null,
      run: withProject((app, { path }) => app.copy(path, "Path")),
    },
    {
      id: "project.remove",
      name: named("Remove project"),
      danger: true,
      terms: ["delete", "forget"],
      keys: ["x"],
      where: HERE,
      on: "project",
      help: "remove",
      when: reachable,
      run: withProject(remove),
    },
  ],
  (app) =>
    worktrees(app)?.environmentId ??
    targetProject(app)?.environmentId ??
    app.target()?.ref.environmentId,
);
