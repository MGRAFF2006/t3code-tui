import type { Asker } from "../../ask.ts";
import { ask } from "../../ask.ts";
import { failure } from "../../errors.ts";
import type { ProjectArea } from "./types.ts";

const LIMIT = 100;

export function createProjects(services: Asker): ProjectArea {
  const { atoms, registry } = services;
  return {
    branches: async (environmentId, projectId, query) => {
      const project = registry.get(atoms.projects.projectAtom({ environmentId, projectId }));
      if (!project) return failure("This project is not on that machine any more.");
      const listed = await ask(
        services,
        atoms.readRefs,
        environmentId,
        {
          cwd: project.workspaceRoot,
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
