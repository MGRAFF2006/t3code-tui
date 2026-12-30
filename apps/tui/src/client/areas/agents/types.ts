import type { Failure, Result, Signal, ThreadRef, WorkState } from "../../types.ts";

export interface AgentRow {
  readonly key: string;
  /** 0 for agents the thread started itself, 1 for theirs, and so on. Rows come parent first. */
  readonly depth: number;
  readonly label: string;
  readonly model: string;
  /** `waiting`: it needs an answer. Open its conversation to give it. */
  readonly state: WorkState | "waiting";
  /**
   * It is done and left a question open. T3 tells the agent that started it, which may answer. So may the person, in its
   * conversation, and that starts new work there. Of a machine this client is not connected to it can be answered already.
   */
  readonly leftQuestion?: boolean;
  /** What it does now or what came out, one line. */
  readonly progress: string | null;
  /** Its own conversation. null when T3 keeps none. */
  readonly thread: ThreadRef | null;
  /** The machine it runs on, when that is another one. Its conversation opens only if this client is connected there. */
  readonly elsewhere: string | null;
  readonly startedAt: number | null;
  readonly endedAt: number | null;
  readonly canStop: boolean;
}

export interface AgentState {
  readonly loading: boolean;
  /** T3's order: whoever works comes first, then the newest. */
  readonly agents: ReadonlyArray<AgentRow>;
  readonly working: number;
}

/** Every agent a thread ever started, across its turns. */
export interface Agents extends Signal<AgentState> {
  stop(key: string): Promise<Result>;
  close(): void;
}

export interface AgentArea {
  agents(ref: ThreadRef): Agents;
  /**
   * Opens a side chat: a thread that knows everything said so far and leaves the original alone. It has no message yet;
   * open it and send one. Works while the agent does.
   */
  sideChat(ref: ThreadRef): Promise<{ readonly ok: true; readonly ref: ThreadRef } | Failure>;
}
