/** One open thread: a live subscription while it is open, turned into plain values at most 30 times a second. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- the edge between atoms and the interface
import {
  executeAtomQuery,
  runAtomCommand,
  type AtomCommand,
} from "@t3tools/client-runtime/state/runtime";
import { buildPendingUserInputAnswers } from "@t3tools/client-runtime/state/pending-user-input";
import {
  type ApprovalResponder,
  declinePendingApprovals,
  derivePendingThreadRequests,
  sendApprovalFeedback,
} from "@t3tools/client-runtime/state/thread-requests";
import { appThreadOpens } from "@t3tools/client-runtime/state/thread-search";
import { deriveThreadQueueWorkflowState } from "@t3tools/client-runtime/state/thread-workflows";
import { createThreadVisitTracker } from "@t3tools/client-runtime/state/thread-visits";
import {
  EMPTY_ENVIRONMENT_THREAD_STATE,
  threadErrorText,
} from "@t3tools/client-runtime/state/threads";
import {
  turnItemDetailRevision,
  turnItemOutputText,
} from "@t3tools/client-runtime/work-log/item-detail";
import type { ThreadFeedActivity } from "@t3tools/client-runtime/work-log/thread-feed";
import { AuthSettingsWriteScope, sessionGrantsScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  OrchestrationV2ThreadProjection,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { DEFAULT_RUNTIME_MODE } from "@t3tools/contracts/providerPolicy";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { Atoms } from "./atoms.ts";
import type { Drafts } from "./drafts.ts";
import { commandResult, done, failure, notConnected } from "./errors.ts";
import { createFeed } from "./feed.ts";
import { modelLabel } from "./models.ts";
import type { Outbox } from "./outbox.ts";
import { wokeAt } from "./rows.ts";
import { observedDelivery, resolveDelivery, type Sender } from "./send.ts";
import { createSignal, keep } from "./signal.ts";
import type {
  Delivery,
  ModelChoice,
  OpenThread,
  Result,
  SendResult,
  Signal,
  ThreadHandle,
  ThreadRef,
} from "./types.ts";
import { threadControls } from "./view.ts";

const FRAME_MS = 33;
const ARRIVAL_MS = 1_000;

export interface ThreadServices {
  readonly atoms: Atoms;
  readonly registry: AtomRegistry.AtomRegistry;
  readonly drafts: Drafts;
  readonly outbox: Outbox;
  readonly sender: Sender;
  readonly hostLabel: (environmentId: EnvironmentId) => string;
  readonly models: (
    ref: ThreadRef,
    projectId: () => OrchestrationV2ThreadProjection["thread"]["projectId"] | null,
    current: () => ModelSelection | null,
  ) => Signal<ReadonlyArray<ModelChoice>> & {
    readonly refresh: () => void;
    readonly close: () => void;
  };
}

/** Everything an activity shows when opened: what was asked, then what came back. */
function detailText(activity: ThreadFeedActivity, item: OrchestrationV2TurnItem): string {
  const output = turnItemOutputText(item);
  const parts = (() => {
    switch (item.type) {
      case "command_execution":
        return [`$ ${item.input}`, output, item.exitCode ? `Exit code ${item.exitCode}` : null];
      case "reasoning":
        return [item.text];
      case "file_change":
        return [item.diffStr ?? activity.getFullDetail()];
      case "dynamic_tool":
        return [JSON.stringify(item.input, null, 2), output];
      default:
        return [output ?? activity.getFullDetail() ?? activity.detail];
    }
  })();
  return parts.filter((part) => typeof part === "string" && part !== "").join("\n\n");
}

export function createVisits(services: Pick<ThreadServices, "atoms">) {
  const { atoms } = services;
  return createThreadVisitTracker({
    threadOpens: appThreadOpens,
    threadShellAtom: (ref) =>
      Atom.make((get) => {
        const shell = get(atoms.threadShells.threadShellAtom(ref));
        return shell && { ...shell, wokeAt: wokeAt(shell, new Date().toISOString()) };
      }),
    sessionGenerationAtom: atoms.catalog.sessionGenerationAtom,
    visit: atoms.commands.visit,
  });
}

