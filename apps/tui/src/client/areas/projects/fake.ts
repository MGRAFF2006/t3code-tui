import { type EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import type { Failure, Project, Result, ThreadRef } from "../../types.ts";
import type { Place } from "../../place.ts";
import type { Branch, ProjectArea } from "./types.ts";

const branch = (name: string, rest: Partial<Branch> = {}): Branch => ({
  name,
  current: false,
  isDefault: false,
  remote: false,
  worktree: null,
  ...rest,
});
const BRANCHES = [
  branch("main", { current: true, isDefault: true }),
  branch("feat/penalty-keys", { worktree: "/home/mathis/.t3/worktrees/scoreboard/penalty-keys" }),
  branch("fix/golden-score"),
  branch("origin/release-2027", { remote: true }),
];

const HOME = "/home/mathis";
/** Folders to complete a path with. A folder with `.git` behind it is a repository. */
const FOLDERS = [
  "Documents",
  "Documents/Verein",
  "Projects",
  "Projects/homelab/.git",
  "Projects/judo-club-site/.git",
  "Projects/kamera-tests",
  "Projects/scoreboard/.git",
  "Projects/siegerliste/.git",
].map((path) => `${HOME}/${path}`);

export interface FakeProjectWorld {
  readonly projects: () => ReadonlyArray<Project>;
  readonly set: (projects: ReadonlyArray<Project>) => void;
  /** Its threads leave with a project. */
  readonly dropThreads: (id: ProjectId) => void;
  readonly threadOf: (
    ref: ThreadRef,
  ) => { readonly projectId: ProjectId; readonly move: (to: Project) => void } | null;
}

export function fakeProjectArea(simulation: Simulation, world: FakeProjectWorld): ProjectArea {
  const { projects, set } = world;
  const GONE = "This project is not on that machine any more.";
  const add = (environmentId: EnvironmentId, path: string, rest: Partial<Project> = {}) => {
    const known = projects().find(
      (project) => project.environmentId === environmentId && project.path === path,
    );
    if (known) return known;
    const title = path.split("/").at(-1)!;
    const made: Project = {
      environmentId,
      id: ProjectId.make(`fake-project-${projects().length + 1}`),
      title,
      path,
      scratch: false,
      pinned: false,
      archived: false,
      threads: 0,
      repository: FOLDERS.includes(`${path}/.git`),
      ...rest,
    };
    set([...projects(), made]);
    return made;
  };
  const change = (
    action: string,
    environmentId: EnvironmentId,
    id: ProjectId,
    work: (project: Project) => Failure | void,
  ): Promise<Result> =>
    simulation.act(action, environmentId, () => {
      const project = projects().find(
        (candidate) => candidate.id === id && candidate.environmentId === environmentId,
      );
      return project ? (work(project) ?? { ok: true as const }) : fail(GONE);
    });
  const put = (next: Project) =>
    set(
      projects()
        .map((project) => (project.id === next.id ? next : project))
        .toSorted((left, right) => Number(right.pinned) - Number(left.pinned)),
    );

  return {
    branches: (
      where: EnvironmentId | Place,
      projectOrQuery?: ProjectId | string,
      queryOfProject?: string,
    ) => {
      const environmentId = typeof where === "string" ? where : where.environmentId;
      const query = (typeof where === "string" ? queryOfProject : projectOrQuery) ?? "";
      const projectId =
        typeof where === "string"
          ? projectOrQuery!
          : "threadId" in where
            ? (world.threadOf(where)?.projectId ?? "")
            : where.projectId;
      return simulation.act("branches", environmentId, () =>
        projects().some((project) => project.id === projectId)
          ? {
              ok: true as const,
              isRepository: !projectId.startsWith("scratch"),
              branches: projectId.startsWith("scratch")
                ? []
                : BRANCHES.filter(({ name }) => name.includes(query.trim())),
            }
          : fail(GONE),
      );
    },
    scratch: (environmentId) =>
      simulation.act("scratch", environmentId, () => {
        const known = projects().find(
          (project) => project.scratch && project.environmentId === environmentId,
        );
        const { id } =
          known ??
          add(environmentId, "/home/mathis/.t3/scratch", {
            id: ProjectId.make(`scratch-${environmentId}`),
            title: "No project",
            scratch: true,
          });
        return { ok: true as const, projectId: id };
      }),
    addProject: (environmentId, typed) =>
      simulation.act("addProject", environmentId, () => {
        const path = typed.trim().replace(/^~/u, HOME).replace(/\/$/u, "");
        return FOLDERS.some((folder) => folder === path || folder.startsWith(`${path}/`))
          ? { ok: true as const, projectId: add(environmentId, path).id }
          : fail(`There is no folder ${path}.`);
      }),
    createProject: (environmentId, { parent, name }) =>
      simulation.act("createProject", environmentId, () => {
        if (name.trim() === "") return fail("A project needs a name.");
        const path = `${(parent ?? `${HOME}/Projects`).replace(/\/$/u, "")}/${name.trim()}`;
        if (parent !== null && FOLDERS.some((folder) => folder.startsWith(path)))
          return fail(`${path} is there already. Add it instead.`);
        return {
          ok: true as const,
          projectId: add(environmentId, path, { repository: true }).id,
        };
      }),
    findFolders: (environmentId, typed) =>
      simulation.act("findFolders", environmentId, () => {
        const path = (typed.trim() === "" ? "~/" : typed.trim()).replace(/^~/u, HOME);
        const cut = path.lastIndexOf("/") + 1;
        const [parent, begun] = [path.slice(0, cut), path.slice(cut).toLowerCase()];
        const names = new Set(
          FOLDERS.flatMap((folder) =>
            folder.startsWith(parent) ? [folder.slice(cut).split("/", 1)[0]!] : [],
          ),
        );
        return {
          ok: true as const,
          folders: [...names]
            .filter((name) => name !== ".git" && name.toLowerCase().startsWith(begun))
            .map((name) => ({
              name,
              path: `${parent}${name}`,
              repository: FOLDERS.includes(`${parent}${name}/.git`),
            })),
        };
      }),
    updateProject: (environmentId, id, { title, ...rest }) =>
      change("updateProject", environmentId, id, (project) => {
        if (title?.trim() === "") return fail("A project needs a name.");
        put({ ...project, ...rest, ...(title === undefined ? {} : { title: title.trim() }) });
      }),
    moveProject: (environmentId, id, before) =>
      change("moveProject", environmentId, id, (project) => {
        const others = projects().filter((candidate) => candidate.id !== id);
        const at = others.findIndex((candidate) => candidate.id === before);
        set(others.toSpliced(at < 0 ? others.length : at, 0, project));
      }),
    removeProject: (environmentId, id, { threads }) =>
      change("removeProject", environmentId, id, (project) => {
        if (threads === "keep" && project.threads > 0)
          return fail(
            "T3 deletes the threads of a project with it. Archive the project to keep them.",
          );
        world.dropThreads(id);
        set(projects().filter((candidate) => candidate.id !== id));
      }),
    projectFromThread: (ref, { title }) =>
      simulation.act("projectFromThread", ref.environmentId, () => {
        const thread = world.threadOf(ref);
        if (!thread?.projectId.startsWith("scratch"))
          return fail("Only a No project thread with its own folder can become a project.");
        const slug = (title.trim() || "new-project").toLowerCase().replaceAll(/\s+/gu, "-");
        const made = add(ref.environmentId, `${HOME}/.t3/scratch/${slug}`, {
          title: title.trim() || slug,
        });
        thread.move(made);
        return { ok: true as const, projectId: made.id };
      }),
  };
}
