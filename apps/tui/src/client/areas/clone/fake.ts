import { type EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal } from "../../signal.ts";
import type { CloneArea, CloneState } from "./types.ts";

const STEPS: ReadonlyArray<readonly [string, number | null, string | null]> = [
  ["Counting objects", 60, "remote: Counting objects: 60% (120/200)"],
  ["Receiving objects", 38, "Receiving objects: 38% (76/200), 4.1 MiB | 8.2 MiB/s"],
  ["Receiving objects", 91, "Receiving objects: 91% (182/200), 9.6 MiB | 8.4 MiB/s"],
  ["Resolving deltas", 70, "Resolving deltas: 70% (35/50)"],
  ["Checking out files", null, null],
];

/** Every step takes the wanted latency. `failNext("clone", …)` breaks one on its way. */
export const fakeClones = (
  simulation: Simulation,
  add: (environmentId: EnvironmentId, path: string) => ProjectId,
): CloneArea => ({
  clone: (environmentId, { url, into, name }) => {
    const folder =
      name ??
      url
        .replace(/\.git$/u, "")
        .split(/[/:]/u)
        .at(-1)!;
    const path = `${into ?? "/home/mathis/Projects"}/${folder}`;
    const start: CloneState = {
      state: "running",
      step: "Connecting",
      percent: null,
      output: null,
      problem: null,
      projectId: null,
      path,
    };
    const state = createSignal(start);
    const run = async () => {
      state.set({ ...start, projectId: state.get().projectId });
      for (const [step, percent, output] of STEPS) {
        const failed = await simulation.act("clone", environmentId, () => null);
        if (state.get().state !== "running") return;
        if (failed) return state.set({ ...state.get(), state: "failed", problem: failed.message });
        state.set({
          ...state.get(),
          step,
          percent,
          output,
          projectId: state.get().projectId ?? add(environmentId, path),
        });
      }
      state.set({ ...state.get(), state: "done", percent: null });
    };
    void run();
    return {
      get: state.get,
      subscribe: state.subscribe,
      cancel: async () => {
        if (state.get().state !== "running") return fail("The clone is over already.");
        state.set({ ...state.get(), state: "cancelled" });
        return { ok: true };
      },
      retry: async () => {
        if (state.get().state === "running") return fail("It is still running.");
        void run();
        return { ok: true };
      },
      close: () => {},
    };
  },
  findRepositories: (environmentId, name) =>
    simulation.act("findRepositories", environmentId, () =>
      /^[^\s/]+\/[^\s/]+$/u.test(name.trim())
        ? {
            ok: true as const,
            repositories: name.includes("missing")
              ? []
              : [
                  {
                    name: name.trim(),
                    provider: "github",
                    url: `https://github.com/${name.trim()}`,
                  },
                ],
          }
        : fail("Enter the whole name, such as owner/name."),
    ),
});
