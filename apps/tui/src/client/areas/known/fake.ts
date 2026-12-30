import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Simulation } from "../../fake-simulate.ts";
import { createSignal } from "../../signal.ts";
import type { Host } from "../../types.ts";
import { runSetup, type SetupRun } from "./setup.ts";
import type {
  KnownArea,
  KnownMachine,
  KnownMachinesState,
  KnownWay,
  Setup,
  SetupFailure,
  SetupStep,
} from "./types.ts";

const LINKED = "http://homelab-dev:3773";
export interface KnownControls {
  /** How the next `connectKnown` by a link or over SSH ends. `null`: it works. */
  readonly connectFails: (failure: Partial<SetupFailure> | null) => void;
  /** This machine was connected by 0.2.1 over SSH and is used in plain http. */
  readonly inClear: (environmentId: EnvironmentId, name: string) => void;
}

type FakeRun = Omit<SetupRun, "step"> & {
  readonly step: (way: SetupStep["way"], words: string) => Promise<boolean>;
};
/** Every step takes as long as the wanted latency. */
export const fakeSetup = (simulation: Simulation, run: (setup: FakeRun) => Promise<void>): Setup =>
  runSetup((setup) =>
    run({
      ...setup,
      step: async (way, words) => {
        if (!setup.step(way, words)) return false;
        await simulation.act("known.step", null, () => null);
        return setup.running();
      },
    }),
  );

/** What a fake host has: `judo-pi` has T3 Code that does not run, `new-pi` has none. Everywhere else one runs. */
export async function fakeSshSteps(host: string, { step, ask }: FakeRun): Promise<boolean> {
  const name = host.split("@").at(-1)!;
  if (!(await step("ssh", `Looking for T3 Code on ${name}`))) return false;
  if (name !== "judo-pi" && name !== "new-pi") return step("ssh", `Signing in to ${name}`);
  const isThere = name === "judo-pi";
  const yes = await ask({
    kind: isThere ? "start" : "install",
    machine: name,
    command: "t3 serve",
    version: "0.1.18",
    hasData: false,
    folder: isThere ? null : "~/.t3/runtime/versions/0.1.18",
  });
  if (!yes) return false;
  if (!isThere && !(await step("ssh", `Installing T3 Code 0.1.18 on ${name}`))) return false;
  return (await step("ssh", `Starting T3 Code on ${name}`)) && step("ssh", `Signing in to ${name}`);
}

/**
 * With `away`, homelab-dev is known by a link of the laptop and not connected; `silent` gives it an address that does not
 * answer. Two hosts are only known to `ssh`. Without `away` nothing is known but those.
 */
export function fakeKnown(
  simulation: Simulation,
  away: "answers" | "silent" | null,
  world: {
    readonly hosts: () => ReadonlyArray<Host>;
    /** Shows a machine and its threads from now on. */
    readonly arrive: (name: string) => EnvironmentId;
  },
): { readonly area: KnownArea; readonly controls: KnownControls } {
  const ssh = (host: string, address: string, from: "config" | "used before"): KnownMachine => ({
    id: `ssh:${host}`,
    name: host,
    before: false,
    ways: [{ kind: "ssh", host, address, from }],
  });
  const start = (): ReadonlyArray<KnownMachine> => {
    const through = world.hosts()[0];
    const linked: ReadonlyArray<KnownMachine> =
      away !== null && through
        ? [
            {
              id: "link:env-homelab",
              name: "homelab-dev",
              before: false,
              ways: [
                {
                  kind: "link",
                  through: through.environmentId,
                  throughLabel: through.label,
                },
                ...(away === "silent"
                  ? [
                      {
                        kind: "ssh" as const,
                        host: "homelab-dev",
                        address: "10.0.0.20",
                        from: "config" as const,
                      },
                    ]
                  : []),
              ],
            },
          ]
        : [];
    return [
      ...linked,
      ssh("judo-pi", "pi@192.0.2.14", "config"),
      ssh("homelab", "root@192.0.2.10", "config"),
    ];
  };
  const state = createSignal<KnownMachinesState>({
    loading: false,
    machines: [],
    inClear: [],
  });
  let filled = false;
  const known = () => {
    if (!filled) state.set({ ...state.get(), machines: start() });
    filled = true;
    return state;
  };
  let next: Partial<SetupFailure> | null =
    away === "silent" ? { kind: "no answer", addresses: [LINKED] } : null;

  const failureOf = (machine: KnownMachine, way: KnownWay, wanted: Partial<SetupFailure>) => {
    const through = way.kind === "link" ? way.throughLabel : machine.name;
    const left = [
      ...machine.ways.flatMap(({ kind }) => (kind === way.kind ? [] : [kind])),
      "by link" as const,
    ];
    return {
      kind: "other",
      text:
        wanted.kind === "no answer"
          ? `${through} got access for you, but ${wanted.addresses?.join(" and ") ?? LINKED} does not answer from this computer.`
          : `${machine.name} could not be connected.`,
      addresses: [],
      older: null,
      left,
      ...wanted,
    } satisfies SetupFailure;
  };
  return {
    controls: {
      connectFails: (failure) => {
        next = failure;
      },
      inClear: (environmentId, name) => {
        const address = "http://192.168.178.20:3773/";
        state.set({ ...known().get(), inClear: [{ environmentId, name, host: name, address }] });
      },
    },
    area: {
      knownMachines: () => {
        const list = known();
        return {
          get: list.get,
          subscribe: list.subscribe,
          refresh: () => {},
          toTunnel: (environmentId) =>
            simulation.act("known.toTunnel", environmentId, () => {
              state.set({ ...state.get(), inClear: [] });
              return { ok: true as const, note: null };
            }),
          close: () => {},
        };
      },
      connectKnown: (id, wanted) => {
        const machine = known()
          .get()
          .machines.find((one) => one.id === id);
        const way =
          machine?.ways.find(({ kind }) => wanted === undefined || kind === wanted) ?? null;
        return fakeSetup(simulation, async (setup) => {
          if (!machine || !way) {
            setup.fail({
              kind: "other",
              text: "This machine is not known here any more.",
              addresses: [],
              older: null,
              left: ["by link"],
            });
            return;
          }
          const { name } = machine;
          const goes =
            way.kind === "ssh"
              ? await fakeSshSteps(way.host, setup)
              : (await setup.step("link", `Asking ${way.throughLabel} for access to ${name}`)) &&
                (await setup.step("link", `Trying ${name}`));
          if (!goes) return;
          // The one that does not answer still can be reached over SSH.
          if (next !== null && !(next.kind === "no answer" && way.kind === "ssh")) {
            const failure = failureOf(machine, way, next);
            setup.fail(failure);
            return;
          }
          const environmentId = world.arrive(name);
          state.set({
            ...state.get(),
            machines: state.get().machines.filter((one) => one !== machine),
          });
          setup.done(environmentId);
        });
      },
    },
  };
}
