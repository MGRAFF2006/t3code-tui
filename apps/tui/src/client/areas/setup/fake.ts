import type { Setup, SetupStage } from "./types.ts";

const STAGES: ReadonlyArray<readonly [string, string, string | null]> = [
  ["fetch", "Fetch base branch", "origin/main"],
  ["checkout", "Check out files", "1204 of 1204 files"],
  ["setup-script", "Run setup script", "+ hono 4.9\n+ vitest 4.1\nDone in 3.1s"],
  ["agent", "Start agent", null],
];

export const startFakeSetup = (now: number): Setup => ({
  state: "running",
  label: "Setting up the worktree",
  branch: "t3/new-work",
  startedAt: now,
  endedAt: null,
  stages: STAGES.map(([id, label], index): SetupStage => ({
    id,
    label,
    state: index === 0 ? "running" : "pending",
    startedAt: index === 0 ? now : null,
    endedAt: null,
    percent: index === 0 ? 40 : null,
    output: null,
  })),
  problem: null,
  canCancel: true,
  canRetry: false,
});

/** One stage further. The setup leaves after the last one, as T3's does. */
export function stepFakeSetup(setup: Setup, now: number, fail: boolean): Setup | null {
  const at = setup.stages.findIndex(({ state }) => state === "running");
  const failed = fail && setup.stages[at]?.id === "setup-script";
  const stages = setup.stages.map((stage, index): SetupStage =>
    index === at
      ? {
          ...stage,
          state: failed ? "failed" : "done",
          endedAt: now,
          percent: null,
          output: failed ? "error: lockfile is out of date" : STAGES[index]![2],
        }
      : index === at + 1 && !failed
        ? { ...stage, state: "running", startedAt: now }
        : stage,
  );
  if (failed)
    return {
      ...setup,
      stages,
      state: "failed",
      label: "The worktree could not be set up",
      endedAt: now,
      problem: "The setup script ended with code 1.",
      canCancel: false,
      canRetry: true,
    };
  return at === stages.length - 1
    ? null
    : { ...setup, stages, canCancel: stages[at + 1]?.id !== "agent" };
}

export const cancelFakeSetup = (setup: Setup, now: number): Setup => ({
  ...setup,
  state: "cancelled",
  label: "Setup cancelled",
  endedAt: now,
  canCancel: false,
  canRetry: true,
});
