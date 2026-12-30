/** The scheduled tasks of a machine, as its server runs them. */
// oxlint-disable effecttsgo/crypto-random-uuid -- ids of commands
import { scheduledTaskWorktreeBaseRef } from "@t3tools/client-runtime/scheduled-task-worktree";
import { CommandId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadLaunchWorkspaceStrategy } from "@t3tools/contracts/orchestrationV2";
import {
  reportedScheduledRunStatus,
  type ScheduledTask as StoredTask,
  scheduledTaskThreadMode,
  type ScheduledTaskUpsertInput,
  ScheduledTaskWebhookDeliveryId,
  type ScheduledTaskWebhookDeliverySummary,
} from "@t3tools/contracts/scheduledTask";
import { isLocalLoopbackHost } from "@t3tools/shared/hostClassification";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, ask, askQuery, type Asker } from "../../ask.ts";
import { errorSentence, failure } from "../../errors.ts";
import { modelLabel } from "../../models.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Failure } from "../../types.ts";
import type { Workspace } from "../projects/types.ts";
import type {
  ScheduleArea,
  ScheduledTask,
  ScheduledTasks,
  ScheduledTasksState,
  TaskInput,
  WebhookDelivery,
} from "./types.ts";
import { scheduleWords } from "./words.ts";

const GONE = "This task was deleted.";
/** These words are the web app's, a little longer. */
const OUTCOMES: Readonly<Record<string, string>> = {
  accepted: "Started a run",
  dispatch_failed: "The run could not start",
  duplicate: "Came twice",
  coalesced: "Joined another request",
  rejected_signature: "Wrong signature",
  disabled: "The task was paused",
  rate_limited: "Too many requests",
  expired: "Too old",
  filtered: "Did not pass the filters",
};
const time = (at: string | null) => (at === null ? null : Date.parse(at));

const workspaceOf = (strategy: OrchestrationV2ThreadLaunchWorkspaceStrategy): Workspace => {
  switch (strategy.type) {
    case "root":
      return { kind: "project" };
    case "existing_worktree":
      return { kind: "existing", path: strategy.worktreePath, branch: strategy.branch ?? null };
    case "worktree":
      return {
        kind: "worktree",
        base: strategy.baseRef,
        fromOrigin: strategy.startFromOrigin ?? null,
      };
  }
};

const deliveryOf = (delivery: ScheduledTaskWebhookDeliverySummary): WebhookDelivery => ({
  id: delivery.id,
  at: Date.parse(delivery.receivedAt),
  outcome:
    delivery.pendingWindow === true
      ? "Waits for more requests"
      : (OUTCOMES[delivery.outcome] ?? delivery.outcome.replaceAll("_", " ")),
  ran: delivery.outcome === "accepted" && delivery.pendingWindow !== true,
  method: delivery.method,
  bytes: delivery.bodyBytes,
  problem: delivery.error,
});

/** What a server says can be no address at all. The task is still there then, only without one. */
function addressOf(
  { url, path }: { readonly url?: string | null | undefined; readonly path: string },
  base: string | null,
): URL | null {
  try {
    const address = new URL(url ?? path, base ?? undefined);
    return /^https?:$/u.test(address.protocol) ? address : null;
  } catch {
    return null;
  }
}

