import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal } from "../../signal.ts";
import type { Result, ThreadRef } from "../../types.ts";
import type { AgentArea, AgentRow, Agents, AgentState } from "./types.ts";

const MINUTE = 60_000;

const rowsFor = (
  now: number,
  thread: (index: number) => ThreadRef | null,
): ReadonlyArray<AgentRow> => [
  {
    key: "agent-1",
    depth: 0,
    label: "Compare the checksums",
    model: "Haiku 5.5",
    state: "running",
    progress: "Reads tank/backup, 41 % done",
    thread: thread(0),
    elsewhere: null,
    startedAt: now - 4 * MINUTE,
    endedAt: null,
    canStop: true,
  },
  {
    key: "agent-2",
    depth: 1,
    label: "List what is missing",
    model: "Haiku 5.5",
    state: "waiting",
    progress: null,
    thread: thread(1),
    elsewhere: null,
    startedAt: now - MINUTE,
    endedAt: null,
    canStop: true,
  },
  {
    key: "agent-3",
    depth: 0,
    label: "Read the restore log",
    model: "Sonnet 5.5",
    state: "done",
    progress: "Two datasets came back complete, the third is still running.",
    thread: thread(2),
    elsewhere: null,
    startedAt: now - 9 * MINUTE,
    endedAt: now - 7 * MINUTE,
    canStop: false,
  },
  {
    key: "agent-4",
    depth: 0,
    label: "Ask the NAS for its disk health",
    model: "GPT-5.4",
    state: "failed",
    progress: "ssh: connect to host nas port 22: No route to host",
    thread: null,
    elsewhere: "nas",
    startedAt: now - 9 * MINUTE,
    endedAt: now - 8 * MINUTE,
    canStop: false,
  },
];

/** The thread `busy` has four agents, all others none. */
export function fakeAgents(
  simulation: Simulation,
  busy: ThreadRef,
  now: number,
  /** Existing threads that stand for the conversations of agents. */
  conversations: ReadonlyArray<ThreadRef>,
  startSideChat: (ref: ThreadRef) => ThreadRef | null,
): AgentArea & { readonly leaveQuestion: (key: string) => void } {
  const list = (agents: ReadonlyArray<AgentRow>): AgentState => ({
    loading: false,
    agents,
    working: agents.filter(({ state }) => state === "running" || state === "waiting").length,
  });
  const shared = createSignal(list(rowsFor(now, (index) => conversations[index] ?? null)));
  const none = createSignal(list([]));
  return {
    leaveQuestion: (key) =>
      shared.set(
        list(
          shared
            .get()
            .agents.map((row) => (row.key === key ? { ...row, leftQuestion: true } : row)),
        ),
      ),
    agents: ({ environmentId, threadId }): Agents => {
      const state =
        threadId === busy.threadId && environmentId === busy.environmentId ? shared : none;
      return {
        get: state.get,
        subscribe: state.subscribe,
        stop: (key) =>
          simulation.act("agents.stop", environmentId, (): Result => {
            const { agents } = state.get();
            if (!agents.find((row) => row.key === key)?.canStop)
              return fail("This agent is not working any more.");
            state.set(
              list(
                agents.map((row) =>
                  row.key === key
                    ? { ...row, state: "stopped", endedAt: now, canStop: false }
                    : row,
                ),
              ),
            );
            return { ok: true };
          }),
        close: () => {},
      };
    },
    sideChat: (ref) =>
      simulation.act("sideChat", ref.environmentId, () => {
        const made = startSideChat(ref);
        return made ? { ok: true as const, ref: made } : fail("This thread was deleted.");
      }),
  };
}
