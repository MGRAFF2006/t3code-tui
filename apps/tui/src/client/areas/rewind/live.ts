/** Going back in a thread, carrying out its plans, and its address in the web app. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-fetch, effecttsgo/crypto-random-uuid -- the edge between atoms and the interface; asset addresses are signed
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { findRevertCheckpoint } from "@t3tools/client-runtime/state/thread-checkpoints";
import {
  canForkFromRun,
  resolveLatestMergeBackRun,
} from "@t3tools/client-runtime/state/thread-workflows";
import {
  CommandId,
  ThreadId,
  type EnvironmentId,
  type MessageId,
} from "@t3tools/contracts/baseSchemas";
import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import {
  isIntermediateCheckpointBaseline,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";
import * as Option from "effect/Option";
import { boundedBytes } from "../attachments/download.ts";
import { act, arrived, ask } from "../../ask.ts";
import { done, errorSentence, failure, notConnected } from "../../errors.ts";
import type { ThreadCore } from "../../thread-actions.ts";
import type { ThreadServices } from "../../thread.ts";
import type { AttachmentSource, Failure, Result, ThreadRef } from "../../types.ts";
import type { LiveThread } from "../../worker/protocol.ts";
import type { HistoryActions } from "./types.ts";

const LOAD_MS = 20_000;
const REWIND_MS = 120_000;
const DOWNLOAD_MS = 60_000;
const TITLE_LENGTH = 80;
/** T3's web app recognizes messages that start like this as the start of a plan. */
const PLAN_PROMPT = "PLEASE IMPLEMENT THIS PLAN:\n";
const ENDED: ReadonlySet<string> = new Set(["completed", "interrupted", "failed", "cancelled"]);

type Projection = OrchestrationV2ThreadProjection;

/**
 * The turn count to go back to for a message of the person, or null. The agent must still hold that conversation: its
 * session is the one that ran the turn before the message.
 */
function rewindTarget(projection: Projection, messageId: MessageId) {
  const run = projection.runs.find((candidate) => candidate.userMessageId === messageId);
  if (!run || !ENDED.has(run.status)) return null;
  const session = projection.providerThreads.find(
    (candidate) => candidate.id === projection.thread.activeProviderThreadId,
  );
  if (
    !session?.providerSessionId ||
    session.providerInstanceId !== projection.thread.modelSelection.instanceId
  )
    return null;
  const before = projection.runs
    .filter((candidate) => candidate.ordinal < run.ordinal && ENDED.has(candidate.status))
    .reduce<Projection["runs"][number] | null>(
      (latest, candidate) =>
        latest === null || candidate.ordinal > latest.ordinal ? candidate : latest,
      null,
    );
  // Turns before the loaded history exist, but nobody here knows them.
  if (before === null && run.ordinal > 1 && !projection.runs.some(({ ordinal }) => ordinal === 1))
    return null;
  if (
    before !== null &&
    projection.providerTurns.findLast((turn) => turn.runAttemptId === before.activeAttemptId)
      ?.providerThreadId !== session.id
  )
    return null;
  const turnCount = before?.ordinal ?? 0;
  const checkpoint = findRevertCheckpoint(projection, turnCount);
  if (!checkpoint) return null;
  return {
    run,
    turnCount,
    checkpoint,
    // Other threads may work in a shared folder too, so the server only restores files in a thread's own worktree.
    // A snapshot of the folder it worked in before it moved is not one of the worktree.
    files:
      projection.thread.worktreePath !== null &&
      projection.checkpointScopes.find(({ id }) => id === checkpoint.scopeId)?.cwd ===
        projection.thread.worktreePath &&
      !isIntermediateCheckpointBaseline(checkpoint) &&
      checkpoint.conversationOnly !== true &&
      checkpoint.status === "ready",
  };
}

/** Address of a thread in the web app that its machine serves. */
export const threadLink = (base: string | null, ref: ThreadRef): string | null =>
  base === null
    ? null
    : new URL(
        `/${encodeURIComponent(ref.environmentId)}/${encodeURIComponent(ref.threadId)}`,
        base,
      ).toString();

export function webUrl({ atoms, registry }: ThreadServices, ref: ThreadRef): string | null {
  return threadLink(serverAddress(atoms, registry, ref.environmentId), ref);
}

const serverAddress = (
  atoms: ThreadServices["atoms"],
  registry: ThreadServices["registry"],
  environmentId: EnvironmentId,
) =>
  Option.getOrNull(registry.get(atoms.session.preparedConnectionValueAtom(environmentId)))
    ?.httpBaseUrl ?? null;

