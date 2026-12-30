/** What T3 knows about the subagents of a thread beside their row: the model, and how to stop one. */
import type { AgentRow, Agents } from "../../client/areas/agents/types.ts";
import type { T3Client, ThreadRef } from "../../client/types.ts";
import type { Subagent } from "./arrange.ts";

export interface KnownAgents {
  /** Asked for once a thread has subagents. */
  readonly want: () => void;
  readonly find: (entry: Subagent) => AgentRow | null;
  readonly all: () => ReadonlyArray<AgentRow>;
  readonly stop: Agents["stop"];
  readonly version: () => number;
  readonly close: () => void;
}

const NONE: ReadonlyArray<AgentRow> = [];

export function createAgents(client: T3Client, ref: ThreadRef, changed: () => void): KnownAgents {
  let agents: Agents | null = null;
  let stopWatching = () => {};
  let version = 0;
  return {
    want: () => {
      if (agents !== null) return;
      agents = client.agents(ref);
      stopWatching = agents.subscribe(() => {
        version += 1;
        changed();
      });
    },
    find: (entry) =>
      agents
        ?.get()
        .agents.find((row) =>
          entry.thread === null
            ? row.thread === null && row.label === entry.label
            : row.thread?.threadId === entry.thread.threadId,
        ) ?? null,
    all: () => agents?.get().agents ?? NONE,
    stop: async (key) =>
      agents === null ? { ok: false, message: "This agent is not known here." } : agents.stop(key),
    version: () => version,
    close: () => {
      stopWatching();
      agents?.close();
    },
  };
}
