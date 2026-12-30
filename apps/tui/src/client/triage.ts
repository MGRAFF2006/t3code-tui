/** Moving threads between the shelves, and naming them. */
// oxlint-disable effecttsgo/global-date -- the edge between atoms and the interface
import { type AtomCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { executeThreadUndo, planThreadUndo } from "@t3tools/client-runtime/state/thread-undo";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveSnoozePresets } from "@t3tools/client-runtime/state/thread-settled";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { commandResult, done, failure } from "./errors.ts";
import { wokeAt } from "./rows.ts";
import type { ThreadServices } from "./thread.ts";
import type { Result, T3Client, ThreadRef } from "./types.ts";

const REOPEN = "The thread could not be reopened.";
const PLACE = "The thread is open again, but not in its old place.";

export function createTriage({
  atoms,
  registry,
  hostLabel,
}: ThreadServices): Pick<
  T3Client,
  "settle" | "undoSettle" | "snooze" | "snoozeChoices" | "markUnread" | "markRead" | "rename"
> {
  const { commands } = atoms;
  const run = async <Input extends { readonly threadId: ThreadId }, A, E>(
    command: AtomCommand<{ readonly environmentId: EnvironmentId; readonly input: Input }, A, E>,
    { environmentId, threadId }: ThreadRef,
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
      hostLabel(environmentId),
      fallback,
    );
  /** Threads as they were before they were settled here. */
  const before = new Map<string, EnvironmentThreadShell>();
  return {
    settle: async (ref, settled) => {
      const key = `${ref.environmentId}:${ref.threadId}`;
      if (!settled) {
        before.delete(key);
        return run(commands.unsettle, ref, { reason: "user" }, REOPEN);
      }
      const shell = registry.get(atoms.threadShells.threadShellAtom(ref));
      const result = await run(commands.settle, ref, {}, "The thread could not be settled.");
      if (result.ok && shell !== null) before.set(key, shell);
      return result;
    },
    undoSettle: async (ref) => {
      const key = `${ref.environmentId}:${ref.threadId}`;
      const shell = before.get(key);
      if (shell === undefined) return failure("There is nothing to undo for this thread.");
      const plan = planThreadUndo("settle", shell);
      const result = await executeThreadUndo<Result>(
        plan,
        async (step) => {
          switch (step.action) {
            case "unsettle": {
              const { restoreUnsettledAt } = step;
              return run(
                commands.unsettle,
                ref,
                {
                  reason: "user",
                  ...(restoreUnsettledAt === undefined ? {} : { restoreUnsettledAt }),
                },
                REOPEN,
              );
            }
            case "reorderActive":
              return run(commands.reorderActive, ref, { orderKey: step.orderKey }, PLACE);
            case "pin":
              return run(
                commands.pin,
                ref,
                step.orderKey ? { orderKey: step.orderKey } : {},
                PLACE,
              );
            case "snooze": {
              // A time that has passed meanwhile leaves the thread awake.
              if (Date.parse(step.snoozedUntil) <= Date.now()) return done;
              return run(commands.snooze, ref, { snoozedUntil: step.snoozedUntil }, PLACE);
            }
            case "unsnooze":
              return run(commands.unsnooze, ref, { reason: "user" }, PLACE);
          }
        },
        ({ ok }) => ok,
      );
      if (result.ok) before.delete(key);
      return result;
    },
    snooze: (ref, until) =>
      until === null
        ? run(commands.unsnooze, ref, { reason: "user" }, "The thread could not be woken.")
        : run(
            commands.snooze,
            ref,
            { snoozedUntil: new Date(until).toISOString() },
            "The thread could not be snoozed.",
          ),
    snoozeChoices: async (environmentId) => {
      const presets = registry.get(atoms.server.configValueAtom(environmentId))?.settings
        .snoozePresets;
      return resolveSnoozePresets(new Date(), {
        ...(presets ? { presets } : {}),
        locale: "en",
        formatTime: (date) =>
          [date.getHours(), date.getMinutes()]
            .map((part) => String(part).padStart(2, "0"))
            .join(":"),
      }).map(({ label, whenLabel, snoozedUntil }) => ({
        label,
        when: whenLabel,
        until: Date.parse(snoozedUntil),
      }));
    },
    markRead: async (ref) => {
      const shell = registry.get(atoms.threadShells.threadShellAtom(ref));
      if (shell === null) return failure("This thread is not in the list any more.");
      // In the server's time, so that a result that comes right now still counts as new.
      const visitedAt = [
        shell.updatedAt,
        shell.latestRun?.completedAt ?? "",
        wokeAt(shell, new Date().toISOString()) ?? "",
      ]
        .toSorted()
        .at(-1)!;
      return run(commands.visit, ref, { visitedAt }, "The thread could not be marked as read.");
    },
    markUnread: (ref) =>
      run(commands.markUnread, ref, {}, "The thread could not be marked unread."),
    rename: async (ref, title) =>
      title.trim() === ""
        ? failure("A title cannot be empty.")
        : run(
            commands.updateMetadata,
            ref,
            { title: title.trim() },
            "The thread could not be renamed.",
          ),
  };
}
