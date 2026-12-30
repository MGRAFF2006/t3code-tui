import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Place } from "../../place.ts";
import type { Failure, Result, ThreadRef } from "../../types.ts";

export interface Branch {
  readonly name: string;
  readonly current: boolean;
  /** The project's main branch, which new worktrees start from. */
  readonly isDefault: boolean;
  readonly remote: boolean;
  /** Set when the branch is checked out in a worktree. */
  readonly worktree: string | null;
}

/** Where a new thread works. */
export type Workspace =
  /** In the project's own folder. */
  | { readonly kind: "project" }
  /**
   * In a new worktree. `base` null means the default branch. `fromOrigin` starts from the remote's newest commit; null
   * means the project's setting.
   */
  | {
      readonly kind: "worktree";
      readonly base: string | null;
      readonly fromOrigin: boolean | null;
    }
  /** In a worktree that is there already: a `Branch` with its `worktree`. */
  | { readonly kind: "existing"; readonly path: string; readonly branch: string | null };

export type ProjectMade = { readonly ok: true; readonly projectId: ProjectId } | Failure;

export interface FolderChoice {
  readonly name: string;
  readonly path: string;
  readonly repository: boolean;
}

export type Branches =
  | {
      readonly ok: true;
      readonly isRepository: boolean;
      readonly branches: ReadonlyArray<Branch>;
    }
  | Failure;

export interface ProjectArea {
  /** An existing folder as a project. A folder that is one already answers with that one. */
  addProject(environmentId: EnvironmentId, path: string): Promise<ProjectMade>;
  /** A new folder with a repository. `parent` null is the place T3 keeps new projects in. */
  createProject(
    environmentId: EnvironmentId,
    project: { readonly parent: string | null; readonly name: string },
  ): Promise<ProjectMade>;
  /** What completes a path: the folders in `~/Projects/` for that, those beginning with `sco` for `~/Projects/sco`. */
  findFolders(
    environmentId: EnvironmentId,
    path: string,
  ): Promise<{ readonly ok: true; readonly folders: ReadonlyArray<FolderChoice> } | Failure>;
  updateProject(
    environmentId: EnvironmentId,
    projectId: ProjectId,
    change: {
      readonly title?: string;
      readonly pinned?: boolean;
      /** Leaves the lists. Threads and files stay. */
      readonly archived?: boolean;
    },
  ): Promise<Result>;
  /** T3's apps each keep an order of their own, and so does this client. Pinned ones stay in front. */
  moveProject(
    environmentId: EnvironmentId,
    projectId: ProjectId,
    before: ProjectId | null,
  ): Promise<Result>;
  /**
   * Takes the project out of T3; its files stay. T3 deletes the threads with it, archived ones too, so `keep` only works
   * for a project without any. To keep them, archive it.
   */
  removeProject(
    environmentId: EnvironmentId,
    projectId: ProjectId,
    options: { readonly threads: "keep" | "delete" },
  ): Promise<Result>;
  /** Makes a project of the folder of a Scratch thread and takes along the other threads that work there. */
  projectFromThread(ref: ThreadRef, options: { readonly title: string }): Promise<ProjectMade>;
  /**
   * Branches of a project, or of the folder of a thread or another repository, the best matches first. A folder without Git
   * answers with none.
   */
  branches(environmentId: EnvironmentId, projectId: ProjectId, query?: string): Promise<Branches>;
  branches(place: Place, query?: string): Promise<Branches>;
  /** The machine's Scratch project, for a thread that belongs to no project. Creates it the first time. */
  scratch(
    environmentId: EnvironmentId,
  ): Promise<{ readonly ok: true; readonly projectId: ProjectId } | Failure>;
}