export function historyActions(
  services: ThreadServices,
  core: ThreadCore,
): Pick<LiveThread, keyof HistoryActions> {
  const { atoms, registry, sender } = services;
  const { ref, state, projection, connected } = core;
  const { environmentId, threadId } = ref;
  const host = () => services.hostLabel(environmentId);

  const target = (messageId: MessageId) => {
    const data = projection();
    const found = data && rewindTarget(data, messageId);
    const provider = registry
      .get(atoms.server.providersValueAtom(environmentId))
      ?.find((candidate) => candidate.instanceId === data?.thread.modelSelection.instanceId);
    if (!found || !provider || provider.supportsConversationRollback === false) return null;
    // T3 also keeps the files of a worktree that another thread works in.
    const shared = registry
      .get(atoms.threadShells.environmentThreadsAtom(environmentId))
      .some(
        ({ id, worktreePath, archivedAt, lineage }) =>
          id !== threadId &&
          archivedAt === null &&
          worktreePath === data?.thread.worktreePath &&
          lineage.relationshipToParent !== "subagent",
      );
    return shared ? { ...found, files: false } : found;
  };
  const baseUrl = () => serverAddress(atoms, registry, environmentId);

  /** Fetched before anything is undone, so a lost file stops the whole step. */
  const download = async (
    attachments: ReadonlyArray<ChatAttachment>,
  ): Promise<ReadonlyArray<AttachmentSource> | Failure> => {
    const files: Array<AttachmentSource> = [];
    for (const { id, name } of attachments) {
      const lost = `${name} could not be fetched again, so nothing was changed.`;
      const address = await ask(
        services,
        atoms.createAssetUrl,
        environmentId,
        { resource: { _tag: "attachment", attachmentId: id } },
        lost,
      );
      if (!address.ok) return address;
      const base = baseUrl();
      const url = base === null ? null : resolveAssetUrl(base, address.value.relativeUrl);
      const response =
        url === null
          ? null
          : await globalThis
              .fetch(url, { redirect: "error", signal: AbortSignal.timeout(DOWNLOAD_MS) })
              .catch(() => null);
      const bytes = response?.ok ? await boundedBytes(response).catch(() => null) : null;
      if (bytes === null) return failure(lost);
      files.push({ name, bytes: new Uint8Array(bytes) });
    }
    return files;
  };

  /** The server accepts the wish first and carries it out afterwards, together with the agent. */
  const rolledBack = (runId: string, commandId: string) => {
    let stop = () => {};
    let limit: ReturnType<typeof setTimeout> | undefined;
    const finished = new Promise<Result>((resolve) => {
      const inspect = () => {
        const data = projection();
        if (!data) return;
        const refused = data.thread.rollbackFailure;
        if (refused?.requestId === commandId) resolve(failure(refused.message));
        else if (data.runs.find((run) => run.id === runId)?.status === "rolled_back") resolve(done);
      };
      stop = registry.subscribe(core.projectionAtom, inspect);
      limit = setTimeout(
        () => resolve(failure("The agent did not go back in time. Check the thread again later.")),
        REWIND_MS,
      );
    });
    return {
      finished,
      stop: () => {
        clearTimeout(limit);
        stop();
      },
    };
  };

  const loaded = () =>
    new Promise<boolean>((resolve) => {
      const finish = (value: boolean) => {
        clearTimeout(limit);
        stop();
        resolve(value);
      };
      const limit = setTimeout(() => finish(false), LOAD_MS);
      const stop = registry.subscribe(core.projectionAtom, () => {
        if (projection() !== null) finish(true);
      });
      if (projection() !== null) finish(true);
    });

  return {
    reveal: async (messageId) => {
      const has = () => projection()?.messages.some((message) => message.id === messageId) === true;
      if (has()) return done;
      if (!connected()) return failure(notConnected(host()));
      // A page that opens at a message asks before the thread is here.
      if (!(await loaded())) return failure("This thread is still loading. Try again.");
      if (has()) return done;
      const result = await runAtomCommand(
        registry,
        atoms.commands.loadEarlierHistory,
        { environmentId, input: { threadId, throughEntryId: messageId } },
        { reportFailure: false },
      );
      if (has()) return done;
      return failure(
        result._tag === "Success" && result.value._tag === "error"
          ? result.value.message
          : "This message could not be loaded. It may be gone from the thread.",
      );
    },
    canRewind: async (messageId) => {
      const found = target(messageId);
      return found && { files: found.files };
    },
    rewind: async (messageId, { files: restoreFiles }) => {
      if (!connected()) return failure(notConnected(host()));
      if (state.get().running) return failure("The agent is working. Stop it first.");
      const data = projection();
      const found = target(messageId);
      const message = data?.messages.find((candidate) => candidate.id === messageId);
      if (!found || !message) return failure("This thread cannot go back to that message.");
      if (restoreFiles && !found.files)
        return failure(
          "The files cannot go back: the thread has no worktree of its own, or T3 has no snapshot from then.",
        );
      const files = await download(message.attachments ?? []);
      if ("ok" in files) return files;
      const commandId = CommandId.make(crypto.randomUUID());
      const waiting = rolledBack(found.run.id, commandId);
      try {
        const sent = await runAtomCommand(
          registry,
          atoms.commands.revertCheckpoint,
          {
            environmentId,
            input: {
              commandId,
              threadId,
              turnCount: found.turnCount,
              restoreFiles,
              checkpointId: found.checkpoint.id,
              scopeId: found.checkpoint.scopeId,
            },
          },
          { reportFailure: false },
        );
        if (sent._tag !== "Success")
          return failure(
            errorSentence(
              squashAtomCommandFailure(sent),
              host(),
              "The thread could not go back to that message.",
            ),
          );
        const result = await waiting.finished;
        core.refresh();
        if (!result.ok) return result;
      } finally {
        waiting.stop();
      }
      return { ok: true, text: message.text, files };
    },
    fork: async (messageId) => {
      const data = projection();
      const finished = (runId: string) => {
        const run = data?.runs.find(({ id }) => id === runId);
        // An inherited message belongs to a turn of another thread, which only the server knows.
        return run === undefined || canForkFromRun(run);
      };
      const shown = data?.visibleTurnItems.findLast(({ item }) =>
        messageId === null
          ? item.type === "assistant_message" &&
            item.status === "completed" &&
            item.runId !== null &&
            finished(item.runId)
          : (item.type === "assistant_message" || item.type === "user_message") &&
            item.messageId === messageId,
      );
      const runId = shown?.item.runId;
      if (!data || !shown || !runId)
        return failure(
          messageId === null
            ? "There is no finished answer to fork from yet."
            : "This thread cannot be forked from that message.",
        );
      if (!finished(runId)) return failure("This turn is not finished. Wait for its answer first.");
      const targetThreadId = ThreadId.make(crypto.randomUUID());
      const made = await act(
        services,
        atoms.commands.forkFromRun,
        environmentId,
        {
          sourceThreadId: shown.sourceThreadId,
          runId,
          targetThreadId,
          title: `${data.thread.title} fork`,
        },
        "The thread could not be forked.",
      );
      if (!made.ok) return made;
      const fork = { environmentId, threadId: targetThreadId };
      await arrived(services, fork);
      return { ok: true, ref: fork };
    },
    mergeBack: async () => {
      const goal = state.get().mergeTarget;
      const run = resolveLatestMergeBackRun(projection() ?? { runs: [] });
      if (goal === null || run === null)
        return failure("Only a fork with a finished answer can go back to its thread.");
      const merged = await act(
        services,
        atoms.commands.mergeBack,
        environmentId,
        { sourceThreadId: threadId, targetThreadId: goal.threadId, runId: run.id },
        "The fork could not be brought back.",
      );
      return merged.ok ? { ok: true, ref: goal } : merged;
    },
    implementPlan: async (planId, where, ids) => {
      const data = projection();
      const plan = data?.plans.find((candidate) => candidate.id === planId);
      if (!data || plan?.kind !== "proposed_plan") return failure("This plan is not loaded yet.");
      // The server leaves a plan's text out where its entry in the thread carries it.
      const shown = data.turnItems.findLast(
        (item) => item.type === "proposed_plan" && item.planId === planId,
      );
      const markdown = (shown?.type === "proposed_plan" && shown.markdown) || plan.markdown;
      if (markdown === "") return failure("This plan is not loaded yet.");
      if (state.get().running) return failure("The agent is working. Stop it first.");
      const { settings } = state.get();
      const { thread } = data;
      const title = /^#+\s+(.+)$/mu.exec(markdown)?.[1] ?? thread.title;
      const goal = where === "here" ? ref : { environmentId, threadId: ids.threadId };
      // The mode of one message is not that of the thread: the next turn would only plan again.
      if (where === "here" && thread.interactionMode !== "default") {
        const left = await act(
          services,
          atoms.commands.setInteractionMode,
          environmentId,
          { threadId, interactionMode: "default" },
          "The thread could not leave Plan mode.",
        );
        if (!left.ok) return left;
      }
      const sent = await sender.send({
        id: ids.id,
        ref: goal,
        text: `${PLAN_PROMPT}${markdown}`,
        delivery: "send",
        modelSelection: settings.model,
        runtimeMode: settings.runtimeMode,
        interactionMode: "default",
        attachments: [],
        sourcePlan: { threadId, planId },
        draftKey: null,
        start:
          where === "here"
            ? null
            : {
                projectId: thread.projectId,
                title: `Implement ${title}`.slice(0, TITLE_LENGTH),
                worktree: null,
                folder: { branch: thread.branch, worktreePath: thread.worktreePath },
              },
      });
      return sent.ok ? { ...sent, ref: goal } : sent;
    },
  };
}
