/** What the open thread shows beside its feed, read from the server's projection. Pure. */
import "./i18n.ts";
import {
  deriveLatestContextWindowSnapshot,
  keptProviderTurns,
  latestProviderTurnTokenUsage,
} from "@t3tools/client-runtime/state/context-window";
import {
  deriveThreadRuntime,
  threadRuntimeHasInterruptibleRun,
} from "@t3tools/client-runtime/state/thread-execution";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/models";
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
import type { ProviderRequestKind } from "@t3tools/contracts/providerPolicy";
import type { Delivery, QueuedMessage, Request } from "./types.ts";

const GONE =
  "The agent process behind this request is gone. Stop the run or send a message to continue.";

const APPROVAL_TITLES: Partial<Record<ProviderRequestKind, string>> = {
  command: "Run this command?",
  "file-read": "Read this file?",
  "file-change": "Change these files?",
};

const DEFAULT_DECISIONS = [
  { id: "accept", label: "Allow once" },
  { id: "acceptForSession", label: "Allow for this session" },
  { id: "decline", label: "Decline" },
] as const;

function approval(request: ThreadPendingApproval): Request {
  const hooks = request.pushHooks;
  return {
    kind: "approval",
    id: request.requestId,
    title: hooks
      ? "Run this repository's push hooks?"
      : (request.appName ?? APPROVAL_TITLES[request.requestKind] ?? "Allow this?"),
    detail: hooks
      ? pushHooksApprovalRows(hooks)
          .map((row) => `${row.label}: ${row.code}`)
          .join("\n")
      : (request.detail ?? null),
    reason: request.reason ?? null,
    blocked: request.responseCapability === "live" ? null : GONE,
    decisions:
      request.options?.map((option) => ({ id: option.decision, label: option.label })) ??
      DEFAULT_DECISIONS,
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
  readonly interruptibleRunId: OrchestrationV2ThreadProjection["runs"][number]["id"] | null;
  readonly requests: ReadonlyArray<Request>;
  readonly queued: ReadonlyArray<QueuedMessage>;
  readonly queuePaused: boolean;
  readonly deliveries: ReadonlyArray<Delivery>;
  readonly contextUsedPercent: number | null;
}

const IDLE_DELIVERIES: ReadonlyArray<Delivery> = ["send"];

export function threadControls(projection: OrchestrationV2ThreadProjection): ThreadControls {
  const runtime = deriveThreadRuntime(projection);
  const running = threadRuntimeIsActive(runtime);
  const activeRunId = running ? (runtime?.activeRunId ?? null) : null;
  const workflow = deriveThreadQueueWorkflowState(projection);
  const canSteer = workflow.canPromoteToSteer && !runStopRequested(projection, activeRunId);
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
    interruptibleRunId: threadRuntimeHasInterruptibleRun(runtime)
      ? (runtime?.activeRunId ?? null)
      : null,
    requests: [...pending.approvals.map(approval), ...pending.userInputs.map(question)],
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
