// oxlint-disable effecttsgo/global-timers, effecttsgo/crypto-random-uuid -- the edge between atoms and the interface
import {
  findExistingAddProject,
  resolveAddProjectPath,
} from "@t3tools/client-runtime/operations/projects";
import {
  inferProjectTitleFromPath,
  type UpdateProjectInput,
} from "@t3tools/client-runtime/state/projects";
import { type EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { act, type Asker, ask } from "../../ask.ts";
import { failure } from "../../errors.ts";
import { folderOf, NO_FOLDER, type Place } from "../../place.ts";
import type { ProjectArea, ProjectMade } from "./types.ts";

const ARRIVAL_MS = 10_000;

const LIMIT = 100;

export function createProjects(services: Asker): Omit<ProjectArea, "moveProject"> {
  const { atoms, registry } = services;
  const projectAt = (environmentId: EnvironmentId, projectId: ProjectId) =>
    registry.get(atoms.projects.projectAtom({ environmentId, projectId }));
  /** Resolves once the project is in the lists, so that a thread can start in it at once. */
  const listed = (environmentId: EnvironmentId, projectId: ProjectId) =>
    new Promise<ProjectMade>((resolve) => {
      const finish = () => {
        clearTimeout(limit);
        stop();
        resolve({ ok: true, projectId });
      };
      const limit = setTimeout(finish, ARRIVAL_MS);
      const stop = registry.subscribe(
        atoms.projects.projectAtom({ environmentId, projectId }),
        (project) => {
          if (project !== null) queueMicrotask(finish);
        },
      );
      if (projectAt(environmentId, projectId) !== null) finish();
    });
  const make = async (environmentId: EnvironmentId, path: string): Promise<ProjectMade> => {
    const platform = registry.get(atoms.server.configValueAtom(environmentId))?.environment.platform
      .os;
    const resolved = resolveAddProjectPath({
      rawPath: path,
      currentProjectCwd: null,
      platform: platform ?? "linux",
    });
    if (!resolved.ok) return failure(resolved.error);
    const known = findExistingAddProject({
      projects: registry.get(atoms.projects.projectsAtom),
      environmentId,
      path: resolved.path,
    });
    if (known) return { ok: true, projectId: known.id };
    const projectId = ProjectId.make(crypto.randomUUID());
    const made = await ask(
      services,
      atoms.projectCommands.create,
      environmentId,
      {
        projectId,
        title: inferProjectTitleFromPath(resolved.path),
        workspaceRoot: resolved.path,
        createWorkspaceRootIfMissing: false,
      },
      "This folder could not be added. It may not be there, or it belongs to another project.",
    );
    return made.ok ? listed(environmentId, projectId) : made;
  };
  const update = (
    environmentId: EnvironmentId,
    projectId: ProjectId,
    change: Omit<UpdateProjectInput, "projectId">,
  ) =>
    act(
      services,
      atoms.projectCommands.update,
      environmentId,
      { projectId, ...change },
      "The project could not be changed.",
    );

  return {
    addProject: make,
    createProject: async (environmentId, { parent, name }) => {
      const title = name.trim();
      if (title === "") return failure("A project needs a name.");
      if (parent === null) {
        const made = await ask(
          services,
          atoms.projectCommands.createNew,
          environmentId,
          { name: title },
          "The project could not be created.",
        );
        return made.ok ? listed(environmentId, made.value.projectId) : made;
      }
      if (/[\\/]/u.test(title)) return failure("The name of a folder has no slashes in it.");
      const projectId = ProjectId.make(crypto.randomUUID());
      const workspaceRoot = `${parent.replace(/[\\/]+$/u, "")}/${title}`;
      const there = await ask(
        services,
        atoms.requests.browse,
        environmentId,
        { partialPath: `${workspaceRoot}/` },
        "",
      );
      if (there.ok) return failure(`${workspaceRoot} is there already. Add it instead.`);
      const made = await ask(
        services,
        atoms.projectCommands.create,
        environmentId,
        { projectId, title, workspaceRoot, createWorkspaceRootIfMissing: true },
        "The project could not be created.",
      );
      if (!made.ok) return made;
      const repository = await act(
        services,
        atoms.vcs.init,
        environmentId,
        { cwd: made.value.workspaceRoot },
        "The project is there, but Git could not start in it.",
      );
      return repository.ok ? listed(environmentId, projectId) : repository;
    },
    findFolders: async (environmentId, path) => {
      const partialPath = path.trim() === "" ? "~/" : path.trim();
      const found = await ask(
        services,
        atoms.requests.browse,
        environmentId,
        { partialPath },
        "This folder could not be read.",
      );
      if (!found.ok) return found;
      // Whether they are repositories is only a hint, so its failure does not matter.
      const scanned = await ask(
        services,
        atoms.requests.scanFolders,
        environmentId,
        { workspaceRoot: found.value.parentPath },
        "",
      );
      const repositories = new Set(
        scanned.ok
          ? scanned.value.folders.flatMap((folder) =>
              folder.isGitRepository && folder.source === "child" ? [folder.path] : [],
            )
          : [],
      );
      return {
        ok: true,
        folders: found.value.entries.map(({ name, fullPath }) => ({
          name,
          path: fullPath,
          repository: repositories.has(fullPath),
        })),
      };
    },
    updateProject: async (environmentId, projectId, { title, pinned, archived }) =>
      title?.trim() === ""
        ? failure("A project needs a name.")
        : update(environmentId, projectId, {
            ...(title === undefined ? {} : { title: title.trim() }),
            ...(pinned === undefined ? {} : { pinned }),
            ...(archived === undefined ? {} : { archived }),
          }),
    removeProject: async (environmentId, projectId, { threads }) => {
      const removed = await act(
        services,
        atoms.projectCommands.delete,
        environmentId,
        { projectId, ...(threads === "delete" ? { force: true } : {}) },
        "The project could not be removed.",
      );
      return removed.ok || threads === "delete" || !/not empty|force/iu.test(removed.message)
        ? removed
        : failure("T3 deletes the threads of a project with it. Archive the project to keep them.");
    },
    projectFromThread: async ({ environmentId, threadId }, { title }) => {
      const made = await ask(
        services,
        atoms.projectCommands.createFromThread,
        environmentId,
        { threadId },
        "This folder could not become a project.",
      );
      if (!made.ok) return made;
      const { projectId } = made.value;
      await listed(environmentId, projectId);
      if (title.trim() !== "") {
        const named = await update(environmentId, projectId, { title: title.trim() });
        if (!named.ok) return named;
      }
      return { ok: true, projectId };
    },
    branches: async (
      where: EnvironmentId | Place,
      projectOrQuery?: ProjectId | string,
      queryOfProject?: string,
    ) => {
      const place =
        typeof where === "string"
          ? { environmentId: where, projectId: projectOrQuery as ProjectId }
          : where;
      const query = typeof where === "string" ? queryOfProject : projectOrQuery;
      const { environmentId } = place;
      const cwd = folderOf(services, place)?.cwd;
      if (cwd === undefined) return failure(NO_FOLDER);
      const listed = await ask(
        services,
        atoms.readRefs,
        environmentId,
        {
          cwd,
          limit: LIMIT,
          ...(query?.trim() ? { query: query.trim(), includeMatchingRemoteRefs: true } : {}),
        },
        "The branches of this project could not be read.",
      );
      if (!listed.ok) return listed;
      return {
        ok: true,
        isRepository: listed.value.isRepo,
        branches: listed.value.refs.map((ref) => ({
          name: ref.name,
          current: ref.current,
          isDefault: ref.isDefault,
          remote: ref.isRemote === true,
          worktree: ref.worktreePath,
        })),
      };
    },
    scratch: async (environmentId) => {
      const opened = await ask(
        services,
        atoms.projectCommands.openScratch,
        environmentId,
        {},
        "The Scratch project could not be opened.",
      );
      return opened.ok ? { ok: true, projectId: opened.value.id } : opened;
    },
  };
}