export function createSchedule(services: Asker): ScheduleArea {
  const { atoms, registry, hostLabel } = services;
  return {
    scheduledTasks: (environmentId): ScheduledTasks => {
      const liveAtom = atoms.server.scheduledTasksLive({ environmentId, input: {} });
      const connectionAtom = atoms.session.preparedConnectionValueAtom(environmentId);

      const taskOf = (get: { <A>(atom: Atom.Atom<A>): A }, task: StoredTask): ScheduledTask => {
        const base = Option.getOrNull(get(connectionAtom))?.httpBaseUrl ?? null;
        const thread = task.threadId === null ? null : { environmentId, threadId: task.threadId };
        const mode = scheduledTaskThreadMode(task);
        const address = task.webhook === undefined ? null : addressOf(task.webhook, base);
        return {
          id: task.id,
          environmentId,
          title: task.title,
          prompt: task.prompt,
          projectId: task.projectId,
          projectTitle:
            get(atoms.projects.projectAtom({ environmentId, projectId: task.projectId }))?.title ??
            "",
          schedule: task.schedule,
          when: scheduleWords(task.schedule),
          paused: !task.enabled,
          blocked: task.blockedByPolicy ?? null,
          nextRunAt: time(task.nextRunAt),
          lastRunAt: time(task.lastRunAt),
          state: reportedScheduledRunStatus(task),
          problem: task.lastRunError,
          runs: task.runCount,
          // T3 does not say which thread a run with a new one began.
          lastThread: thread,
          thread:
            mode === "new_thread"
              ? { kind: "new" }
              : { kind: mode === "continue" ? "continue" : "fresh", ref: thread },
          steers: task.sendMode === "auto",
          workspace: workspaceOf(task.workspaceStrategy),
          model: task.modelSelection,
          modelLabel: modelLabel(
            get(atoms.server.providersValueAtom(environmentId)) ?? [],
            task.modelSelection,
          ),
          runtimeMode: task.runtimeMode,
          gate: task.gateScript ?? null,
          webhook:
            task.webhook === undefined || address === null
              ? null
              : {
                  address: address.href,
                  localOnly: isLocalLoopbackHost(address.hostname),
                  signed: task.webhook.hasSecret,
                },
          madeBy: task.createdFrom
            ? {
                environmentId: task.createdFrom.environmentId ?? environmentId,
                threadId: task.createdFrom.threadId,
              }
            : null,
        };
      };
      const stateAtom = Atom.make((get): ScheduledTasksState => {
        const live = get(liveAtom);
        const answer = AsyncResult.getOrElse(live, () => null);
        return {
          loading: answer === null && !AsyncResult.isFailure(live),
          problem:
            AsyncResult.isFailure(live) && !live.waiting
              ? errorSentence(
                  Cause.squash(live.cause),
                  hostLabel(environmentId),
                  "The scheduled tasks could not be read.",
                )
              : null,
          tasks: (answer?.tasks ?? [])
            .map((task) => taskOf(get, task))
            .toSorted(
              (left, right) =>
                (left.nextRunAt ?? Infinity) - (right.nextRunAt ?? Infinity) ||
                left.title.localeCompare(right.title),
            ),
          timeZone: answer?.timeZone ?? null,
        };
      });
      const state = createSignal(registry.get(stateAtom));
      const stop = registry.subscribe(stateAtom, (next) =>
        queueMicrotask(() => {
          const before = state.get();
          state.set(
            keep(before, { ...next, tasks: keepRows(before.tasks, next.tasks, ({ id }) => id) }),
          );
        }),
      );
      const stored = (id: StoredTask["id"]) =>
        AsyncResult.getOrElse(registry.get(liveAtom), () => null)?.tasks.find(
          (task) => task.id === id,
        );

      const strategyOf = async (
        workspace: Workspace,
        projectId: TaskInput["projectId"],
      ): Promise<OrchestrationV2ThreadLaunchWorkspaceStrategy | Failure> => {
        if (workspace.kind === "project") return { type: "root" };
        if (workspace.kind === "existing")
          return {
            type: "existing_worktree",
            worktreePath: workspace.path,
            ...(workspace.branch === null ? {} : { branch: workspace.branch }),
          };
        let base = workspace.base;
        if (base === null) {
          const project = registry.get(atoms.projects.projectAtom({ environmentId, projectId }));
          if (!project) return failure("This project is not loaded yet.");
          const refs = await ask(
            services,
            atoms.readRefs,
            environmentId,
            { cwd: project.workspaceRoot, limit: 100 },
            "The branches of this project could not be read.",
          );
          if (!refs.ok) return refs;
          if (!refs.value.isRepo)
            return failure(`${project.title} is no Git repository, so it has no worktrees.`);
          base = scheduledTaskWorktreeBaseRef("", refs.value.refs);
        }
        return {
          type: "worktree",
          baseRef: base,
          ...(workspace.fromOrigin === null ? {} : { startFromOrigin: workspace.fromOrigin }),
        };
      };
      const threadOf = (thread: TaskInput["thread"]): Partial<ScheduledTaskUpsertInput> => ({
        threadMode:
          thread.kind === "new"
            ? "new_thread"
            : thread.kind === "continue"
              ? "continue"
              : "fresh_session",
        ...(thread.kind === "new" || thread.ref === null
          ? { unbindThread: true }
          : { threadId: thread.ref.threadId }),
      });
      const problemWith = ({ title, prompt, thread }: Partial<TaskInput>): string | null => {
        if (title?.trim() === "") return "A task needs a title.";
        if (prompt?.trim() === "") return "A task needs a prompt.";
        return thread && thread.kind !== "new" && thread.ref
          ? thread.ref.environmentId === environmentId
            ? null
            : "The thread has to be on the machine of the task."
          : null;
      };
      const save = (input: ScheduledTaskUpsertInput) =>
        ask(
          services,
          atoms.server.upsertScheduledTask,
          environmentId,
          { ...input, commandId: CommandId.make(crypto.randomUUID()) },
          "The task could not be saved.",
        );

      return {
        get: state.get,
        subscribe: state.subscribe,
        create: async (input) => {
          const problem = problemWith(input);
          if (problem !== null) return failure(problem);
          const workspaceStrategy = await strategyOf(input.workspace, input.projectId);
          if ("ok" in workspaceStrategy) return workspaceStrategy;
          const saved = await save({
            title: input.title.trim(),
            prompt: input.prompt.trim(),
            enabled: true,
            schedule: input.schedule,
            projectId: input.projectId,
            ...threadOf(input.thread),
            sendMode: input.steers ? "auto" : "queue",
            workspaceStrategy,
            modelSelection: input.model,
            runtimeMode: input.runtimeMode,
            interactionMode: "default",
            gateScript: input.gate?.trim() || null,
            createdBy: "user",
          });
          return saved.ok ? { ok: true, id: saved.value.task.id } : saved;
        },
        change: async (id, change) => {
          const task = stored(id);
          if (!task) return failure(GONE);
          const problem = problemWith(change);
          if (problem !== null) return failure(problem);
          const workspaceStrategy =
            change.workspace === undefined
              ? task.workspaceStrategy
              : await strategyOf(change.workspace, change.projectId ?? task.projectId);
          if ("ok" in workspaceStrategy) return workspaceStrategy;
          const saved = await save({
            id,
            requireExisting: true,
            title: change.title?.trim() ?? task.title,
            prompt: change.prompt?.trim() ?? task.prompt,
            enabled: task.enabled,
            schedule: change.schedule ?? task.schedule,
            projectId: change.projectId ?? task.projectId,
            ...(change.thread === undefined ? {} : threadOf(change.thread)),
            sendMode:
              change.steers === undefined ? task.sendMode : change.steers ? "auto" : "queue",
            workspaceStrategy,
            modelSelection: change.model ?? task.modelSelection,
            runtimeMode: change.runtimeMode ?? task.runtimeMode,
            interactionMode: task.interactionMode,
            ...(change.gate === undefined ? {} : { gateScript: change.gate?.trim() || null }),
          });
          return saved.ok ? { ok: true } : saved;
        },
        pause: (id, paused) =>
          act(
            services,
            atoms.server.setScheduledTaskEnabled,
            environmentId,
            { id, enabled: !paused },
            "The task could not be switched.",
          ),
        runNow: async (id) => {
          const answer = await ask(
            services,
            atoms.server.runScheduledTaskNow,
            environmentId,
            { id },
            "The task could not be started.",
          );
          if (!answer.ok) return answer;
          const { lastRunStatus, lastRunError } = answer.value.task;
          return lastRunStatus === "failed"
            ? failure(lastRunError ?? "The task could not be started.")
            : { ok: true };
        },
        remove: (id) =>
          act(
            services,
            atoms.server.deleteScheduledTask,
            environmentId,
            { id },
            "The task could not be deleted.",
          ),
        newToken: (id) =>
          act(
            services,
            atoms.server.rotateScheduledTaskWebhookToken,
            environmentId,
            { id },
            "The address could not be changed.",
          ),
        deliveries: async (id) => {
          const query = atoms.server.scheduledTaskWebhookDeliveries({
            environmentId,
            input: { id, acceptAnyOutcome: true },
          });
          registry.refresh(query);
          const answer = await askQuery(
            services,
            query,
            environmentId,
            "The requests could not be read.",
          );
          return answer.ok
            ? { ok: true, deliveries: answer.value.deliveries.map(deliveryOf) }
            : answer;
        },
        delivery: async (id, deliveryId) => {
          const query = atoms.server.scheduledTaskWebhookDelivery({
            environmentId,
            input: {
              id,
              deliveryId: ScheduledTaskWebhookDeliveryId.make(deliveryId),
              acceptAnyOutcome: true,
            },
          });
          registry.refresh(query);
          const answer = await askQuery(
            services,
            query,
            environmentId,
            "This request could not be read.",
          );
          if (!answer.ok) return answer;
          const { delivery } = answer.value;
          return {
            ok: true,
            delivery: {
              ...deliveryOf(delivery),
              headers: delivery.headers,
              query: delivery.query,
              body: delivery.body,
              truncated: delivery.bodyTruncated,
              prompt: delivery.renderedPrompt,
            },
          };
        },
        close: stop,
      };
    },
  };
}
