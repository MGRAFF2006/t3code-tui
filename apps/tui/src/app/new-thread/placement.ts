/** On which machine a new thread starts when nobody said so. T3 chooses, once that is switched on. */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { PlacementWeight } from "../../client/areas/placement/types.ts";
import type { Workspace } from "../../client/areas/projects/types.ts";
import type { Project } from "../../client/types.ts";
import { SYMBOLS } from "../../ui/icons.ts";
import type { App, PickRow } from "../types.ts";
import { narrower } from "./kept.ts";

/** A project on one machine. */
export type Spot = Pick<Project, "environmentId"> & { readonly projectId: Project["id"] };

const WEIGHTS: ReadonlyArray<readonly [PlacementWeight, string, string]> = [
  ["prefer", "Prefer it", "its free room counts double"],
  ["normal", "Normal", ""],
  ["less", "Less often", "its free room counts half"],
  ["manual", "Only when I choose it", ""],
];
const wordsOf = (weight: PlacementWeight) => WEIGHTS.find(([each]) => each === weight)?.[1] ?? "";

/** A branch, a worktree or a file is on one machine alone. */
export const canMove = (app: App, project: Project, place: Workspace, files: number): boolean => {
  const { on, machines } = app.client.placement.get();
  return (
    on &&
    machines.length > 1 &&
    files === 0 &&
    project.scratch !== true &&
    (place.kind === "project" || (place.kind === "worktree" && place.base === null))
  );
};

/**
 * Where it starts: the given place, or the same project on a machine with more room. A machine where something else was
 * begun for this project keeps that, because the client sends what stands there.
 */
export async function placed(
  app: App,
  here: Spot,
  model: ModelSelection | null,
  /** What stands on the page, for where it was written. */
  allowed: RuntimeMode | null,
): Promise<Spot & { readonly allowed: RuntimeMode | null }> {
  const stays = { ...here, allowed };
  const found = await app.busy(
    "Looking for the machine with the most room",
    app.client.placeThread(here, model),
  );
  if (found === null || found.environmentId === here.environmentId) return stays;
  const waiting = app.client.newDraft(found.environmentId, found.projectId);
  if (waiting.get() !== "" || waiting.attachments.get().length > 0) return stays;
  // Neither more than somebody has read on the page, nor more than that machine gives by itself.
  const own = await settingOf(app, found);
  if (own === null) return stays;
  return { ...found, allowed: allowed === null ? own : narrower(own, allowed) };
}

const SETTINGS_MS = 5_000;
/** The permission a new thread has there when nobody chooses one. null: that machine did not say it in time. */
const settingOf = (app: App, at: Spot): Promise<RuntimeMode | null> =>
  new Promise((resolve) => {
    const defaults = app.client.newThreadDefaults(at.environmentId, at.projectId);
    const look = () => {
      const known = defaults.get();
      if (known !== null) end(known.runtimeMode);
    };
    const end = (mode: RuntimeMode | null) => {
      stop();
      cancel();
      resolve(mode);
    };
    const stop = defaults.subscribe(look);
    const cancel = app.clock.later(SETTINGS_MS, () => end(null));
    look();
  });

export function openPlacement(app: App): void {
  const { placement } = app.client;
  const stop = placement.subscribe(() => app.redraw("data"));
  app.open({
    kind: "form",
    title: "Where new threads start",
    closed: stop,
    rows: () => {
      const { on, machines } = placement.get();
      return [
        {
          key: "on",
          title: "Take the machine with the most free room",
          note: on ? undefined : "they start where the project was chosen",
          right: on ? `on  ${SYMBOLS.done}` : "off",
          run: () =>
            void app.act(() => app.client.setPlacement({ on: !on }), {
              say: on
                ? "They start where the project was chosen."
                : "On. It works for projects that several machines have.",
            }),
        },
        ...machines.map(({ environmentId, label, weight, oftenOffline }): PickRow => ({
          key: environmentId,
          title: label,
          note: oftenOffline ? "often offline, so only when no other can" : undefined,
          right: wordsOf(weight),
          disabled: on ? null : "off",
          run: () =>
            app.open({
              kind: "choose",
              title: `How often may ${label} be taken?`,
              answers: WEIGHTS.map(([value, words, note], index) => ({
                key: String(index + 1),
                label: `${words}${value === weight ? `  ${SYMBOLS.done}` : ""}`,
                note,
                run: () =>
                  void app.act(
                    () => app.client.setPlacement({ weights: { [environmentId]: value } }),
                    { say: `${label}: ${words}.` },
                  ),
              })),
            }),
        })),
      ];
    },
  });
}
