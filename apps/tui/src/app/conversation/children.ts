/** What the subagents of a thread ask for. It is answered in the thread that started them, through their own handles. */
import type { AgentRow } from "../../client/areas/agents/types.ts";
import type { Request, T3Client, ThreadHandle, ThreadRef } from "../../client/types.ts";

export interface Child {
  readonly label: string;
  readonly ref: ThreadRef;
  readonly handle: ThreadHandle;
}

export interface Children {
  /**
   * Follows the agents that wait for an answer, and lets go of the others. T3 says of its own ones only that they work.
   * `someoneAsks`: one of those does ask, so all that work are looked at.
   */
  readonly follow: (agents: ReadonlyArray<AgentRow>, someoneAsks: boolean) => void;
  /** The same row, waiting when it is known to ask. */
  readonly asking: (agent: AgentRow) => AgentRow;
  /** Counts up with every change. */
  readonly version: () => number;
  readonly requests: () => ReadonlyArray<Request>;
  /** Who asks this. null for the thread itself. */
  readonly of: (request: string) => Child | null;
  readonly close: () => void;
}

/** Each one is a stream of its own from the machine. */
const MOST = 8;
const keyOf = ({ environmentId, threadId }: ThreadRef) => `${environmentId}:${threadId}`;

export function createChildren(client: T3Client, changed: () => void): Children {
  const open = new Map<string, Child & { readonly stop: () => void }>();
  let version = 0;
  let isFollowing = false;
  const arrived = () => {
    version += 1;
    changed();
  };
  const drop = (key: string) => {
    const child = open.get(key);
    open.delete(key);
    child?.stop();
    child?.handle.close();
  };
  return {
    follow: (agents, someoneAsks) => {
      // Opening one can change the overview at once, and that comes back here.
      if (isFollowing) return;
      isFollowing = true;
      const followed = agents.flatMap(({ state, thread, label }) => {
        if (thread === null) return [];
        const isOpen = open.has(keyOf(thread));
        const wanted = state === "waiting" || (state === "running" && (someoneAsks || isOpen));
        return wanted
          ? [{ key: keyOf(thread), label, ref: thread, first: isOpen || state === "waiting" }]
          : [];
      });
      const waiting = new Map(
        followed
          .toSorted((one, other) => Number(other.first) - Number(one.first))
          .slice(0, MOST)
          .map(({ key, ...agent }) => [key, agent]),
      );
      for (const key of open.keys()) if (!waiting.has(key)) drop(key);
      for (const [key, { label, ref }] of waiting) {
        if (open.has(key)) continue;
        const handle = client.open(ref);
        open.set(key, { label, ref, handle, stop: handle.subscribe(arrived) });
      }
      isFollowing = false;
    },
    asking: (agent) => {
      const child = agent.thread && open.get(keyOf(agent.thread));
      return child && agent.state === "running" && child.handle.get().requests.length > 0
        ? { ...agent, state: "waiting" }
        : agent;
    },
    version: () => version,
    requests: () => [...open.values()].flatMap(({ handle }) => handle.get().requests),
    of: (request) =>
      [...open.values()].find(({ handle }) =>
        handle.get().requests.some(({ id }) => id === request),
      ) ?? null,
    close: () => {
      for (const key of open.keys()) drop(key);
    },
  };
}
