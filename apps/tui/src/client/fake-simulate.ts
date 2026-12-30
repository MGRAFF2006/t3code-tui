/** Makes the fake as slow and unreliable as a screen's test wants it. */
// oxlint-disable effecttsgo/global-timers -- a plain fake outside any Effect runtime
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Failure } from "./types.ts";

export interface SimulationControls {
  /** Every action from now on takes this long. 0 answers in the same turn of the event loop. */
  readonly latency: (ms: number) => void;
  /**
   * The next call of an action fails with this sentence, or the next `times` calls. Names are those of the interface:
   * `send`, `decide`, `settle`, and with the area in front elsewhere: `diffs.open`, `search`.
   */
  readonly failNext: (action: string, message: string, times?: number) => void;
}

export interface Simulation {
  readonly controls: SimulationControls;
  readonly lost: Set<EnvironmentId>;
  /** Runs an action of the interface with the wanted delay, or fails it. `on` is the machine it needs, if any. */
  readonly act: <A>(
    action: string,
    on: EnvironmentId | null,
    work: () => A,
  ) => Promise<A | Failure>;
}

export const fail = (message: string): Failure => ({ ok: false, message });

export function createSimulation(hostLabel: (environmentId: EnvironmentId) => string): Simulation {
  let delay = 0;
  const failures = new Map<string, Array<string>>();
  const lost = new Set<EnvironmentId>();
  return {
    lost,
    controls: {
      latency: (ms) => {
        delay = ms;
      },
      failNext: (action, message, times = 1) =>
        void failures.set(action, [
          ...(failures.get(action) ?? []),
          ...Array.from({ length: times }, () => message),
        ]),
    },
    act: async (action, on, work) => {
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      if (on !== null && lost.has(on))
        return fail(`${hostLabel(on)} is not connected. Wait for it, or try with Ctrl+R.`);
      const problem = failures.get(action)?.shift();
      return problem === undefined ? work() : fail(problem);
    },
  };
}
