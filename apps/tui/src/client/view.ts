/** What the open thread shows beside its feed, read from the server's projection. Pure. */
import "./i18n.ts";
import {
  deriveLatestContextWindowSnapshot,
  keptProviderTurns,
  latestProviderTurnTokenUsage,
} from "@t3tools/client-runtime/state/context-window";
import { turnChanges, turnHasChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { deriveThreadCheckpointSummaries } from "@t3tools/client-runtime/state/thread-checkpoints";
import {
  canResumeThread,
  deriveResumableRunId,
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
import { askedFor } from "./areas/asks/view.ts";
import { attachmentsOf, type EntrySource, type TaskList, type TurnChanges } from "./entries.ts";
import type { Delivery, Request } from "./types.ts";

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

/** `mcp__scales__weigh: {"fruit":"melon"}`: T3 asks for the tool of an MCP server as if it was a command. */
function toolIn({ requestKind, detail }: ThreadPendingApproval): string | null {
  if (requestKind !== "command") return null;
  const [, server, tool, input] =
    /^mcp__(.+?)__([\w.-]+)(?::\s*(\{.*\}))?$/su.exec(detail?.trim() ?? "") ?? [];
  if (server === undefined || tool === undefined) return null;
  try {
    // Anything but its input behind the name could be a command after all.
    if (input !== undefined) JSON.parse(input);
  } catch {
    return null;
  }
  return `${server}: ${tool}${input === undefined ? "" : `\n${input}`}`;
}

/** The provider can ask before the server knows what for. Nobody may allow what they cannot read. */
function approval(
  request: ThreadPendingApproval,
  loading: boolean,
  canSaveRules: boolean,
): Request {
  const hooks = request.pushHooks;
  const tool = toolIn(request);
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
    createdAt: Date.parse(request.createdAt),
    about: request.requestKind,
    loading,
    title: loading
      ? "The agent asks for something. Details are still loading."
      : hooks
        ? "Run this repository's push hooks?"
        : tool !== null && !request.appName
          ? "Use this tool?"
          : (request.appName ?? APPROVAL_TITLES[request.requestKind] ?? "Allow this?"),
    detail: hooks
      ? pushHooksApprovalRows(hooks)
          .map((row) => `${row.label}: ${row.code}`)
          .join("\n")
      : (tool ?? request.detail ?? null),
    reason: request.reason ?? null,
    blocked: request.responseCapability === "live" ? null : GONE,
    decisions: loading ? decisions.filter((option) => refuses(option.id)) : decisions,
  };
}

function question(request: ThreadPendingUserInput): Request {
  return {
    kind: "question",
    id: request.requestId,
    createdAt: Date.parse(request.createdAt),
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
      ...(entry.multiSelect && {
        ...(entry.minSelections !== undefined && { least: entry.minSelections }),
        ...(entry.maxSelections !== undefined && { most: entry.maxSelections }),
        mayBeNone: entry.required !== true,
      }),
      // T3 takes no words in place of a number of choices that must be made.
      freeText:
        entry.allowCustomAnswer !== false &&
        !(entry.multiSelect && entry.required === true && entry.minSelections !== undefined),
      required: entry.required !== false,
    })),
  };
}

export interface ThreadControls {
  readonly running: boolean;
  readonly runningSince: number | null;
  readonly tasks: TaskList | null;
  readonly changes: ReadonlyArray<TurnChanges>;
  readonly resumableRunId: OrchestrationV2ThreadProjection["runs"][number]["id"] | null;
  readonly interruptibleRunId: OrchestrationV2ThreadProjection["runs"][number]["id"] | null;
  readonly requests: ReadonlyArray<Request>;
  readonly queued: EntrySource["queued"];
  readonly queuePaused: boolean;
  readonly resumable: "turn" | "queue" | null;
  readonly deliveries: ReadonlyArray<Delivery>;
  readonly contextUsedPercent: number | null;
}

const IDLE_DELIVERIES: ReadonlyArray<Delivery> = ["send"];

const LIVE_RUNS: ReadonlySet<string> = new Set([
  "preparing",
  "queued",
  "starting",
  "running",
  "waiting",
]);

/**
 * The newest task list. The rule only exists in apps/web (`findLatestTaskList`): plans do not arrive in the order of
 * their runs, and the server leaves a step "running" when its run ends.
 */
function currentTasks({ plans, runs }: OrchestrationV2ThreadProjection): TaskList | null {
  const ordinals = new Map<string | null, number>(runs.map((run) => [run.id, run.ordinal]));
  let latest: Extract<(typeof plans)[number], { kind: "todo_list" }> | null = null;
  for (const plan of plans)
    if (
      plan.kind === "todo_list" &&
      plan.status !== "superseded" &&
      (latest === null || (ordinals.get(plan.runId) ?? -1) >= (ordinals.get(latest.runId) ?? -1))
    )
      latest = plan;
  if (latest === null || latest.steps.length === 0) return null;
  const { reportedByRunId, runId, steps } = latest;
  const reporter = runs.find((run) => run.id === (reportedByRunId ?? runId));
  const live =
    reporter === undefined ||
    LIVE_RUNS.has(reporter.status) ||
    (reportedByRunId === undefined && runs.some((run) => LIVE_RUNS.has(run.status)));
  return {
    runId: reportedByRunId ?? runId,
    tasks: steps.map(({ id, text, status }) => ({
      id,
      text,
      status: status === "running" && !live ? "pending" : status,
    })),
  };
}

export const liveRunsOf = ({ runs }: Pick<OrchestrationV2ThreadProjection, "runs">) =>
  new Set<string>(runs.flatMap(({ id, status }) => (LIVE_RUNS.has(status) ? [id] : [])));

function changesOf(projection: OrchestrationV2ThreadProjection): ReadonlyArray<TurnChanges> {
  return deriveThreadCheckpointSummaries(projection).flatMap((turn) => {
    if (!turnHasChanges(turn)) return [];
    // Those of every repository the thread works in.
    const { count, additions, deletions } = turnChanges(turn).totals;
    return [{ runId: turn.runId, files: count, additions, deletions }];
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
  const resumableRunId = deriveResumableRunId(projection, runtime);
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
    changes: changesOf(projection),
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
      ...askedFor(projection),
    ],
    queued: workflow.queuedRuns.map(({ run, text, attachments }) => ({
      id: run.id,
      text,
      attachments: attachmentsOf(attachments),
      at: run.requestedAt.epochMilliseconds,
    })),
    queuePaused: workflow.isHeld,
    resumable:
      !running && canResumeThread(projection, resumableRunId, workflow.isHeld)
        ? resumableRunId === null
          ? "queue"
          : "turn"
        : null,
    resumableRunId,
    deliveries: running
      ? canSteer
        ? ["send", "steer", "queue", "restart"]
        : ["send", "queue", "restart"]
      : IDLE_DELIVERIES,
    contextUsedPercent: used == null ? null : Math.round(used),
  };
}
