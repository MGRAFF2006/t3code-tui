/** What T3's own diagnostics page reads, on demand, and the machine's load and processes while it is open. */
// oxlint-disable effecttsgo/global-timers -- the edge between atoms and the interface
import { isStaleProcessSignalMessage } from "@t3tools/client-runtime/process-signal";
import {
  AuthDiagnosticsReadScope,
  AuthEnvironmentMaintainScope,
  type AuthEnvironmentScope,
} from "@t3tools/contracts/auth";
import type { HostResourcesSnapshot } from "@t3tools/contracts/resourceTelemetry";
import type {
  ServerProcessDiagnosticsEntry,
  ServerTraceDiagnosticsResult,
} from "@t3tools/contracts/server";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { ask, askQuery, type Asker } from "../../ask.ts";
import { done, failure } from "../../errors.ts";
import { grantedOn } from "../../granted.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Result } from "../../types.ts";
import { reportOf } from "./report.ts";
import { sameFailures, sameWarnings } from "./same.ts";
import type {
  Diagnostics,
  DiagnosticsArea,
  DiagnosticsProcess,
  DiagnosticsState,
} from "./types.ts";

const WATCH_MS = 5_000;
const SLOW = 5;

/** Older servers send no name, and the command can hold arguments. */
const programOf = ({ name, command }: ServerProcessDiagnosticsEntry): string => {
  const [first = command] = command.trim().split(/\s+/u);
  return name ?? first.split(/[\\/]/u).at(-1) ?? first;
};

const processOf = (
  entry: ServerProcessDiagnosticsEntry,
  canSignal: boolean,
): DiagnosticsProcess => ({
  pid: entry.pid,
  startedAt: entry.startTimeMs,
  name: programOf(entry),
  command: entry.command,
  depth: entry.depth,
  cpu: entry.cpuPercent / 100,
  memory: entry.rssBytes,
  canSignal,
});

const loadOf = (host: HostResourcesSnapshot): DiagnosticsState["load"] => ({
  cpu: host.cpuUtilization,
  cpus: host.cpuCount,
  memoryUsed: host.totalMemoryBytes - host.availableMemoryBytes,
  memoryTotal: host.totalMemoryBytes,
});

/** What went wrong, without the lines of the stack. */
const reasonOf = (cause: string) =>
  cause
    .split("\n")
    .filter((line) => !/^\s+at .+/u.test(line))
    .join("\n")
    .trim() || cause;

const tracesOf = (
  traces: ServerTraceDiagnosticsResult,
): Pick<DiagnosticsState, "failures" | "warnings" | "slowest"> => ({
  failures: sameFailures(
    traces.commonFailures.map((entry) => ({
      id: `${entry.name}:${entry.cause}`,
      name: entry.name,
      cause: reasonOf(entry.cause),
      count: entry.count,
      lastAt: entry.lastSeenAt.epochMilliseconds,
    })),
  ),
  warnings: sameWarnings(
    traces.latestWarningAndErrorLogs
      .map((entry) => ({
        id: `${entry.spanId}:${entry.seenAt.epochMilliseconds}:${entry.message}`,
        level: /^(?:error|fatal)$/iu.test(entry.level) ? "error" : "warning",
        message: reasonOf(entry.message),
        at: entry.seenAt.epochMilliseconds,
      }))
      .toSorted((left, right) => right.at - left.at),
  ),
  slowest: traces.slowestSpans.slice(0, SLOW).map(({ name, durationMs, endedAt }) => ({
    name,
    ms: Math.round(durationMs),
    at: endedAt.epochMilliseconds,
  })),
});

