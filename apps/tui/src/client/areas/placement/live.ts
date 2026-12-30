/** T3's own choice between machines, with the preferences of this client in a file of its own. */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- the edge between atoms and the interface
import * as NodePath from "node:path";
import { chooseLoadBalancedEnvironment } from "@t3tools/client-runtime/load-balancing";
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import { selectGroupProjectPerEnvironment } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerProvider } from "@t3tools/contracts/server";
import { resolveReportedProviderEnabled } from "@t3tools/contracts/settings";
import * as Atom from "effect/reactivity/Atom";
import type { Asker } from "../../ask.ts";
import { done, failure } from "../../errors.ts";
import { readText, writeText } from "../../files.ts";
import { createSignal, keep } from "../../signal.ts";
import type { Placement, PlacementArea, PlacementWeight } from "./types.ts";

/** Those of the desktop app. */
const WEIGHTS: Readonly<Record<PlacementWeight, number>> = {
  prefer: 100,
  normal: 50,
  less: 25,
  manual: 0,
};
const ANSWER_MS = 5_000;
/** Threads of one repository belong together, wherever its folder is. The apps start with this too. */
const GROUPING = {
  sidebarProjectGroupingMode: "repository",
  sidebarProjectGroupingOverrides: {},
} as const;

interface Saved {
  readonly on: boolean;
  readonly weights: Readonly<Record<string, PlacementWeight>>;
}

function readSaved(file: string): Saved {
  try {
    const { on, weights } = JSON.parse(readText(file) ?? "{}") as Partial<Saved>;
    return {
      on: on === true,
      weights: Object.fromEntries(
        Object.entries(weights ?? {}).filter(([, weight]) => Object.hasOwn(WEIGHTS, weight)),
      ),
    };
  } catch {
    return { on: false, weights: {} };
  }
}

export function createPlacement(
  { atoms, registry }: Asker,
  configFolder: string,
): PlacementArea & { readonly closePlacement: () => void } {
  const file = NodePath.join(configFolder, "placement.json");
  const saved = createSignal(readSaved(file));
  const machinesAtom = Atom.make((get) =>
    [...get(atoms.catalog.catalogValueAtom).entries].flatMap(([environmentId, entry]) =>
      entry.enabled
        ? [
            {
              environmentId,
              label:
                get(atoms.presentations.presentationAtom(environmentId))?.serverConfig?.environment
                  .label ?? entry.target.label,
              oftenOffline:
                get(atoms.server.configValueAtom(environmentId))?.environment.alwaysOn === false,
            },
          ]
        : [],
    ),
  );
  const read = (): Placement => {
    const { on, weights } = saved.get();
    return {
      on,
      machines: registry
        .get(machinesAtom)
        .map((machine) => ({ ...machine, weight: weights[machine.environmentId] ?? "normal" })),
    };
  };
  const placement = createSignal(read());
  const show = () => queueMicrotask(() => placement.set(keep(placement.get(), read())));
  const stops = [registry.subscribe(machinesAtom, show), saved.subscribe(show)];

  const providersOf = (environmentId: EnvironmentId) =>
    registry.get(atoms.server.providersValueAtom(environmentId)) ?? [];
  const works = (provider: ServerProvider) =>
    provider.installed &&
    provider.status !== "error" &&
    provider.auth.status !== "unauthenticated" &&
    provider.availability !== "unavailable";

  return {
    placement: { get: placement.get, subscribe: placement.subscribe },
    setPlacement: async ({ on, weights }) => {
      // Another client may have changed it since.
      const before = readSaved(file);
      const next = {
        on: on ?? before.on,
        weights: { ...before.weights, ...weights },
      };
      try {
        writeText(file, JSON.stringify(next));
      } catch {
        return failure("The preferences could not be saved on this computer.");
      }
      saved.set(next);
      return done;
    },
    placeThread: async (from, model: ModelSelection | null) => {
      const { on, machines } = read();
      const project = registry.get(atoms.projects.projectAtom(from));
      if (!on || machines.length < 2 || !project) return null;
      const driver = providersOf(from.environmentId).find(
        ({ instanceId }) => instanceId === model?.instanceId,
      )?.driver;
      const members = selectGroupProjectPerEnvironment(
        project,
        registry.get(atoms.projects.projectsAtom),
        GROUPING,
        { sameFolder: true },
      ).filter(({ environmentId, id }) => {
        const settings = registry.get(atoms.server.configValueAtom(environmentId))?.settings;
        return (
          machines.some((one) => one.environmentId === environmentId && one.weight !== "manual") &&
          registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) === "connected" &&
          (model === null ||
            providersOf(environmentId).some(
              (provider) =>
                provider.instanceId === model.instanceId &&
                (driver === undefined || provider.driver === driver) &&
                works(provider) &&
                (settings
                  ? resolveReportedProviderEnabled(settings, id, provider)
                  : provider.enabled),
            ))
        );
      });
      if (members.every(({ environmentId }) => environmentId === from.environmentId)) return null;
      const candidates = await Promise.all(
        members.map(async ({ environmentId }) => {
          const answer = await executeAtomQuery(
            registry,
            atoms.server.hostResources({ environmentId, input: {} }),
            { refresh: true, reportFailure: false, signal: AbortSignal.timeout(ANSWER_MS) },
          );
          const machine = machines.find((one) => one.environmentId === environmentId);
          return {
            environmentId,
            resources: answer._tag === "Success" ? answer.value : null,
            receivedAt: Date.now(),
            weight: WEIGHTS[machine?.weight ?? "normal"],
            alwaysOn: machine?.oftenOffline !== true,
          };
        }),
      );
      const chosen = chooseLoadBalancedEnvironment(candidates, Date.now());
      const member = members.find(({ environmentId }) => environmentId === chosen);
      return member === undefined || member.environmentId === from.environmentId
        ? null
        : { environmentId: member.environmentId, projectId: member.id };
    },
    closePlacement: () => {
      for (const stop of stops) stop();
    },
  };
}
