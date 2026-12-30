/** The setup of a thread's worktree, with T3's rules for how long it is shown and when it can be tried again. */
import { workspacePreparationRetryRunIds } from "@t3tools/client-runtime/state/turn-item-presentation";
import {
  type HeldWorktreeSetup,
  holdWorktreeSetupSnapshot,
  resolveVisibleWorktreeSetup,
  worktreeSetupAgentStarted,
} from "@t3tools/client-runtime/worktree-setup";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import {
  type WorktreeSetupSnapshot,
  worktreeSetupStageLabel,
} from "@t3tools/contracts/worktreeSetup";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { act, ask, type Asker } from "../../ask.ts";
import { done, failure } from "../../errors.ts";
import type { ThreadRef } from "../../types.ts";
import type { Setup, SetupActions } from "./types.ts";

const TAIL_LINES = 12;
const time = (at: string | null) => (at === null ? null : Date.parse(at));

function labelOf({ phase, stages }: WorktreeSetupSnapshot): string {
  switch (phase) {
    case "running":
      return "Setting up the worktree";
    case "done":
      return stages.some(({ status }) => status === "failed")
        ? "Worktree ready, but its setup script failed"
        : "Worktree ready";
    case "failed":
      return "The worktree could not be set up";
    case "cancelled":
      return "Setup cancelled";
  }
}

const retryable = (data: OrchestrationV2ThreadProjection | null): RunId | null => {
  const last = data?.runs.at(-1);
  return data && last && workspacePreparationRetryRunIds(data.runs, data.turnItems).has(last.id)
    ? last.id
    : null;
};

export function watchSetup(
  services: Asker,
  { environmentId, threadId }: ThreadRef,
  projection: () => OrchestrationV2ThreadProjection | null,
  changed: () => void,
): {
  readonly read: () => { readonly runId: RunId | null; readonly setup: Setup } | null;
  /** Follows the thread: only one with a worktree, or on the way to one, is asked about. */
  readonly follow: () => void;
  readonly actions: SetupActions;
  readonly close: () => void;
} {
  const { atoms, registry } = services;
  const setupAtom = atoms.vcs.worktreeSetup({ environmentId, input: { threadId } });
  let held: HeldWorktreeSetup | null = null;
  let stop: (() => void) | null = null;

  const take = () => {
    const latest = Option.getOrUndefined(AsyncResult.value(registry.get(setupAtom)));
    if (latest !== undefined) held = holdWorktreeSetupSnapshot(held, latest);
    changed();
  };
  return {
    read: () => {
      const data = projection();
      const snapshot = resolveVisibleWorktreeSetup({
        live: held?.snapshot ?? null,
        recorded: null,
        runs: data?.runs ?? [],
        userMessages:
          data?.messages
            .filter(({ role }) => role === "user")
            .map(({ id, createdAt }) => ({ id, createdAt: DateTime.formatIso(createdAt) })) ?? [],
      });
      if (snapshot === null) return null;
      return {
        runId: data?.runs.at(-1)?.id ?? null,
        setup: {
          state: snapshot.phase,
          label: labelOf(snapshot),
          branch: snapshot.branch,
          startedAt: Date.parse(snapshot.startedAt),
          endedAt: time(snapshot.endedAt),
          stages: snapshot.stages.map(
            ({ id, status, startedAt, endedAt, percent, detail, tail }) => ({
              id,
              label: worktreeSetupStageLabel(id),
              state: status,
              startedAt: time(startedAt),
              endedAt: time(endedAt),
              percent,
              output: [detail, ...tail.slice(-TAIL_LINES)].filter(Boolean).join("\n") || null,
            }),
          ),
          problem: snapshot.error,
          canCancel: snapshot.phase === "running" && !worktreeSetupAgentStarted(snapshot),
          canRetry: retryable(data) !== null,
        },
      };
    },
    follow: () => {
      if (stop !== null) return;
      const data = projection();
      const shell = registry.get(atoms.threadShells.threadShellAtom({ environmentId, threadId }));
      if (
        (data?.thread ?? shell)?.worktreePath == null &&
        !data?.runs.some(({ status }) => status === "preparing") &&
        retryable(data) === null
      )
        return;
      stop = registry.subscribe(setupAtom, () => queueMicrotask(take));
      take();
    },
    actions: {
      cancelSetup: async () => {
        const answer = await ask(
          services,
          atoms.vcs.cancelWorktreeSetup,
          environmentId,
          { threadId },
          "The setup could not be cancelled.",
        );
        if (!answer.ok) return answer;
        return answer.value.cancelled ? done : failure("The setup is over already.");
      },
      retrySetup: async () => {
        const runId = retryable(projection());
        return runId === null
          ? failure("There is no failed setup to try again.")
          : act(
              services,
              atoms.commands.retryWorkspacePreparation,
              environmentId,
              { threadId, runId },
              "The setup could not be started again.",
            );
      },
    },
    close: () => {
      stop?.();
      stop = null;
    },
  };
}
