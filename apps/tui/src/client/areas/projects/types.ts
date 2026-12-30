import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Failure } from "../../types.ts";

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

export interface ProjectArea {
  /** Branches of a project, the best matches first. A project without Git answers with none. */
  branches(
    environmentId: EnvironmentId,
    projectId: ProjectId,
    query?: string,
  ): Promise<
    | {
        readonly ok: true;
        readonly isRepository: boolean;
        readonly branches: ReadonlyArray<Branch>;
      }
    | Failure
  >;
  /** The machine's Scratch project, for a thread that belongs to no project. Creates it the first time. */
  scratch(
    environmentId: EnvironmentId,
  ): Promise<{ readonly ok: true; readonly projectId: ProjectId } | Failure>;
}
