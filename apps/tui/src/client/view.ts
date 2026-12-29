/** What the open thread shows beside its feed, read from the server's projection. Pure. */
import "./i18n.ts";
import {
  deriveLatestContextWindowSnapshot,
  keptProviderTurns,
  latestProviderTurnTokenUsage,
} from "@t3tools/client-runtime/state/context-window";
import { deriveThreadCheckpointSummaries } from "@t3tools/client-runtime/state/thread-checkpoints";
import {
  deriveThreadActivityRun,
  deriveThreadRuntime,
  threadRuntimeHasInterruptibleRun,
} from "@t3tools/client-runtime/state/thread-execution";
import {
  resolveThreadWorkingStartedAt,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import {
  derivePendingThreadRequests,
  pushHooksApprovalRows,
  type ThreadPendingApproval,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  deriveThreadQueueWorkflowState,
  runStopRequested,
} from "@t3tools/client-runtime/state/thread-workflows";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type {
  ProviderApprovalDecision,
  ProviderRequestKind,
} from "@t3tools/contracts/providerPolicy";
import type { Delivery, QueuedMessage, Request, Task, TurnChanges } from "./types.ts";

const GONE =
  "The agent process behind this request is gone. Stop the run or send a message to continue.";

const APPROVAL_TITLES: Partial<Record<ProviderRequestKind, string>> = {
  command: "Run this command?",
  "file-read": "Read this file?",
  "file-change": "Change these files?",
};

const DEFAULT_DECISIONS = [
  { id: "accept", label: "Allow once", project: false, warning: null },
  { id: "acceptForSession", label: "Allow for this session", project: false, warning: null },
  { id: "decline", label: "Decline", project: false, warning: null },
] as const;

const refuses = (decision: ProviderApprovalDecision) =>
  decision === "decline" || decision === "cancel";

/** The provider can ask before the server knows what for. Nobody may allow what they cannot read. */
function approval(
  request: ThreadPendingApproval,
  loading: boolean,
  canSaveRules: boolean,
): Request {
  const hooks = request.pushHooks;
  const decisions =
    request.options
      ?.filter((option) => option.scope !== "project" || canSaveRules)
      .map((option) => ({
        id: option.decision,
        label: option.scope === "project" ? "Always allow in this project" : option.label,
        project: option.scope === "project",
        warning: option.warning ?? null,
      })) ?? DEFAULT_DECISIONS;
  return {
    kind: "approval",
    id: request.requestId,
    loading,
    title: loading
      ? "The agent asks for something. Details are still loading."
      : hooks
        ? "Run this repository's push hooks?"
        : (request.appName ?? APPROVAL_TITLES[request.requestKind] ?? "Allow this?"),
    detail: hooks
      ? pushHooksApprovalRows(hooks)
          .map((row) => `${row.label}: ${row.code}`)
          .join("\n")
      : (request.detail ?? null),
    reason: request.reason ?? null,
    blocked: request.responseCapability === "live" ? null : GONE,
    decisions: loading ? decisions.filter((option) => refuses(option.id)) : decisions,
  };
}

function question(request: ThreadPendingUserInput): Request {
  return {
    kind: "question",
    id: request.requestId,
    blocked: request.responseCapability === "not_resumable" ? GONE : null,
    dismissible: request.dismissible,
    questions: request.questions.map((entry) => ({
      id: entry.id,
      header: entry.header,
      text: entry.question,
      options: entry.options.map((option) => ({
        value: option.value ?? option.label,
        label: option.label,
        description: option.description,
      })),
      multiple: entry.multiSelect,
      freeText: entry.allowCustomAnswer !== false,
      required: entry.required !== false,
    })),
  };
}

export interface ThreadControls {
  readonly running: boolean;
  readonly runningSince: number | null;
  readonly tasks: ReadonlyArray<Task>;
  readonly changes: ReadonlyArray<TurnChanges>;
  readonly interruptibleRunId: OrchestrationV2ThreadProjection["runs"][number]["id"] | null;
  readonly requests: ReadonlyArray<Request>;
  readonly queued: ReadonlyArray<QueuedMessage>;
  readonly queuePaused: boolean;
  readonly deliveries: ReadonlyArray<Delivery>;
  readonly contextUsedPercent: number | null;
}

const IDLE_DELIVERIES: ReadonlyArray<Delivery> = ["send"];

const NO_TASKS: ReadonlyArray<Task> = [];

function currentTasks(projection: OrchestrationV2ThreadProjection): ReadonlyArray<Task> {
  const plan = projection.plans.findLast(
    (entry) => entry.kind === "todo_list" && entry.status !== "superseded",
  );
  return plan?.kind === "todo_list"
    ? plan.steps.map(({ id, text, status }) => ({ id, text, status }))
    : NO_TASKS;
}

function turnChanges(projection: OrchestrationV2ThreadProjection): ReadonlyArray<TurnChanges> {
  return deriveThreadCheckpointSummaries(projection).flatMap(({ runId, files, filesTotal }) => {
    if (files.length === 0) return [];
    const sum = (key: "additions" | "deletions") =>
      filesTotal?.[key] ?? files.reduce((total, file) => total + file[key], 0);
    return [
      {
        runId,
        files: filesTotal?.count ?? files.length,
        additions: sum("additions"),
        deletions: sum("deletions"),
      },
    ];
  });
}

export function threadControls(
  projection: OrchestrationV2ThreadProjection,
  /** Whether this client may save an approval as a project rule. */
  canSaveRules = true,
): ThreadControls {
  const runtime = deriveThreadRuntime(projection);
  const running = threadRuntimeIsActive(runtime);
  const activeRunId = running ? (runtime?.activeRunId ?? null) : null;
  const workflow = deriveThreadQueueWorkflowState(projection);
  const canSteer = workflow.canPromoteToSteer && !runStopRequested(projection, activeRunId);
  const since = Date.parse(
    resolveThreadWorkingStartedAt({ latestRun: deriveThreadActivityRun(projection), runtime }) ??
      "",
  );
  const pending = derivePendingThreadRequests(projection);
  const providerThread =
    projection.providerThreads.find(
      (thread) => thread.id === projection.thread.activeProviderThreadId,
    ) ?? null;
  const used = deriveLatestContextWindowSnapshot(
    projection.visibleTurnItems,
    latestProviderTurnTokenUsage(keptProviderTurns(projection), projection, providerThread),
    providerThread,
  )?.usedPercentage;
  return {
    running,
    runningSince: Number.isNaN(since) ? null : since,
    tasks: currentTasks(projection),
    changes: turnChanges(projection),
    interruptibleRunId: threadRuntimeHasInterruptibleRun(runtime)
      ? (runtime?.activeRunId ?? null)
      : null,
    requests: [
      ...pending.approvals.map((entry) =>
        approval(
          entry,
          !projection.turnItems.some(
            (item) => item.type === "approval_request" && item.requestId === entry.requestId,
          ),
          canSaveRules,
        ),
      ),
      ...pending.userInputs.map(question),
    ],
    queued: workflow.queuedRuns.map(({ run, text }) => ({ id: run.id, text })),
    queuePaused: workflow.isHeld,
    deliveries: running
      ? canSteer
        ? ["send", "steer", "queue", "restart"]
        : ["send", "queue", "restart"]
      : IDLE_DELIVERIES,
    contextUsedPercent: used == null ? null : Math.round(used),
  };
}
