import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Attachment, Draft, Result, Signal } from "../../types.ts";

/** A draft put aside for later, on this machine only. */
export interface Stashed {
  readonly id: string;
  /** The machine it was written for. It can be taken out for another one. */
  readonly environmentId: EnvironmentId;
  readonly text: string;
  readonly attachments: ReadonlyArray<Attachment>;
  readonly at: number;
}

export interface StashArea {
  /** The newest first. Every client on this machine has the same. */
  readonly stash: Signal<ReadonlyArray<Stashed>>;
  /** Moves the text and files of a box here, in one step on the disk. */
  stashDraft(draft: Draft, environmentId: EnvironmentId): Promise<Result>;
  /** Moves what other windows left for this box, that have ended, here as well. Says how many there were. */
  stashOthers(draft: Draft, environmentId: EnvironmentId): number;
  /** And back, into an empty box. */
  unstash(id: string, draft: Draft): Promise<Result>;
  dropStash(id: string): Promise<Result>;
}
