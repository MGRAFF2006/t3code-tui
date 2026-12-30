import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { DiagnosticsArea, DiagnosticsState } from "./types.ts";

const MINUTE = 60_000;
const MB = 1024 ** 2;
const GB = 1024 ** 3;
const ok = { ok: true } as const;

/** A machine under some load: an agent with a build below it, a failure that keeps coming back and a slow start. */
export function fakeDiagnostics(simulation: Simulation, now: number): DiagnosticsArea {
  const machines = new Map<EnvironmentId, Source<DiagnosticsState>>();
  const program = (pid: number, name: string, command: string, depth: number, cpu: number) => ({
    pid,
    startedAt: now - pid * 100,
    name,
    command,
    depth,
    cpu,
    memory: (90 + pid / 10) * MB,
    canSignal: true,
  });
  const start = (): DiagnosticsState => ({
    loading: false,
    problem: null,
    readAt: now,
    load: { cpu: 0.42, cpus: 8, memoryUsed: 11.2 * GB, memoryTotal: 32 * GB },
    unmeasured: { load: null, processes: null },
    failures: [
      {
        id: "failure-1",
        name: "GitManager.fetch",
        cause: "The remote does not answer.",
        count: 14,
        lastAt: now - 3 * MINUTE,
      },
      {
        id: "failure-2",
        name: "ProviderSession.start",
        cause: "The usage limit is reached.",
        count: 2,
        lastAt: now - 50 * MINUTE,
      },
    ],
    warnings: [
      {
        id: "warning-1",
        level: "error",
        message: "The checkpoint of a turn could not be written.",
        at: now - 5 * MINUTE,
        count: 1,
      },
      {
        id: "warning-2",
        level: "warning",
        message: "The event loop was blocked for 380 ms.",
        at: now - 20 * MINUTE,
        count: 6,
      },
    ],
    slowest: [
      { name: "ProjectionStore.rebuild", ms: 8_240, at: now - 70 * MINUTE },
      { name: "GitManager.fetch", ms: 5_010, at: now - 3 * MINUTE },
    ],
    processes: [
      program(2210, "claude", "claude --output-format stream-json", 0, 0.31),
      program(2398, "node", "node node_modules/.bin/vite build", 1, 1.72),
      program(2401, "esbuild", "node_modules/@esbuild/linux-x64/bin/esbuild --service", 2, 0.4),
      program(2120, "codex", "codex app-server", 0, 0.02),
    ],
    report: [
      "T3 Code 0.1.19, Linux x64",
      "Load: 42 % of 8 CPUs, 11.2 of 32 GB memory",
      "",
      "Failures",
      "14× GitManager.fetch: The remote does not answer.",
      "2× ProviderSession.start: The usage limit is reached.",
    ].join("\n"),
  });
  return {
    diagnostics: (environmentId) => {
      const state = machines.get(environmentId) ?? createSignal(start());
      machines.set(environmentId, state);
      return {
        get: state.get,
        subscribe: state.subscribe,
        refresh: () => simulation.act("diagnostics.refresh", environmentId, () => ok),
        signal: (pid, startedAt) =>
          simulation.act("diagnostics.signal", environmentId, () => {
            const { processes } = state.get();
            const index = processes.findIndex(
              (one) => one.pid === pid && one.startedAt === startedAt,
            );
            if (index === -1) return fail("This process is not running any more.");
            const { depth } = processes[index]!;
            // What it started ends with it.
            const end = processes.findIndex((one, at) => at > index && one.depth <= depth);
            state.set({
              ...state.get(),
              processes: processes.toSpliced(index, (end === -1 ? processes.length : end) - index),
            });
            return ok;
          }),
        close: () => {},
      };
    },
  };
}
