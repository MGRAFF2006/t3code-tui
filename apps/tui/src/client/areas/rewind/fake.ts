import type { Entry, FakeWorld } from "../../fake-open.ts";
import { fail } from "../../fake-simulate.ts";
import type { HistoryActions } from "./types.ts";

export function fakeHistory(
  world: FakeWorld,
  entry: Entry,
  /** Shows older entries until this one is there. */
  showThrough: (messageId: string) => boolean,
): HistoryActions {
  const { thread, draft } = entry;
  const { ref } = entry.row;
  const { act } = world.simulation;
  const runOf = (messageId: string) =>
    thread.projection.runs.find(
      (run) => run.userMessageId === messageId && run.completedAt !== null,
    );
  return {
    reveal: (messageId) =>
      act("reveal", ref.environmentId, () =>
        showThrough(messageId)
          ? { ok: true as const }
          : fail("This message could not be loaded. It may be gone from the thread."),
      ),
    // The first turn of every fake thread began before T3 took snapshots of files.
    canRewind: (messageId) => {
      const run = runOf(messageId);
      return run ? { files: run.ordinal > 1 } : null;
    },
    rewind: (messageId, { files }) =>
      act("rewind", ref.environmentId, () => {
        const run = runOf(messageId);
        const { projection } = thread;
        const message = projection.messages.find((candidate) => candidate.id === messageId);
        if (!run || !message) return fail("This thread cannot go back to that message.");
        if (thread.run) return fail("The agent is working. Stop it first.");
        if (files && run.ordinal === 1)
          return fail("T3 has no snapshot of the files from then. Go back without them.");
        if (draft.get() !== "" || draft.attachments.get().length > 0)
          return fail("Send or clear what you typed first.");
        const gone = new Set<string | null>(
          projection.runs.filter(({ ordinal }) => ordinal >= run.ordinal).map(({ id }) => id),
        );
        thread.projection = {
          ...projection,
          runs: projection.runs.filter(({ id }) => !gone.has(id)),
          messages: projection.messages.filter(({ runId }) => !gone.has(runId)),
          turnItems: projection.turnItems.filter(({ runId }) => !gone.has(runId)),
          visibleTurnItems: projection.visibleTurnItems.filter(({ item }) => !gone.has(item.runId)),
        };
        draft.set(message.text);
        world.update(entry);
        return { ok: true as const };
      }),
    implementPlan: async (planId, where) => {
      const plan = thread.projection.turnItems.find(
        (item) => item.type === "proposed_plan" && item.planId === planId,
      );
      if (plan?.type !== "proposed_plan") return fail("This plan is not loaded yet.");
      if (thread.run) return fail("The agent is working. Stop it first.");
      return world.implement(
        entry,
        `PLEASE IMPLEMENT THIS PLAN:\n${plan.markdown}`,
        where === "here",
      );
    },
    webUrl: () => `http://127.0.0.1:3773/${ref.environmentId}/${ref.threadId}`,
  };
}
