/** What could come next in a thread: its goal, the agent's guess at the next message, and a failed turn again. */
import { offeredPromptSuggestion } from "@t3tools/client-runtime/state/thread-activity-announcement";
import {
  presentProviderGoal,
  providerGoalControls,
} from "@t3tools/client-runtime/state/thread-execution";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ProviderGoal,
  OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type { Asker } from "../../ask.ts";
import type { ThreadRef } from "../../types.ts";
import type { Goal } from "./types.ts";

const STATES: Readonly<Record<OrchestrationV2ProviderGoal["status"], Goal["state"]>> = {
  active: "active",
  paused: "paused",
  blocked: "paused",
  usage_limited: "paused",
  budget_limited: "paused",
  complete: "met",
};

/** The message of the last turn when that failed and nothing came after it. */
export function failedMessage(data: OrchestrationV2ThreadProjection | null) {
  const last = data?.runs.findLast(({ status }) => status !== "rolled_back");
  if (last?.status !== "failed") return null;
  const message = data?.messages.find(({ id }) => id === last.userMessageId);
  // A wake or another agent began the others, and only they know what for.
  return message?.role === "user" && message.createdBy === "user" ? message : null;
}

export function watchNext(services: Asker, ref: ThreadRef, changed: () => void) {
  const { atoms, registry } = services;
  const { environmentId, threadId } = ref;
  const suggestionAtom = atoms.orchestration.v2.promptSuggestion({
    environmentId,
    input: { threadId },
  });
  const shell = () => registry.get(atoms.threadShells.threadShellAtom(ref));
  let stop: (() => void) | null = null;
  let dismissed: RunId | null = null;

  const offered = (data: OrchestrationV2ThreadProjection | null) =>
    stop === null
      ? null
      : offeredPromptSuggestion(
          Option.getOrNull(AsyncResult.value(registry.get(suggestionAtom))),
          shell()?.latestRun,
          data?.runs ?? [],
        );
  return {
    suggestedPrompt: (data: OrchestrationV2ThreadProjection | null): string | null => {
      const suggestion = offered(data);
      return suggestion === null || suggestion.runId === dismissed ? null : suggestion.text;
    },
    goal: (working: boolean): Goal | null => {
      const thread = shell();
      const goal = thread?.goal;
      if (!thread || !goal) return null;
      const driver = registry
        .get(atoms.server.providersValueAtom(environmentId))
        ?.find(({ instanceId }) => instanceId === thread.modelSelection.instanceId)?.driver;
      const { title, objective, usage } = presentProviderGoal(goal, working, undefined, "en");
      const controls = providerGoalControls({ goal, driver, busy: working });
      return {
        text: objective,
        state: STATES[goal.status],
        label: title,
        usage,
        // T3 refuses it for Claude, as it does with going on.
        canPause: controls.canClear && driver !== "claudeAgent" && goal.status === "active",
        ...controls,
      };
    },
    dismiss: (data: OrchestrationV2ThreadProjection | null) => {
      dismissed = offered(data)?.runId ?? dismissed;
      changed();
    },
    /** Older servers leave the setting out, so it also says that they know the question. */
    follow: () => {
      const wanted =
        registry.get(atoms.server.configValueAtom(environmentId))?.settings
          .promptSuggestionsEnabled === true && shell()?.latestRun != null;
      if (wanted) stop ??= registry.subscribe(suggestionAtom, () => queueMicrotask(changed));
      else {
        stop?.();
        stop = null;
      }
    },
    close: () => stop?.(),
  };
}
