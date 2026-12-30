/** Takes messages from the disk to the server. The outbox entry is written first and removed last. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date, effecttsgo/crypto-random-uuid -- runs at the edge, outside an Effect runtime
import { resolveComposerDispatchMode } from "@t3tools/client-runtime/state/composer-dispatch";
import {
  isAtomCommandInterrupted,
  isAtomCommandOutcomeUnknown,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  shouldRetryThreadOutboxDelivery,
  threadOutboxRetryDelayMs,
} from "@t3tools/client-runtime/state/thread-outbox";
import {
  CommandId,
  EnvironmentId,
  MessageId,
  PlanId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { restoreAttachmentOnlyBootstrapPrompt } from "@t3tools/shared/composerContextReferences";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { Uploads } from "./uploads.ts";
import type { Atoms } from "./atoms.ts";
import type { StoredDrafts } from "./drafts.ts";
import { errorSentence, failure } from "./errors.ts";
import type { Outbox, OutboxEntry, OutboxMessage } from "./outbox.ts";
import { soon } from "./store.ts";
import type { Delivery, Failure, Result, SendResult, ThreadRef } from "./types.ts";

export interface NewMessage {
  readonly id: string;
  readonly ref: ThreadRef;
  readonly text: string;
  readonly delivery: Delivery;
  /** Only when it differs from the thread's own. */
  readonly modelSelection: ModelSelection | null;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: ProviderInteractionMode;
  readonly attachments: OutboxMessage["attachments"];
  readonly sourcePlan: OutboxMessage["sourcePlan"];
  readonly start: OutboxMessage["start"];
  readonly fresh?: boolean;
  /** The box the text came from, if it was typed. */
  readonly draftKey: string | null;
}

/** What happened to a message, read from the thread once the server has it. */
export function observedDelivery(
  projection: OrchestrationV2ThreadProjection | null,
  messageId: string,
): Delivery | null {
  const item = projection?.turnItems.findLast(
    (candidate) => candidate.type === "user_message" && candidate.messageId === messageId,
  );
  if (item?.type === "user_message" && item.inputIntent === "steer") return "steer";
  const run = projection?.runs.find((candidate) => candidate.userMessageId === messageId);
  return run?.status === "queued" ? "queue" : run === undefined ? null : "send";
}

export interface Sender {
  /** Stores the message, and in the same step removes the draft it came from. */
  readonly send: (message: NewMessage) => Promise<SendResult>;
  readonly retry: (id: string) => Promise<SendResult>;
  readonly discard: (id: string) => Result;
  readonly close: () => void;
}

type Refused = { readonly refused: string };
/** `later` when it is unknown whether the server has it, or it never left. */
type Outcome = "delivered" | "later" | "gone" | Refused;

const BUSY_RETRY_MS = 3_000;
/** How long a message waits for another window to let go of the file before its person is told. */
const SAVING_MS = 30_000;

