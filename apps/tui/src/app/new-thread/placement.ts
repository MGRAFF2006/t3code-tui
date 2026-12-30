/** On which machine a new thread starts when nobody said so. T3 chooses, once that is switched on. */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { PlacementWeight } from "../../client/areas/placement/types.ts";
import type { Workspace } from "../../client/areas/projects/types.ts";
import type { Project } from "../../client/types.ts";
import { SYMBOLS } from "../../ui/icons.ts";
import type { App, PickRow } from "../types.ts";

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
export async function placed(app: App, here: Spot, model: ModelSelection | null): Promise<Spot> {
  const found = await app.busy(
    "Looking for the machine with the most room",
    app.client.placeThread(here, model),
  );
  if (found === null || found.environmentId === here.environmentId) return here;
  const waiting = app.client.newDraft(found.environmentId, found.projectId);
  return waiting.get() === "" && waiting.attachments.get().length === 0 ? found : here;
}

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