export function createDiagnostics(services: Asker): DiagnosticsArea {
  const { atoms, registry, hostLabel } = services;
  return {
    diagnostics: (environmentId): Diagnostics => {
      const { traceDiagnostics, processDiagnostics, hostResources } = atoms.server;
      const at = { environmentId, input: {} };
      const configAtom = atoms.server.configValueAtom(environmentId);
      const state = createSignal<DiagnosticsState>({
        loading: true,
        problem: null,
        readAt: null,
        load: null,
        unmeasured: { load: null, processes: null },
        failures: [],
        warnings: [],
        slowest: [],
        processes: [],
        report: "",
      });
      let closed = false;
      const patch = (change: Partial<DiagnosticsState>) => {
        if (closed) return;
        const next = { ...state.get(), ...change };
        const environment = registry.get(configAtom)?.environment;
        state.set(
          keep(state.get(), {
            ...next,
            processes: keepRows(state.get().processes, next.processes, ({ pid }) => String(pid)),
            report: reportOf(next, {
              version: environment?.serverVersion ?? null,
              system: environment
                ? `${environment.platform.os} ${environment.platform.arch}`
                : null,
            }),
          }),
        );
      };
      const session = () =>
        AsyncResult.getOrElse(
          registry.get(atoms.session.sessionStateAtom(environmentId)),
          () => null,
        );
      const may = (scope: AuthEnvironmentScope) =>
        grantedOn(atoms, (atom) => registry.get(atom), environmentId).may(scope);

      const watch = async (): Promise<void> => {
        const [host, processes] = await Promise.all([
          askQuery(services, hostResources(at), environmentId, "The load could not be read."),
          askQuery(
            services,
            processDiagnostics(at),
            environmentId,
            "The processes could not be read.",
          ),
        ]);
        const canSignal = may(AuthEnvironmentMaintainScope);
        patch({
          ...(host.ok ? { load: loadOf(host.value) } : {}),
          ...(processes.ok
            ? { processes: processes.value.processes.map((entry) => processOf(entry, canSignal)) }
            : {}),
          unmeasured: {
            load: host.ok ? null : host.message,
            processes: processes.ok
              ? Option.match(processes.value.error, {
                  onNone: () => null,
                  onSome: ({ message }) => message,
                })
              : processes.message,
          },
        });
      };
      const freshen = () => {
        registry.refresh(hostResources(at));
        registry.refresh(processDiagnostics(at));
      };
      let reading: Promise<Result> | null = null;
      const read = async (): Promise<Result> => {
        if (session() !== null && !may(AuthDiagnosticsReadScope)) {
          const problem = `This client may not read the diagnostics of ${hostLabel(environmentId)}. Pair it again with more access.`;
          patch({ loading: false, problem });
          return failure(problem);
        }
        patch({ loading: true });
        const [traces] = await Promise.all([
          askQuery(
            services,
            traceDiagnostics(at),
            environmentId,
            "The diagnostics could not be read.",
          ),
          watch(),
        ]);
        const problem = traces.ok
          ? Option.match(traces.value.error, {
              onNone: () => null,
              onSome: ({ kind, message }) =>
                // A server that never wrote one has nothing to tell.
                kind === "trace-file-not-found" ? null : message,
            })
          : traces.message;
        patch({
          loading: false,
          problem,
          ...(traces.ok
            ? { ...tracesOf(traces.value), readAt: traces.value.readAt.epochMilliseconds }
            : {}),
        });
        return problem === null ? done : failure(problem);
      };
      const refresh = () =>
        (reading ??= (() => {
          registry.refresh(traceDiagnostics(at));
          freshen();
          return read();
        })().finally(() => {
          reading = null;
        }));

      // Kept in use, so that a second look does not start from nothing.
      const stops = [
        registry.mount(hostResources(at)),
        registry.mount(processDiagnostics(at)),
        registry.mount(traceDiagnostics(at)),
        registry.subscribe(atoms.presentations.connectionPhaseAtom(environmentId), (phase) => {
          if (phase === "connected") queueMicrotask(() => void refresh());
        }),
      ];
      reading = read().finally(() => {
        reading = null;
      });
      const timer = setInterval(() => {
        if (reading !== null) return;
        freshen();
        void watch();
      }, WATCH_MS);
      timer.unref?.();
      return {
        get: state.get,
        subscribe: state.subscribe,
        refresh,
        signal: async (pid, startedAt, how) => {
          if (!may(AuthEnvironmentMaintainScope))
            return failure(
              `This client may not stop programs on ${hostLabel(environmentId)}. Pair it again with more access.`,
            );
          const answer = await ask(
            services,
            atoms.server.signalProcess,
            environmentId,
            { pid, startTimeMs: startedAt, signal: how === "kill" ? "SIGKILL" : "SIGINT" },
            "The process could not be stopped.",
          );
          if (!answer.ok) return answer;
          freshen();
          void watch();
          if (answer.value.signaled) return done;
          const message = Option.getOrUndefined(answer.value.message);
          return failure(
            message === undefined || isStaleProcessSignalMessage(message)
              ? "This process is not running any more."
              : message,
          );
        },
        close: () => {
          closed = true;
          clearInterval(timer);
          for (const stop of stops) stop();
        },
      };
    },
  };
}
