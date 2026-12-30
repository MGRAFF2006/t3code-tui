/** What a person can do in an open thread. Each action ends in a result, never in an exception. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date, effecttsgo/crypto-random-uuid -- the edge between atoms and the interface
import { type AtomCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { buildPendingUserInputAnswers } from "@t3tools/client-runtime/state/pending-user-input";
import {
  type ApprovalResponder,
  declinePendingApprovals,
  derivePendingThreadRequests,
  sendApprovalFeedback,
} from "@t3tools/client-runtime/state/thread-requests";
import { resumeThread } from "@t3tools/client-runtime/state/resume-thread";
import { deriveThreadQueueWorkflowState } from "@t3tools/client-runtime/state/thread-workflows";
import {
  type EnvironmentId,
  MessageId,
  type RunId,
  type ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type * as Atom from "effect/reactivity/Atom";
import type { LinkActions } from "./areas/pulls/types.ts";
import type { UserInputAttachments } from "@t3tools/contracts/providerPolicy";
import { wrongChoice } from "./areas/asks/choice.ts";
import type { AskActions } from "./areas/asks/types.ts";
import type { SecretActions } from "./areas/secrets/types.ts";
import type { GuestActions } from "./areas/guests/types.ts";
import { downloadAsset } from "./areas/attachments/live.ts";
import { failedMessage } from "./areas/next/live.ts";
import type { SetupActions } from "./areas/setup/types.ts";
import type { HistoryActions } from "./areas/rewind/types.ts";
import { threadDraft } from "./drafts.ts";
import type { ChosenModel } from "./chosen-model.ts";
import { commandResult, done, failure, notConnected } from "./errors.ts";
import { observedDelivery, resolveDelivery } from "./send.ts";
import type { ThreadServices } from "./thread.ts";
import type {
  Attachment,
  Delivery,
  OpenThread,
  Result,
  SendResult,
  Signal,
  ThreadRef,
} from "./types.ts";
import { threadControls } from "./view.ts";
import type { LiveThread, MessageInput } from "./worker/protocol.ts";

const ARRIVAL_MS = 1_000;
const QUIET = { reportFailure: false } as const;
const NOT_DECLINED = "The approval could not be declined. It may be answered already.";
const ANOTHER_APPROVAL = "Another approval is waiting. Read it first, then send again.";

/** The live state an action reads. */
export interface ThreadCore {
  readonly ref: ThreadRef;
  readonly state: Signal<OpenThread>;
  readonly projection: () => OrchestrationV2ThreadProjection | null;
  readonly projectionAtom: Atom.Atom<unknown>;
  readonly connected: () => boolean;
  /** Shows the newest state now, so an action that resolved is also visible. */
  readonly refresh: () => void;
  readonly chosen: ChosenModel;
}

type Actions = Omit<
  LiveThread,
  | keyof HistoryActions
  | keyof LinkActions
  | keyof SetupActions
  | keyof AskActions
  | keyof SecretActions
  | keyof GuestActions
  | "dismissSuggestedPrompt"
  | "get"
  | "subscribe"
  | "seen"
  | "hidden"
  | "toggle"
  | "foldUpdates"
  | "loadEarlier"
  | "detail"
  | "proposedChange"
  | "images"
  | "models"
  | "close"
>;

