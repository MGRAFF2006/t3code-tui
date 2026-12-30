import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Failure, Result, ThreadRef } from "../../types.ts";
import type { Workspace } from "../projects/types.ts";

export interface Worktree {
  readonly path: string;
  readonly branch: string;
  /** Threads that work in it, settled and snoozed ones too. */
  readonly threads: number;
  /** Something in it is not committed. null when Git could not tell. */
  readonly changed: boolean | null;
  /** What would be lost or left without a folder, only where it is certain. */
  readonly keptBecause: string | null;
}

export interface WorktreeArea {
  /** Worktrees of the project's repository that have a branch, those that can go first. Asks Git about each. */
  worktrees(
    environmentId: EnvironmentId,
    projectId: ProjectId,
  ): Promise<{ readonly ok: true; readonly worktrees: ReadonlyArray<Worktree> } | Failure>;
  /** The branch stays. Without `force`, one that is `keptBecause` of something stays too. */
  removeWorktree(
    environmentId: EnvironmentId,
    projectId: ProjectId,
    path: string,
    options?: { readonly force?: boolean },
  ): Promise<Result>;
  /**
   * Lets a thread go on somewhere else: in the project's own folder, in a new worktree, or in one that is there. Nothing
   * moves on disk. The agent must not be working.
   */
  moveThread(ref: ThreadRef, to: Workspace): Promise<Result>;
}
