/** What the page knows about its thread that T3 does not say directly, and what Ctrl+O can change in it. */
import type { MessageId } from "@t3tools/contracts/baseSchemas";
import { mayNot } from "../rights.ts";
import type { ThreadHandle, ThreadRef } from "../../client/types.ts";
import { choiceFor, modeGroup, modelGroups, permissionGroup } from "../options/groups.ts";
import type { App, OptionSource } from "../types.ts";

export interface Facts {
  /** Since when the request waits. Later messages do not move it. */
  readonly askedAt: () => number;
  /** Whether the thread can go back to an own message. Asked once for each, when the bar comes to it. */
  readonly canGoBack: (entry: { readonly key: string; readonly id: MessageId }) => boolean;
}

export function createFacts(
  app: App,
  handle: ThreadHandle,
  host: {
    readonly current: () => { readonly id: string; readonly createdAt?: number } | null;
    readonly updatedAt: () => number | undefined;
    /** When it came, if that was while the thread was open. */
    readonly cameAt: (id: string) => number | null;
    readonly changed: () => void;
  },
): Facts {
  let waits: { readonly id: string; readonly at: number } | null = null;
  const goesBack = new Map<string, boolean>();
  return {
    askedAt: () => {
      const { id, createdAt } = host.current() ?? {};
      if (id === undefined) return app.clock.now();
      if (waits?.id !== id)
        waits = { id, at: createdAt ?? host.cameAt(id) ?? host.updatedAt() ?? app.clock.now() };
      return waits.at;
    },
    canGoBack: ({ key, id }) => {
      if (handle.get().running) return true;
      if (!goesBack.has(key)) {
        goesBack.set(key, true);
        void handle.canRewind(id).then((can) => {
          if (can !== null) return;
          goesBack.set(key, false);
          host.changed();
        });
      }
      return goesBack.get(key) ?? true;
    },
  };
}

const LATER = "This agent changes its permissions only between turns. ^C ^C stops this one.";
export function threadOptions(
  app: App,
  handle: ThreadHandle,
  ref: ThreadRef,
  /** For who has to know when a change is done. */
  act: App["act"] = app.act,
): OptionSource | null {
  const { model, runtimeMode, interactionMode } = handle.get().settings;
  if (model.model === "") return null;
  return {
    title: "Options for this thread",
    placeholder: "Type to filter: sonnet, low, supervised, plan",
    groups: () => {
      const models = handle.models.get();
      const choice = choiceFor(models, model);
      const reason = mayNot(app, ref.environmentId, "orchestration:operate");
      const groups = [
        ...modelGroups({
          models,
          selection: model,
          setModel: (next) => void act(() => handle.setModel(next)),
        }),
        permissionGroup(
          choice,
          runtimeMode,
          (mode) =>
            void act(async () => {
              const set = await handle.setRuntimeMode(mode);
              // Some agents take it in the middle of a turn, so only T3 knows.
              return set.ok || !set.message.includes("active turn")
                ? set
                : { ...set, message: LATER };
            }),
        ),
        ...modeGroup(
          choice,
          interactionMode,
          (mode) => void act(() => handle.setInteractionMode(mode)),
        ),
      ];
      if (reason === null) return groups;
      return groups.map((group) => ({
        ...group,
        values: group.values.map((value) => ({ ...value, disabled: reason })),
      }));
    },
  };
}