export function threadActions(services: ThreadServices, core: ThreadCore): Actions {
  const { atoms, registry, sender } = services;
  const { ref, state, projection, connected } = core;
  const { environmentId, threadId } = ref;
  const host = () => services.hostLabel(environmentId);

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
        QUIET,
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
      const stop = registry.subscribe(core.projectionAtom, () => {
        const seen = observedDelivery(projection(), messageId);
        if (seen !== null) settle(seen);
      });
      const seen = observedDelivery(projection(), messageId);
      if (seen !== null) settle(seen);
    });

  const post = async (
    { id, text, attachments }: MessageInput,
    delivery: Delivery,
    draftKey: string | null = threadDraft(environmentId, threadId),
    fresh = false,
  ): Promise<SendResult> => {
    const { running, settings } = state.get();
    if (settings.modelLabel === "") return failure("This thread is still loading. Try again.");

    // What the line above the box says when Enter is pressed is what answers.
    const model = core.chosen.get();
    const result = await sender.send({
      id,
      ref,
      text,
      delivery,
      modelSelection: model,
      runtimeMode: settings.runtimeMode,
      interactionMode: settings.interactionMode,
      attachments,
      sourcePlan: null,
      start: null,
      ...(fresh ? { fresh } : {}),
      draftKey,
    });
    if (!result.ok) return result;
    core.chosen.forgetLost();
    core.chosen.took(model, id, delivery === "queue");
    return result.state === "delivered" && running && delivery !== "restart"
      ? { ...result, delivery: (await arrival(result.id)) ?? delivery }
      : result;
  };

  return {
    send: async ({ delivery: asked, fresh, ...message }) => {
      if (message.text.trim() === "" && message.attachments.length === 0)
        return failure("Write a message first.");
      const { running, deliveries, canStartFresh } = state.get();
      if (fresh && !canStartFresh)
        return failure("The agent cannot start anew here. Open a new thread instead.");
      // T3 never puts such a message into a running turn, so it says from the start that this one waits.
      const delivery = fresh && running ? "queue" : resolveDelivery(asked, running, deliveries);
      return typeof delivery === "string" ? post(message, delivery, undefined, fresh) : delivery;
    },
    redirect: async ({ shown, ...message }) => {
      const { text } = message;
      if (text.trim() === "") return failure("Write a message first.");
      const pending = () => {
        const data = projection();
        return data ? derivePendingThreadRequests(data).approvals : [];
      };
      if (!connected()) return failure(notConnected(host()));
      const answer: ApprovalResponder = (requestId, decision, feedback) =>
        runAtomCommand(
          registry,
          atoms.commands.respondToApproval,
          {
            environmentId,
            input: { threadId, requestId, decision, ...(feedback ? { feedback } : {}) },
          },
          QUIET,
        );
      const unseen = () => pending().some((request) => !shown.includes(request.requestId));
      if (unseen()) return failure(ANOTHER_APPROVAL);
      const approvals = pending();
      const first = approvals[0];
      if (
        first?.supportsFeedback &&
        first.responseCapability === "live" &&
        message.attachments.length === 0
      ) {
        // The agent reads the text as the reason of the refusal, inside the same turn.
        if (!(await sendApprovalFeedback(first, text, answer))) return failure(NOT_DECLINED);
        services.discardDraft(threadDraft(environmentId, threadId), text);
        return { ok: true, id: first.requestId, state: "delivered", delivery: "steer" };
      }
      if (!(await declinePendingApprovals(approvals, answer))) return failure(NOT_DECLINED);
      return unseen() ? failure(ANOTHER_APPROVAL) : post(message, "send");
    },
    retryTurn: async () => {
      const message = failedMessage(projection());
      if (message === null || !state.get().canRetryTurn)
        return failure("There is no failed turn to try again.");
      const attachments: Array<Attachment> = [];
      const drop = () => services.uploads.drop(attachments);
      for (const { id, name } of message.attachments ?? []) {
        const file = await downloadAsset(
          services,
          environmentId,
          { _tag: "attachment", attachmentId: id },
          `${name} could not be fetched again, so nothing was sent.`,
        );
        const kept = file.ok ? await services.keepFile({ name, bytes: file.bytes }) : file;
        if ("ok" in kept) {
          drop();
          return kept;
        }
        attachments.push(kept);
      }
      // oxlint-disable-next-line effecttsgo/crypto-random-uuid -- the edge between atoms and the interface
      return post({ id: crypto.randomUUID(), text: message.text, attachments }, "send", null);
    },
    retryUnconfirmed: sender.retry,
    discardUnconfirmed: async (id) => sender.discard(id),
    interrupt: async () => {
      const data = projection();
      const controls = data && threadControls(data);
      if (!controls?.running && state.get().background.length === 0)
        return failure("Nothing is running in this thread.");
      // A run that is only starting has no id to stop yet; without one the server stops the thread.
      const runId = controls?.interruptibleRunId ?? null;
      return run(
        atoms.commands.interruptTurn,
        runId === null ? {} : { runId },
        "The agent could not be stopped.",
      );
    },
    decide: async (requestId, decision) => {
      const request = state.get().requests.find((entry) => entry.id === requestId);
      if (request?.kind !== "approval") return failure("This is already answered.");
      // Checked here as well as in the interface: what nobody could read, nobody allowed.
      if (request.loading && decision !== "decline" && decision !== "cancel")
        return failure("What the agent wants to do is still loading. You can only decline it now.");
      return run(
        atoms.commands.respondToApproval,
        { requestId, decision },
        "The answer did not reach the agent.",
      );
    },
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
            {
              selectedOptionValues: answer.selected,
              customAnswer: answer.text,
              attachmentCount: answer.attachments?.length ?? 0,
            },
          ]),
        ),
      );
      if (answers === null) {
        const shown = state.get().requests.find(({ id }) => id === requestId);
        return failure(
          (shown?.kind === "question" ? wrongChoice(shown.questions, given) : null) ??
            "Answer every question first.",
        );
      }
      const files: Record<string, UserInputAttachments[string]> = {};
      const sent: Array<Attachment> = [];
      for (const [id, { attachments = [] }] of Object.entries(given)) {
        if (attachments.length === 0) continue;
        const uploaded = await services.uploads.upload(environmentId, attachments);
        if (uploaded === "later") return failure(notConnected(host()));
        if ("refused" in uploaded) return failure(uploaded.refused);
        files[id] = uploaded as UserInputAttachments[string];
        sent.push(...attachments);
      }
      const answered = await run(
        atoms.commands.respondToUserInput,
        { requestId, answers, ...(sent.length > 0 ? { attachmentsByQuestionId: files } : {}) },
        "The answer did not reach the agent.",
      );
      if (answered.ok) services.uploads.drop(sent);
      return answered;
    },
    dismiss: (requestId) =>
      run(atoms.commands.dismissUserInput, { requestId }, "The question could not be closed."),
    editQueued: async (id, text, attachments) => {
      const queued = workflow()?.queuedRuns.find(({ run: { id: runId } }) => runId === id);
      if (!queued) return failure("It has started already.");
      if (text.trim() === "" && (attachments ?? queued.attachments).length === 0)
        return failure("A queued message cannot be empty. Remove it instead.");
      const own = new Map(queued.attachments.map((file) => [file.id as string, file]));
      const added = attachments?.filter((file) => !own.has(file.id)) ?? [];
      const uploaded = await services.uploads.upload(environmentId, added);
      if (uploaded === "later") return failure(notConnected(host()));
      if ("refused" in uploaded) return failure(uploaded.refused);
      const edited = await run(
        atoms.commands.editQueuedRun,
        {
          runId: queued.run.id,
          text,
          ...(attachments
            ? {
                edit: {
                  messageId: queued.messageId,
                  attachments: [
                    ...attachments.flatMap(({ id: fileId }) => own.get(fileId) ?? []),
                    ...uploaded,
                  ],
                  ...(queued.context ? { context: queued.context } : {}),
                },
              }
            : {}),
        },
        "It may have started already.",
      );
      if (edited.ok) services.uploads.drop(added);
      return edited;
    },
    cancelQueued: (id) => {
      // Before the thread shows it, or the choice would go as if the message had been answered.
      core.chosen.notTaken();
      return run(
        atoms.commands.cancelQueuedRun,
        { runId: id as RunId },
        "It may have started already.",
      );
    },
    moveQueued: (id, before) => {
      core.chosen.notTaken();
      return run(
        atoms.commands.reorderQueuedRun,
        { runId: id as RunId, beforeRunId: before as RunId | null },
        "The queue could not be changed.",
      );
    },
    sendQueuedNow: async (id) => {
      const queue = workflow();
      if ((queue?.queuedRuns.length ?? 0) > 1) core.chosen.notTaken();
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
    resume: async () => {
      const data = projection();
      const controls = data && threadControls(data);
      if (!data || !controls?.resumable) return failure("There is nothing to go on with.");
      const { runtimeMode, interactionMode } = data.thread;
      const send =
        <Input, A, E>(
          command: AtomCommand<
            { readonly environmentId: EnvironmentId; readonly input: Input },
            A,
            E
          >,
        ) =>
        (request: { readonly environmentId: EnvironmentId; readonly input: Input }) =>
          runAtomCommand(registry, command, request, QUIET);
      const { commands } = atoms;
      const model = core.chosen.get();
      const messageId = MessageId.make(crypto.randomUUID());
      const result = await resumeThread<unknown>({
        thread: { environmentId, id: threadId, runtimeMode, interactionMode },
        resumableRunId: controls.resumableRunId,
        queueHeld: controls.queuePaused,
        runtimeMode,
        interactionMode,
        modelSelection: model,
        messageId,
        createdAt: new Date().toISOString(),
        setRuntimeMode: send(commands.setRuntimeMode),
        setInteractionMode: send(commands.setInteractionMode),
        startTurn: send(commands.startTurn),
        resumeQueue: send(commands.resumeThreadQueue),
      });
      if (result._tag === "Success") {
        core.chosen.forgetLost();
        core.chosen.took(model, messageId, false);
      }
      return commandResult(result, host(), "The agent could not go on.");
    },
    setModel: async (selection) => {
      const before = core.chosen.kept();
      core.chosen.choose(selection);
      core.refresh();
      // Another provider replaces the running session, so that waits for a message. The same one can tell the thread now,
      // for turns that nobody writes. Neither is needed for the next message, which brings its model along.
      const current = projection()?.thread.modelSelection;
      if (current?.instanceId !== selection.instanceId || !connected()) return done;
      const changed = await run(
        atoms.commands.setModelSelection,
        { modelSelection: selection },
        "The model could not be changed.",
      );
      if (!changed.ok && connected()) {
        core.chosen.takeBack(selection, before);
        core.refresh();
        return changed;
      }
      return done;
    },
    setRuntimeMode: (runtimeMode) =>
      run(atoms.commands.setRuntimeMode, { runtimeMode }, "The access mode could not be changed."),
    setInteractionMode: (interactionMode) =>
      run(atoms.commands.setInteractionMode, { interactionMode }, "The mode could not be changed."),
  };
}
