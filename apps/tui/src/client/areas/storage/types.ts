/** What T3 keeps on a machine's disks, and what it cleans up. How long things are kept are settings, in "Storage". */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Failure, Result, Signal } from "../../types.ts";

export interface StorageState {
  readonly loading: boolean;
  readonly problem: string | null;
  readonly disks: ReadonlyArray<{
    readonly name: string;
    readonly free: number;
    readonly total: number;
    /** T3 keeps its data or worktrees there. */
    readonly holdsT3: boolean;
  }>;
  readonly database: {
    readonly bytes: number;
    /** What `reclaim` gives back to the disk. */
    readonly reclaimable: number;
    readonly canReclaim: boolean;
    /** Why not, or why the last try failed. */
    readonly why: string | null;
    /** Does the same by hand on that machine, while T3 is not running. */
    readonly command: string | null;
    /** `reclaim` restarts T3 there and keeps it away for about this long. Working agents stop. */
    readonly minutes: number;
  } | null;
  /** Why `cleanUp` would do nothing: no rule is switched on in the settings, or this client may not. */
  readonly cannotCleanUp: string | null;
  readonly lastCleanup: {
    readonly at: number;
    readonly removed: number;
    readonly kept: number;
    readonly failed: number;
    readonly freed: number;
    readonly entries: ReadonlyArray<{
      readonly what: string;
      readonly result: "removed" | "kept" | "failed";
      readonly why: string | null;
    }>;
    /** Entries T3 left out of its report. */
    readonly more: number;
  } | null;
}

export interface Storage extends Signal<StorageState> {
  /** Deletes what the rules in the settings allow, now. Comes back when it is done, before `lastCleanup` says it too. */
  readonly cleanUp: () => Promise<
    { readonly ok: true; readonly removed: number; readonly freed: number } | Failure
  >;
  /** Comes back when T3 begins with it. The machine is gone for `minutes` then. */
  readonly reclaim: () => Promise<Result>;
  readonly close: () => void;
}

export interface StorageArea {
  readonly storage: (environmentId: EnvironmentId) => Storage;
}
