import type { Simulation } from "../../fake-simulate.ts";
import { createSignal } from "../../signal.ts";
import type { Host, Project } from "../../types.ts";
import type { Placement, PlacementArea } from "./types.ts";

/** Off at first. When on, a thread goes to the first other connected machine that has a project of the same name. */
export function fakePlacement(
  simulation: Simulation,
  hosts: () => ReadonlyArray<Host>,
  projects: () => ReadonlyArray<Project>,
): PlacementArea {
  const placement = createSignal<Placement>({
    on: false,
    machines: hosts().map(({ environmentId, label, local }) => ({
      environmentId,
      label,
      weight: "normal",
      oftenOffline: !local,
    })),
  });
  return {
    placement: { get: placement.get, subscribe: placement.subscribe },
    setPlacement: ({ on, weights = {} }) =>
      simulation.act("setPlacement", null, () => {
        const now = placement.get();
        placement.set({
          on: on ?? now.on,
          machines: now.machines.map((machine) => ({
            ...machine,
            weight: weights[machine.environmentId] ?? machine.weight,
          })),
        });
        return { ok: true as const };
      }),
    placeThread: async (from) => {
      const { on, machines } = placement.get();
      const title = projects().find(({ id }) => id === from.projectId)?.title;
      const other = machines.find(
        ({ environmentId, weight }) =>
          environmentId !== from.environmentId &&
          weight !== "manual" &&
          hosts().some(
            (host) => host.environmentId === environmentId && host.phase === "connected",
          ),
      );
      const project = projects().find(
        (one) => one.environmentId === other?.environmentId && one.title === title,
      );
      const placed = await simulation.act("placeThread", null, () =>
        on && project ? { environmentId: project.environmentId, projectId: project.id } : null,
      );
      return placed !== null && "ok" in placed ? null : placed;
    },
  };
}
