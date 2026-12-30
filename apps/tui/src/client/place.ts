/** Where a file, Git or terminal action works. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Asker } from "./ask.ts";
import type { ThreadRef } from "./types.ts";

/** A thread's own folder (its worktree, else the project's), or a project's folder. */
export type Place = (
  | ThreadRef
  | { readonly environmentId: EnvironmentId; readonly projectId: ProjectId }
) & {
  /** Another repository it works in: `Repository.folder` of `repositories(place)`. */
  readonly repository?: string;
};

export const NO_FOLDER = "This folder is not on that machine any more.";

export interface Folder {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly cwd: string;
  readonly worktree: string | null;
  readonly projectRoot: string;
}

/** Read again each time, because a thread can move into a worktree. */
export function folderOf({ atoms, registry }: Pick<Asker, "atoms" | "registry">, place: Place) {
  const { environmentId } = place;
  const shell =
    "threadId" in place ? registry.get(atoms.threadShells.threadShellAtom(place)) : null;
  const projectId = "threadId" in place ? shell?.projectId : place.projectId;
  const project =
    projectId && registry.get(atoms.projects.projectAtom({ environmentId, projectId }));
  if (!project) return null;
  return {
    environmentId,
    projectId: project.id,
    cwd: place.repository ?? shell?.worktreePath ?? project.workspaceRoot,
    worktree: shell?.worktreePath ?? null,
    projectRoot: project.workspaceRoot,
  } satisfies Folder;
}
