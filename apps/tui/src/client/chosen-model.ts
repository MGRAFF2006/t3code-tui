/**
 * The model above the box of a thread, in one place: everything reads it here, and every message carries it. Only the
 * person writes it. A choice stays, whatever happens to the thread meanwhile, until a message has taken it, the thread
 * has got there and nothing waits: a queued message brings its own model along when it starts.
 */
import { deriveThreadQueueWorkflowState } from "@t3tools/client-runtime/state/thread-workflows";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type { ServerProvider } from "@t3tools/contracts/server";
import { modelSelectionsEqual } from "@t3tools/shared/model";
import { hasModel } from "./models.ts";
import type { OutboxEntry } from "./outbox.ts";
import type { Pick, Picks } from "./picks.ts";
import type { ThreadRef } from "./types.ts";

interface Waiting {
  readonly messageId: string;
  readonly model: ModelSelection;
}

export interface ChosenModel {
  readonly get: () => ModelSelection | null;
  /** Set when the chosen one is not on the machine any more. Then `get` is what the thread goes on with. */
  readonly lost: () => ModelSelection | null;
  readonly choose: (selection: ModelSelection) => void;
  /** This message went out with it. `isLast`: it stands behind everything that waits, so nothing runs after it. */
  readonly took: (selection: ModelSelection | null, messageId: string, isLast: boolean) => void;
  /** The message that had taken it was removed or moved forward, so the choice waits for another one. */
  readonly notTaken: () => void;
  /** Back to what was chosen before, for a choice the machine refused. A newer one stays. */
  readonly takeBack: (refused: ModelSelection, before: Pick | null) => void;
  /** What was chosen, whether the thread has got there or not. */
  readonly kept: () => Pick | null;
  /** After every change: lets the choice go once the thread has got there. */
  readonly settle: (isLive: boolean) => void;
  /** Somebody was told that it is gone, and sent a message all the same. */
  readonly forgetLost: () => void;
}

export function chosenModel(input: {
  readonly picks: Picks;
  readonly ref: ThreadRef;
  readonly projection: () => OrchestrationV2ThreadProjection | null;
  /** From the list, while the thread itself is not there yet. */
  readonly listed: () => ModelSelection | null;
  /** The messages of this thread that have not reached the machine. */
  readonly unsent: () => ReadonlyArray<OutboxEntry>;
  readonly providers: () => ReadonlyArray<ServerProvider>;
}): ChosenModel {
  const { picks, ref, projection, listed, unsent, providers } = input;
  const kept = () => picks.get(ref);
  /** Sent from here. Until the thread shows it, it cannot be told whether something waits. */
  let onItsWay: string | null = null;
  const leaving = () => unsent().filter(({ problem }) => problem === null);

  let known: { readonly of: unknown; readonly waits: ReadonlyArray<Waiting> } | null = null;
  /** Of the messages that wait on the machine. What an automation put there follows the thread and says nothing. */
  const queued = (): ReadonlyArray<Waiting> => {
    const data = projection();
    if (data === null) return [];
    if (known?.of !== data)
      known = {
        of: data,
        waits: deriveThreadQueueWorkflowState(data).queuedRuns.flatMap(({ run }) =>
          data.messages.find(({ id }) => id === run.userMessageId)?.followsThreadSelection === true
            ? []
            : [{ messageId: run.userMessageId, model: run.modelSelection }],
        ),
      };
    return known.waits;
  };
  const lost = () => {
    const chosen = kept()?.selection ?? null;
    const all = providers();
    return chosen !== null && all.length > 0 && !hasModel(all, chosen) ? chosen : null;
  };
  /** Where the thread gets by itself. T3 has the same rule for a message that names no model. */
  const ahead = (): ModelSelection | null =>
    (leaving().findLast(({ modelSelection }) => modelSelection !== null)?.modelSelection as
      | ModelSelection
      | undefined) ??
    queued().at(-1)?.model ??
    projection()?.thread.modelSelection ??
    listed();

  return {
    get: () => (lost() === null ? kept()?.selection : null) ?? ahead(),
    lost,
    kept,
    choose: (selection) => picks.set(ref, { selection, taken: false }),
    took: (selection, messageId, isLast) => {
      const now = kept();
      // What it went past still takes the thread to a model of its own.
      if (!isLast && queued().some((each) => each.messageId !== messageId)) return;
      // Somebody may have chosen another one while it was on its way.
      if (!now || !selection || !modelSelectionsEqual(now.selection, selection)) return;
      onItsWay = messageId;
      picks.set(ref, { ...now, taken: true });
    },
    notTaken: () => {
      const now = kept();
      if (now?.taken) picks.set(ref, { ...now, taken: false });
    },
    takeBack: (refused, before) => {
      const now = kept();
      if (now !== null && modelSelectionsEqual(now.selection, refused)) picks.set(ref, before);
    },
    settle: (isLive) => {
      const chosen = kept();
      const data = projection();
      if (!chosen?.taken || data === null || !isLive) return;
      if (leaving().length > 0 || queued().length > 0) return;
      const isThere = modelSelectionsEqual(chosen.selection, data.thread.modelSelection);
      // Once the message has arrived and nothing waits, whoever changes the thread later is right.
      if (isThere || onItsWay === null || data.messages.some(({ id }) => id === onItsWay))
        picks.set(ref, null);
    },
    forgetLost: () => {
      if (lost() !== null) picks.set(ref, null);
    },
  };
}
