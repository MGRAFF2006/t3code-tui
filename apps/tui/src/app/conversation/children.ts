/** What the subagents of a thread ask for. It is answered in the thread that started them, through their own handles. */
import type { AgentRow } from "../../client/areas/agents/types.ts";
import type { Request, T3Client, ThreadHandle, ThreadRef } from "../../client/types.ts";

export interface Child {
  readonly label: string;
  readonly ref: ThreadRef;
  readonly handle: ThreadHandle;
}

export interface Children {
  /** Follows the agents that wait for an answer, and lets go of the others. */
  readonly follow: (agents: ReadonlyArray<AgentRow>) => void;
  readonly requests: () => ReadonlyArray<Request>;
  /** Who asks this. null for the thread itself. */
  readonly of: (request: string) => Child | null;
  readonly close: () => void;
}

const keyOf = ({ environmentId, threadId }: ThreadRef) => `${environmentId}:${threadId}`;

export function createChildren(client: T3Client, changed: () => void): Children {
  const open = new Map<string, Child & { readonly stop: () => void }>();
  const drop = (key: string) => {
    const child = open.get(key);
    open.delete(key);
    child?.stop();
    child?.handle.close();
  };
  return {
    follow: (agents) => {
      const waiting = new Map(
        agents.flatMap(({ state, thread, label }) =>
          state === "waiting" && thread !== null ? [[keyOf(thread), { label, ref: thread }]] : [],
        ),
      );
      for (const key of open.keys()) if (!waiting.has(key)) drop(key);
      for (const [key, { label, ref }] of waiting) {
        if (open.has(key)) continue;
        const handle = client.open(ref);
        open.set(key, { label, ref, handle, stop: handle.subscribe(changed) });
      }
    },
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
