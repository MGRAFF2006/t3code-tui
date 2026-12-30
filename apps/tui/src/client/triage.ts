/** Moving threads between the shelves, and naming them. */
// oxlint-disable effecttsgo/global-date -- the edge between atoms and the interface
import { type AtomCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { resolveSnoozePresets } from "@t3tools/client-runtime/state/thread-settled";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { commandResult, failure } from "./errors.ts";
import { wokeAt } from "./rows.ts";
import type { ThreadServices } from "./thread.ts";
import type { Result, T3Client, ThreadRef } from "./types.ts";

export function createTriage({
  atoms,
  registry,
  hostLabel,
}: ThreadServices): Pick<
  T3Client,
  "settle" | "snooze" | "snoozeChoices" | "markUnread" | "markRead" | "rename"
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
  return {
    settle: (ref, settled) =>
      settled
        ? run(commands.settle, ref, {}, "The thread could not be settled.")
        : run(commands.unsettle, ref, { reason: "user" }, "The thread could not be reopened."),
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
