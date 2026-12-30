/** The commands a project offers by name. T3 runs some by itself: in a new worktree, or when a thread is settled. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProjectScriptIcon } from "@t3tools/contracts/project";
import type { Failure, Result, Signal } from "../../types.ts";

export interface ScriptInput {
  readonly name: string;
  /** Runs in a shell on the machine. More than one line is allowed. */
  readonly command: string;
  readonly icon: ProjectScriptIcon;
  /** Runs in every new worktree. Only one can: saving takes it from the other. */
  readonly onWorktree: boolean;
  /** The agent waits until it is through. Only with `onWorktree`. */
  readonly agentWaits: boolean;
  /** Runs when a thread is settled. Again only one can. */
  readonly onSettle: boolean;
  /** Settling a thread ends it when it still runs. */
  readonly stopOnSettle: boolean;
  /** Address of the page it serves. */
  readonly previewUrl: string | null;
  readonly opensPreview: boolean;
}

export interface Script extends ScriptInput {
  readonly id: string;
}

export interface ScriptsState {
  readonly loading: boolean;
  readonly problem: string | null;
  readonly scripts: ReadonlyArray<Script>;
  /**
   * Whether the project has a list of its own. Without one it uses that of the machine, and the first change here gives it
   * a copy. Always false for the machine itself.
   */
  readonly own: boolean;
  /** Why nothing can be changed here, if so. */
  readonly locked: string | null;
}

export interface Scripts extends Signal<ScriptsState> {
  /** `id` null makes a new one at the end. */
  save(id: string | null, input: ScriptInput): Promise<Result>;
  remove(id: string): Promise<Result>;
  /** `before` null puts it at the end. */
  move(id: string, before: string | null): Promise<Result>;
  /** Drops the project's own list. Ask before: its scripts are gone. */
  useMachines(): Promise<Result>;
  close(): void;
}

export interface ScriptArea {
  /** Without a project: the list every project of the machine has until it gets its own. */
  scripts(environmentId: EnvironmentId, projectId?: ProjectId): Scripts;
  /**
   * What the project's `t3.json` offers and the project does not have yet. Nothing of it runs before somebody saves it. The
   * file comes with the repository, so a stranger may have written it: the command is whole and unchanged, with every line
   * end and control character. Show all of it before it is taken over.
   */
  suggestedScripts(
    environmentId: EnvironmentId,
    projectId: ProjectId,
  ): Promise<{ readonly ok: true; readonly scripts: ReadonlyArray<ScriptInput> } | Failure>;
}
