/** The agents of a thread, with T3's shared rules for what belongs together, what is still alive and what can stop. */
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  formatSubagentDisplayTitle,
  resolveSubagentMetadata,
  subagentCardPreview,
} from "@t3tools/client-runtime/state/subagent-display";
import {
  deriveThreadSubagentsOverview,
  type ThreadSubagentOverviewRow,
} from "@t3tools/client-runtime/state/thread-subagents";
import { threadFamilyRead } from "@t3tools/client-runtime/state/threads";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ThreadProjection,
  OrchestrationV2TurnItemStatus,
} from "@t3tools/contracts/orchestrationV2";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type * as DateTime from "effect/DateTime";
import type { Asker } from "../../ask.ts";
import { commandResult, failure, notConnected } from "../../errors.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { AgentArea, AgentRow, Agents, AgentState } from "./types.ts";

const QUIET = { reportFailure: false } as const;
const ARRIVAL_MS = 10_000;

const STATES: Readonly<Record<OrchestrationV2TurnItemStatus, AgentRow["state"]>> = {
  idle: "idle",
  pending: "running",
  running: "running",
  waiting: "waiting",
  completed: "done",
  failed: "failed",
  cancelled: "stopped",
  interrupted: "stopped",
};
const time = (at: DateTime.Utc | null) => at?.epochMilliseconds ?? null;

export function createAgents(services: Asker): AgentArea {
  const { atoms, registry, hostLabel } = services;
  return {
    agents: (ref): Agents => {
      const { environmentId, threadId } = ref;
      const threadAtom = atoms.threads.stateAtom(environmentId, threadId);
      const projectionAtom = Atom.make((get): OrchestrationV2ThreadProjection | null =>
        Option.getOrNull(Option.flatMap(AsyncResult.value(get(threadAtom)), ({ data }) => data)),
      );
      const overviewAtom = Atom.make((get) => {
        const projection = get(projectionAtom);
        const read = threadFamilyRead(get(atoms.families.familyAtom(environmentId, threadId)));
        return {
          loading: projection === null,
          overview: deriveThreadSubagentsOverview({
            currentThreadId: threadId,
            projection,
            shells: get(atoms.threadShells.descendantSubagentsAtom(ref)),
            childShellsComplete: read === "settled",
          }),
        };
      });
      let stops = new Map<string, NonNullable<ThreadSubagentOverviewRow["stopTarget"]>>();

      const rowOf = (row: ThreadSubagentOverviewRow): AgentRow => {
        const agent = row.subagent;
        const provider = registry
          .get(atoms.server.providersValueAtom(environmentId))
          ?.find((candidate) => candidate.instanceId === agent?.providerInstanceId);
        const remote = agent?.remoteChild;
        return {
          key: row.key,
          depth: row.depth,
          label: formatSubagentDisplayTitle(
            agent?.title ?? row.childShell?.title ?? agent?.prompt.split("\n")[0] ?? "Agent",
          ),
          model: resolveSubagentMetadata({
            model: agent?.executedModel ?? agent?.model ?? null,
            modelSelection: agent?.modelSelection ?? row.childShell?.modelSelection,
            provider,
          }).modelLabel,
          state: STATES[row.status],
          progress: subagentCardPreview({
            status: row.status,
            result: agent?.result,
            progress: agent?.progress,
          }),
          thread:
            row.childThreadId !== null
              ? { environmentId, threadId: row.childThreadId }
              : remote
                ? { environmentId: remote.environmentId, threadId: remote.threadId }
                : null,
          elsewhere: remote?.label ?? null,
          startedAt: time(row.startedAt),
          endedAt: time(row.completedAt),
          canStop: row.stopTarget !== null,
        };
      };
      const state = createSignal<AgentState>({ loading: true, agents: [], working: 0 });
      const show = () => {
        const { loading, overview } = registry.get(overviewAtom);
        stops = new Map(
          overview.rows.flatMap((row) => (row.stopTarget ? [[row.key, row.stopTarget]] : [])),
        );
        state.set(
          keep(state.get(), {
            loading,
            agents: keepRows(state.get().agents, overview.rows.map(rowOf), (row) => row.key),
            working: overview.liveCount,
          }),
        );
      };
      // Finished agents leave the list the server sends; reading the family brings them back.
      const release = atoms.families.mount(registry, environmentId, threadId);
      const unsubscribe = registry.subscribe(overviewAtom, show, { immediate: true });
      return {
        get: state.get,
        subscribe: state.subscribe,
        stop: async (key) => {
          const target = stops.get(key);
          if (target === undefined) return failure("This agent is not working any more.");
          const result =
            target.kind === "workflow"
              ? await runAtomCommand(
                  registry,
                  atoms.orchestration.stopWorkflow,
                  { environmentId, input: target.input },
                  QUIET,
                )
              : await runAtomCommand(
                  registry,
                  atoms.commands.interruptTurn,
                  { environmentId, input: target.input },
                  QUIET,
                );
          return commandResult(result, hostLabel(environmentId), "The agent could not be stopped.");
        },
        close: () => {
          unsubscribe();
          release();
        },
      };
    },
    // oxlint-disable effecttsgo/crypto-random-uuid, effecttsgo/global-timers -- the edge between atoms and the interface
    sideChat: async ({ environmentId, threadId: sourceThreadId }) => {
      const host = hostLabel(environmentId);
      if (registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) !== "connected")
        return failure(notConnected(host));
      const targetThreadId = ThreadId.make(crypto.randomUUID());
      const made = commandResult(
        await runAtomCommand(
          registry,
          atoms.commands.forkSideChat,
          { environmentId, input: { sourceThreadId, targetThreadId, title: "Side chat" } },
          QUIET,
        ),
        host,
        "The side chat could not be opened. It needs at least one answer of the agent.",
      );
      if (!made.ok) return made;
      const ref = { environmentId, threadId: targetThreadId };
      const shellAtom = atoms.threadShells.threadShellAtom(ref);
      return new Promise((resolve) => {
        const finish = () => {
          clearTimeout(limit);
          stop();
          resolve({ ok: true, ref });
        };
        // It exists by now. Opening it works either way, only its title may come later.
        const limit = setTimeout(finish, ARRIVAL_MS);
        const stop = registry.subscribe(shellAtom, (shell) => {
          if (shell !== null) queueMicrotask(finish);
        });
        if (registry.get(shellAtom) !== null) finish();
      });
    },
  };
}