export function openThread(
  services: ThreadServices,
  visits: ReturnType<typeof createVisits>,
  ref: ThreadRef,
): ThreadHandle {
  const { atoms, registry, outbox, sender } = services;
  const { environmentId, threadId } = ref;
  const host = () => services.hostLabel(environmentId);
  const feed = createFeed();
  const draft = services.drafts.open(`${environmentId}:${threadId}`);
  const stateAtom = atoms.threads.stateAtom(environmentId, threadId);
  const shellAtom = atoms.threadShells.threadShellAtom(ref);
  const phaseAtom = atoms.presentations.connectionPhaseAtom(environmentId);
  const providersAtom = atoms.server.providersValueAtom(environmentId);
  let loadingEarlier = false;
  /** A model of another provider replaces the running session, so it waits for the next message. */
  let pickedModel: ModelSelection | null = null;

  const lastSeen = Date.parse(registry.get(shellAtom)?.lastVisitedAt ?? "");
  const seenAt = Number.isNaN(lastSeen) ? null : lastSeen;
  const canSaveRules = () => {
    const session = AsyncResult.getOrElse(
      registry.get(atoms.session.sessionStateAtom(environmentId)),
      () => null,
    );
    return session !== null && sessionGrantsScope(session, AuthSettingsWriteScope);
  };

  const mine = () =>
    outbox
      .get()
      .filter((entry) => entry.environmentId === environmentId && entry.threadId === threadId);
  /** The server does not know a thread yet whose first message has not arrived. */
  const notCreated = () => mine().some((entry) => entry.start !== null);
  const threadState = () =>
    stopState === null
      ? EMPTY_ENVIRONMENT_THREAD_STATE
      : AsyncResult.getOrElse(registry.get(stateAtom), () => EMPTY_ENVIRONMENT_THREAD_STATE);
  const projection = () => Option.getOrNull(threadState().data);

  const read = (previous?: OpenThread): OpenThread => {
    const state = threadState();
    const data = Option.getOrNull(state.data);
    const shell = registry.get(shellAtom);
    const providers = registry.get(providersAtom) ?? [];
    const source = data?.thread ?? shell;
    const starting = mine().find((entry) => entry.start !== null);
    const model =
      pickedModel ??
      source?.modelSelection ??
      (starting?.modelSelection as ModelSelection | null | undefined);
    const live = state.status === "live" && registry.get(phaseAtom) === "connected";
    const { interruptibleRunId: _run, ...controls } = data
      ? threadControls(data, canSaveRules())
      : {
          interruptibleRunId: null,
          running: false,
          runningSince: null,
          tasks: [],
          changes: [],
          requests: [],
          queued: [],
          queuePaused: false,
          deliveries: ["send" as const],
          contextUsedPercent: null,
        };
    const known = new Set(data?.messages.map((message) => message.id as string));
    const next: OpenThread = {
      ref,
      title: source?.title ?? starting?.start?.title ?? previous?.title ?? "",
      freshness: live ? "live" : "cached",
      loading: data === null && Option.isNone(state.error) && state.status !== "deleted",
      problem:
        state.status === "deleted"
          ? "This thread was deleted."
          : Option.match(state.error, {
              onNone: () => null,
              onSome: (error) => threadErrorText(error),
            }),
      feed: data
        ? feed.build({ projection: data, hasEarlier: state.history.hasMoreHistory, providers })
        : [],
      hasEarlier: state.history.hasMoreHistory,
      loadingEarlier,
      seenAt,
      ...controls,
      unconfirmed: mine()
        .filter((entry) => !known.has(entry.id))
        .map(({ id, text, problem }) => ({ id, text, problem })),
      settings: {
        model: model ?? ({ instanceId: "", model: "" } as unknown as ModelSelection),
        modelLabel: model ? modelLabel(providers, model) : "",
        runtimeMode: source?.runtimeMode ?? DEFAULT_RUNTIME_MODE,
        interactionMode: source?.interactionMode ?? "default",
      },
    };
    if (previous === undefined) return next;
    // The feed keeps its own identity; comparing its projection rows deeply would cost more than it saves.
    const { feed: rows, ...rest } = next;
    const { feed: shownRows, ...shown } = previous;
    const kept = Object.fromEntries(
      Object.entries(rest).map(([key, value]) => [
        key,
        keep(shown[key as keyof typeof shown], value),
      ]),
    ) as typeof rest;
    return rows === shownRows &&
      Object.keys(rest).every(
        (key) => kept[key as keyof typeof rest] === shown[key as keyof typeof rest],
      )
      ? previous
      : { ...kept, feed: rows };
  };

  let stopState: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let emittedAt = 0;
  let closed = false;
  const stops: Array<() => void> = [];
  const state = createSignal(read());
  const models = services.models(
    ref,
    () => projection()?.thread.projectId ?? registry.get(shellAtom)?.projectId ?? null,
    () => pickedModel ?? projection()?.thread.modelSelection ?? null,
  );

  const emit = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (closed) return;
    emittedAt = performance.now();
    const before = state.get();
    state.set(read(before));
    if (state.get().settings.model !== before.settings.model) models.refresh();
  };
  const changed = () => {
    if (closed || timer !== null) return;
    timer = setTimeout(emit, Math.max(0, FRAME_MS - (performance.now() - emittedAt)));
  };
  const attach = () => {
    if (stopState !== null || notCreated()) return;
    stopState = registry.subscribe(stateAtom, changed);
    changed();
  };
  stops.push(
    registry.subscribe(shellAtom, changed),
    registry.subscribe(phaseAtom, changed),
    registry.subscribe(providersAtom, changed),
    outbox.subscribe(() => {
      attach();
      changed();
    }),
  );
  attach();
  emit();

  const run = async <Input extends { readonly threadId: ThreadId }, A, E>(
    command: AtomCommand<{ readonly environmentId: EnvironmentId; readonly input: Input }, A, E>,
    input: Omit<Input, "threadId">,
    fallback: string,
  ): Promise<Result> =>
    commandResult(
      await runAtomCommand(
        registry,
        command,
        { environmentId, input: { ...input, threadId } as unknown as Input },
        { reportFailure: false },
      ),
      host(),
      fallback,
    );
  const workflow = () => {
    const data = projection();
    return data && deriveThreadQueueWorkflowState(data);
  };

  /** Where the message ended up, once the live thread shows it. */
  const arrival = (messageId: string) =>
    new Promise<Delivery | null>((resolve) => {
      const settle = (value: Delivery | null) => {
        clearTimeout(limit);
        stop();
        resolve(value);
      };
      const limit = setTimeout(() => settle(null), ARRIVAL_MS);
      const stop = registry.subscribe(stateAtom, () => {
        const seen = observedDelivery(projection(), messageId);
        if (seen !== null) settle(seen);
      });
      const seen = observedDelivery(projection(), messageId);
      if (seen !== null) settle(seen);
    });

  const post = async (text: string, delivery: Delivery): Promise<SendResult> => {
    const { running, settings } = state.get();
    if (settings.modelLabel === "") return failure("This thread is still loading. Try again.");

    const model = pickedModel;
    const result = await sender.send(
      {
        ref,
        text,
        delivery,
        modelSelection: model,
        runtimeMode: settings.runtimeMode,
        interactionMode: settings.interactionMode,
        start: null,
      },
      () => {
        if (draft.get() === text) draft.set("");
      },
    );
    if (!result.ok) return result;
    if (pickedModel === model) pickedModel = null;
    return result.state === "delivered" && running && delivery !== "restart"
      ? { ...result, delivery: (await arrival(result.id)) ?? delivery }
      : result;
  };

  const loadWork = (anchors: ReadonlyArray<string>) => {
    for (const workAnchorId of anchors)
      void runAtomCommand(
        registry,
        atoms.commands.loadEarlierHistory,
        { environmentId, input: { threadId, workAnchorId } },
        { reportFailure: false },
      );
  };

  let stopVisit: (() => void) | null = null;
  const setVisible = (visible: boolean) => {
    if (visible && stopVisit === null && !closed) stopVisit = registry.mount(visits(ref));
    if (!visible) {
      stopVisit?.();
      stopVisit = null;
    }
  };

  return {
    get: state.get,
    subscribe: state.subscribe,
    models,
    draft,
    setVisible,
    toggleGroup: (id) => {
      loadWork(feed.toggle(id));
      emit();
    },
    groupTime: feed.groupTime,
    loadEarlier: async () => {
      if (loadingEarlier || !state.get().hasEarlier) return done;
      loadingEarlier = true;
      emit();
      const result = await runAtomCommand(
        registry,
        atoms.commands.loadEarlierHistory,
        { environmentId, input: { threadId } },
        { reportFailure: false },
      );
      loadingEarlier = false;
      emit();
      if (result._tag === "Success" && result.value._tag === "error")
        return failure(result.value.message);
      return commandResult(result, host(), "Earlier messages could not be loaded.");
    },
    detail: async (activityId) => {
      const activity = state
        .get()
        .feed.flatMap((entry) => (entry.type === "activity-group" ? entry.activities : []))
        .find((entry) => entry.id === activityId);
      if (!activity) return null;
      const { item, sourceThreadId, sourceItemId } = activity.projectedItem;
      if (!activity.fetchesDetail) return detailText(activity, item) || null;
      const fetched = await executeAtomQuery(
        registry,
        atoms.orchestration.turnItem({
          environmentId,
          input: {
            threadId: sourceThreadId,
            itemId: sourceItemId,
            revision: turnItemDetailRevision(item),
          },
        }),
        { reportFailure: false },
      );
      return fetched._tag === "Success" && fetched.value.item
        ? detailText(activity, fetched.value.item) || null
        : null;
    },
    send: async (text, asked) => {
      if (text.trim() === "") return failure("Write a message first.");
      const { running, deliveries } = state.get();
      const delivery = resolveDelivery(asked, running, deliveries);
      return typeof delivery === "string" ? post(text, delivery) : delivery;
    },
    redirect: async (text) => {
      if (text.trim() === "") return failure("Write a message first.");
      const data = projection();
      if (!data || registry.get(phaseAtom) !== "connected") return failure(notConnected(host()));
      const { approvals } = derivePendingThreadRequests(data);
      const answer: ApprovalResponder = (requestId, decision, feedback) =>
        runAtomCommand(
          registry,
          atoms.commands.respondToApproval,
          {
            environmentId,
            input: { threadId, requestId, decision, ...(feedback ? { feedback } : {}) },
          },
          { reportFailure: false },
        );
      const first = approvals[0];
      if (first?.supportsFeedback && first.responseCapability === "live") {
        // The agent reads the text as the reason of the refusal, inside the same turn.
        if (!(await sendApprovalFeedback(first, text, answer)))
          return failure("The approval could not be declined. It may be answered already.");
        if (draft.get() === text) draft.set("");
        return { ok: true, id: first.requestId, state: "delivered", delivery: "steer" };
      }
      if (!(await declinePendingApprovals(approvals, answer)))
        return failure("The approval could not be declined. It may be answered already.");
      return post(text, "send");
    },
    retryUnconfirmed: sender.retry,
    discardUnconfirmed: async (id) => sender.discard(id),
    interrupt: async () => {
      const data = projection();
      const controls = data && threadControls(data);
      if (!controls?.running) return failure("Nothing is running in this thread.");
      // A run that is only starting has no id to stop yet; without one the server stops the thread.
      const runId = controls.interruptibleRunId;
      return run(
        atoms.commands.interruptTurn,
        runId === null ? {} : { runId },
        "The agent could not be stopped.",
      );
    },
    decide: (requestId, decision) =>
      run(
        atoms.commands.respondToApproval,
        { requestId, decision },
        "The answer did not reach the agent.",
      ),
    answer: async (requestId, given) => {
      const data = projection();
      const request =
        data &&
        derivePendingThreadRequests(data).userInputs.find((item) => item.requestId === requestId);
      if (!request) return failure("This question is already answered.");
      const answers = buildPendingUserInputAnswers(
        request.questions,
        Object.fromEntries(
          Object.entries(given).map(([id, answer]) => [
            id,
            { selectedOptionValues: answer.selected, customAnswer: answer.text },
          ]),
        ),
      );
      if (answers === null) return failure("Answer every question first.");
      return run(
        atoms.commands.respondToUserInput,
        { requestId, answers },
        "The answer did not reach the agent.",
      );
    },
    dismiss: (requestId) =>
      run(atoms.commands.dismissUserInput, { requestId }, "The question could not be closed."),
    editQueued: (id, text) =>
      text.trim() === ""
        ? Promise.resolve(failure("A queued message cannot be empty. Remove it instead."))
        : run(
            atoms.commands.editQueuedRun,
            { runId: id as RunId, text },
            "It may have started already.",
          ),
    cancelQueued: (id) =>
      run(atoms.commands.cancelQueuedRun, { runId: id as RunId }, "It may have started already."),
    moveQueued: (id, before) =>
      run(
        atoms.commands.reorderQueuedRun,
        { runId: id as RunId, beforeRunId: before as RunId | null },
        "The queue could not be changed.",
      ),
    sendQueuedNow: async (id) => {
      const queue = workflow();
      if (queue?.canSendNow)
        return run(
          atoms.commands.resumeThreadQueue,
          { runId: id as RunId },
          "It could not be started.",
        );
      if (queue?.activeRun && queue.canPromoteToSteer)
        return run(
          atoms.commands.promoteQueuedRun,
          { queuedRunId: id as RunId, targetRunId: queue.activeRun.id },
          "It could not be sent now.",
        );
      return failure("This agent cannot take a message while it works. Stop it first.");
    },
    resumeQueue: () => run(atoms.commands.resumeThreadQueue, {}, "The queue could not be resumed."),
    setModel: async (selection) => {
      const current = projection()?.thread.modelSelection;
      if (current && current.instanceId !== selection.instanceId) {
        pickedModel = selection;
        emit();
        models.refresh();
        return done;
      }
      pickedModel = null;
      return run(
        atoms.commands.setModelSelection,
        { modelSelection: selection },
        "The model could not be changed.",
      );
    },
    setRuntimeMode: (runtimeMode) =>
      run(atoms.commands.setRuntimeMode, { runtimeMode }, "The access mode could not be changed."),
    setInteractionMode: (interactionMode) =>
      run(atoms.commands.setInteractionMode, { interactionMode }, "The mode could not be changed."),
    close: () => {
      if (closed) return;
      closed = true;
      setVisible(false);
      if (timer !== null) clearTimeout(timer);
      stopState?.();
      models.close();
      for (const stop of stops) stop();
      services.drafts.flush();
    },
  };
}