export function createSender(input: {
  readonly atoms: Atoms;
  readonly registry: AtomRegistry.AtomRegistry;
  readonly outbox: Outbox;
  readonly drafts: Pick<StoredDrafts, "consume">;
  /** The message is on disk and the draft is gone. */
  readonly onStored: (
    id: string,
    draft: { readonly key: string; readonly text: string } | null,
  ) => void;
  readonly attachments: Pick<Uploads, "upload" | "drop">;
  readonly hostLabel: (environmentId: EnvironmentId) => string;
}): Sender {
  const { atoms, registry, outbox, drafts, attachments } = input;
  /** Threads whose messages go out now. */
  const working = new Set<string>();
  let adding: Promise<unknown> = Promise.resolve();
  const attempts = new Map<string, number>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Who waits for the outcome of a message, by message id. */
  const waiters = new Map<string, (result: SendResult) => void>();
  let closed = false;

  const keyOf = (entry: Pick<OutboxMessage, "environmentId" | "threadId">) =>
    `${entry.environmentId}:${entry.threadId}`;
  const connected = (environmentId: string) =>
    registry.get(atoms.presentations.connectionPhaseAtom(EnvironmentId.make(environmentId))) ===
    "connected";
  const settle = (entry: OutboxMessage, outcome: "delivered" | "waiting" | Refused) => {
    waiters.get(entry.id)?.(
      typeof outcome === "string"
        ? { ok: true, id: entry.id, state: outcome, delivery: entry.delivery }
        : failure(outcome.refused),
    );
    waiters.delete(entry.id);
  };

  const dispatch = async (entry: OutboxEntry): Promise<Outcome> => {
    const environmentId = EnvironmentId.make(entry.environmentId);
    const modelSelection = entry.modelSelection as ModelSelection | null;
    const runtimeMode = entry.runtimeMode as RuntimeMode;
    const interactionMode = entry.interactionMode as ProviderInteractionMode;
    const { start, sourcePlan } = entry;
    const uploaded = await attachments.upload(environmentId, entry.attachments);
    if (uploaded === "later") return "later";
    if ("refused" in uploaded) return uploaded;
    let leaves: boolean;
    try {
      leaves = outbox.leaving(entry.id);
    } catch {
      return "later";
    }
    if (!leaves) return "gone";
    const result = await runAtomCommand(
      registry,
      atoms.commands.startTurn,
      {
        environmentId,
        input: {
          commandId: CommandId.make(entry.commandId),
          threadId: ThreadId.make(entry.threadId),
          message: {
            messageId: MessageId.make(entry.id),
            role: "user",
            text: restoreAttachmentOnlyBootstrapPrompt(entry.text, uploaded.length > 0),
            attachments: uploaded,
          },
          ...(modelSelection ? { modelSelection } : {}),
          ...(sourcePlan
            ? {
                sourceProposedPlan: {
                  threadId: ThreadId.make(sourcePlan.threadId),
                  planId: PlanId.make(sourcePlan.planId),
                },
              }
            : {}),
          runtimeMode,
          interactionMode,
          createdAt: entry.createdAt,
          ...(entry.fresh ? { freshContext: true } : {}),
          ...(start === null
            ? { dispatchMode: entry.delivery === "send" ? "auto" : entry.delivery }
            : {
                titleSeed: start.title,
                bootstrap: {
                  createThread: {
                    projectId: ProjectId.make(start.projectId),
                    title: start.title,
                    modelSelection: modelSelection!,
                    runtimeMode,
                    interactionMode,
                    branch: start.folder?.branch ?? null,
                    worktreePath: start.folder?.worktreePath ?? null,
                    createdAt: entry.createdAt,
                  },
                  ...(start.worktree
                    ? {
                        prepareWorktree: {
                          projectCwd: start.worktree.projectCwd,
                          baseBranch: start.worktree.baseBranch,
                          startFromOrigin: start.worktree.fromOrigin,
                        },
                        runSetupScript: true,
                      }
                    : {}),
                },
              }),
        },
      },
      { reportFailure: false },
    );
    if (result._tag === "Success") return "delivered";
    const error = squashAtomCommandFailure(result);
    return isAtomCommandInterrupted(result) ||
      isAtomCommandOutcomeUnknown(result) ||
      shouldRetryThreadOutboxDelivery(error)
      ? "later"
      : {
          refused: errorSentence(
            error,
            input.hostLabel(environmentId),
            "The server refused this message.",
          ),
        };
  };

  const again = (thread: Pick<OutboxMessage, "environmentId" | "threadId">, ms: number) => {
    const key = keyOf(thread);
    if (closed || timers.has(key)) return;
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        void work(thread);
      }, ms),
    );
  };

  /** Sends a thread's messages one after the other, oldest first, until one has to wait. */
  const work = async (thread: Pick<OutboxMessage, "environmentId" | "threadId">) => {
    const key = keyOf(thread);
    if (closed || working.has(key) || timers.has(key) || !connected(thread.environmentId)) return;
    working.add(key);
    try {
      while (!closed && connected(thread.environmentId)) {
        const entry = outbox.claim(thread.environmentId, thread.threadId);
        if (entry === "none") break;
        if (entry === "busy") {
          again(thread, BUSY_RETRY_MS);
          break;
        }
        const outcome = await dispatch(entry).catch((cause: unknown): Outcome => ({
          refused: errorSentence(cause, "This machine", "Sending failed."),
        }));
        if (closed) return;
        if (outcome === "later") {
          const attempt = (attempts.get(key) ?? 0) + 1;
          attempts.set(key, attempt);
          outbox.release(entry.id);
          again(thread, threadOutboxRetryDelayMs(attempt));
          break;
        }
        attempts.delete(key);
        if (outcome === "delivered") {
          outbox.complete(entry.id);
          attachments.drop(entry.attachments);
          settle(entry, "delivered");
        } else if (outcome !== "gone") {
          // The server remembers its refusal by command id, so another try needs a new one.
          outbox.refuse(entry.id, outcome.refused, crypto.randomUUID());
          settle(entry, outcome);
        }
      }
    } catch {
      // The disk did not take a note of it. Sending again is safe, because the server knows the command id.
      again(thread, BUSY_RETRY_MS);
    } finally {
      working.delete(key);
      for (const entry of outbox.get()) if (keyOf(entry) === key) settle(entry, "waiting");
    }
  };

  /** A new connection or the person's own wish does not wait for the next automatic try. */
  const hurry = (key?: string) => {
    for (const [waiting, timer] of timers) {
      if (key !== undefined && key !== waiting) continue;
      clearTimeout(timer);
      timers.delete(waiting);
    }
  };

  const drain = () => {
    const threads = new Map(
      outbox
        .get()
        .filter((entry) => entry.problem === null)
        .map((entry) => [keyOf(entry), entry]),
    );
    for (const entry of threads.values()) void work(entry);
  };

  /** Settles when the server answered, or as soon as the connection is gone. */
  const attempt = (entry: OutboxMessage): Promise<SendResult> =>
    new Promise((resolve) => {
      const environmentId = EnvironmentId.make(entry.environmentId);
      if (!connected(environmentId))
        return resolve({ ok: true, id: entry.id, state: "waiting", delivery: entry.delivery });
      const stop = registry.subscribe(
        atoms.presentations.connectionPhaseAtom(environmentId),
        (phase) => {
          if (phase !== "connected") settle(entry, "waiting");
        },
      );
      waiters.set(entry.id, (result) => {
        stop();
        resolve(result);
      });
      void work(entry);
    });

  const watched = new Map<EnvironmentId, () => void>();
  const watch = (environmentId: EnvironmentId) => {
    if (watched.has(environmentId)) return;
    watched.set(
      environmentId,
      registry.subscribe(
        atoms.presentations.connectionPhaseAtom(environmentId),
        (phase) => {
          if (phase !== "connected") return;
          hurry();
          drain();
        },
        { immediate: true },
      ),
    );
  };
  const stops = [
    registry.subscribe(
      atoms.catalog.catalogValueAtom,
      ({ entries }) => {
        for (const environmentId of entries.keys()) watch(environmentId);
      },
      { immediate: true },
    ),
    // Another client wrote a message and closed, or gave one back.
    outbox.subscribe(() => queueMicrotask(drain)),
  ];

  return {
    send: async ({ ref, draftKey, ...message }) => {
      const entry: OutboxMessage = {
        ...message,
        environmentId: ref.environmentId,
        threadId: ref.threadId,
        createdAt: new Date().toISOString(),
      };
      const commandId = crypto.randomUUID();
      // One after the other, so that messages keep their order when each has to wait for the disk.
      const added = adding.then(() =>
        soon(
          () =>
            outbox.add(entry, commandId, () => {
              if (draftKey !== null) drafts.consume(draftKey, message.text);
            }),
          SAVING_MS,
          () => closed,
        ),
      );
      adding = added.catch(() => {});
      try {
        await added;
      } catch {
        return failure(
          "The message could not be saved on this machine. Try again, and check the free disk space if that does not help.",
        );
      }
      input.onStored(entry.id, draftKey === null ? null : { key: draftKey, text: message.text });
      return attempt(entry);
    },
    retry: async (id) => {
      const entry = outbox.get().find((item) => item.id === id);
      const cleared = await soon(
        () => outbox.retry(id),
        SAVING_MS,
        () => closed,
      ).catch(() => false);
      if (!entry || !cleared) return failure("This message is already sent.");
      hurry(keyOf(entry));
      return attempt(entry);
    },
    discard: (id) => {
      const entry = outbox.get().find((item) => item.id === id);
      let outcome: ReturnType<typeof outbox.discard>;
      try {
        outcome = outbox.discard(id);
      } catch {
        return failure("Another window is saving right now. Try again.");
      }
      if (outcome === "gone" || !entry) return failure("This message is already sent.");
      if (outcome === "maybe sent")
        return failure(
          `This message may already have reached ${input.hostLabel(EnvironmentId.make(entry.environmentId))}. It clears once that machine answers.`,
        );
      attachments.drop(entry.attachments);
      return { ok: true };
    },
    close: () => {
      closed = true;
      for (const entry of outbox.get()) settle(entry, "waiting");
      for (const stop of [...stops, ...watched.values()]) stop();
      for (const timer of timers.values()) clearTimeout(timer);
    },
  };
}

/** T3's own choice for a plain send, or why the asked delivery is not possible now. */
export function resolveDelivery(
  asked: Delivery,
  running: boolean,
  deliveries: ReadonlyArray<Delivery>,
): Delivery | Failure {
  if (!running) return "send";
  const canSteer = deliveries.includes("steer");
  if (asked === "steer" && !canSteer)
    return failure(
      "This agent cannot take a message while it works. Queue it, or restart the turn with it.",
    );
  if (asked !== "send") return asked;
  const mode = resolveComposerDispatchMode({ running, alternateModifier: false, canSteer });
  return mode === "auto" ? "send" : mode;
}
