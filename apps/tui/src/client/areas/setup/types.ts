import type { Result } from "../../types.ts";

export interface SetupStage {
  readonly id: string;
  /** "Check out files", "Run setup script". */
  readonly label: string;
  /** `warning` failed without stopping the rest. */
  readonly state: "pending" | "running" | "done" | "skipped" | "warning" | "failed";
  readonly startedAt: number | null;
  readonly endedAt: number | null;
  readonly percent: number | null;
  /** What it does now, else the last lines it printed. */
  readonly output: string | null;
}

/** How the worktree of a thread is made ready. T3 forgets it once the agent works in it and nothing failed. */
export interface Setup {
  readonly state: "running" | "done" | "failed" | "cancelled";
  readonly label: string;
  readonly branch: string | null;
  readonly startedAt: number;
  readonly endedAt: number | null;
  readonly stages: ReadonlyArray<SetupStage>;
  readonly problem: string | null;
  readonly canCancel: boolean;
  /** `retrySetup` starts the same message again. */
  readonly canRetry: boolean;
}

/** Part of `ThreadHandle`. The setup itself is `OpenThread.setup`, and an entry in the conversation. */
export interface SetupActions {
  cancelSetup(): Promise<Result>;
  retrySetup(): Promise<Result>;
}
