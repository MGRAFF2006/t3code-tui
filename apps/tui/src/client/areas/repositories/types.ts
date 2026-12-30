import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Place } from "../../place.ts";
import type { Failure, Result } from "../../types.ts";

/** A folder a project works in besides its own. */
export interface Repository {
  readonly name: string;
  /** As the project knows it. */
  readonly path: string;
  /** Where this place works on it: a thread with a worktree has one of each repository. Goes into `Place.repository`. */
  readonly folder: string;
  /** `plain` has no Git, `missing` is not on the disk. */
  readonly state: "repository" | "plain" | "missing";
  /** T3 found it inside the project. Such a one cannot be taken out. */
  readonly found: boolean;
}

/** A command of the project's `t3.json` that lays out its worktrees. */
export interface LayoutCommand {
  readonly kind: "create" | "remove";
  readonly command: string;
  readonly approved: boolean;
}

export interface RepositoryArea {
  /** The other folders of a project, or of a thread. */
  repositories(
    place: Place,
  ): Promise<{ readonly ok: true; readonly repositories: ReadonlyArray<Repository> } | Failure>;
  addRepository(environmentId: EnvironmentId, projectId: ProjectId, path: string): Promise<Result>;
  removeRepository(
    environmentId: EnvironmentId,
    projectId: ProjectId,
    path: string,
  ): Promise<Result>;
  /**
   * What runs when a thread gets a worktree in this project. T3 refuses to start one while a command has no approval of a
   * person, so ask before: show the exact text, then `approveLayoutCommands` with it.
   */
  layoutCommands(
    environmentId: EnvironmentId,
    projectId: ProjectId,
  ): Promise<{ readonly ok: true; readonly commands: ReadonlyArray<LayoutCommand> } | Failure>;
  /** Only for the text that was shown: a changed one asks again. */
  approveLayoutCommands(
    environmentId: EnvironmentId,
    projectId: ProjectId,
    commands: ReadonlyArray<Pick<LayoutCommand, "kind" | "command">>,
  ): Promise<Result>;
}
