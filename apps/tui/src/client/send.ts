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
  ProjectId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { Atoms } from "./atoms.ts";
import { errorSentence, failure } from "./errors.ts";
import type { Outbox, OutboxEntry } from "./outbox.ts";
import type { Delivery, Failure, Result, SendResult, ThreadRef } from "./types.ts";

export interface NewMessage {
  readonly ref: ThreadRef;
  readonly text: string;
  readonly delivery: Delivery;
  /** Only when it differs from the thread's own. */
  readonly modelSelection: ModelSelection | null;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: ProviderInteractionMode;
  readonly start: OutboxEntry["start"];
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
  /** `stored` runs when the text is safe on disk. */
  readonly send: (message: NewMessage, stored: () => void) => Promise<SendResult>;
  readonly retry: (id: string) => Promise<SendResult>;
  readonly discard: (id: string) => Result;
  readonly close: () => void;
}

export function createSender(input: {
  readonly atoms: Atoms;
  readonly registry: AtomRegistry.AtomRegistry;
  readonly outbox: Outbox;
  readonly hostLabel: (environmentId: EnvironmentId) => string;
}): Sender {
  const { atoms, registry, outbox } = input;
  const inFlight = new Map<string, Promise<SendResult>>();
  const attempts = new Map<string, number>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let closed = false;

  const connected = (environmentId: string) =>
    registry.get(atoms.presentations.connectionPhaseAtom(EnvironmentId.make(environmentId))) ===
    "connected";

  const dispatch = async (entry: OutboxEntry): Promise<SendResult> => {
    const environmentId = EnvironmentId.make(entry.environmentId);
    const threadId = ThreadId.make(entry.threadId);
    const modelSelection = entry.modelSelection as ModelSelection | null;
    const runtimeMode = entry.runtimeMode as RuntimeMode;
    const interactionMode = entry.interactionMode as ProviderInteractionMode;
    const { start } = entry;
    outbox.put({ ...entry, attempted: true, problem: null });
    if (process.env.T3_TUI_DEBUG) console.log("dispatching", entry.text);
    const result = await runAtomCommand(
      registry,
      atoms.commands.startTurn,
      {
        environmentId,
        input: {
          commandId: CommandId.make(entry.commandId),
          threadId,
          message: {
            messageId: MessageId.make(entry.id),
            role: "user",
            text: entry.text,
            attachments: [],
          },
          ...(modelSelection ? { modelSelection } : {}),
          runtimeMode,
          interactionMode,
          createdAt: entry.createdAt,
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
                    branch: null,
                    worktreePath: null,
                    createdAt: entry.createdAt,
                  },
                  ...(start.worktree
                    ? {
                        prepareWorktree: {
                          projectCwd: start.worktree.projectCwd,
                          // Newer servers pick the project's default branch themselves.
                          ...(registry.get(atoms.server.configValueAtom(environmentId))?.environment
                            .capabilities.worktreeLaunchWithoutBaseRef === true
                            ? {}
                            : { baseBranch: "HEAD" }),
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
    if (process.env.T3_TUI_DEBUG) console.log("dispatched", entry.text, result._tag);
    if (result._tag === "Success") {
      attempts.delete(entry.id);
      outbox.remove(entry.id);
      return { ok: true, id: entry.id, state: "delivered", delivery: entry.delivery };
    }
    if (process.env.T3_TUI_DEBUG) console.log("dispatch failed", result.cause);
    const error = squashAtomCommandFailure(result);
    if (
      isAtomCommandInterrupted(result) ||
      isAtomCommandOutcomeUnknown(result) ||
      shouldRetryThreadOutboxDelivery(error)
    ) {
      const attempt = (attempts.get(entry.id) ?? 0) + 1;
      attempts.set(entry.id, attempt);
      if (!closed) {
        const timer = setTimeout(() => {
          timers.delete(timer);
          drain();
        }, threadOutboxRetryDelayMs(attempt));
        timers.add(timer);
      }
      return { ok: true, id: entry.id, state: "waiting", delivery: entry.delivery };
    }
    const problem = errorSentence(
      error,
      input.hostLabel(environmentId),
      "The server refused this message.",
    );
    // The server remembers its refusal by command id, so another try needs a new one.
    outbox.put({ ...entry, commandId: crypto.randomUUID(), attempted: false, problem });
    return failure(problem);
  };

  const deliver = (entry: OutboxEntry): Promise<SendResult> => {
    const running = inFlight.get(entry.id);
    if (running) return running;
    const delivery = dispatch(entry)
      .catch((cause: unknown) => failure(errorSentence(cause, "This machine", "Sending failed.")))
      .finally(() => inFlight.delete(entry.id));
    // Messages written meanwhile wait behind this one.
    void delivery.then((result) => {
      if (!result.ok || result.state === "delivered") drain();
    });
    inFlight.set(entry.id, delivery);
    return delivery;
  };

  /** One message per thread at a time, oldest first, so they arrive in the order they were written. */
  const drain = () => {
    if (closed) return;
    const busy = new Set<string>();
    for (const entry of outbox.get()) {
      const thread = `${entry.environmentId}:${entry.threadId}`;
      if (busy.has(thread) || entry.problem !== null) continue;
      busy.add(thread);
      if (!inFlight.has(entry.id) && connected(entry.environmentId)) void deliver(entry);
    }
  };

  /** Settles when the server answered, or as soon as the connection is gone. */
  const untilDisconnected = (entry: OutboxEntry, sent: Promise<SendResult>) =>
    new Promise<SendResult>((resolve) => {
      const phase = atoms.presentations.connectionPhaseAtom(
        EnvironmentId.make(entry.environmentId),
      );
      const stop = registry.subscribe(phase, (value) => {
        if (value === "connected") return;
        stop();
        resolve({ ok: true, id: entry.id, state: "waiting", delivery: entry.delivery });
      });
      void sent.then((result) => {
        stop();
        resolve(result);
      });
    });

  const attempt = async (entry: OutboxEntry): Promise<SendResult> => {
    const waiting = { ok: true, id: entry.id, state: "waiting", delivery: entry.delivery } as const;
    if (!connected(entry.environmentId)) return waiting;
    const earlier = outbox
      .get()
      .find(
        (item) =>
          item.environmentId === entry.environmentId &&
          item.threadId === entry.threadId &&
          item.problem === null,
      );
    if (earlier !== undefined && earlier.id !== entry.id) {
      drain();
      return waiting;
    }
    return untilDisconnected(entry, deliver(entry));
  };

  const watched = new Map<EnvironmentId, () => void>();
  const stopPhases = registry.subscribe(
    atoms.catalog.catalogValueAtom,
    ({ entries }) => {
      for (const environmentId of entries.keys()) watch(environmentId);
    },
    { immediate: true },
  );
  function watch(environmentId: EnvironmentId) {
    if (watched.has(environmentId)) return;
    watched.set(
      environmentId,
      registry.subscribe(
        atoms.presentations.connectionPhaseAtom(environmentId),
        (phase) => {
          if (phase === "connected") drain();
        },
        { immediate: true },
      ),
    );
  }

  return {
    send: async (message, stored) => {
      const entry: OutboxEntry = {
        version: 1,
        id: crypto.randomUUID(),
        commandId: crypto.randomUUID(),
        environmentId: message.ref.environmentId,
        threadId: message.ref.threadId,
        text: message.text,
        delivery: message.delivery,
        modelSelection: message.modelSelection,
        runtimeMode: message.runtimeMode,
        interactionMode: message.interactionMode,
        createdAt: new Date().toISOString(),
        attempted: false,
        problem: null,
        start: message.start,
      };
      try {
        outbox.put(entry);
      } catch {
        return failure(
          "The message could not be saved on this machine. Check the free disk space.",
        );
      }
      stored();
      return attempt(entry);
    },
    retry: async (id) => {
      const entry = outbox.get().find((item) => item.id === id);
      if (!entry) return failure("This message is already sent.");
      const next = { ...entry, problem: null };
      outbox.put(next);
      return attempt(next);
    },
    discard: (id): Result | Failure => {
      const entry = outbox.get().find((item) => item.id === id);
      if (!entry) return failure("This message is already sent.");
      if (entry.attempted && entry.problem === null)
        return failure(
          `This message may already have reached ${input.hostLabel(EnvironmentId.make(entry.environmentId))}. It clears once that machine answers.`,
        );
      outbox.remove(id);
      return { ok: true };
    },
    close: () => {
      closed = true;
      stopPhases();
      for (const stop of watched.values()) stop();
      for (const timer of timers) clearTimeout(timer);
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
