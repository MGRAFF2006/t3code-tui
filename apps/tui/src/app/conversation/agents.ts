/** What T3 knows about the subagents of a thread beside their row: the model, and how to stop one. */
import type { AgentRow, Agents } from "../../client/areas/agents/types.ts";
import type { T3Client, ThreadRef } from "../../client/types.ts";
import type { Children } from "./children.ts";
import type { Subagent } from "./arrange.ts";

export interface KnownAgents {
  /** The same row, waiting when it is known to ask for something. */
  readonly asking: (agent: AgentRow) => AgentRow;
  /** Asked for once a thread has subagents. */
  readonly want: () => void;
  readonly find: (entry: Subagent) => AgentRow | null;
  readonly all: () => ReadonlyArray<AgentRow>;
  readonly stop: Agents["stop"];
  readonly version: () => number;
  readonly close: () => void;
}

const NONE: ReadonlyArray<AgentRow> = [];

export function createAgents(
  client: T3Client,
  ref: ThreadRef,
  children: Children,
  changed: () => void,
): KnownAgents {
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
    asking: children.asking,
    find: (entry) => {
      const found = agents
        ?.get()
        .agents.find((row) =>
          entry.thread === null
            ? row.thread === null && row.label === entry.label
            : row.thread?.threadId === entry.thread.threadId,
        );
      return found ? children.asking(found) : null;
    },
    all: () => agents?.get().agents ?? NONE,
    stop: async (key) =>
      agents === null ? { ok: false, message: "This agent is not known here." } : agents.stop(key),
    version: () => version + children.version(),
    close: () => {
      stopWatching();
      agents?.close();
    },
  };
}
