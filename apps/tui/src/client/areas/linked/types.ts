/** Threads on a machine that this client is not connected to, read through one that is linked to it. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OpenThread, Result, Signal, ThreadRef } from "../../types.ts";

/**
 * Only for reading: `requests` is empty even while the agent asks, and nothing can be sent. `problem` says why it cannot
 * be read, or not any further; T3 tries again by itself when the other machine only did not answer.
 */
export interface LinkedThread extends Signal<OpenThread> {
  readonly toggle: (key: string) => void;
  readonly loadEarlier: () => Promise<Result>;
  readonly detail: (key: string) => Promise<string | null>;
  readonly close: () => void;
}

/**
 * T3 has no list of the threads over there. One gets to them from a thread here that names them: a message from there,
 * or a task that an agent gave to an agent there.
 */
export interface LinkedArea {
  /** `through` holds the link. If this client is connected to the other machine itself, `open` can do more. */
  readonly openLinked: (through: EnvironmentId, target: ThreadRef) => LinkedThread;
}
