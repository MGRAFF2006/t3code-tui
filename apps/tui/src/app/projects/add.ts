/** One line for every way to a project: a folder that is there, a new one, or a repository to clone. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { FoundRepository } from "../../client/areas/clone/types.ts";
import type { FolderChoice, ProjectMade } from "../../client/areas/projects/types.ts";
import type { Host, Project } from "../../client/types.ts";
import { bold, quiet } from "../../ui/blocks/text.ts";
import type { App, PickRow } from "../types.ts";
import { shortFolder } from "../terminal/list.ts";
import { startClone } from "./clones.ts";
import { asAnswer } from "../../origin.ts";

const LOOK_AFTER_MS = 250;
type Asked<A> = { readonly state: "asked" } | { readonly state: "there"; readonly found: A };

const ADDRESS = /^(?:https?:\/\/|ssh:\/\/|git@|git:\/\/)\S+$/u;
const OWNER_NAME = /^[\w.-]+\/[\w.-]+$/u;
const isPath = (text: string) => /^(?:~|\/|\.{1,2}\/|[a-z]:[\\/])/iu.test(text);
const folderPart = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

/** Where most of the projects of a machine are. New ones are usually beside them. */
function usualFolder(projects: ReadonlyArray<Project>): string | null {
  const counts = new Map<string, number>();
  for (const { path } of projects)
    counts.set(folderPart(path), (counts.get(folderPart(path)) ?? 0) + 1);
  return [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** With one machine there is nothing to ask. */
export function withMachine(app: App, title: string, use: (host: Host) => void): void {
  const hosts = app.overview().hosts.filter((host) => host.phase === "connected");
  if (hosts.length === 0) app.fail("No machine is connected.");
  else if (hosts.length === 1) use(hosts[0]!);
  else
    app.open({
      kind: "choose",
      title,
      answers: hosts.slice(0, 9).map((host, index) => ({
        key: String(index + 1),
        label: host.label,
        run: () => use(host),
      })),
    });
}

/** It can arrive long after it was asked for. `isHere`: the person is still where they asked. */
type Made = (project: Project, isHere: () => boolean) => void;
type Goal =
  | { readonly kind: "project"; readonly made: Made }
  /** Only a folder that is there. */
  | { readonly kind: "folder"; readonly title: string; readonly use: (path: string) => void };

/** A project that was just made can arrive a moment after the answer. */
export function whenListed(
  app: App,
  environmentId: EnvironmentId,
  id: Project["id"],
  made: (project: Project) => void,
): void {
  let stop = () => {};
  const look = () => {
    const project = app
      .overview()
      .projects.find((each) => each.id === id && each.environmentId === environmentId);
    if (!project) return;
    stop();
    made(project);
  };
  stop = app.client.overview.subscribe(asAnswer(look));
  look();
}

function openOn(app: App, environmentId: EnvironmentId, goal: Goal): void {
  const { client } = app;
  const onlyFolders = goal.kind === "folder";
  const made = goal.kind === "project" ? goal.made : () => {};
  const own = () =>
    app
      .overview()
      .projects.filter((project) => project.environmentId === environmentId && !project.scratch);
  const usual = usualFolder(own());
  const folders = new Map<string, Asked<ReadonlyArray<FolderChoice>>>();
  const repositories = new Map<string, Asked<ReadonlyArray<FoundRepository>>>();
  let problem: string | null = null;
  let stopWaiting = () => {};
  let waitingFor = "";
  let isOpen = false;

  const listed = (path: string): ReadonlyArray<FolderChoice> => {
    const known = folders.get(path);
    if (known) return known.state === "there" ? known.found : [];
    folders.set(path, { state: "asked" });
    void client.findFolders(environmentId, path).then((answer) => {
      problem = answer.ok ? null : answer.message;
      folders.set(path, { state: "there", found: answer.ok ? answer.folders : [] });
      app.redraw("data");
    });
    return [];
  };
  const looked = (name: string): Asked<ReadonlyArray<FoundRepository>> => {
    const known = repositories.get(name);
    if (known) return known;
    if (waitingFor !== name) {
      waitingFor = name;
      stopWaiting();
      stopWaiting = app.clock.later(LOOK_AFTER_MS, () => {
        repositories.set(name, { state: "asked" });
        void client.findRepositories(environmentId, name).then((answer) => {
          repositories.set(name, { state: "there", found: answer.ok ? answer.repositories : [] });
          app.redraw("data");
        });
      });
    }
    return { state: "asked" };
  };

  const use = (id: Project["id"], isHere: () => boolean) =>
    whenListed(app, environmentId, id, (project) => made(project, isHere));
  const make = (words: string, work: Promise<ProjectMade>) => {
    const isHere = app.here();
    void app.busy(words, work).then((done) => {
      if (done.ok) use(done.projectId, isHere);
      else {
        // What was typed is there again, to be put right.
        if (isHere() && app.isFree()) show(typedLast);
        app.fail(done.message);
      }
    });
  };
  const add = (path: string) =>
    goal.kind === "folder"
      ? goal.use(path)
      : make("Adding the project", client.addProject(environmentId, path));
  const create = (parent: string | null, name: string) =>
    make(`Creating ${name}`, client.createProject(environmentId, { parent, name }));
  const clone = (url: string) => {
    const isHere = app.here();
    startClone(app, environmentId, url, (id) => use(id, isHere));
  };

  const known = (path: string) => own().find((project) => project.path === path);
  const folderRow = (folder: FolderChoice, inside: string): PickRow => {
    const project = onlyFolders ? undefined : known(folder.path);
    const goesIn = !folder.repository && !project;
    return {
      key: `folder:${folder.path}`,
      title: `${inside}${folder.name}${goesIn ? "/" : ""}`,
      path: true,
      right: project
        ? project.archived
          ? "a project, archived"
          : "a project already"
        : folder.repository
          ? "repository"
          : "folder",
      run: () => {
        const isHere = app.here();
        if (goesIn) show(`${inside}${folder.name}/`);
        else if (project?.archived)
          void app
            .act(() => client.updateProject(environmentId, project.id, { archived: false }))
            .then((done) => done && made(project, isHere));
        else if (project) made(project, isHere);
        else add(folder.path);
      },
    };
  };
  const cloneRow = (url: string, title: string, right: string): PickRow => ({
    key: `clone:${url}`,
    title: `Clone ${title}`,
    right,
    run: () => clone(url),
  });

  const pathRows = (path: string): ReadonlyArray<PickRow> => {
    const inside = folderPart(path);
    if (inside === "") return [];
    const rest = path.slice(inside.length);
    const all = listed(inside);
    const wanted = rest.toLowerCase();
    const fitting = all
      .filter(({ name }) => name.toLowerCase().includes(wanted))
      .toSorted(
        (a, b) =>
          Number(!a.name.toLowerCase().startsWith(wanted)) -
          Number(!b.name.toLowerCase().startsWith(wanted)),
      );
    const isTop = /^(?:~|[a-z]:)?[\\/]$/iu.test(inside);
    const isThere = folders.get(inside)?.state === "there" && problem === null;
    return [
      ...fitting.map((folder) => folderRow(folder, inside)),
      // Last, so that a second Enter meant for the folder above does not take all of this one.
      ...(rest === "" && !isTop && isThere
        ? [
            {
              key: "this",
              title: `Use ${inside.slice(0, -1)}`,
              path: true,
              right: "this folder",
              run: () => add(inside.slice(0, -1)),
            },
          ]
        : []),
      ...(!onlyFolders && rest !== "" && isThere && !all.some(({ name }) => name === rest)
        ? [
            {
              key: "new",
              title: `New folder ${path}`,
              path: true,
              right: "new project",
              run: () => create(inside.slice(0, -1) || "/", rest),
            },
          ]
        : []),
    ];
  };

  let typedLast = "";
  const rows = (query: string): ReadonlyArray<PickRow> => {
    typedLast = query;
    const typed = query.trim();
    if (!onlyFolders && ADDRESS.test(typed)) return [cloneRow(typed, typed, "repository")];
    if (typed === "~") return pathRows("~/");
    if (isPath(typed)) return pathRows(typed);
    if (!onlyFolders && OWNER_NAME.test(typed)) {
      const answer = looked(typed);
      const found = answer.state === "there" ? answer.found : [];
      return [
        ...found.map(({ name, provider, url }) => cloneRow(url, name, provider)),
        ...(found.length === 0
          ? [cloneRow(typed, typed, answer.state === "asked" ? "looking" : "not found, try it")]
          : []),
      ];
    }
    const word = typed.toLowerCase();
    // Without a path it is about what lies beside the other projects.
    const near = usual === null ? [] : listed(usual);
    return [
      ...near
        .filter((folder) => folder.name.toLowerCase().includes(word))
        .filter(
          (folder) => typed !== "" || (folder.repository && (onlyFolders || !known(folder.path))),
        )
        .map((folder) => ({
          ...folderRow(folder, usual!),
          title: folder.name,
          note: shortFolder(usual!),
        })),
      ...(typed === ""
        ? [{ key: "home", title: "~/", right: "folder", run: () => show("~/") }]
        : onlyFolders || typed.includes("/")
          ? []
          : [
              {
                key: "new",
                title: `New project ${typed}`,
                right: "in a new folder",
                run: () => create(null, typed),
              },
            ]),
    ];
  };

  const host = app.overview().hosts.find((each) => each.environmentId === environmentId);
  const show = (text: string) => {
    if (isOpen) app.closeSheets();
    isOpen = true;
    app.open({
      kind: "pick",
      title: [
        bold(goal.kind === "folder" ? goal.title : "Add project"),
        ...(app.overview().hosts.length > 1 && host ? [quiet(`  on ${host.label}`)] : []),
      ],
      placeholder: onlyFolders
        ? "The path of a folder"
        : "A folder, a new name, owner/name or an address to clone",
      text,
      enter: "choose",
      long: true,
      get empty() {
        return problem ?? "No folder begins like that.";
      },
      rows,
      closed: () => {
        isOpen = false;
        stopWaiting();
      },
    });
  };
  show("");
}

/** Adds one folder without asking for it. */
export function addFolder(
  app: App,
  environmentId: EnvironmentId,
  path: string,
  made: (project: Project) => void,
): void {
  void app.busy("Adding the project", app.client.addProject(environmentId, path)).then((done) => {
    if (done.ok) whenListed(app, environmentId, done.projectId, made);
    else app.fail(done.message);
  });
}

export const openAdd = (app: App, made: Made): void =>
  withMachine(app, "Add a project on which machine?", (host) =>
    openOn(app, host.environmentId, { kind: "project", made }),
  );

export const pickFolder = (
  app: App,
  environmentId: EnvironmentId,
  title: string,
  use: (path: string) => void,
): void => openOn(app, environmentId, { kind: "folder", title, use });
