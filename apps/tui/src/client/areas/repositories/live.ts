import type { UpdateProjectInput } from "@t3tools/client-runtime/state/projects";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { act, ask, type Asker } from "../../ask.ts";
import { failure } from "../../errors.ts";
import { folderOf, NO_FOLDER } from "../../place.ts";
import type { Repository, RepositoryArea } from "./types.ts";

const STATES = { git: "repository", plain: "plain", missing: "missing" } as const;

export function createRepositories(services: Asker): RepositoryArea {
  const { atoms } = services;
  const { requests } = atoms;
  const read = (environmentId: EnvironmentId, projectId: ProjectId) =>
    ask(
      services,
      requests.listFolders,
      environmentId,
      { projectId },
      "The repositories of this project could not be read.",
    );
  const change = (
    environmentId: EnvironmentId,
    input: Pick<UpdateProjectInput, "projectId" | "trackFolders" | "untrackFolders">,
  ) =>
    act(
      services,
      atoms.projectCommands.update,
      environmentId,
      input,
      "The project could not be changed. The folder may not be there.",
    );
  return {
    repositories: async (place) => {
      const { environmentId } = place;
      const here = folderOf(services, place);
      if (here === null) return failure(NO_FOLDER);
      const listed = await read(environmentId, here.projectId);
      if (!listed.ok) return listed;
      const folders = new Map<string, string>();
      if (here.worktree !== null) {
        const laid = await ask(
          services,
          requests.taskFolder,
          environmentId,
          { worktreePath: here.worktree },
          "The repositories of this thread could not be read.",
        );
        if (!laid.ok) return laid;
        for (const { repositoryPath, worktreePath } of laid.value.taskFolder?.repositories ?? [])
          folders.set(repositoryPath, worktreePath);
      }
      return {
        ok: true,
        repositories: listed.value.folders.map(({ name, path, state, discovered }): Repository => ({
          name,
          path,
          folder: folders.get(path) ?? path,
          state: STATES[state],
          found: discovered === true,
        })),
      };
    },
    addRepository: async (environmentId, projectId, typed) => {
      const path = typed.trim().replace(/(?<=.)\/+$/u, "");
      const name = path.split(/[\\/]/u).at(-1) ?? "";
      if (name === "") return failure("Enter the path of a folder.");
      return change(environmentId, { projectId, trackFolders: [{ path, name }] });
    },
    removeRepository: async (environmentId, projectId, path) => {
      const listed = await read(environmentId, projectId);
      if (!listed.ok) return listed;
      const found = listed.value.folders.find((folder) => folder.path === path);
      if (!found) return failure("This folder does not belong to the project any more.");
      if (found.discovered === true)
        return failure("T3 finds this repository inside the project, so it cannot be taken out.");
      return change(environmentId, { projectId, untrackFolders: [path] });
    },
    layoutCommands: async (environmentId, projectId) => {
      const answer = await ask(
        services,
        requests.layoutCommands,
        environmentId,
        { projectId },
        "The commands of this project could not be read.",
      );
      return answer.ok ? { ok: true, commands: answer.value.commands } : answer;
    },
    approveLayoutCommands: (environmentId, projectId, commands) =>
      act(
        services,
        requests.approveLayoutCommands,
        environmentId,
        { projectId, approvals: commands.map(({ kind, command }) => ({ kind, command })) },
        "The commands could not be approved.",
      ),
  };
}
