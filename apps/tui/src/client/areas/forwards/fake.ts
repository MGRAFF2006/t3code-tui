import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Host } from "../../types.ts";
import type { ForwardArea, ForwardsState } from "./types.ts";

/** A dev server listens on every machine but this computer's own. */
export function fakeForwards(
  simulation: Simulation,
  hosts: () => ReadonlyArray<Host>,
): ForwardArea {
  const machines = new Map<EnvironmentId, Source<ForwardsState>>();
  return {
    forwards: (environmentId) => {
      const local = hosts().find((host) => host.environmentId === environmentId)?.local === true;
      const state =
        machines.get(environmentId) ??
        createSignal<ForwardsState>({
          unavailable: local
            ? "This machine is this computer: its ports are here already."
            : null,
          forwards: [],
          listening: local ? [] : [{ port: 5173, program: "vite" }],
        });
      machines.set(environmentId, state);
      return {
        get: state.get,
        subscribe: state.subscribe,
        start: (port) =>
          simulation.act("forwards.start", environmentId, () => {
            const { unavailable, forwards } = state.get();
            if (unavailable !== null) return fail(unavailable);
            const localAddress = `http://localhost:${port}`;
            state.set({
              ...state.get(),
              forwards: [
                ...forwards.filter((forward) => forward.port !== port),
                { port, localAddress, state: "open", problem: null },
              ],
            });
            return { ok: true as const, localAddress };
          }),
        stop: (port) =>
          simulation.act("forwards.stop", environmentId, () => {
            state.set({
              ...state.get(),
              forwards: state.get().forwards.filter((forward) => forward.port !== port),
            });
            return { ok: true as const };
          }),
        close: () => {},
      };
    },
  };
}
